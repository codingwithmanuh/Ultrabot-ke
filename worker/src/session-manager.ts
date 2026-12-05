import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  proto,
  WASocket,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import { Pool } from 'pg';
import { useNeonAuthState } from './neon-auth-state.js';
import { generateClientAiReply } from './ai-router.js';

const logger = pino({ level: process.env.LOG_LEVEL || 'info' });
const FAST_RECONNECT_ATTEMPTS = 5;
const WATCHDOG_INTERVAL_MS = 30_000;
const PRESENCE_KEEPALIVE_MS = 120_000;
const STUCK_HANDSHAKE_MS = 75_000;

function normalizeBareJid(jid: string | undefined | null): string {
  if (!jid) return '';
  return jid.split(':')[0].split('@')[0];
}

type ExtractedMessage =
  | { kind: 'text'; text: string }
  | { kind: 'unsupported_media'; mediaLabel: string }
  | { kind: 'ignore' };

function extractIncomingMessage(rawMessage: proto.IMessage | null | undefined): ExtractedMessage {
  if (!rawMessage) return { kind: 'ignore' };

  let msg: proto.IMessage | null | undefined = rawMessage;
  for (let i = 0; i < 4 && msg; i++) {
    if (msg.ephemeralMessage?.message) msg = msg.ephemeralMessage.message;
    else if (msg.viewOnceMessage?.message) msg = msg.viewOnceMessage.message;
    else if (msg.viewOnceMessageV2?.message) msg = msg.viewOnceMessageV2.message;
    else if (msg.documentWithCaptionMessage?.message) msg = msg.documentWithCaptionMessage.message;
    else if (msg.editedMessage?.message) msg = msg.editedMessage.message;
    else break;
  }
  if (!msg) return { kind: 'ignore' };

  if (msg.protocolMessage || msg.reactionMessage || msg.senderKeyDistributionMessage) {
    return { kind: 'ignore' };
  }

  const text =
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    msg.documentMessage?.caption ||
    msg.buttonsResponseMessage?.selectedDisplayText ||
    msg.listResponseMessage?.title ||
    '';

  if (text.trim()) {
    return { kind: 'text', text: text.trim() };
  }

  if (msg.audioMessage) return { kind: 'unsupported_media', mediaLabel: 'voice note or audio' };
  if (msg.stickerMessage) return { kind: 'unsupported_media', mediaLabel: 'sticker' };
  if (msg.imageMessage) return { kind: 'unsupported_media', mediaLabel: 'image without text' };
  if (msg.videoMessage) return { kind: 'unsupported_media', mediaLabel: 'video without text' };
  if (msg.documentMessage) return { kind: 'unsupported_media', mediaLabel: 'document without text' };
  if (msg.locationMessage || msg.liveLocationMessage) return { kind: 'unsupported_media', mediaLabel: 'location pin' };
  if (msg.contactMessage || msg.contactsArrayMessage) return { kind: 'unsupported_media', mediaLabel: 'contact card' };

  return { kind: 'ignore' };
}

export class WhatsAppSessionManager {
  private sockets = new Map<string, WASocket>();
  private timers = new Map<string, NodeJS.Timeout>();
  private manualDisconnects = new Set<string>();
  private reconnectAttempts = new Map<string, number>();
  private chatQueues = new Map<string, Promise<void>>();
  private lastPresencePing = new Map<string, number>();
  private sessionStartedAt = new Map<string, number>();
  private badSessionStrikes = new Map<string, number>();
  private startingSessions = new Set<string>();
  private watchdogTimer: NodeJS.Timeout | null = null;

  constructor(private readonly pool: Pool) {}

  activeSocketCount(): number {
    return this.sockets.size;
  }

  async verifyOwnership(userId: string, sessionId: string): Promise<boolean> {
    const res = await this.pool.query<{ user_id: string }>(
      `SELECT user_id FROM bot_connections WHERE session_id = $1 LIMIT 1`,
      [sessionId]
    );
    return res.rows[0]?.user_id === userId;
  }

