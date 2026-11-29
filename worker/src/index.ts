import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import { Pool } from 'pg';
import { getWorkerDatabaseUrl, getWorkerSigningSecret } from './neon-auth-state.js';
import { WhatsAppSessionManager } from './session-manager.js';
import { startJobPoller } from './jobs.js';

const dbUrl = getWorkerDatabaseUrl();
if (!dbUrl) {
  console.error('DATABASE_URL (or POSTGRES_URL / NEON_DATABASE_URL) is required');
  process.exit(1);
}

const workerSigningSecret = getWorkerSigningSecret();

const useSsl = !dbUrl.includes('localhost') && !dbUrl.includes('127.0.0.1');
const pool = new Pool({
  connectionString: dbUrl,
  max: 15,
  ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
});
const manager = new WhatsAppSessionManager(pool);

function verifyHmac(rawBody: string, timestamp: string | undefined, signature: string | undefined): boolean {
  if (!timestamp || !signature) return false;
  const ageMs = Math.abs(Date.now() - Number(timestamp));
  if (!Number.isFinite(ageMs) || ageMs > 60_000) return false;
  const expected = crypto.createHmac('sha256', workerSigningSecret).update(`${timestamp}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(signature, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'ultimate-bot-worker',
        activeSessions: manager.activeSocketCount(),
      })
    );
    return;
  }

  if (req.method !== 'POST') {
    res.writeHead(404);
    res.end();
    return;
  }

  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const rawBody = Buffer.concat(chunks).toString('utf8');

  if (
    !verifyHmac(
      rawBody,
      req.headers['x-worker-timestamp'] as string | undefined,
      req.headers['x-worker-signature'] as string | undefined
    )
  ) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid worker signature' }));
    return;
  }

  try {
    const body = JSON.parse(rawBody) as {
      userId?: string;
      sessionId?: string;
      method?: 'pairing_code' | 'qr';
      phoneNumber?: string;
      freshAuth?: boolean;
    };

    if (!body.sessionId) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'sessionId is required' }));
      return;
    }

    if (req.url === '/internal/whatsapp/connect' || req.url === '/internal/whatsapp/reconnect') {
      if (!body.userId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'userId is required' }));
        return;
      }
      const owns = await manager.verifyOwnership(body.userId, body.sessionId);
      if (!owns) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Session ownership mismatch' }));
        return;
      }

      const result = await manager.startSession({
        userId: body.userId,
        sessionId: body.sessionId,
        method: body.method ?? 'qr',
        phoneNumber: body.phoneNumber,
        freshAuth: req.url === '/internal/whatsapp/connect' ? Boolean(body.freshAuth ?? true) : false,
        waitForCodeMs: req.url === '/internal/whatsapp/connect' ? 8_000 : 0,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...result }));
      return;
    }

    if (req.url === '/internal/whatsapp/disconnect') {
      if (body.userId) {
        const owns = await manager.verifyOwnership(body.userId, body.sessionId);
        if (!owns) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Session ownership mismatch' }));
          return;
        }
      }
      await manager.disconnectSession(body.sessionId, body.userId);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Unknown endpoint' }));
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Worker error' }));
  }
});

const port = Number(process.env.PORT || process.env.WORKER_PORT || 4001);
let stopPoller: (() => void) | null = null;

async function boot() {
  await manager.restoreActiveSessions();
  stopPoller = startJobPoller(pool);
  server.listen(port, '0.0.0.0', () => {
    console.log(`[Ultimate Bot Worker] Listening on port ${port}`);
  });
}

async function shutdown() {
  stopPoller?.();
  await manager.shutdownAll();
  await pool.end().catch(() => {});
  server.close(() => process.exit(0));
}

process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

boot().catch((err) => {
  console.error('Worker boot failed:', err);
  process.exit(1);
});
