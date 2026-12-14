import express, { Router } from 'express';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../index';
import { handle, hash, requireUser, workspaceAuth, workspaceOrigin } from './auth';
import { documentType, extractInvoice } from './extract';
import { parseCsvImport } from './csv';

export const workspace = Router();
const metadata = {
  id: true, fileName: true, mediaType: true, stage: true, createdAt: true, extracted: true,
  invoiceNo: true, vendor: true, invoiceDate: true, dueDate: true, currency: true,
  subtotal: true, tax: true, total: true, lineItems: true, category: true, paid: true,
  _count: { select: { imported: true } },
} satisfies Prisma.WorkspaceInvoiceSelect;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const dateValue = new Date(value);
  return Number.isFinite(dateValue.valueOf()) && dateValue.toISOString().slice(0, 10) === value;
});
const money = z.number().finite().min(0).max(999999999999).refine((amount) =>
  Math.abs(amount * 100 - Math.round(amount * 100)) < 0.01);
const currency = z.string().regex(/^[A-Z]{3}$/).refine((code) => Intl.supportedValuesOf('currency').includes(code));
const field = (limit: number) => z.string().trim().min(1).max(limit);
const invoiceSchema = z.object({
  invoiceNo: field(120), vendor: field(120), invoiceDate: date, dueDate: date.nullable(),
  currency, subtotal: money.nullable(), tax: money.nullable(), total: money,
  lineItems: z.array(z.object({
    description: field(240), quantity: z.number().positive().max(1000000),
    unitPrice: money, total: money,
  })).max(100),
  category: field(80), paid: z.boolean(), acceptDuplicate: z.boolean().optional(),
});
const filterSchema = z.object({
  currency: z.union([currency, z.literal('XXX')]).optional(), from: date.optional(), to: date.optional(), vendor: field(120).optional(),
  status: z.enum(['paid', 'pending', 'overdue', 'unpaid']).optional(),
}).refine((filters) => !filters.from || !filters.to || filters.from <= filters.to);

const dayStart = () => new Date(new Date().toISOString().slice(0, 10));
const dateString = (value: Date) => value.toISOString().slice(0, 10);
let activeExtractions = 0;
async function finishExtraction(id: string, userId: string, content: Buffer, mediaType: string) {
  activeExtractions += 1;
  try {
    const extracted = await extractInvoice(content, mediaType).catch(() => null);
    await prisma.workspaceInvoice.updateMany({
      where: { id, userId, stage: 'processing' },
      data: { stage: extracted ? 'review' : 'failed', extracted: extracted || Prisma.DbNull },
    });
  } finally {
    activeExtractions -= 1;
  }
  return prisma.workspaceInvoice.findFirst({ where: { id, userId }, select: metadata });
}

workspace.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('origin') !== workspaceOrigin.origin) {
    return res.status(403).json({ error: 'This request must originate from the workspace.' });
  }
  next();
});
workspace.use(workspaceAuth);
workspace.use(requireUser);
workspace.get('/invoices', handle(async (_req, res) => {
  const invoices = await prisma.workspaceInvoice.findMany({
    where: { userId: res.locals.userId, importId: null }, select: metadata, orderBy: { createdAt: 'desc' },
  });
  res.json(invoices);
}));