  async startSession(params: {
    userId: string;
    sessionId: string;
    method: 'pairing_code' | 'qr';
    phoneNumber?: string;
    freshAuth?: boolean;
    waitForCodeMs?: number;
  }): Promise<{ pairingCode?: string; qr?: string }> {
    const owns = await this.verifyOwnership(params.userId, params.sessionId);
    if (!owns) {
      throw new Error('Forbidden: WhatsApp session ownership check failed');
    }
    const userRes = await this.pool.query<{ status: string }>(
      `SELECT status FROM users WHERE id = $1 LIMIT 1`,
      [params.userId]
    );
    if (userRes.rows[0]?.status !== 'active') {
      throw new Error('Account suspended by administrator.');
    }

    this.manualDisconnects.delete(params.sessionId);
    this.startingSessions.add(params.sessionId);
    this.stopLocal(params.sessionId);

    if (params.freshAuth) {
      await this.pool.query(`DELETE FROM whatsapp_auth_keys WHERE session_id = $1`, [params.sessionId]);
      await this.pool.query(
        `UPDATE bot_connections SET encrypted_creds = NULL, updated_at = NOW() WHERE session_id = $1`,
        [params.sessionId]
      );
      this.reconnectAttempts.delete(params.sessionId);
    }

    await this.pool.query(
      `UPDATE bot_connections
       SET status = 'initializing',
           connection_method = $1,
           phone_number = COALESCE($2, phone_number),
           pairing_code = NULL,
           pairing_code_expires_at = NULL,
           qr_code = NULL,
           qr_expires_at = NULL,
           last_error = NULL,
           updated_at = NOW()
       WHERE session_id = $3`,
      [params.method, params.phoneNumber ? params.phoneNumber.replace(/\D/g, '') : null, params.sessionId]
    );

    let sock: WASocket;
    let state: Awaited<ReturnType<typeof useNeonAuthState>>['state'];
    let saveCreds: Awaited<ReturnType<typeof useNeonAuthState>>['saveCreds'];
    let clearAll: Awaited<ReturnType<typeof useNeonAuthState>>['clearAll'];
    try {
      const auth = await useNeonAuthState(this.pool, params.sessionId);
      state = auth.state;
      saveCreds = auth.saveCreds;
      clearAll = auth.clearAll;
      const { version } = await fetchLatestBaileysVersion();

      sock = makeWASocket({
        version,
        logger: logger.child({ sessionId: params.sessionId }),
        browser: Browsers.ubuntu('Chrome'),
        auth: {
          creds: state.creds,
          keys: makeCacheableSignalKeyStore(state.keys, logger),
        },
        keepAliveIntervalMs: 25_000,
        connectTimeoutMs: 60_000,
        defaultQueryTimeoutMs: 60_000,
        retryRequestDelayMs: 500,
        markOnlineOnConnect: true,
        syncFullHistory: false,
      });

      this.sockets.set(params.sessionId, sock);
      this.sessionStartedAt.set(params.sessionId, Date.now());
    } finally {
      this.startingSessions.delete(params.sessionId);
    }
    let pairingRequested = false;
    let resolveWait: ((result: { pairingCode?: string; qr?: string }) => void) | null = null;
    let waitTimer: NodeJS.Timeout | null = null;

    const finishWait = (result: { pairingCode?: string; qr?: string }) => {
      if (waitTimer) {
        clearTimeout(waitTimer);
        waitTimer = null;
      }
      if (resolveWait) {
        const fn = resolveWait;
        resolveWait = null;
        fn(result);
      }
    };

    const codePromise = new Promise<{ pairingCode?: string; qr?: string }>((resolve) => {
      resolveWait = resolve;
      if (params.waitForCodeMs && params.waitForCodeMs > 0) {
        waitTimer = setTimeout(() => {
          waitTimer = null;
          resolveWait = null;
          resolve({});
        }, params.waitForCodeMs);
      } else {
        resolveWait = null;
        resolve({});
      }
    });

    sock.ev.on('creds.update', () => {
      if (this.sockets.get(params.sessionId) !== sock || this.manualDisconnects.has(params.sessionId)) return;
      void saveCreds().catch((err) => {
        logger.error({ err, sessionId: params.sessionId }, 'Failed to persist creds');
      });
    });

    sock.ev.on('connection.update', async (update) => {
      if (this.sockets.get(params.sessionId) !== sock || this.manualDisconnects.has(params.sessionId)) return;

      const { connection, lastDisconnect, qr } = update;

      if (
        params.method === 'pairing_code' &&
        params.phoneNumber &&
        !state.creds.registered &&
        qr &&
        !pairingRequested
      ) {
        pairingRequested = true;
        try {
          const digits = params.phoneNumber.replace(/\D/g, '');
          const code = await sock.requestPairingCode(digits);
          await this.pool.query(
            `UPDATE bot_connections
             SET status = 'waiting_pairing_code',
                 connection_method = 'pairing_code',
                 pairing_code = $1,
                 pairing_code_expires_at = $2,
                 phone_number = $3,
                 qr_code = NULL,
                 qr_expires_at = NULL,
                 last_error = NULL,
                 updated_at = NOW()
             WHERE session_id = $4`,
            [code, new Date(Date.now() + 180_000), digits, params.sessionId]
          );
          finishWait({ pairingCode: code });
        } catch (err) {
          await this.pool.query(
            `UPDATE bot_connections SET status = 'error', last_error = $1, updated_at = NOW() WHERE session_id = $2`,
            [err instanceof Error ? err.message : 'Failed to request pairing code', params.sessionId]
          );
          finishWait({});
        }
      } else if (params.method === 'qr' && qr) {
        await this.pool.query(
          `UPDATE bot_connections
           SET status = 'waiting_qr',
               connection_method = 'qr',
               qr_code = $1,
               qr_expires_at = $2,
               pairing_code = NULL,
               pairing_code_expires_at = NULL,
               last_error = NULL,
               updated_at = NOW()
           WHERE session_id = $3`,
          [qr, new Date(Date.now() + 45_000), params.sessionId]
        );
        finishWait({ qr });
      }

      if (connection === 'open') {
        this.reconnectAttempts.delete(params.sessionId);
        this.badSessionStrikes.delete(params.sessionId);
        this.lastPresencePing.set(params.sessionId, Date.now());
        void sock.sendPresenceUpdate('available').catch(() => {});
        const linkedPhone = normalizeBareJid(sock.user?.id) || params.phoneNumber || null;
        const accountMeta = JSON.stringify({
          accountName: sock.user?.name || null,
          accountJid: sock.user?.id || null,
          authAlert: null,
          lastDisconnectCode: null,
        });

        await this.pool.query(
          `UPDATE bot_connections
           SET status = 'connected',
               phone_number = COALESCE($1, phone_number),
               pairing_code = NULL,
               pairing_code_expires_at = NULL,
               qr_code = NULL,
               qr_expires_at = NULL,
               last_error = NULL,
               first_connected_at = COALESCE(first_connected_at, NOW()),
               last_connected_at = NOW(),
               last_activity_at = NOW(),
               metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
               updated_at = NOW()
           WHERE session_id = $3`,
          [linkedPhone, accountMeta, params.sessionId]
        );

        await this.pool.query(
          `UPDATE subscriptions
           SET status = 'active',
               plan_id = COALESCE(plan_id, (SELECT id FROM subscription_plans WHERE price_kes = 0 AND active = true ORDER BY created_at ASC LIMIT 1)),
               current_period_start = COALESCE(current_period_start, NOW()),
               current_period_end = COALESCE(current_period_end, NOW() + interval '365 days'),
               updated_at = NOW()
           WHERE user_id = $1 AND status = 'pending_trial'`,
          [params.userId]
        );
        finishWait({});
      }

      if (connection === 'close') {
        const boom = lastDisconnect?.error as Boom | undefined;
        const statusCode = boom?.output?.statusCode;
        const errMsg = boom?.message || '';

        if (statusCode === DisconnectReason.loggedOut) {
          await clearAll();
          const alertMeta = JSON.stringify({
            lastDisconnectCode: statusCode,
            lastDisconnectAt: new Date().toISOString(),
            authAlert: 'logged_out',
          });
          await this.pool.query(
            `UPDATE bot_connections
             SET status = 'disconnected',
                 last_error = 'WhatsApp device was logged out. Click Connect WhatsApp to link again.',
                 metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
                 updated_at = NOW()
             WHERE session_id = $1`,
            [params.sessionId, alertMeta]
          );
          this.sockets.delete(params.sessionId);
          finishWait({});
          return;
        }

        if (statusCode === DisconnectReason.badSession || statusCode === DisconnectReason.multideviceMismatch) {
          const strikes = (this.badSessionStrikes.get(params.sessionId) ?? 0) + 1;
          this.badSessionStrikes.set(params.sessionId, strikes);
          if (statusCode === DisconnectReason.badSession && strikes < 3 && state.creds.registered) {
            this.stopLocal(params.sessionId);
            await this.pool.query(
              `UPDATE bot_connections SET status = 'reconnecting', last_error = NULL, updated_at = NOW() WHERE session_id = $1`,
              [params.sessionId]
            );
            const jitterMs = 3500 + Math.floor(Math.random() * 1500);
            const timer = setTimeout(() => {
              this.timers.delete(params.sessionId);
              if (this.manualDisconnects.has(params.sessionId)) return;
              void this.startSession({ ...params, freshAuth: false, waitForCodeMs: 0 }).catch(() => {});
            }, jitterMs);
            this.timers.set(params.sessionId, timer);
            finishWait({});
            return;
          }
          await clearAll();
          const alertMeta = JSON.stringify({
            lastDisconnectCode: statusCode ?? 'bad_session',
            lastDisconnectAt: new Date().toISOString(),
            authAlert: 'session_invalid',
          });
          await this.pool.query(
            `UPDATE bot_connections
             SET status = 'error',
                 last_error = 'WhatsApp session became invalid. Click Connect WhatsApp to pair a fresh device.',
                 metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
                 updated_at = NOW()
             WHERE session_id = $1`,
            [params.sessionId, alertMeta]
          );
          this.sockets.delete(params.sessionId);
          finishWait({});
          return;
        }

        if (statusCode === DisconnectReason.connectionReplaced) {
          this.stopLocal(params.sessionId);
          const alertMeta = JSON.stringify({
            lastDisconnectCode: statusCode,
            lastDisconnectAt: new Date().toISOString(),
            authAlert: 'connection_replaced',
          });
          await this.pool.query(
            `UPDATE bot_connections
             SET status = 'error',
                 last_error = 'Session replaced by another WhatsApp connection. Click Reconnect or Refresh QR code.',
                 metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
                 updated_at = NOW()
             WHERE session_id = $1`,
            [params.sessionId, alertMeta]
          );
          finishWait({});
          return;
        }

        if (statusCode === DisconnectReason.forbidden) {
          this.stopLocal(params.sessionId);
          const alertMeta = JSON.stringify({
            lastDisconnectCode: statusCode,
            lastDisconnectAt: new Date().toISOString(),
            authAlert: 'forbidden',
          });
          await this.pool.query(
            `UPDATE bot_connections
             SET status = 'error',
                 last_error = 'WhatsApp rejected this session (403 Forbidden). Click Connect WhatsApp to link again.',
                 metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
                 updated_at = NOW()
             WHERE session_id = $1`,
            [params.sessionId, alertMeta]
          );
          finishWait({});
          return;
        }

        if (!state.creds.registered && (statusCode === DisconnectReason.timedOut || /qr refs/i.test(errMsg))) {
          this.stopLocal(params.sessionId);
          await this.pool.query(
            `UPDATE bot_connections
             SET status = 'error',
                 qr_code = NULL,
                 qr_expires_at = NULL,
                 pairing_code = NULL,
                 pairing_code_expires_at = NULL,
                 last_error = 'QR code expired before scanning. Click Refresh QR code to generate a new one.',
                 updated_at = NOW()
             WHERE session_id = $1`,
            [params.sessionId]
          );
          finishWait({});
          return;
        }

        // Always-online persistent recovery for registered sessions with jitter
        const attempt = this.reconnectAttempts.get(params.sessionId) ?? 0;
        if (statusCode !== DisconnectReason.restartRequired) {
          this.reconnectAttempts.set(params.sessionId, attempt + 1);
        }

        await this.pool.query(
          `UPDATE bot_connections SET status = 'reconnecting', last_error = NULL, updated_at = NOW() WHERE session_id = $1`,
          [params.sessionId]
        );

        const baseDelayMs =
          statusCode === DisconnectReason.restartRequired
            ? 500
            : attempt < FAST_RECONNECT_ATTEMPTS
              ? Math.min(30_000, 3000 * 2 ** attempt)
              : 60_000;
        const delayMs = baseDelayMs + Math.floor(Math.random() * 1500);

        this.stopLocal(params.sessionId);
        const timer = setTimeout(() => {
          this.timers.delete(params.sessionId);
          if (this.manualDisconnects.has(params.sessionId)) return;
          void this.startSession({
            ...params,
            freshAuth: false,
            waitForCodeMs: 0,
          }).catch(async (err) => {
            logger.warn({ err, sessionId: params.sessionId }, 'Persistent reconnect retry failed; watchdog will retry');
            await this.pool.query(
              `UPDATE bot_connections SET status = 'reconnecting', last_error = $1, updated_at = NOW() WHERE session_id = $2`,
              [err instanceof Error ? err.message : 'Reconnection retrying', params.sessionId]
            );
          });
        }, delayMs);
        this.timers.set(params.sessionId, timer);
      }
    });

    sock.ev.on('messages.upsert', (event) => {
      if (this.sockets.get(params.sessionId) !== sock || this.manualDisconnects.has(params.sessionId)) return;
      if (event.type !== 'notify') return;

      const ownBareJid = normalizeBareJid(sock.user?.id);
      const ownBareLid = normalizeBareJid((sock.user as { lid?: string } | undefined)?.lid);
      for (const m of event.messages) {
        const messageId = m.key.id;
        const rawRemoteJid = m.key.remoteJid;
        const altRemoteJid = (m.key as { remoteJidAlt?: string } | undefined)?.remoteJidAlt;
        if (!messageId || m.key.fromMe || !rawRemoteJid) continue;
        if (
          rawRemoteJid === 'status@broadcast' ||
          rawRemoteJid.endsWith('@broadcast') ||
          rawRemoteJid.endsWith('@newsletter')
        ) {
          continue;
        }
        const remoteBare = normalizeBareJid(rawRemoteJid);
        if ((ownBareJid && remoteBare === ownBareJid) || (ownBareLid && remoteBare === ownBareLid)) continue;

        const remoteJid =
          rawRemoteJid.endsWith('@lid') && altRemoteJid && altRemoteJid.endsWith('@s.whatsapp.net')
            ? altRemoteJid
            : rawRemoteJid;

        const extracted = extractIncomingMessage(m.message);
        if (extracted.kind === 'ignore') continue;

        this.enqueueChatWork(params.sessionId, remoteJid, async () => {
          if (this.sockets.get(params.sessionId) !== sock || this.manualDisconnects.has(params.sessionId)) return;
          await this.handleIncomingMessage({
            sock,
            userId: params.userId,
            sessionId: params.sessionId,
            remoteJid,
            messageId,
            extracted,
          });
        });
      }
    });

    return codePromise;
  }

