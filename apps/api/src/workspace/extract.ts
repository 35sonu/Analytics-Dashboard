import { extractCsvInvoice, readCsv } from './csv';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const options = { timeout: 15000, maxBuffer: 512 * 1024, windowsHide: true };

export function documentType(bytes: Buffer, fileName: string) {
  if (bytes.subarray(0, 5).toString() === '%PDF-' && bytes.subarray(-4096).includes('%%EOF')) return 'application/pdf';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      bytes.subarray(12, 16).toString() === 'IHDR' && bytes.subarray(-8, -4).toString() === 'IEND') return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) &&
      bytes.subarray(-2).equals(Buffer.from('ffd9', 'hex'))) return 'image/jpeg';
  if (/\.csv$/i.test(fileName) && readCsv(bytes)) return 'text/csv';
  return null;
}

function amount(text: string, label: string) {
  const result = text.match(new RegExp('^\\s*(?:' + label + ')\\s*:?\\s*(?:[A-Z]{3}\\s*|[$€£]\\s*)?([\\d,.]+)\\s*$', 'im'));
  if (!result) return;
  const value = Number(result[1].replaceAll(',', ''));
  return Number.isFinite(value) ? value : undefined;
}

export async function extractInvoice(bytes: Buffer, mediaType: string) {
  if (mediaType === 'text/csv') return extractCsvInvoice(bytes);
  const directory = await mkdtemp(join(tmpdir(), 'invoice-extract-'));
  try {
    const file = join(directory, 'invoice' + (mediaType === 'application/pdf' ? '.pdf' : mediaType === 'image/png' ? '.png' : '.jpg'));
    await writeFile(file, bytes);
    let text = '';
    if (mediaType === 'application/pdf') {
      text = (await exec('pdftotext', ['-f', '1', '-l', '10', '-layout', file, '-'], options)).stdout;
      if (!text.trim()) {
        const images: string[] = [];
        for (let page = 1; page <= 3; page += 1) {
          const prefix = join(directory, 'scan-' + page);
          try {
            await exec('pdftoppm', ['-f', String(page), '-l', String(page), '-singlefile', '-scale-to', '1800', '-png', file, prefix], options);
            images.push((await exec('tesseract', [prefix + '.png', 'stdout'], options)).stdout);
          } catch (error) {
            if (!images.length) throw error;
            break;
          }
        }
        text = images.join('\n');
      }
    } else {
      text = (await exec('tesseract', [file, 'stdout'], options)).stdout;
    }
    if (!text.trim()) return null;
    const value = (pattern: RegExp) => text.match(pattern)?.[1]?.trim();
    const lineItems = text.split(/\r?\n/).flatMap((line) => {
      const columns = line.trim().split(/\s{2,}/);
      if (columns.length !== 4 || !columns.slice(1).every((item) => /^\d+(?:\.\d{1,2})?$/.test(item))) return [];
      const [description, quantity, unitPrice, total] = columns;
      return [{ description, quantity: Number(quantity), unitPrice: Number(unitPrice), total: Number(total) }];
    }).slice(0, 100);
    const draft = {
      invoiceNo: value(/^\s*invoice\s*(?:number|no\.?|#|id)\s*:?\s*([a-z0-9][a-z0-9/-]*)/im),
      vendor: value(/^\s*(?:vendor|supplier|seller|from)\s*:\s*([^\r\n]{1,120})/im),
      invoiceDate: value(/^\s*(?:invoice\s+)?date\s*:?\s*(\d{4}-\d{2}-\d{2})/im),
      dueDate: value(/^\s*due(?:\s+date)?\s*:?\s*(\d{4}-\d{2}-\d{2})/im),
      currency: value(/\b(USD|EUR|GBP|INR|CAD|AUD|JPY|CHF|AED)\b/),
      subtotal: amount(text, 'sub\\s*total'),
      tax: amount(text, 'tax|vat|gst'),
      total: amount(text, 'grand total|invoice total|amount due|total'),
      lineItems,
    };
    return Object.fromEntries(Object.entries(draft).filter(([, item]) => item !== undefined));
  } catch {
    return null;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