async function importCsv(userId: string, fileName: string, bytes: Buffer) {
  const parsed = parseCsvImport(bytes);
  if ('error' in parsed) return parsed;
  const fileHash = hash(bytes);
  return prisma.$transaction(async tx => {
    const existing = await tx.workspaceInvoice.findUnique({
      where: { userId_fileHash: { userId, fileHash } },
      select: { id: true, stage: true, _count: { select: { imported: true } } },
    });
    if (existing?.stage === 'imported') return { id: existing.id, stage: 'imported', importedCount: existing._count.imported };
    const parent = existing
      ? await tx.workspaceInvoice.update({ where: { id: existing.id }, data: { stage: 'imported', extracted: Prisma.DbNull }, select: { id: true } })
      : await tx.workspaceInvoice.create({ data: { userId, fileName, fileHash, mediaType: 'text/csv', content: bytes, stage: 'imported' }, select: { id: true } });
    const rows = parsed.rows.map((row, index) => ({
      ...row, userId, importId: parent.id, fileName, fileHash: hash(fileHash + ':' + index),
      mediaType: 'text/csv', content: Buffer.alloc(0), stage: 'confirmed',
    }));
    for (let start = 0; start < rows.length; start += 500) {
      await tx.workspaceInvoice.createMany({ data: rows.slice(start, start + 500) });
    }
    return { id: parent.id, stage: 'imported', importedCount: rows.length };
  }, { isolationLevel: 'Serializable', timeout: 60000 });
}

let sampleWorkspace: Promise<string> | undefined;
function analyticsUser(userId: string, dataset: unknown) {
  if (dataset !== 'sample') return userId;
  sampleWorkspace ??= (async () => {
    const file = await readFile(join(__dirname, '../../sample/invoices.csv'));
    const email = 'invoice-platform-sample@system.invalid';
    const owner = await prisma.workspaceUser.upsert({
      where: { email }, update: {}, create: { email, password: '' }, select: { id: true },
    });
    const result = await importCsv(owner.id, 'sample-invoices.csv', file);
    if ('error' in result) throw new Error(result.error);
    return owner.id;
  })().catch(error => {
    sampleWorkspace = undefined;
    throw error;
  });
  return sampleWorkspace;
}

workspace.get('/sample.csv', (_req, res, next) => {
  res.download(join(__dirname, '../../sample/invoices.csv'), 'sample-invoices.csv', (error) => {
    if (error) next(error);
  });
});

workspace.post('/invoices', express.raw({ type: 'application/octet-stream', limit: '4mb' }), handle(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Choose a CSV, PDF, JPG, or PNG file.' });
  let fileName: string;
  try {
    fileName = decodeURIComponent(req.get('x-invoice-filename') || 'invoice').replace(/[\u0000-\u001f\u007f\\/]/g, '_').slice(0, 160);
  } catch {
    return res.status(400).json({ error: 'The file name is invalid.' });
  }
  const userId: string = res.locals.userId;
  if (/\.csv$/i.test(fileName)) {
    try {
      const result = await importCsv(userId, fileName, req.body);
      if ('error' in result) return res.status(422).json(result);
      return res.status(201).json(result);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
        return res.status(409).json({ error: 'This file is being imported. Try the upload again.' });
      }
      throw error;
    }
  }
  const mediaType = documentType(req.body, fileName);
  if (!mediaType) return res.status(415).json({ error: 'Choose a UTF-8 CSV, PDF, JPG, or PNG file.' });
  if (activeExtractions >= 3) return res.status(503).json({ error: 'Document processing is busy. Try again shortly.' });
  let id: string;
  try {
    const upload = await prisma.workspaceInvoice.create({
      data: { userId, fileName, mediaType, fileHash: hash(req.body), content: req.body },
      select: { id: true },
    });
    id = upload.id;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await prisma.workspaceInvoice.findUnique({
        where: { userId_fileHash: { userId, fileHash: hash(req.body) } }, select: { id: true },
      });
      return res.status(409).json({ error: 'This document is already in your upload history.', existingId: existing?.id });
    }
    throw error;
  }
  res.status(201).json(await finishExtraction(id, userId, req.body, mediaType));
}));

