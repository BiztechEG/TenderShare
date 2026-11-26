import Fastify, { type FastifyInstance } from 'fastify';

/** The local approval board (ADR-010). For now it only answers /health; APR-01 adds the pages. */
export function buildBoardServer(version: string): FastifyInstance {
  const app = Fastify({ logger: false });

  app.get('/health', async () => ({ status: 'ok', version }));

  return app;
}

/** The board listens on the loopback address only, so no other machine can open it. */
export const BOARD_HOST = '127.0.0.1';
