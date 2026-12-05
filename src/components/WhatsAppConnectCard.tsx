import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  HelpCircle,
  Loader2,
  MessageCircle,
  MessageSquare,
  Power,
  QrCode,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

interface WaConnectionState {
  sessionId: string;
  status: string;
  connectionMethod: 'pairing_code' | 'qr' | null;
  phoneNumber: string | null;
  accountName?: string | null;
  accountJid?: string | null;
  pairingCode: string | null;
  pairingCodeExpiresAt: string | null;
  qrDataUrl: string | null;
  qrExpiresAt: string | null;
  qrExpired?: boolean;
  lastError: string | null;
  authAlert?: string | null;
  lastDisconnectCode?: number | null;
  lastConnectedAt: string | null;
  lastActivityAt: string | null;
  workerConfigured: boolean;
  engineMode?: 'built-in' | 'external' | 'worker_queue' | 'worker_required';
}

const WHATSAPP_HELP_URL =
  'https://wa.me/254746100508?text=Hello%20Ultimate%20Bot%20Support%2C%20I%20need%20help%20linking%20my%20WhatsApp.';

function formatStatusLabel(status: string | undefined): { label: string; toneClass: string; spinning?: boolean } {
  switch (status) {
    case 'connected':
      return { label: 'Connected', toneClass: 'text-[#00FF88]' };
    case 'initializing':
    case 'connecting':
      return { label: 'Initializing', toneClass: 'text-[#00A3FF]', spinning: true };
    case 'waiting_qr':
      return { label: 'Waiting for QR scan', toneClass: 'text-[#00A3FF]' };
    case 'waiting_pairing_code':
      return { label: 'Waiting for pairing code', toneClass: 'text-[#00A3FF]' };
    case 'reconnecting':
      return { label: 'Reconnecting', toneClass: 'text-amber-300', spinning: true };
    case 'error':
      return { label: 'Connection failed', toneClass: 'text-red-400' };
    case 'disconnected':
    default:
      return { label: 'Disconnected', toneClass: 'text-zinc-400' };
  }
}