workspace.post('/invoices/:id/retry', handle(async (req, res) => {
  const where = { id: req.params.id, userId: res.locals.userId as string };
  if (activeExtractions >= 3) return res.status(503).json({ error: 'Document processing is busy. Try again shortly.' });
  const claimed = await prisma.workspaceInvoice.updateMany({
    where: { ...where, OR: [{ stage: 'failed' }, { stage: 'processing', updatedAt: { lt: new Date(Date.now() - 180000) } }] },
    data: { stage: 'processing' },
  });
  if (!claimed.count) return res.status(404).json({ error: 'No retryable upload was found.' });
  const row = await prisma.workspaceInvoice.findFirst({ where, select: { content: true, mediaType: true } });
  if (!row) return res.sendStatus(404);
  res.json(await finishExtraction(where.id, where.userId, row.content, row.mediaType));
}));

workspace.get('/invoices/:id/document', handle(async (req, res) => {
  const row = await prisma.workspaceInvoice.findFirst({
    where: { id: req.params.id, userId: res.locals.userId },
    select: { content: true, mediaType: true, fileName: true },
  });
  if (!row) return res.sendStatus(404);
  res.attachment(row.fileName).type(row.mediaType).set('X-Content-Type-Options', 'nosniff').send(row.content);
}));

workspace.put('/invoices/:id', handle(async (req, res) => {
  const parsed = invoiceSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Review the required fields, dates, ISO currency code, and amounts.' });
  const { acceptDuplicate, invoiceDate, dueDate, ...data } = parsed.data;
  const userId: string = res.locals.userId;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const upload = await tx.workspaceInvoice.findFirst({
        where: { id: req.params.id, userId, importId: null, stage: { in: ['review', 'failed', 'confirmed'] } }, select: { id: true },
      });
      if (!upload) return 404;
      if (!acceptDuplicate && await tx.workspaceInvoice.findFirst({
        where: { id: { not: upload.id }, userId, stage: 'confirmed',
          invoiceNo: { equals: data.invoiceNo, mode: 'insensitive' },
          vendor: { equals: data.vendor, mode: 'insensitive' } }, select: { id: true },
      })) return 409;
      await tx.workspaceInvoice.updateMany({
        where: { id: upload.id, userId },
        data: { ...data, invoiceDate: new Date(invoiceDate), dueDate: dueDate ? new Date(dueDate) : null, stage: 'confirmed' },
      });
      return 204;
    }, { isolationLevel: 'Serializable' });
    if (result === 409) return res.status(409).json({ error: 'An invoice with this vendor and number already exists.' });
    if (result === 404) return res.status(404).json({ error: 'This upload is missing or still processing.' });
    res.sendStatus(204);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      return res.status(409).json({ error: 'An invoice changed while you were saving. Review the history and try again.' });
    }
    throw error;
  }
}));

workspace.delete('/invoices/:id', handle(async (req, res) => {
  const { count } = await prisma.workspaceInvoice.deleteMany({ where: { id: req.params.id, userId: res.locals.userId } });
  res.sendStatus(count ? 204 : 404);
}));

type Filters = z.infer<typeof filterSchema>;
function invoiceWhere(userId: string, filters: Filters): Prisma.WorkspaceInvoiceWhereInput {
  const today = dayStart();
  return {
    userId, stage: 'confirmed', currency: filters.currency,
    invoiceDate: { gte: filters.from ? new Date(filters.from) : undefined, lte: filters.to ? new Date(filters.to) : undefined },
    vendor: filters.vendor ? { equals: filters.vendor, mode: 'insensitive' } : undefined,
    paid: filters.status === undefined ? undefined : filters.status === 'paid',
    dueDate: filters.status === 'overdue' ? { lt: today } : undefined,
    OR: filters.status === 'pending' ? [{ dueDate: null }, { dueDate: { gte: today } }] : undefined,
  };
}

