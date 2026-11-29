import { useEffect, useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { canPromptInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  async function handleClick() {
    if (canPromptInstall) {
      await promptInstall();
      return;
    }
    setShowGuide(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="Install Ultimate Bot App"
        className={`inline-flex shrink-0 touch-manipulation items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#00FF88]/40 bg-[#00FF88]/10 font-semibold text-[#00FF88] transition-colors hover:bg-[#00FF88] hover:text-black ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
        }`}
      >
        <Download className="h-3.5 w-3.5" />
        <span>{compact ? 'App' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install Ultimate Bot Mobile App"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div className="neon-glow-card w-full max-w-sm space-y-4 rounded-2xl p-6 text-xs text-zinc-300">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <img src="/icon.svg" alt="Ultimate Bot" className="h-8 w-8 rounded-lg" />
                <div>
                  <p className="font-display text-sm font-semibold text-white">Install Ultimate Bot</p>
                  <p className="text-[11px] text-[#00FF88]">Full-screen mobile app experience</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-3 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-semibold text-[#00FF88]">01</span>
                  <span>
                    Tap the <Share className="mx-0.5 inline h-3.5 w-3.5 text-[#00A3FF]" />{' '}
                    <strong className="text-white">Share</strong> button at the bottom of Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-semibold text-[#00FF88]">02</span>
                  <span>
                    Scroll down and select <strong className="text-white">Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-semibold text-[#00FF88]">03</span>
                  <span>
                    Tap <strong className="text-white">Add</strong> to launch Ultimate Bot cleanly like a native app.
                  </span>
                </li>
              </ol>
            ) : (
              <div className="space-y-2.5 leading-relaxed">
                <p className="flex items-center gap-2 font-medium text-white">
                  <Smartphone className="h-4 w-4 text-[#00FF88]" /> Quick Browser & Desktop Install
                </p>
                <p>
                  Open your browser menu (<strong className="text-white">⋮</strong> or address bar icon) and tap{' '}
                  <strong className="text-white">Install app</strong> or{' '}
                  <strong className="text-white">Add to Home screen</strong> on Android, Windows, or macOS.
                </p>
                <p className="rounded-xl border border-white/10 bg-black/50 p-2.5 text-[11px] text-zinc-400">
                  Native Android APK (<code className="text-zinc-200">apps/android-webview</code>) and Desktop
                  Electron WebView (<code className="text-zinc-200">apps/desktop-webview</code>) packages are also
                  included in the repository.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="neon-glow-btn w-full rounded-xl bg-[#00FF88] py-2.5 font-semibold text-black"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const [offline, setOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => setOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-500/40 bg-black/90 px-4 py-1.5 text-xs font-medium text-amber-300 shadow-lg backdrop-blur-md"
    >
      <WifiOff className="h-3.5 w-3.5" />
      <span>Offline mode · Reconnecting automatically when online</span>
    </div>
  );
}
