import { Router } from 'express';
import { prisma } from '../lib/prisma';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.status(200).json({ ok: true });
});

healthRouter.get('/db', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ ok: true });
  } catch (err) {
    const name = err instanceof Error ? err.name : 'UnknownError';
    const code =
      err && typeof err === 'object' && 'code' in err && typeof (err as { code: unknown }).code === 'string'
        ? (err as { code: string }).code
        : undefined;
    console.error('Database health check failed:', {
      name,
      ...(code ? { code } : {}),
    });
    res.status(503).json({ ok: false });
  }
});