workspace.get('/dashboard', handle(async (req, res) => {
  const filters = filterSchema.safeParse(req.query);
  if (!filters.success) return res.status(400).json({ error: 'Check the dashboard filters.' });
  const userId: string = await analyticsUser(res.locals.userId, req.query.dataset);
  const [rows, currencies] = await Promise.all([
    prisma.workspaceInvoice.findMany({
      where: invoiceWhere(userId, filters.data),
      select: { id: true, invoiceNo: true, vendor: true, invoiceDate: true, dueDate: true, currency: true,
        total: true, paid: true, category: true, product: true, quantity: true, city: true, importId: true }, orderBy: [{ invoiceDate: 'desc' }, { id: 'asc' }],
    }),
    prisma.workspaceInvoice.findMany({
      where: { userId, stage: 'confirmed' }, distinct: ['currency'], select: { currency: true }, orderBy: { currency: 'asc' },
    }),
  ]);
  res.json({ rows, currencies: currencies.map(({ currency }) => currency), today: dateString(dayStart()) });
}));

workspace.get('/views', handle(async (_req, res) => {
  res.json(await prisma.workspaceView.findMany({ where: { userId: res.locals.userId }, orderBy: { name: 'asc' } }));
}));
workspace.post('/views', handle(async (req, res) => {
  const parsed = z.object({ name: field(80), filters: filterSchema }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a view name and valid filters.' });
  const userId: string = res.locals.userId;
  const { name, filters } = parsed.data;
  res.json(await prisma.workspaceView.upsert({
    where: { userId_name: { userId, name } }, create: { userId, name, filters }, update: { filters },
  }));
}));
workspace.delete('/views/:id', handle(async (req, res) => {
  const result = await prisma.workspaceView.deleteMany({ where: { id: req.params.id, userId: res.locals.userId } });
  res.sendStatus(result.count ? 204 : 404);
}));

const describeAmount = (currency: string | null, amount: string) =>
  currency === 'XXX' || !currency ? amount + ' (currency unspecified)' : currency + ' ' + amount;

workspace.post('/chat', handle(async (req, res) => {
  const parsed = z.object({ question: field(300), vendor: field(120).optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a question of up to 300 characters.' });
  const userId: string = await analyticsUser(res.locals.userId, req.query.dataset);
  const query = parsed.data.question.toLowerCase();
  const spend = /\b(spend|spent|total|amount)\b/.test(query);
  const ranked = /\b(top|highest|largest|most)\b/.test(query) && /\b(vendors?|products?|items?|cit(y|ies))\b/.test(query);
  const count = /\b(how many|count|number of)\b/.test(query);
  const list = /\b(show|list|which)\b/.test(query);
  const clarify = (answer: string) => res.json({ answer, evidence: [] });
  if (!(spend || ranked || count || list) || !/\b(invoices?|vendors?|spend|spent|overdue|rows?|records?|products?|items?|units?|quantity|qty|cit(y|ies)|amount|data)\b/.test(query)) {
    return clarify('Try asking for total spend, overdue invoices, invoice counts, or top vendors.');
  }
  const filters: Filters = {};
  if (/\boverdue\b/.test(query)) filters.status = 'overdue';
  else if (/\bunpaid\b/.test(query)) filters.status = 'unpaid';
  else if (/\bpending\b/.test(query)) filters.status = 'pending';
  else if (/\bpaid\b/.test(query)) filters.status = 'paid';
  if (/\blast quarter\b/.test(query)) {
    const now = dayStart();
    const quarterMonth = Math.floor(now.getUTCMonth() / 3) * 3;
    filters.from = dateString(new Date(Date.UTC(now.getUTCFullYear(), quarterMonth - 3, 1)));
    filters.to = dateString(new Date(Date.UTC(now.getUTCFullYear(), quarterMonth, 0)));
  } else if (/\b(last|this|previous|next)\s+(year|month|week|quarter|\d+)\b|\b(since|between|before|after|\d{4})\b/.test(query)) {
    return clarify('I can use all invoice dates or last quarter. Which of those periods should I use?');
  }
  const availableVendors = await prisma.workspaceInvoice.findMany({
    where: { userId, stage: 'confirmed' }, distinct: ['vendor'], select: { vendor: true },
  });
  const mentioned = availableVendors.map((row) => row.vendor).filter((name): name is string =>
    Boolean(name && query.includes(name.toLowerCase()))).sort((a, b) => b.length - a.length);
  filters.vendor = mentioned[0] || parsed.data.vendor;
  if (!filters.vendor && /\b(this vendor|that vendor|for vendor|by vendor named)\b/.test(query)) {
    return clarify('Which vendor do you mean? Include its full name in your question.');
  }
  if (mentioned.some((name) => !mentioned[0].toLowerCase().includes(name.toLowerCase()))) {
    return clarify('I found multiple vendors. Which single vendor should I look up?');
  }
  const where = invoiceWhere(userId, filters);
  const productQuestion = /\b(products?|items?|units?|quantity|qty)\b/.test(query);
  const cityQuestion = /\bcit(y|ies)\b/.test(query);
  const groupKey = productQuestion && ranked ? "product" : cityQuestion ? "city" : undefined;
  if (productQuestion || cityQuestion) {
    const product = query.match(/\bproduct(?: id)?\s*#?\s*(\d+)\b/)?.[1];
    if (product) where.product = product;
    if (groupKey) {
      const groups = await prisma.workspaceInvoice.groupBy({
        by: [groupKey, 'currency'], where: { ...where, [groupKey]: { not: null } },
        _sum: { total: true, quantity: true },
        orderBy: { _sum: /\b(units?|quantity|qty)\b/.test(query) ? { quantity: "desc" } : { total: "desc" } },
      });
      return clarify(groups.slice(0, 10).map(row => (groupKey === "product" ? "Product " : "") +
        row[groupKey] + ": " + describeAmount(row.currency, row._sum.total?.toFixed(2) || "0.00") +
        (row._sum.quantity === null ? "" : " across " + row._sum.quantity + " units")).join("\n") || "No matching data has that field.");
    }
    if (/\b(units?|quantity|qty)\b/.test(query)) {
      const sum = await prisma.workspaceInvoice.aggregate({ where, _sum: { quantity: true } });
      return clarify(sum._sum.quantity === null ? "No matching rows have a quantity." : sum._sum.quantity + " units.");
    }
  }
  const [totalMatches, evidence] = await Promise.all([
    prisma.workspaceInvoice.count({ where }),
    prisma.workspaceInvoice.findMany({ where, take: 10, orderBy: [{ invoiceDate: 'desc' }, { id: 'asc' }],
      select: { invoiceNo: true, vendor: true, currency: true, total: true, invoiceDate: true } }),
  ]);
  if (!totalMatches) return clarify('No confirmed invoices match those filters.');
  let answer = totalMatches + ' matching invoice' + (totalMatches === 1 ? '.' : 's.');
  if (count && /\bvendors\b/.test(query) && !/\binvoices?\b/.test(query)) {
    const vendors = await prisma.workspaceInvoice.findMany({ where, distinct: ['vendor'], select: { vendor: true } });
    answer = vendors.length + ' matching vendor' + (vendors.length === 1 ? '.' : 's.');
  }
  if (spend || ranked) {
    const groups = await prisma.workspaceInvoice.groupBy({
      by: ranked ? ['currency', 'vendor'] : ['currency'],
      where, _sum: { total: true }, orderBy: { _sum: { total: 'desc' } },
    });
    const buckets = new Map<string, string[]>();
    const limit = Math.min(10, Number(query.match(/\btop\s+(\d+)\b/)?.[1] || 5));
    for (const group of groups) {
      if (!group.currency) continue;
      const list = buckets.get(group.currency) || [];
      if (list.length < Math.max(1, limit)) list.push((ranked ? group.vendor + ': ' : '') + describeAmount(group.currency, group._sum.total?.toFixed(2) || '0.00'));
      buckets.set(group.currency, list);
    }
    answer = [...buckets.values()].flat().join('\n');
  }
  res.json({ answer, evidence, totalMatches });
}));