  private enqueueChatWork(sessionId: string, remoteJid: string, fn: () => Promise<void>) {
    const queueKey = `${sessionId}::${remoteJid}`;
    const prev = this.chatQueues.get(queueKey) ?? Promise.resolve();
    const next = prev
      .then(fn)
      .catch((err) => logger.error({ err, sessionId, remoteJid }, 'Async incoming message error'))
      .finally(() => {
        if (this.chatQueues.get(queueKey) === next) {
          this.chatQueues.delete(queueKey);
        }
      });
    this.chatQueues.set(queueKey, next);
  }

  private async handleIncomingMessage(params: {
    sock: WASocket;
    userId: string;
    sessionId: string;
    remoteJid: string;
    messageId: string;
    extracted: Exclude<ExtractedMessage, { kind: 'ignore' }>;
  }) {
    const isGroup = params.remoteJid.endsWith('@g.us');
    const userRes = await this.pool.query<{ status: string }>(
      `SELECT status FROM users WHERE id = $1 LIMIT 1`,
      [params.userId]
    );
    if (userRes.rows[0]?.status !== 'active') return;

    if (params.extracted.kind === 'unsupported_media') {
      if (isGroup) return;

      const dedup = await this.pool.query(
        `INSERT INTO bot_messages (user_id, session_id, remote_jid, wa_message_id, direction, content)
         VALUES ($1, $2, $3, $4, 'inbound', $5)
         ON CONFLICT (session_id, wa_message_id, direction) DO NOTHING
         RETURNING id`,
        [params.userId, params.sessionId, params.remoteJid, params.messageId, `[Unsupported ${params.extracted.mediaLabel}]`]
      );
      if (dedup.rowCount === 0) return;

      await this.pool.query(
        `UPDATE bot_connections SET last_activity_at = NOW(), updated_at = NOW() WHERE session_id = $1`,
        [params.sessionId]
      );

      const cfgRes = await this.pool.query<{ auto_reply_enabled: boolean; emergency_stop: boolean }>(
        `SELECT auto_reply_enabled, emergency_stop FROM bot_personalities WHERE user_id = $1 LIMIT 1`,
        [params.userId]
      );
      const cfg = cfgRes.rows[0];
      if (!cfg || !cfg.auto_reply_enabled || cfg.emergency_stop) return;

      const note = `Thanks for sending that ${params.extracted.mediaLabel}. I currently understand text messages best—please type what you need and I will assist right away.`;
      const sent = await params.sock.sendMessage(params.remoteJid, { text: note });
      const outId = sent?.key?.id || `out_${Date.now()}`;
      await this.pool.query(
        `INSERT INTO bot_messages (user_id, session_id, remote_jid, wa_message_id, direction, content)
         VALUES ($1, $2, $3, $4, 'outbound', $5)
         ON CONFLICT (session_id, wa_message_id, direction) DO NOTHING`,
        [params.userId, params.sessionId, params.remoteJid, outId, note]
      );
      return;
    }

    const dedup = await this.pool.query(
      `INSERT INTO bot_messages (user_id, session_id, remote_jid, wa_message_id, direction, content)
       VALUES ($1, $2, $3, $4, 'inbound', $5)
       ON CONFLICT (session_id, wa_message_id, direction) DO NOTHING
       RETURNING id`,
      [params.userId, params.sessionId, params.remoteJid, params.messageId, params.extracted.text]
    );
    if (dedup.rowCount === 0) return;

    await this.pool.query(
      `UPDATE bot_connections SET last_activity_at = NOW(), updated_at = NOW() WHERE session_id = $1`,
      [params.sessionId]
    );

    const reply = await generateClientAiReply(this.pool, {
      userId: params.userId,
      sessionId: params.sessionId,
      remoteJid: params.remoteJid,
      messageId: params.messageId,
      text: params.extracted.text,
      skipInboundInsert: true,
    });

    const trimmed = reply?.trim();
    if (!trimmed) return;

    try {
      const sent = await params.sock.sendMessage(params.remoteJid, { text: trimmed });
      const outId = sent?.key?.id || `out_${Date.now()}`;
      await this.pool.query(
        `INSERT INTO bot_messages (user_id, session_id, remote_jid, wa_message_id, direction, content)
         VALUES ($1, $2, $3, $4, 'outbound', $5)
         ON CONFLICT (session_id, wa_message_id, direction) DO NOTHING`,
        [params.userId, params.sessionId, params.remoteJid, outId, trimmed]
      );
    } catch (sendErr) {
      const errMsg = sendErr instanceof Error ? sendErr.message : 'WhatsApp send interrupted';
      await this.pool.query(
        `INSERT INTO bot_failed_messages (user_id, session_id, remote_jid, content, error_message, attempts, status, next_retry_at)
         VALUES ($1, $2, $3, $4, $5, 1, 'pending_retry', NOW() + interval '20 seconds')`,
        [params.userId, params.sessionId, params.remoteJid, trimmed, errMsg.slice(0, 500)]
      );
      logger.warn({ err: errMsg, sessionId: params.sessionId }, 'Queued outbound reply for automatic retry');
    }
  }