export default function WhatsAppConnectCard({ onConnectedChange }: { onConnectedChange?: () => void }) {
  const [wa, setWa] = useState<WaConnectionState | null>(null);
  const [method, setMethod] = useState<'qr' | 'pairing_code'>('qr');
  const [phoneInput, setPhoneInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [error, setError] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadState = useCallback(async () => {
    try {
      const data = await apiFetch<WaConnectionState>('/api/whatsapp');
      setWa((prev) => {
        if (prev?.status !== 'connected' && data.status === 'connected') {
          onConnectedChange?.();
        }
        return data;
      });
      setPhoneInput((prev) => prev || data.phoneNumber || '');
    } catch {
      // ignore transient poll failures
    }
  }, [onConnectedChange]);

  const isFastPolling =
    wa?.status === 'initializing' ||
    wa?.status === 'connecting' ||
    wa?.status === 'waiting_qr' ||
    wa?.status === 'waiting_pairing_code' ||
    wa?.status === 'reconnecting';

  useEffect(() => {
    void loadState();
    const poll = setInterval(() => void loadState(), isFastPolling ? 1200 : 3500);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [loadState, isFastPolling]);

  async function startConnect(chosenMethod: 'pairing_code' | 'qr') {
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{
        status?: string;
        pairingCode?: string | null;
        qr?: string | null;
        qrDataUrl?: string | null;
      }>('/api/whatsapp/connect', {
        method: 'POST',
        body: JSON.stringify({
          method: chosenMethod,
          phoneNumber: chosenMethod === 'pairing_code' ? phoneInput : undefined,
        }),
      });
      setWa((prev) =>
        prev
          ? {
              ...prev,
              status: res.status || (res.qrDataUrl ? 'waiting_qr' : 'initializing'),
              connectionMethod: chosenMethod,
              pairingCode: res.pairingCode ?? prev.pairingCode,
              qrDataUrl: res.qrDataUrl ?? (chosenMethod === 'qr' ? prev.qrDataUrl : null),
              lastError: null,
            }
          : prev
      );
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start WhatsApp connection');
      await loadState();
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    setBusy(true);
    setError('');
    try {
      await apiFetch('/api/whatsapp/disconnect', { method: 'POST' });
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleReconnect() {
    setBusy(true);
    setError('');
    try {
      await apiFetch('/api/whatsapp/reconnect', { method: 'POST' });
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reconnect failed');
    } finally {
      setBusy(false);
    }
  }

  async function copyPairingCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  const isConnected = wa?.status === 'connected';
  const isPendingHandshake =
    wa?.status === 'initializing' ||
    wa?.status === 'connecting' ||
    wa?.status === 'waiting_qr' ||
    wa?.status === 'waiting_pairing_code' ||
    wa?.status === 'reconnecting';

  const statusMeta = formatStatusLabel(wa?.status);
  const pairingLeftSec = wa?.pairingCodeExpiresAt
    ? Math.max(0, Math.floor((new Date(wa.pairingCodeExpiresAt).getTime() - nowMs) / 1000))
    : 0;
  const qrLeftSec = wa?.qrExpiresAt
    ? Math.max(0, Math.floor((new Date(wa.qrExpiresAt).getTime() - nowMs) / 1000))
    : 0;
  const qrActive = Boolean(wa?.qrDataUrl) && (wa?.qrExpiresAt ? qrLeftSec > 0 : true);

  return (
    <div className="space-y-5">
      <section className="neon-glow-card rounded-2xl p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/50">
              <MessageSquare className={`h-5 w-5 ${isConnected ? 'text-[#00FF88]' : 'text-zinc-400'}`} />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-white">Connect Your WhatsApp Bot</h2>
              <p className="font-mono text-xs sm:text-sm text-zinc-400">
                {wa?.phoneNumber
                  ? `Linked Account: ${wa.accountName ? `${wa.accountName} · ` : ''}+${wa.phoneNumber}`
                  : 'Link once via QR scan or phone number — stays online 24/7'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {wa?.engineMode && (
              <span className="hidden rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-xs text-zinc-300 sm:inline">
                {wa.engineMode === 'external'
                  ? '24/7 Cloud Worker'
                  : wa.engineMode === 'worker_queue'
                    ? '24/7 Worker Synced'
                    : wa.engineMode === 'worker_required'
                      ? 'Worker Standby'
                      : 'Always-Online Worker'}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadState()}
              aria-label="Refresh connection status"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-300 transition-colors hover:border-[#00FF88]/50 hover:text-[#00FF88]"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <div className={`inline-flex items-center gap-1.5 text-sm font-semibold ${statusMeta.toneClass}`}>
              {isConnected ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : statusMeta.spinning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <AlertCircle className="h-4 w-4" />
              )}
              <span>{statusMeta.label}</span>
            </div>
          </div>
        </div>

        {wa && !wa.workerConfigured && !isConnected && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-700/50 bg-amber-950/30 px-4 py-3 text-xs text-amber-200">
            <span>
              {wa.engineMode === 'worker_required'
                ? 'Start the persistent /worker service with your DATABASE_URL so WhatsApp can stay connected 24/7.'
                : 'WhatsApp pairing service is unavailable right now. Tap Refresh in a few seconds or reach support.'}
            </span>
            <a
              href={WHATSAPP_HELP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold text-[#00FF88] hover:underline"
            >
              <MessageCircle className="h-3.5 w-3.5" /> WhatsApp Help
            </a>
          </div>
        )}

        {wa?.authAlert && !isConnected && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-900/60 bg-red-950/35 px-4 py-3 text-xs text-red-200">
            <div>
              <p className="font-semibold text-red-300">
                WhatsApp Session Attention ({wa.authAlert.replace(/_/g, ' ')})
              </p>
              <p className="mt-0.5 text-red-200/85">
                {wa.authAlert === 'logged_out'
                  ? 'This device was logged out from your phone’s Linked Devices list. Generate a fresh QR code or pairing code below.'
                  : wa.authAlert === 'connection_replaced'
                    ? 'Another WhatsApp Web session replaced this link. Reconnect or link again cleanly.'
                    : 'Authentication requires re-linking so auto-replies resume cleanly.'}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void startConnect(method)}
              className="shrink-0 rounded-lg border border-red-400/40 bg-red-500/20 px-3 py-1.5 font-semibold text-white hover:bg-red-500/35 disabled:opacity-50"
            >
              Re-Link Device
            </button>
          </div>
        )}

        {isConnected ? (
          <div className="mt-5 space-y-5">
            <div className="rounded-xl border border-[#00FF88]/30 bg-[#00FF88]/10 px-4 py-3 text-sm text-[#00FF88]">
              Always Online 24/7 — Your WhatsApp bot stays connected and keeps replying automatically even if your
              phone, app, or browser goes offline.
            </div>
            <div className="grid grid-cols-1 gap-4 border-b border-white/10 pb-5 sm:grid-cols-4">
              <div>
                <p className="text-xs text-zinc-400">WhatsApp Account</p>
                <p className="mt-1 text-base font-medium text-white">
                  {wa?.accountName || (wa?.phoneNumber ? `+${wa.phoneNumber}` : 'Linked Device')}
                </p>
                {wa?.phoneNumber && (
                  <p className="font-mono text-xs text-zinc-400">+{wa.phoneNumber}</p>
                )}
              </div>
              <div>
                <p className="text-xs text-zinc-400">Connection Method</p>
                <p className="mt-1 text-base font-medium text-white">
                  {wa?.connectionMethod === 'qr' ? 'QR Code Link' : 'Phone Number Pairing'}
                </p>
              </div>
              <div>
                <p className="text-xs text-zinc-400">Last Connected</p>
                <p className="mt-1 font-mono text-xs sm:text-sm tabular-nums text-zinc-200">
                  {wa?.lastConnectedAt ? new Date(wa.lastConnectedAt).toLocaleString() : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-zinc-400">Last Activity</p>
                <p className="mt-1 font-mono text-xs sm:text-sm tabular-nums text-[#00FF88]">
                  {wa?.lastActivityAt ? new Date(wa.lastActivityAt).toLocaleString() : 'Online and ready 24/7'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleReconnect}
                disabled={busy}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl border border-white/15 bg-black/50 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:border-[#00FF88] disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Reconnect Bot
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={busy}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-2.5 text-xs font-semibold text-red-400 transition-colors hover:bg-red-950/60 disabled:opacity-50"
              >
                <Power className="h-3.5 w-3.5" /> Disconnect WhatsApp
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-black/50 p-1.5">
              <button
                type="button"
                onClick={() => setMethod('qr')}
                className={`flex items-center justify-center gap-2 whitespace-nowrap rounded-lg py-2.5 text-xs font-semibold transition-colors ${
                  method === 'qr' ? 'bg-[#00FF88] text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <QrCode className="h-3.5 w-3.5" /> Scan QR Code
              </button>
              <button
                type="button"
                onClick={() => setMethod('pairing_code')}
                className={`flex items-center justify-center gap-2 whitespace-nowrap rounded-lg py-2.5 text-xs font-semibold transition-colors ${
                  method === 'pairing_code' ? 'bg-[#00FF88] text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" /> Pair With Phone Number
              </button>
            </div>

            {method === 'qr' ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-zinc-400">
                    Open WhatsApp → Linked Devices → Link a Device and scan the live QR below
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {qrActive || wa?.status === 'waiting_qr' || wa?.status === 'initializing' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => startConnect('qr')}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#00FF88]/50 bg-[#00FF88]/10 px-4 py-2 text-xs font-semibold text-[#00FF88] transition-colors hover:bg-[#00FF88] hover:text-black disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                        {busy ? 'Refreshing...' : 'Refresh QR code'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => startConnect('qr')}
                        className="neon-glow-btn inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#00FF88] px-4 py-2 text-xs font-semibold text-black disabled:opacity-50"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        {busy ? 'Connecting...' : 'Connect WhatsApp'}
                      </button>
                    )}

                    {isPendingHandshake && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleDisconnect}
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-red-900/60 bg-red-950/30 px-3.5 py-2 text-xs font-semibold text-red-400 transition-colors hover:bg-red-950/60 disabled:opacity-50"
                      >
                        <Power className="h-3.5 w-3.5" /> Disconnect WhatsApp
                      </button>
                    )}
                  </div>
                </div>

                {(wa?.status === 'initializing' || wa?.status === 'connecting') && !qrActive && (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/10 bg-black/60 p-8 text-xs text-zinc-400">
                    <Loader2 className="h-6 w-6 animate-spin text-[#00FF88]" />
                    <span>Initializing WhatsApp session & requesting live QR code...</span>
                  </div>
                )}

                {wa?.qrDataUrl && (
                  <div className="flex flex-col items-center gap-3 rounded-xl border border-[#00FF88]/30 bg-black/60 p-5">
                    <div className="rounded-xl bg-white p-3 shadow-lg">
                      <img src={wa.qrDataUrl} alt="WhatsApp Link QR Code" className="h-52 w-52" />
                    </div>
                    <p className="font-mono text-xs tabular-nums text-zinc-300">
                      {qrLeftSec > 0
                        ? `Waiting for QR scan · expires in ${qrLeftSec}s`
                        : 'QR expired — click Refresh QR code above'}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row">
                  <input
                    type="tel"
                    placeholder="WhatsApp number with country code (e.g. 254712345678)"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    className="glass-input flex-1 rounded-xl px-4 py-2.5 font-mono text-sm text-white placeholder:text-zinc-600"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => startConnect('pairing_code')}
                    className="neon-glow-btn whitespace-nowrap rounded-xl bg-[#00FF88] px-5 py-2.5 text-xs font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {busy ? 'Requesting...' : wa?.pairingCode ? 'Regenerate Code' : 'Connect WhatsApp'}
                  </button>
                  {isPendingHandshake && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleDisconnect}
                      className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-2.5 text-xs font-semibold text-red-400 transition-colors hover:bg-red-950/60 disabled:opacity-50"
                    >
                      <Power className="h-3.5 w-3.5" /> Disconnect WhatsApp
                    </button>
                  )}
                </div>

                {wa?.pairingCode && (
                  <div className="rounded-xl border border-[#00FF88]/40 bg-black/60 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                      <span className="text-xs font-medium text-zinc-300">Your WhatsApp Pairing Code</span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs tabular-nums text-zinc-400">
                          {pairingLeftSec > 0 ? `Expires in ${pairingLeftSec}s` : 'Expired — tap Regenerate Code'}
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyPairingCode(wa.pairingCode || '')}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-[#00FF88] hover:border-[#00FF88]"
                        >
                          {copiedCode ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedCode ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>
                    <p className="my-4 text-center font-mono text-3xl font-bold tracking-[0.25em] text-[#00FF88]">
                      {wa.pairingCode}
                    </p>
                    <ol className="space-y-1.5 text-xs text-zinc-300">
                      <li>1. Open WhatsApp on your phone → Settings → Linked Devices</li>
                      <li>2. Tap Link a Device → Link with phone number instead</li>
                      <li>3. Enter the code above and wait a few seconds for Connected status</li>
                    </ol>
                  </div>
                )}
              </div>
            )}

            {wa?.status === 'error' && !busy && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleReconnect}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-black/50 px-3.5 py-2 text-xs font-semibold text-white hover:border-[#00FF88]"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Reconnect Session
                </button>
              </div>
            )}

            {(error || wa?.lastError) && (
              <p className="rounded-xl border border-red-900/60 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-400">
                {error || wa?.lastError}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Step-by-step Help Guide */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 text-sm text-zinc-400">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 font-semibold text-white">
            <HelpCircle className="h-4 w-4 text-[#00FF88]" /> Quick Linking Tips
          </p>
          <a
            href={WHATSAPP_HELP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm text-[#00FF88] hover:underline"
          >
            <MessageCircle className="h-4 w-4" /> Need live help? (+254 746 100 508)
          </a>
        </div>
        <ol className="mt-3 grid gap-2.5 text-sm sm:grid-cols-3">
          <li>1. Click Connect WhatsApp to generate a live QR code (or switch to Phone Number pairing).</li>
          <li>2. On your phone open WhatsApp → Settings → Linked Devices → Link a Device.</li>
          <li>3. Scan the QR code. Your Free Plan is active from signup and your bot stays online 24/7 even when your phone goes offline.</li>
        </ol>
      </div>
    </div>
  );
}
