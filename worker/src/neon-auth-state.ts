import crypto from 'node:crypto';
import {
  AuthenticationCreds,
  AuthenticationState,
  BufferJSON,
  initAuthCreds,
  proto,
  SignalDataTypeMap,
} from '@whiskeysockets/baileys';
import { Pool } from 'pg';

export function cleanEnv(name: string): string {
  const raw = process.env[name];
  if (!raw) return '';
  return raw
    .trim()
    .replace(/^(['"])([\s\S]*)\1$/, '$2')
    .trim();
}

export function getWorkerDatabaseUrl(): string {
  return (
    cleanEnv('DATABASE_URL') ||
    cleanEnv('POSTGRES_URL') ||
    cleanEnv('NEON_DATABASE_URL') ||
    ''
  );
}

let runtimeAutoMasterSecret: string | null = null;
let runtimeAutoWorkerSecret: string | null = null;

export async function loadOrGenerateWorkerSecrets(pool: Pool): Promise<void> {
  const res = await pool.query<{ value: { masterSecret?: string; workerSigningSecret?: string } }>(
    `SELECT value FROM system_settings WHERE key = 'app_auto_secrets' LIMIT 1`
  ).catch(() => ({ rows: [] as Array<{ value: { masterSecret?: string; workerSigningSecret?: string } }> }));

  let val = res.rows[0]?.value;
  if (!val?.masterSecret || !val?.workerSigningSecret) {
    const [hasProviders, hasCreds, hasLipwa] = await Promise.all([
      pool.query(`SELECT id FROM ai_providers LIMIT 1`).catch(() => ({ rowCount: 0 })),
      pool
        .query(`SELECT id FROM bot_connections WHERE encrypted_creds IS NOT NULL LIMIT 1`)
        .catch(() => ({ rowCount: 0 })),
      pool.query(`SELECT key FROM system_settings WHERE key = 'lipwa_config' LIMIT 1`).catch(() => ({ rowCount: 0 })),
    ]);
    const hasLegacyEncryptedData =
      (hasProviders.rowCount ?? 0) > 0 || (hasCreds.rowCount ?? 0) > 0 || (hasLipwa.rowCount ?? 0) > 0;
    const dbUrl = getWorkerDatabaseUrl();
    const masterSecret =
      val?.masterSecret ||
      (hasLegacyEncryptedData && dbUrl
        ? crypto.createHash('sha256').update(`ultimate-bot-master-v1:${dbUrl}`).digest('hex')
        : crypto.randomBytes(32).toString('hex'));
    const workerSigningSecret = val?.workerSigningSecret || crypto.randomBytes(32).toString('hex');

    await pool
      .query(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ('app_auto_secrets', $1::jsonb, NOW())
         ON CONFLICT (key) DO NOTHING`,
        [JSON.stringify({ masterSecret, workerSigningSecret })]
      )
      .catch(() => {});

    const reread = await pool
      .query<{ value: { masterSecret?: string; workerSigningSecret?: string } }>(
        `SELECT value FROM system_settings WHERE key = 'app_auto_secrets' LIMIT 1`
      )
      .catch(() => ({ rows: [] as Array<{ value: { masterSecret?: string; workerSigningSecret?: string } }> }));
    val = reread.rows[0]?.value ?? { masterSecret, workerSigningSecret };
  }

  if (val?.masterSecret) runtimeAutoMasterSecret = val.masterSecret;
  if (val?.workerSigningSecret) runtimeAutoWorkerSecret = val.workerSigningSecret;
}

export function getWorkerMasterSecret(): string {
  const configured =
    cleanEnv('APP_SECRET') ||
    cleanEnv('SESSION_SECRET') ||
    cleanEnv('WHATSAPP_WORKER_SECRET') ||
    cleanEnv('WHATSAPP_SESSION_ENCRYPTION_KEY');
  if (configured) return configured;

  if (runtimeAutoMasterSecret) return runtimeAutoMasterSecret;

  const dbUrl = getWorkerDatabaseUrl();
  if (dbUrl) {
    return crypto
      .createHash('sha256')
      .update(`ultimate-bot-master-v1:${dbUrl}`)
      .digest('hex');
  }
  throw new Error('APP_SECRET or DATABASE_URL is required');
}

export function getWorkerSigningSecret(): string {
  return cleanEnv('WHATSAPP_WORKER_SECRET') || runtimeAutoWorkerSecret || getWorkerMasterSecret();
}

function getAesKey(): Buffer {
  return crypto.createHash('sha256').update(getWorkerMasterSecret()).digest();
}

export function decryptWorkerSecret(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split('.');
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error('Invalid encrypted secret payload');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', getAesKey(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}

function encryptJson(value: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getAesKey(), iv);
  const text = JSON.stringify(value, BufferJSON.replacer);
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return `${iv.toString('base64')}.${cipher.getAuthTag().toString('base64')}.${enc.toString('base64')}`;
}

function decryptJson<T>(payload: string): T {
  const [ivB64, tagB64, dataB64] = payload.split('.');
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error('Invalid encrypted JSON payload');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', getAesKey(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  return JSON.parse(dec, BufferJSON.reviver) as T;
}

export async function useNeonAuthState(pool: Pool, sessionId: string): Promise<{
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
  clearAll: () => Promise<void>;
}> {
  const row = await pool.query<{ encrypted_creds: string | null }>(
    `SELECT encrypted_creds FROM bot_connections WHERE session_id = $1 LIMIT 1`,
    [sessionId]
  );

  let creds: AuthenticationCreds;
  const rawCreds = row.rows[0]?.encrypted_creds;
  if (rawCreds) {
    try {
      creds = decryptJson<AuthenticationCreds>(rawCreds);
    } catch {
      await pool.query(`DELETE FROM whatsapp_auth_keys WHERE session_id = $1`, [sessionId]);
      await pool.query(
        `UPDATE bot_connections SET encrypted_creds = NULL, updated_at = NOW() WHERE session_id = $1`,
        [sessionId]
      );
      creds = initAuthCreds();
    }
  } else {
    creds = initAuthCreds();
  }

  const saveCreds = async () => {
    await pool.query(
      `UPDATE bot_connections SET encrypted_creds = $1, updated_at = NOW() WHERE session_id = $2`,
      [encryptJson(creds), sessionId]
    );
  };

  const clearAll = async () => {
    await pool.query(`DELETE FROM whatsapp_auth_keys WHERE session_id = $1`, [sessionId]);
    await pool.query(
      `UPDATE bot_connections
       SET encrypted_creds = NULL,
           pairing_code = NULL,
           pairing_code_expires_at = NULL,
           qr_code = NULL,
           qr_expires_at = NULL,
           status = 'disconnected',
           updated_at = NOW()
       WHERE session_id = $1`,
      [sessionId]
    );
  };

  const state: AuthenticationState = {
    creds,
    keys: {
      get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
        if (ids.length === 0) return {};
        const res = await pool.query<{ key_id: string; encrypted_value: string }>(
          `SELECT key_id, encrypted_value
           FROM whatsapp_auth_keys
           WHERE session_id = $1 AND key_type = $2 AND key_id = ANY($3::text[])`,
          [sessionId, type, ids]
        );
        const out: { [id: string]: SignalDataTypeMap[T] } = {};
        for (const r of res.rows) {
          try {
            let parsed = decryptJson<unknown>(r.encrypted_value);
            if (type === 'app-state-sync-key' && parsed) {
              parsed = proto.Message.AppStateSyncKeyData.fromObject(parsed as Record<string, unknown>);
            }
            out[r.key_id] = parsed as SignalDataTypeMap[T];
          } catch {
            // skip unreadable key entry
          }
        }
        return out;
      },
      set: async (data) => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          for (const category of Object.keys(data) as (keyof SignalDataTypeMap)[]) {
            const entries = data[category];
            if (!entries) continue;
            for (const [id, value] of Object.entries(entries)) {
              if (value) {
                await client.query(
                  `INSERT INTO whatsapp_auth_keys (session_id, key_type, key_id, encrypted_value, updated_at)
                   VALUES ($1, $2, $3, $4, NOW())
                   ON CONFLICT (session_id, key_type, key_id)
                   DO UPDATE SET encrypted_value = EXCLUDED.encrypted_value, updated_at = NOW()`,
                  [sessionId, category, id, encryptJson(value)]
                );
              } else {
                await client.query(
                  `DELETE FROM whatsapp_auth_keys WHERE session_id = $1 AND key_type = $2 AND key_id = $3`,
                  [sessionId, category, id]
                );
              }
            }
          }
          await client.query('COMMIT');
        } catch (e) {
          await client.query('ROLLBACK');
          throw e;
        } finally {
          client.release();
        }
      },
    },
  };

  return { state, saveCreds, clearAll };
}
