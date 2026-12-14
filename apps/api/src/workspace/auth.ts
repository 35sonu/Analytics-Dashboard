import { createHash, randomBytes } from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { prisma } from '../index';

export const workspaceOrigin = new URL(process.env.WORKSPACE_ORIGIN || 'http://localhost:3000');
const cookieName = 'invoice_workspace';
const sessionAge = 365 * 24 * 60 * 60 * 1000;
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

export const workspaceAuth = Router();
workspaceAuth.get('/session', requireUser, (_req, res) => res.sendStatus(204));
workspaceAuth.post('/guest', handle(async (req, res) => {
  const current = currentToken(req);
  const now = new Date();
  if (current) {
    const count = await prisma.workspaceSession.updateMany({
      where: { tokenHash: hash(current), expiresAt: { gt: now } },
      data: { expiresAt: new Date(now.getTime() + sessionAge) },
    });
    if (count.count) {
      res.cookie(cookieName, current, { ...cookieOptions, maxAge: sessionAge }).sendStatus(204);
      return;
    }
  }

  const token = randomBytes(32).toString('hex');
  await prisma.workspaceUser.create({
    data: {
      email: randomBytes(16).toString('hex') + '@guest.invalid',
      password: '',
      sessions: { create: { tokenHash: hash(token), expiresAt: new Date(now.getTime() + sessionAge) } },
    },
  });
  res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionAge }).sendStatus(204);
}));
