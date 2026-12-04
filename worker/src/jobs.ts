import { Pool } from 'pg';
import { decryptWorkerSecret } from './neon-auth-state.js';
import type { WhatsAppSessionManager } from './session-manager.js';

const BASE = 'https://pay.lipwa.app';
const ORIGIN = 'https://account.lipwa.app';
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

function normPhone(p: string) {
  return String(p).replace(/\D/g, '').replace(/^0/, '254');
}

async function resolveLipwaCreds(pool: Pool): Promise<{ email: string; password: string } | null> {
  const res = await pool.query<{ value: { email?: string; encryptedPassword?: string } }>(
    `SELECT value FROM system_settings WHERE key = 'lipwa_config' LIMIT 1`
  );
  const row = res.rows[0]?.value;
  if (row?.email && row?.encryptedPassword) {
    try {
      return { email: row.email, password: decryptWorkerSecret(row.encryptedPassword) };
    } catch {
      // fall back to env
    }
  }
  const email = process.env.LIPWA_EMAIL?.trim();
  const password = process.env.LIPWA_PASSWORD?.trim();
  if (email && password) return { email, password };
  return null;
}

async function getLipwaToken(creds: { email: string; password: string }, force = false): Promise<string> {
  const cached = tokenCache.get(creds.email);
  if (!force && cached && Date.now() < cached.expiresAt) return cached.token;

  const res = await fetch(`${BASE}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Referer: `${ORIGIN}/` },
    body: JSON.stringify({ email: creds.email, password: creds.password }),
  });
  const body = (await res.json().catch(() => ({}))) as { token?: string };
  if (!res.ok || !body.token) throw new Error(`Lipwa login failed (${res.status})`);
  tokenCache.set(creds.email, { token: body.token, expiresAt: Date.now() + 24 * 60 * 1000 });
  return body.token;
}

async function fetchTransactions(creds: { email: string; password: string }): Promise<
  Array<{
    payment_date: string;
    phone: string;
    amount: number | string;
    transaction_type: string;
    reference?: string;
    receipt_number?: string;
  }>
> {
  let res = await fetch(`${BASE}/transactions`, {
    headers: {
      Authorization: `Bearer ${await getLipwaToken(creds)}`,
      Origin: ORIGIN,
      Referer: `${ORIGIN}/`,
    },
  });
  if (res.status === 401) {
    res = await fetch(`${BASE}/transactions`, {
      headers: {
        Authorization: `Bearer ${await getLipwaToken(creds, true)}`,
        Origin: ORIGIN,
        Referer: `${ORIGIN}/`,
      },
    });
  }
  if (!res.ok) throw new Error(`Lipwa /transactions HTTP ${res.status}`);
  const data = (await res.json()) as { transactions?: any[] };
  return data.transactions ?? [];
}

async function executeWorkerJob(
  pool: Pool,
  job: { id: string; type: string; payload: Record<string, unknown> },
  manager?: WhatsAppSessionManager
) {
  if ((job.type === 'WA_CONNECT' || job.type === 'WA_RECONNECT') && manager) {
    try {
      const userId = String(job.payload.userId || '');
      const sessionId = String(job.payload.sessionId || '');
      await manager.startSession({
        userId,
        sessionId,
        method: job.payload.method === 'pairing_code' ? 'pairing_code' : 'qr',
        phoneNumber: job.payload.phoneNumber ? String(job.payload.phoneNumber) : undefined,
        freshAuth: job.type === 'WA_CONNECT' ? Boolean(job.payload.freshAuth ?? true) : false,
        waitForCodeMs: job.type === 'WA_CONNECT' ? 8_000 : 0,
      });
      await pool.query(`UPDATE worker_jobs SET status = 'completed' WHERE id = $1`, [job.id]);
    } catch (err) {
      await pool.query(`UPDATE worker_jobs SET status = 'failed', last_error = $1 WHERE id = $2`, [
        err instanceof Error ? err.message : 'WhatsApp session start failed',
        job.id,
      ]);
    }
    return;
  }

  if (job.type === 'WA_DISCONNECT' && manager) {
    try {
      const sessionId = String(job.payload.sessionId || '');
      const userId = job.payload.userId ? String(job.payload.userId) : undefined;
      await manager.disconnectSession(sessionId, userId);
      await pool.query(`UPDATE worker_jobs SET status = 'completed' WHERE id = $1`, [job.id]);
    } catch (err) {
      await pool.query(`UPDATE worker_jobs SET status = 'failed', last_error = $1 WHERE id = $2`, [
        err instanceof Error ? err.message : 'WhatsApp disconnect failed',
        job.id,
      ]);
    }
    return;
  }

  if (job.type === 'WA_SEND_MESSAGE' && manager) {
    try {
      await manager.sendTextMessage({
        userId: String(job.payload.userId || ''),
        sessionId: String(job.payload.sessionId || ''),
        to: String(job.payload.to || ''),
        text: String(job.payload.text || ''),
        waMessageId: job.payload.waMessageId ? String(job.payload.waMessageId) : undefined,
      });
      await pool.query(`UPDATE worker_jobs SET status = 'completed' WHERE id = $1`, [job.id]);
    } catch (err) {
      await pool.query(`UPDATE worker_jobs SET status = 'failed', last_error = $1 WHERE id = $2`, [
        err instanceof Error ? err.message : 'WhatsApp send failed',
        job.id,
      ]);
    }
    return;
  }

  if (job.type === 'LIPWA_POLL') {
    const creds = await resolveLipwaCreds(pool);
    if (!creds) {
      await pool.query(`UPDATE worker_jobs SET status = 'failed', last_error = 'No Lipwa credentials' WHERE id = $1`, [
        job.id,
      ]);
      return;
    }

    const p = job.payload as {
      paymentId: string;
      userId: string;
      planId: string;
      durationDays: number;
      phone: string;
      amountKes: number;
      pushId: string;
      startedAtMs: string;
    };
    const startedAt = Number(p.startedAtMs);
    const deadline = startedAt + 80_000;
    const wantPhone = normPhone(p.phone);
    const needle = p.pushId.replace(/^ws_CO_/, '');
    let matched: any = null;

    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 3000));
      const txs = await fetchTransactions(creds).catch(() => []);
      matched = txs.find((t) => {
        const when = Date.parse(t.payment_date);
        if (!Number.isFinite(when) || when < startedAt) return false;
        if (normPhone(t.phone) !== wantPhone) return false;
        if (Number(t.amount) !== Number(p.amountKes)) return false;
        if (t.transaction_type !== 'Credit') return false;
        if (needle && !String(t.reference || '').includes(needle)) return false;
        return Boolean(t.receipt_number);
      });
      if (matched) break;
    }

    if (matched) {
      const dup = await pool.query(`SELECT id FROM payments WHERE receipt_number = $1 LIMIT 1`, [
        matched.receipt_number,
      ]);
      if (dup.rowCount === 0) {
        await pool.query(
          `UPDATE payments SET status = 'CONFIRMED', receipt_number = $1, raw_response = $2, confirmed_at = NOW()
           WHERE id = $3 AND status = 'PENDING'`,
          [matched.receipt_number, JSON.stringify(matched), p.paymentId]
        );
        await pool.query(
          `UPDATE subscriptions
           SET plan_id = $1, status = 'active', current_period_start = NOW(),
               current_period_end = NOW() + ($2 || ' days')::interval, updated_at = NOW()
           WHERE user_id = $3`,
          [p.planId, String(p.durationDays || 30), p.userId]
        );
      }
      await pool.query(`UPDATE worker_jobs SET status = 'completed' WHERE id = $1`, [job.id]);
    } else {
      await pool.query(`UPDATE payments SET status = 'TIMEOUT' WHERE id = $1 AND status = 'PENDING'`, [
        p.paymentId,
      ]);
      await pool.query(
        `UPDATE worker_jobs SET status = 'failed', last_error = 'STK confirmation timed out' WHERE id = $1`,
        [job.id]
      );
    }
  }
}

export function startJobPoller(pool: Pool, manager?: WhatsAppSessionManager) {
  let polling = false;
  const interval = setInterval(async () => {
    if (polling) return;
    polling = true;
    const client = await pool.connect();
    const claimedJobs: Array<{ id: string; type: string; payload: Record<string, unknown> }> = [];
    try {
      await client.query('BEGIN');
      const claimed = await client.query<{
        id: string;
        type: string;
        payload: Record<string, unknown>;
      }>(
        `SELECT id, type, payload
         FROM worker_jobs
         WHERE status = 'pending' AND run_after <= NOW()
         ORDER BY created_at ASC
         LIMIT 5
         FOR UPDATE SKIP LOCKED`
      );

      for (const job of claimed.rows) {
        await client.query(
          `UPDATE worker_jobs SET status = 'processing', locked_at = NOW(), attempts = attempts + 1 WHERE id = $1`,
          [job.id]
        );
        claimedJobs.push(job);
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('Worker job poll error:', err);
    } finally {
      client.release();
      polling = false;
    }

    for (const job of claimedJobs) {
      void executeWorkerJob(pool, job, manager).catch((err) => {
        console.error('Worker job execution error:', err);
      });
    }
  }, 1000);

  return () => clearInterval(interval);
}
