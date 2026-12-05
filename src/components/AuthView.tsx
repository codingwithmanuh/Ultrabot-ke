import { useState } from 'react';
import { ArrowLeft, HelpCircle, MessageCircle } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import TextSizeControl from './TextSizeControl';
import bot3dBackdrop from '../assets/images/bot_3d_backdrop_1795944356076.jpg';

export interface SessionUser {
  id: string;
  email: string | null;
  fullName: string;
  phone: string | null;
  role: string;
  status: string;
}

interface AuthViewProps {
  mode: 'login' | 'register';
  onSwitchMode: (mode: 'login' | 'register' | 'landing') => void;
  onSuccess: (user: SessionUser) => void;
}

export default function AuthView({ mode, onSwitchMode, onSuccess }: AuthViewProps) {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const res = await apiFetch<{ token: string; user: SessionUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ phone, password }),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to continue. Check your phone number and password.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col justify-center overflow-x-clip bg-[#000000] px-6 py-12">
      {/* 3D Bot Background Artwork */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <img
          src={bot3dBackdrop}
          alt=""
          className="h-full w-full object-cover object-center opacity-25 mix-blend-screen"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/60 to-black" />
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-44 left-1/2 h-96 w-[620px] -translate-x-1/2 rounded-full bg-[#00FF88]/12 blur-[140px]"
      />

      <div className="relative z-10 mx-auto w-full max-w-md space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onSwitchMode('landing')}
            className="inline-flex min-h-[40px] items-center gap-2 text-sm text-zinc-300 transition-colors hover:text-[#00FF88]"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Ultimate Bot
          </button>
          <TextSizeControl compact />
        </div>

        <div className="neon-glow-card rounded-2xl p-6 sm:p-8">
          <div className="mb-6 flex items-center gap-3.5">
            <img src="/icon.svg" alt="Ultimate Bot" className="h-11 w-11 rounded-xl" />
            <div>
              <h1 className="font-display text-xl font-semibold text-white">
                {mode === 'register' ? 'Create Your Bot Account' : 'Sign In to Ultimate Bot'}
              </h1>
              <p className="text-sm text-zinc-400">
                {mode === 'register'
                  ? 'Free plan included · Phone & password only'
                  : 'Enter your phone number and password'}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-zinc-300">
                Phone Number (with country code)
              </label>
              <input
                type="tel"
                required
                placeholder="e.g. 0712345678 or 254712345678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="glass-input w-full rounded-xl px-4 py-3 font-mono text-base text-white placeholder:text-zinc-600"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-zinc-300">Password</label>
              <input
                type="password"
                required
                minLength={6}
                placeholder="Minimum 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="glass-input w-full rounded-xl px-4 py-3 text-base text-white placeholder:text-zinc-600"
              />
            </div>

            {error && (
              <p className="rounded-xl border border-red-900/60 bg-red-950/35 px-3.5 py-2.5 text-sm text-red-400">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="neon-glow-btn min-h-[48px] w-full rounded-xl bg-[#00FF88] py-3 text-base font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {loading
                ? 'Opening Workspace...'
                : mode === 'register'
                  ? 'Create Free Account'
                  : 'Sign In'}
            </button>
          </form>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4 text-sm text-zinc-400">
            <span>
              {mode === 'register' ? 'Already have an account?' : 'New to Ultimate Bot?'}{' '}
              <button
                type="button"
                onClick={() => onSwitchMode(mode === 'register' ? 'login' : 'register')}
                className="font-semibold text-[#00FF88] hover:underline"
              >
                {mode === 'register' ? 'Sign In' : 'Create Account'}
              </button>
            </span>

            <a
              href="https://wa.me/254746100508?text=Hello%20Ultimate%20Bot%20Support%2C%20I%20need%20help%20signing%20in."
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-zinc-300 transition-colors hover:text-[#00FF88]"
            >
              <MessageCircle className="h-4 w-4" /> Help
            </a>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-4 text-sm text-zinc-300">
          <p className="flex items-center gap-1.5 font-semibold text-white">
            <HelpCircle className="h-4 w-4 text-[#00FF88]" /> Quick Signup Guide
          </p>
          <p className="mt-1.5 leading-relaxed text-zinc-400">
            No email needed. Enter your mobile number (such as <span className="font-mono text-zinc-200">0712345678</span>{' '}
            or <span className="font-mono text-zinc-200">254712345678</span>) and a password. Your Free Plan starts
            immediately, and your WhatsApp bot stays online 24/7 even when your phone or browser goes offline.
          </p>
        </div>
      </div>
    </div>
  );
}