  async sendTextMessage(params: {
    userId: string;
    sessionId: string;
    to: string;
    text: string;
    waMessageId?: string;
  }): Promise<{ waMessageId: string; remoteJid: string }> {
    const owns = await this.verifyOwnership(params.userId, params.sessionId);
    if (!owns) {
      throw new Error('Forbidden: WhatsApp session ownership check failed');
    }
    let sock = this.sockets.get(params.sessionId);
    if (!sock || !sock.user) {
      const row = await this.pool.query<{
        status: string;
        has_creds: boolean;
        connection_method: 'pairing_code' | 'qr' | null;
        phone_number: string | null;
      }>(
        `SELECT status, (encrypted_creds IS NOT NULL) AS has_creds, connection_method, phone_number
         FROM bot_connections
         WHERE session_id = $1 AND user_id = $2
         LIMIT 1`,
        [params.sessionId, params.userId]
      );
      const connRow = row.rows[0];
      if (connRow?.has_creds && connRow.status !== 'disconnected') {
        if (!sock && !this.timers.has(params.sessionId) && !this.startingSessions.has(params.sessionId)) {
          void this.startSession({
            userId: params.userId,
            sessionId: params.sessionId,
            method: connRow.connection_method === 'qr' ? 'qr' : 'pairing_code',
            phoneNumber: connRow.phone_number ?? undefined,
            freshAuth: false,
            waitForCodeMs: 0,
          }).catch(() => {});
        }
        const deadline = Date.now() + 10_000;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 350));
          const candidate = this.sockets.get(params.sessionId);
          if (candidate?.user) {
            sock = candidate;
            break;
          }
        }
      }
    }
    if (!sock || !sock.user) {
      throw new Error('WhatsApp session is not currently connected. Connect or Reconnect first.');
    }

    const rawTo = params.to.trim();
    const targetJid = rawTo.includes('@')
      ? rawTo
      : `${rawTo.replace(/\D/g, '').replace(/^0/, '254')}@s.whatsapp.net`;

    if (!targetJid || targetJid.startsWith('@')) {
      throw new Error('Enter a valid recipient phone number or WhatsApp JID.');
    }

    const sent = await sock.sendMessage(targetJid, { text: params.text.trim() });
    const outId = sent?.key?.id || params.waMessageId || `manual_${Date.now()}`;

    await this.pool.query(
      `UPDATE bot_connections SET last_activity_at = NOW(), updated_at = NOW() WHERE session_id = $1`,
      [params.sessionId]
    );

    if (params.waMessageId && sent?.key?.id) {
      const updated = await this.pool.query(
        `UPDATE bot_messages SET wa_message_id = $1 WHERE session_id = $2 AND wa_message_id = $3 AND direction = 'outbound'`,
        [outId, params.sessionId, params.waMessageId]
      );
      if ((updated.rowCount ?? 0) === 0) {
        await this.pool.query(
          `INSERT INTO bot_messages (user_id, session_id, remote_jid, wa_message_id, direction, content)
           VALUES ($1, $2, $3, $4, 'outbound', $5)
           ON CONFLICT (session_id, wa_message_id, direction) DO NOTHING`,
          [params.userId, params.sessionId, targetJid, outId, params.text.trim()]
        );
      }
    } else {
      await this.pool.query(
        `INSERT INTO bot_messages (user_id, session_id, remote_jid, wa_message_id, direction, content)
         VALUES ($1, $2, $3, $4, 'outbound', $5)
         ON CONFLICT (session_id, wa_message_id, direction) DO NOTHING`,
        [params.userId, params.sessionId, targetJid, outId, params.text.trim()]
      );
    }

    return { waMessageId: outId, remoteJid: targetJid };
  }

  async disconnectSession(sessionId: string, userId?: string) {
    if (userId) {
      const owns = await this.verifyOwnership(userId, sessionId);
      if (!owns) {
        throw new Error('Forbidden: WhatsApp session ownership check failed');
      }
    }

    this.manualDisconnects.add(sessionId);
    this.reconnectAttempts.delete(sessionId);
    const sock = this.sockets.get(sessionId);
    this.stopLocal(sessionId);

    if (sock) {
      try {
        await Promise.race([sock.logout(), new Promise((resolve) => setTimeout(resolve, 4000))]);
      } catch {
        // ignore logout error if socket already closed
      }
    }
    const { clearAll } = await useNeonAuthState(this.pool, sessionId);
    await clearAll();
  }

  async pauseSession(sessionId: string, reason: string, userId?: string) {
    if (userId) {
      const owns = await this.verifyOwnership(userId, sessionId);
      if (!owns) {
        throw new Error('Forbidden: WhatsApp session ownership check failed');
      }
    }

    this.manualDisconnects.add(sessionId);
    this.reconnectAttempts.delete(sessionId);
    this.stopLocal(sessionId);

    await this.pool.query(
      `UPDATE bot_connections
       SET status = 'disconnected',
           pairing_code = NULL,
           qr_code = NULL,
           last_error = $1,
           updated_at = NOW()
       WHERE session_id = $2`,
      [reason, sessionId]
    );
  }

  async restoreActiveSessions() {
    const res = await this.pool.query<{
      user_id: string;
      session_id: string;
      phone_number: string | null;
      connection_method: 'pairing_code' | 'qr' | null;
    }>(
      `SELECT bc.user_id, bc.session_id, bc.phone_number, bc.connection_method
       FROM bot_connections bc
       INNER JOIN users u ON u.id = bc.user_id
       WHERE u.status = 'active'
         AND bc.encrypted_creds IS NOT NULL
         AND (
           bc.status IN ('connected', 'reconnecting')
           OR (
             bc.status = 'error'
             AND COALESCE(bc.last_error, '') NOT ILIKE '%logged out%'
             AND COALESCE(bc.last_error, '') NOT ILIKE '%invalid%'
             AND COALESCE(bc.last_error, '') NOT ILIKE '%replaced%'
             AND COALESCE(bc.last_error, '') NOT ILIKE '%rejected%'
             AND COALESCE(bc.last_error, '') NOT ILIKE '%suspended%'
           )
         )`
    );

    for (const row of res.rows) {
      try {
        await this.startSession({
          userId: row.user_id,
          sessionId: row.session_id,
          method: row.connection_method === 'qr' ? 'qr' : 'pairing_code',
          phoneNumber: row.phone_number ?? undefined,
          freshAuth: false,
          waitForCodeMs: 0,
        });
      } catch (err) {
        logger.error({ err, sessionId: row.session_id }, 'Failed to restore WhatsApp session on boot');
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  startWatchdog() {
    if (this.watchdogTimer) return;
    this.watchdogTimer = setInterval(() => {
      void this.runWatchdogTick().catch((err) => {
        logger.warn({ err }, 'Watchdog tick warning');
      });
    }, WATCHDOG_INTERVAL_MS);
  }

  stopWatchdog() {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private async runWatchdogTick() {
    const res = await this.pool.query<{
      user_id: string;
      session_id: string;
      phone_number: string | null;
      connection_method: 'pairing_code' | 'qr' | null;
    }>(
      `SELECT bc.user_id, bc.session_id, bc.phone_number, bc.connection_method
       FROM bot_connections bc
       INNER JOIN users u ON u.id = bc.user_id
       WHERE u.status = 'active'
         AND bc.encrypted_creds IS NOT NULL
         AND (
           bc.status IN ('connected', 'reconnecting')
           OR (
             bc.status = 'error'
             AND COALESCE(bc.last_error, '') NOT ILIKE '%logged out%'
             AND COALESCE(bc.last_error, '') NOT ILIKE '%invalid%'
             AND COALESCE(bc.last_error, '') NOT ILIKE '%replaced%'
             AND COALESCE(bc.last_error, '') NOT ILIKE '%rejected%'
             AND COALESCE(bc.last_error, '') NOT ILIKE '%suspended%'
           )
         )`
    );

    const now = Date.now();
    for (const row of res.rows) {
      if (this.manualDisconnects.has(row.session_id)) continue;

      const sock = this.sockets.get(row.session_id);
      if (!sock) {
        if (!this.timers.has(row.session_id) && !this.startingSessions.has(row.session_id)) {
          logger.info({ sessionId: row.session_id }, 'Watchdog restoring missing always-online WhatsApp socket');
          void this.startSession({
            userId: row.user_id,
            sessionId: row.session_id,
            method: row.connection_method === 'qr' ? 'qr' : 'pairing_code',
            phoneNumber: row.phone_number ?? undefined,
            freshAuth: false,
            waitForCodeMs: 0,
          }).catch(() => {});
        }
        continue;
      }

      const startedAt = this.sessionStartedAt.get(row.session_id) ?? now;
      if (!sock.user && now - startedAt > STUCK_HANDSHAKE_MS && !this.startingSessions.has(row.session_id)) {
        logger.warn({ sessionId: row.session_id }, 'Watchdog recycling stuck WhatsApp socket handshake');
        this.stopLocal(row.session_id);
        void this.startSession({
          userId: row.user_id,
          sessionId: row.session_id,
          method: row.connection_method === 'qr' ? 'qr' : 'pairing_code',
          phoneNumber: row.phone_number ?? undefined,
          freshAuth: false,
          waitForCodeMs: 0,
        }).catch(() => {});
        continue;
      }

      if (sock.user) {
        const lastPing = this.lastPresencePing.get(row.session_id) ?? 0;
        if (now - lastPing >= PRESENCE_KEEPALIVE_MS) {
          try {
            await Promise.race([
              sock.sendPresenceUpdate('available'),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('Presence ping timeout')), 8000)
              ),
            ]);
            this.lastPresencePing.set(row.session_id, now);
          } catch (err) {
            logger.warn({ err, sessionId: row.session_id }, 'Watchdog detected zombie socket; reconnecting');
            this.stopLocal(row.session_id);
            void this.startSession({
              userId: row.user_id,
              sessionId: row.session_id,
              method: row.connection_method === 'qr' ? 'qr' : 'pairing_code',
              phoneNumber: row.phone_number ?? undefined,
              freshAuth: false,
              waitForCodeMs: 0,
            }).catch(() => {});
            continue;
          }
        }

        // Retry due failed outbound messages safely while connected (bounded to < 4 attempts)
        const dueRes = await this.pool
          .query<{ id: string; remote_jid: string; content: string; attempts: number }>(
            `SELECT id, remote_jid, content, attempts
             FROM bot_failed_messages
             WHERE session_id = $1 AND status = 'pending_retry' AND attempts < 4 AND next_retry_at <= NOW()
             ORDER BY created_at ASC
             LIMIT 3`,
            [row.session_id]
          )
          .catch(() => ({ rows: [] as Array<{ id: string; remote_jid: string; content: string; attempts: number }> }));

        for (const failed of dueRes.rows) {
          try {
            const sent = await sock.sendMessage(failed.remote_jid, { text: failed.content });
            const outId = sent?.key?.id || `retry_${Date.now()}_${failed.id.slice(0, 6)}`;
            await this.pool.query(
              `UPDATE bot_failed_messages SET status = 'sent' WHERE id = $1`,
              [failed.id]
            );
            await this.pool.query(
              `INSERT INTO bot_messages (user_id, session_id, remote_jid, wa_message_id, direction, content)
               VALUES ($1, $2, $3, $4, 'outbound', $5)
               ON CONFLICT (session_id, wa_message_id, direction) DO NOTHING`,
              [row.user_id, row.session_id, failed.remote_jid, outId, failed.content]
            );
          } catch (retryErr) {
            const nextAttempts = failed.attempts + 1;
            const nextStatus = nextAttempts >= 4 ? 'failed_permanent' : 'pending_retry';
            const backoffSec = 30 * 2 ** nextAttempts;
            await this.pool.query(
              `UPDATE bot_failed_messages
               SET attempts = $1,
                   status = $2,
                   error_message = $3,
                   next_retry_at = NOW() + ($4 || ' seconds')::interval
               WHERE id = $5`,
              [
                nextAttempts,
                nextStatus,
                (retryErr instanceof Error ? retryErr.message : 'Retry failed').slice(0, 500),
                String(backoffSec),
                failed.id,
              ]
            );
          }
        }
      }
    }
  }

  async shutdownAll() {
    this.stopWatchdog();
    for (const sessionId of [...this.sockets.keys()]) {
      this.manualDisconnects.add(sessionId);
      this.stopLocal(sessionId);
    }
  }

  private stopLocal(sessionId: string) {
    const timer = this.timers.get(sessionId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(sessionId);
    }
    const existing = this.sockets.get(sessionId);
    if (existing) {
      this.sockets.delete(sessionId);
      try {
        existing.end(undefined);
      } catch {
        // ignore
      }
    }
  }
}
