import { useCallback, useEffect, useState } from 'react';
import { apiFetch, setAuthToken } from './lib/api';
import LandingView from './components/LandingView';
import AuthView, { SessionUser } from './components/AuthView';
import CustomerDashboard from './components/CustomerDashboard';
import AdminDashboard from './components/AdminDashboard';
import NeonBootLoader from './components/NeonBootLoader';
import HelperAiWidget from './components/HelperAiWidget';
import { OfflineIndicator } from './components/PWAInstallButton';

type AppView = 'landing' | 'login' | 'register' | 'dashboard' | 'admin';

function initialViewFromPath(): AppView {
  if (typeof window === 'undefined') return 'landing';
  const p = window.location.pathname;
  if (p === '/login') return 'login';
  if (p === '/register') return 'register';
  if (p === '/dashboard') return 'dashboard';
  if (p === '/admin') return 'admin';
  return 'landing';
}

export default function App() {
  const [view, setView] = useState<AppView>(initialViewFromPath);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  const navigate = useCallback((next: AppView) => {
    setView(next);
    const path = next === 'landing' ? '/' : `/${next}`;
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
  }, []);

  useEffect(() => {
    apiFetch<{ user: SessionUser }>('/api/auth/me')
      .then((res) => {
        setUser(res.user);
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => setCheckingSession(false));
  }, []);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    setUser(null);
    navigate('login');
  }

  let content: React.ReactNode;

  if (checkingSession) {
    content = (
      <NeonBootLoader
        label="Booting Ultimate Bot..."
        sublabel="Securing session & loading workspace"
      />
    );
  } else if (view === 'login' || view === 'register') {
    if (user) {
      content =
        user.role === 'admin' ? (
          <AdminDashboard onBackToClient={() => navigate('dashboard')} onLogout={handleLogout} />
        ) : (
          <CustomerDashboard user={user} onLogout={handleLogout} />
        );
    } else {
      content = (
        <AuthView
          mode={view}
          onSwitchMode={(m) => navigate(m)}
          onSuccess={(authed) => {
            setUser(authed);
            navigate(authed.role === 'admin' ? 'admin' : 'dashboard');
          }}
        />
      );
    }
  } else if (view === 'admin') {
    if (!user) {
      content = (
        <AuthView
          mode="login"
          onSwitchMode={(m) => navigate(m)}
          onSuccess={(authed) => {
            setUser(authed);
            navigate(authed.role === 'admin' ? 'admin' : 'dashboard');
          }}
        />
      );
    } else if (user.role === 'admin') {
      content = <AdminDashboard onBackToClient={() => navigate('dashboard')} onLogout={handleLogout} />;
    } else {
      content = <CustomerDashboard user={user} onLogout={handleLogout} />;
    }
  } else if (view === 'dashboard') {
    if (!user) {
      content = (
        <AuthView
          mode="login"
          onSwitchMode={(m) => navigate(m)}
          onSuccess={(authed) => {
            setUser(authed);
            navigate(authed.role === 'admin' ? 'admin' : 'dashboard');
          }}
        />
      );
    } else {
      content = (
        <CustomerDashboard
          user={user}
          onLogout={handleLogout}
          onOpenAdmin={user.role === 'admin' ? () => navigate('admin') : undefined}
        />
      );
    }
  } else {
    content = (
      <LandingView
        isAuthenticated={Boolean(user)}
        isAdmin={user?.role === 'admin'}
        onNavigate={navigate}
      />
    );
  }

  return (
    <>
      <OfflineIndicator />
      {content}
      <HelperAiWidget contextHint={view} />
    </>
  );
}
