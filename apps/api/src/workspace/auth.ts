import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../index';

export const workspaceOrigin = new URL(process.env.WORKSPACE_ORIGIN || 'http://localhost:3000');
const cookieName = 'invoice_workspace';
const sessionAge = 7 * 24 * 60 * 60 * 1000;
const derive = promisify(scrypt);
const credentials = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
  password: z.string().min(12).max(128),
});
const cookieOptions = { httpOnly: true, sameSite: 'strict' as const, secure: workspaceOrigin.protocol === 'https:', path: '/api/workspace' };

export const hash = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');

export function handle(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

function currentToken(req: Request) {
  return req.headers.cookie?.match(/(?:^|;\s*)invoice_workspace=([a-f0-9]{64})(?:;|$)/)?.[1];
}

export const requireUser = handle(async (req, res, next) => {
  const token = currentToken(req);
  const session = token && await prisma.workspaceSession.findUnique({
    where: { tokenHash: hash(token) },
    select: { userId: true, expiresAt: true, user: { select: { email: true } } },
  });
  if (!session || session.expiresAt <= new Date()) return res.status(401).json({ error: 'Sign in to continue.' });
  res.locals.userId = session.userId;
  res.locals.email = session.user.email;
  next();
});

const attempts = new Map<string, { used: number; end: number }>();
function throttle(req: Request, res: Response, next: NextFunction) {
  const now = Date.now();
  for (const [ip, entry] of attempts) if (entry.end <= now) attempts.delete(ip);
  const key = req.ip || 'unknown';
  const entry = attempts.get(key) || { used: 0, end: now + 15 * 60 * 1000 };
  if (entry.used >= 25) return res.status(429).json({ error: 'Too many sign-in attempts. Try again in a few minutes.' });
  entry.used += 1;
  attempts.set(key, entry);
  next();
}

export const workspaceAuth = Router();
workspaceAuth.post(['/login', '/register'], throttle, handle(async (req, res) => {
  const parsed = credentials.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email and a password of 12 to 128 characters.' });
  const { email, password } = parsed.data;
  let userId: string;
  if (req.path === '/register') {
    const salt = randomBytes(16);
    const secret = await derive(password, salt, 64) as Buffer;
    try {
      const user = await prisma.workspaceUser.create({
        data: { email, password: salt.toString('hex') + ':' + secret.toString('hex') },
        select: { id: true },
      });
      userId = user.id;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return res.status(409).json({ error: 'This account already exists. Sign in instead.' });
      }
      throw error;
    }
  } else {
    const user = await prisma.workspaceUser.findUnique({ where: { email } });
    const [salt, secret] = user?.password.split(':') || ['0'.repeat(32), '0'.repeat(128)];
    const submitted = await derive(password, Buffer.from(salt, 'hex'), 64) as Buffer;
    if (!timingSafeEqual(submitted, Buffer.from(secret, 'hex')) || !user) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    userId = user.id;
  }
  const token = randomBytes(32).toString('hex');
  const oldToken = currentToken(req);
  await prisma.$transaction([
    prisma.workspaceSession.deleteMany({ where: { OR: [
      { expiresAt: { lte: new Date() } },
      ...(oldToken ? [{ tokenHash: hash(oldToken) }] : []),
    ] } }),
    prisma.workspaceSession.create({ data: {
      tokenHash: hash(token), userId, expiresAt: new Date(Date.now() + sessionAge),
    } }),
  ]);
  res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionAge }).json({ email });
}));

workspaceAuth.post('/logout', handle(async (req, res) => {
  const token = currentToken(req);
  if (token) await prisma.workspaceSession.deleteMany({ where: { tokenHash: hash(token) } });
  res.clearCookie(cookieName, cookieOptions).sendStatus(204);
}));

workspaceAuth.get('/session', requireUser, (_req, res) => res.json({ email: res.locals.email }));
