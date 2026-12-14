import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, LOCAL, makeWorkspace, TUNNEL, type Workspace } from './harness.js';

describe('ending the interview', () => {
  let ws: Workspace;
  let app: FastifyInstance;

  beforeAll(async () => {
    ws = makeWorkspace('demo');
    const { activateCandidate } = await import('../../lib/active-candidate.js');
    activateCandidate('maria', ws.exercise, 'demo');
    const { registerInterviewEndRoutes, endedGate } = await import('../interview-end.js');
    const { registerCandidateRoutes } = await import('../candidate.js');
    const { registerFileRoutes } = await import('../files.js');
    app = await buildApp(async (server) => {
      server.addHook('onRequest', endedGate);
      await registerInterviewEndRoutes(server);
      await registerCandidateRoutes(server);
      await registerFileRoutes(server);
    });
  });
  afterAll(async () => { await app.close(); ws.restore(); });

  const status = async (headers: Record<string, string>) => (await app.inject({ method: 'GET', url: '/api/session/status?name=maria', headers })).json();

  test('only the interviewer can end it, resume it or ask for the summary', async () => {
    for (const [method, url] of [['POST', '/api/interviewer/end'], ['DELETE', '/api/interviewer/end'], ['GET', '/api/interviewer/summary'], ['POST', '/api/interviewer/summary']] as const) {
      expect((await app.inject({ method, url, headers: TUNNEL })).statusCode, `${method} ${url}`).toBe(403);
    }
  });

  test('the summary needs the interview to be ended first', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/interviewer/summary', headers: LOCAL })).statusCode).toBe(409);
  });

  test('before the end the candidate works as usual, after it only the status answers', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/files', headers: TUNNEL })).statusCode).toBe(200);
    expect(await status(TUNNEL)).toMatchObject({ isActive: true, ended: false });

    const ended = await app.inject({ method: 'POST', url: '/api/interviewer/end', headers: LOCAL });
    expect(ended.statusCode).toBe(200);
    expect(ended.json().ended).toBe(true);

    const blocked = await app.inject({ method: 'GET', url: '/api/files', headers: TUNNEL });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toMatchObject({ ended: true });
    expect((await app.inject({ method: 'PUT', url: '/api/files/index.ts', headers: TUNNEL, payload: { content: 'x' } })).statusCode).toBe(403);
    // the candidate's screen still learns that it ended, and the interviewer is not affected
    expect(await status(TUNNEL)).toMatchObject({ ended: true });
    expect((await status(TUNNEL)).endedAt).toEqual(expect.any(String));
    expect((await app.inject({ method: 'GET', url: '/api/files', headers: LOCAL })).statusCode).toBe(200);
    expect(await status(LOCAL)).toMatchObject({ ended: true });
  });

  test('resuming gives the candidate the work back', async () => {
    const resumed = await app.inject({ method: 'DELETE', url: '/api/interviewer/end', headers: LOCAL });
    expect(resumed.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/files', headers: TUNNEL })).statusCode).toBe(200);
    expect(await status(TUNNEL)).toMatchObject({ ended: false });
  });

  test('without an active candidate there is nothing to end', async () => {
    const { clearActiveSession } = await import('../../lib/active-candidate.js');
    clearActiveSession();
    expect((await app.inject({ method: 'POST', url: '/api/interviewer/end', headers: LOCAL })).statusCode).toBe(409);
    expect((await app.inject({ method: 'GET', url: '/api/interviewer/summary', headers: LOCAL })).json()).toMatchObject({ status: 'none' });
  });
});
