import 'dotenv/config';
import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import { PrismaClient } from '@prisma/client';
import statsRouter from './routes/stats';
import invoicesRouter from './routes/invoices';
import trendsRouter from './routes/trends';
import vendorsRouter from './routes/vendors';
import chatRouter from './routes/chat';
import { workspace } from './workspace/routes';

const app: Express = express();
const port = process.env.PORT || 3001;
const prisma = new PrismaClient();

// Middleware
app.use(cors());
app.use(express.json());

// Health check
app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API Routes
if (process.env.WORKSPACE_MODE === 'true') {
  if (process.env.NODE_ENV === 'production' && !process.env.WORKSPACE_ORIGIN?.startsWith('https://')) {
    throw new Error('Set WORKSPACE_ORIGIN to the private frontend HTTPS origin.');
  }
  app.use('/api/workspace', workspace);
} else {
  app.use('/api/stats', statsRouter);
  app.use('/api/invoices', invoicesRouter);
  app.use('/api/invoice-trends', trendsRouter);
  app.use('/api/vendors', vendorsRouter);
  app.use('/api/category-spend', trendsRouter);
  app.use('/api/cash-outflow', trendsRouter);
  if (process.env.DEMO_MODE !== 'true') {
    app.use('/api/chat-with-data', chatRouter);
  }
}

// Error handling
app.use((err: Error, _req: Request, res: Response, _next: any) => {
  if ('type' in err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Files must be 4 MB or smaller.' });
  }
  if ('type' in err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid request body.' });
  }
  console.error(process.env.WORKSPACE_MODE === 'true' ? err.name : err.stack);
  res.status(500).json({ error: 'Something went wrong!' });
});

// Start server
app.listen(port, () => {
  console.log(`⚡️[server]: Server is running at http://localhost:${port}`);
});

// Graceful shutdown
process.on('SIGINT', async () => {
  await prisma.$disconnect();
  process.exit(0);
});

export { prisma };
