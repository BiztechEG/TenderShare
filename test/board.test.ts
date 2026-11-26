import { describe, expect, it } from 'vitest';
import { BOARD_HOST, buildBoardServer } from '../src/engine/board/server.ts';

describe('ENV-01 board skeleton', () => {
  it('answers /health with the version', async () => {
    const app = buildBoardServer('0.0.0-test');
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', version: '0.0.0-test' });
    await app.close();
  });

  it('listens on the loopback address only (ADR-010)', () => {
    expect(BOARD_HOST).toBe('127.0.0.1');
  });
});
