import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getActiveSession } from '../lib/active-candidate.js';
import { endedAt, endInterview, resumeInterview } from '../lib/interview-end.js';
import { readSummary, startSummary } from '../lib/interview-summary.js';
import { stopAllAgentSessions } from '../lib/agent-pty.js';
import { stopAllTerminals } from '../lib/terminal-session.js';
import { sessionManager } from '../lib/session-manager.js';
import { roleForRequest } from './presence.js';

function requireInterviewer(request: FastifyRequest, reply: FastifyReply): boolean {
  if (roleForRequest(request) === 'interviewer') return true;
  reply.status(403).send({ error: 'Interviewer only' });
  return false;
}

/**
 * Once the interview is ended the candidate gets nothing but the answer that says so: no files, no terminal, no assistant
 * (which the interviewer's account pays for). The interviewer is not affected, and can resume.
 */
export async function endedGate(request: FastifyRequest, reply: FastifyReply) {
  if (roleForRequest(request) !== 'candidate') return;
  const active = getActiveSession();
  if (!active || !endedAt(active.candidateName, active.exerciseId)) return;
  const path = request.url.split('?')[0];
  if (path === '/api/session/status' || path === '/api/access') return;
  return reply.status(403).send({ error: 'The interview has ended', ended: true });
}

export async function registerInterviewEndRoutes(server: FastifyInstance) {
  // The interviewer ends the interview of the active candidate: assistants and terminals stop, the candidate's screen closes
  server.post('/api/interviewer/end', async (request, reply) => {
    if (!requireInterviewer(request, reply)) return;
    const active = getActiveSession();
    if (!active) return reply.status(409).send({ error: 'No active candidate' });
    const at = endInterview(active.candidateName, active.exerciseId);
    sessionManager.all().forEach(proxy => { try { proxy.cancelCurrent(); } catch { /* already stopped */ } });
    stopAllAgentSessions();
    stopAllTerminals();
    return reply.send({ ended: true, endedAt: at });
  });

  // A mistake, or one more question: the candidate goes on where they were
  server.delete('/api/interviewer/end', async (request, reply) => {
    if (!requireInterviewer(request, reply)) return;
    const active = getActiveSession();
    if (!active) return reply.status(409).send({ error: 'No active candidate' });
    resumeInterview(active.candidateName, active.exerciseId);
    return reply.send({ ended: false });
  });

  server.get('/api/interviewer/summary', async (request, reply) => {
    if (!requireInterviewer(request, reply)) return;
    const active = getActiveSession();
    if (!active) return reply.send({ status: 'none', text: null, updatedAt: null, error: null });
    reply.header('cache-control', 'no-store');
    return reply.send(readSummary(active.candidateName, active.exerciseId));
  });

  // Writes the summary from the logs of the interview, with the assistant the chat already runs on
  server.post('/api/interviewer/summary', async (request, reply) => {
    if (!requireInterviewer(request, reply)) return;
    const active = getActiveSession();
    if (!active) return reply.status(409).send({ error: 'No active candidate' });
    if (!endedAt(active.candidateName, active.exerciseId)) return reply.status(409).send({ error: 'End the interview first, so the summary covers all of it' });
    startSummary(active.candidateName, active.exerciseId, undefined, active.templatePath);
    return reply.status(202).send(readSummary(active.candidateName, active.exerciseId));
  });
}
