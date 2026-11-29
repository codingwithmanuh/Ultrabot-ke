import { signWorkerPayload } from './crypto.js';
import { store } from '../db/store.js';

export type WhatsAppEngineMode = 'built-in' | 'external' | 'worker_required';

function isRunningOnVercel(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL === 'true';
}

export async function isWorkerConfigured(): Promise<boolean> {
  const remoteUrl = await store.getWorkerUrl();
  if (remoteUrl) return true;
  return !isRunningOnVercel();
}

export async function getWhatsAppEngineMode(): Promise<{
  ready: boolean;
  mode: WhatsAppEngineMode;
  remoteUrl: string;
  activeSockets: number;
}> {
  const remoteUrl = await store.getWorkerUrl();
  if (remoteUrl) {
    let activeSockets = 0;
    try {
      const health = await fetch(`${remoteUrl.replace(/\/$/, '')}/health`, {
        signal: AbortSignal.timeout(3500),
      });
      if (health.ok) {
        const json = (await health.json().catch(() => ({}))) as { activeSessions?: number };
        if (typeof json.activeSessions === 'number') {
          activeSockets = json.activeSessions;
        }
      }
    } catch {
      // remote worker might be unreachable; leave activeSockets = 0
    }
    return { ready: true, mode: 'external', remoteUrl, activeSockets };
  }

  if (isRunningOnVercel()) {
    return {
      ready: false,
      mode: 'worker_required',
      remoteUrl: '',
      activeSockets: 0,
    };
  }

  const { embeddedWhatsAppEngine } = await import('./whatsappEngine.js');
  return {
    ready: true,
    mode: 'built-in',
    remoteUrl: '',
    activeSockets: embeddedWhatsAppEngine.activeSocketCount(),
  };
}

export async function callWorker<T = Record<string, unknown>>(
  path: string,
  payload: Record<string, unknown>
): Promise<T> {
  const baseUrl = await store.getWorkerUrl();

  if (!baseUrl) {
    if (isRunningOnVercel()) {
      throw new Error(
        'A persistent WhatsApp worker URL (WHATSAPP_WORKER_URL) is required in Vercel production because serverless functions cannot maintain permanent WhatsApp sockets.'
      );
    }

    const { embeddedWhatsAppEngine } = await import('./whatsappEngine.js');
    if (path === '/internal/whatsapp/connect' || path === '/internal/whatsapp/reconnect') {
      const codeResult = await embeddedWhatsAppEngine.startSession({
        userId: String(payload.userId),
        sessionId: String(payload.sessionId),
        method: payload.method === 'qr' ? 'qr' : 'pairing_code',
        phoneNumber: payload.phoneNumber ? String(payload.phoneNumber) : undefined,
        freshAuth: Boolean(payload.freshAuth),
        waitForCodeMs: 8_000,
      });
      return { ok: true, ...codeResult } as T;
    }
    if (path === '/internal/whatsapp/disconnect') {
      await embeddedWhatsAppEngine.disconnectSession(String(payload.sessionId), {
        userId: payload.userId ? String(payload.userId) : undefined,
      });
      return { ok: true } as T;
    }
    throw new Error('Unknown WhatsApp operation');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw new Error('Configured WhatsApp worker URL is invalid');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('WhatsApp worker URL must use http:// or https://');
  }
  if (
    isRunningOnVercel() &&
    (parsedUrl.hostname === 'localhost' || parsedUrl.hostname === '127.0.0.1' || parsedUrl.hostname === '0.0.0.0')
  ) {
    throw new Error('WHATSAPP_WORKER_URL cannot point to localhost in production.');
  }

  const rawBody = JSON.stringify(payload);
  const { timestamp, signature } = signWorkerPayload(rawBody);

  const res = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-worker-timestamp': timestamp,
      'x-worker-signature': signature,
    },
    body: rawBody,
    signal: AbortSignal.timeout(20_000),
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `WhatsApp worker returned HTTP ${res.status}`);
  }
  return data;
}
