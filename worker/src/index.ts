import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import { Pool } from 'pg';
import {
  cleanEnv,
  getWorkerDatabaseUrl,
  getWorkerSigningSecret,
  loadOrGenerateWorkerSecrets,
} from './neon-auth-state.js';
import { WhatsAppSessionManager } from './session-manager.js';
import { startJobPoller } from './jobs.js';

const dbUrl = getWorkerDatabaseUrl();
if (!dbUrl) {
  console.error('DATABASE_URL (or POSTGRES_URL / NEON_DATABASE_URL) is required');
  process.exit(1);
}

const useSsl = !dbUrl.includes('localhost') && !dbUrl.includes('127.0.0.1');
const pool = new Pool({
  connectionString: dbUrl,
  max: 15,
  ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
});
const manager = new WhatsAppSessionManager(pool);

function detectWorkerPublicUrl(): string {
  const explicit = cleanEnv('WORKER_PUBLIC_URL');
  if (explicit) return explicit.replace(/\/$/, '');

  const railwayDomain = cleanEnv('RAILWAY_PUBLIC_DOMAIN');
  if (railwayDomain) return `https://${railwayDomain.replace(/^https?:\/\//, '')}`.replace(/\/$/, '');

  const railwayStatic = cleanEnv('RAILWAY_STATIC_URL');
  if (railwayStatic) return `https://${railwayStatic.replace(/^https?:\/\//, '')}`.replace(/\/$/, '');

  const renderUrl = cleanEnv('RENDER_EXTERNAL_URL');
  if (renderUrl) return renderUrl.replace(/\/$/, '');

  const flyApp = cleanEnv('FLY_APP_NAME');
  if (flyApp) return `https://${flyApp}.fly.dev`;

  const koyebDomain = cleanEnv('KOYEB_PUBLIC_DOMAIN');
  if (koyebDomain) return `https://${koyebDomain.replace(/^https?:\/\//, '')}`.replace(/\/$/, '');

  return '';
}

function verifyHmac(rawBody: string, timestamp: string | undefined, signature: string | undefined): boolean {
  if (!timestamp || !signature) return false;
  const ageMs = Math.abs(Date.now() - Number(timestamp));
  if (!Number.isFinite(ageMs) || ageMs > 60_000) return false;
  const workerSigningSecret = getWorkerSigningSecret();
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
        alwaysOnline: true,
        activeSessions: manager.activeSocketCount(),
        uptimeSec: Math.round(process.uptime()),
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
      to?: string;
      text?: string;
      waMessageId?: string;
      reason?: string;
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

    if (req.url === '/internal/whatsapp/send') {
      if (!body.userId || !body.to || !body.text) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'userId, to, and text are required' }));
        return;
      }
      const sent = await manager.sendTextMessage({
        userId: body.userId,
        sessionId: body.sessionId,
        to: body.to,
        text: body.text,
        waMessageId: body.waMessageId,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...sent }));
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

    if (req.url === '/internal/whatsapp/pause') {
      if (body.userId) {
        const owns = await manager.verifyOwnership(body.userId, body.sessionId);
        if (!owns) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Session ownership mismatch' }));
          return;
        }
      }
      await manager.pauseSession(
        body.sessionId,
        body.reason || 'Account suspended by administrator',
        body.userId
      );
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
let heartbeatTimer: NodeJS.Timeout | null = null;
let selfKeepAliveTimer: NodeJS.Timeout | null = null;

async function syncWorkerRegistrationAndHeartbeat() {
  const publicUrl = detectWorkerPublicUrl();
  if (publicUrl) {
    const existing = await pool
      .query<{ value: { url?: string; autoRegistered?: boolean } }>(
        `SELECT value FROM system_settings WHERE key = 'worker_config' LIMIT 1`
      )
      .catch(() => ({ rows: [] as Array<{ value: { url?: string; autoRegistered?: boolean } }> }));
    const row = existing.rows[0]?.value;
    if (!row?.url || row.autoRegistered) {
      await pool
        .query(
          `INSERT INTO system_settings (key, value, updated_at)
           VALUES ('worker_config', $1::jsonb, NOW())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
          [JSON.stringify({ url: publicUrl, autoRegistered: true })]
        )
        .catch(() => {});
    }
  }

  const writeHeartbeat = async () => {
    await pool
      .query(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ('worker_heartbeat', $1::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [
          JSON.stringify({
            lastSeenAt: new Date().toISOString(),
            activeSessions: manager.activeSocketCount(),
            publicUrl: publicUrl || null,
          }),
        ]
      )
      .catch(() => {});
  };

  await writeHeartbeat();
  heartbeatTimer = setInterval(() => void writeHeartbeat(), 15_000);

  // Prevent PaaS idle-sleep on Render/Railway/Fly/Koyeb by pinging our public /health endpoint every 4 minutes
  selfKeepAliveTimer = setInterval(async () => {
    try {
      const cfg = await pool
        .query<{ value: { url?: string } }>(`SELECT value FROM system_settings WHERE key = 'worker_config' LIMIT 1`)
        .catch(() => ({ rows: [] as Array<{ value: { url?: string } }> }));
      const targetUrl = publicUrl || (cfg.rows[0]?.value?.url ? String(cfg.rows[0].value.url).replace(/\/$/, '') : '');
      if (targetUrl) {
        await fetch(`${targetUrl}/health`, { signal: AbortSignal.timeout(8000) }).catch(() => {});
      }
    } catch {
      // keep alive loop never throws
    }
  }, 240_000);
}

async function boot() {
  await loadOrGenerateWorkerSecrets(pool);
  await syncWorkerRegistrationAndHeartbeat();
  await manager.restoreActiveSessions();
  manager.startWatchdog();
  stopPoller = startJobPoller(pool, manager);
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`[Ultimate Bot Worker] Listening on port ${port} (always-online 24/7 mode active)`);
  });
}

async function shutdown() {
  stopPoller?.();
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (selfKeepAliveTimer) clearInterval(selfKeepAliveTimer);
  await manager.shutdownAll();
  await pool.end().catch(() => {});
  server.close(() => process.exit(0));
}

process.on('unhandledRejection', (err) => {
  console.error('[Ultimate Bot Worker] Non-fatal unhandled rejection:', err);
});

process.on('uncaughtException', (err) => {
  console.error('[Ultimate Bot Worker] Non-fatal uncaught exception:', err);
});

process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

boot().catch((err) => {
  console.error('Worker boot failed:', err);
  process.exit(1);
});
