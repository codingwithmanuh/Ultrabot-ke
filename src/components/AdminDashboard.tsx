import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Check,
  CheckCircle2,
  Cloud,
  Cpu,
  CreditCard,
  DownloadCloud,
  Edit3,
  LayoutDashboard,
  LogOut,
  Music,
  Plus,
  RefreshCw,
  Search,
  Send,
  Server,
  Sparkles,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { readLocalDraft, writeLocalDraft } from '../lib/draftStorage';
import MobileBottomNav from './MobileBottomNav';
import NeonBootLoader from './NeonBootLoader';
import { PWAInstallButton } from './PWAInstallButton';
import TextSizeControl from './TextSizeControl';
import bot3dBackdrop from '../assets/images/bot_3d_backdrop_1795944356076.jpg';

interface ProviderPreset {
  label: string;
  baseUrl: string;
  defaultModel: string;
}

interface PlanRow {
  id: string;
  name: string;
  description: string;
  priceKes: number;
  durationDays: number;
  monthlyMessageLimit: number;
  active: boolean;
}

interface AdminOverviewData {
  customers: Array<{
    id: string;
    phone: string | null;
    email: string | null;
    fullName: string;
    role: string;
    status: string;
    botStatus: string | null;
    botPhone: string | null;
    subStatus: string | null;
    subPlanId: string | null;
    trialEndsAt: string | null;
    currentPeriodEnd: string | null;
  }>;
  providers: Array<{
    id: string;
    name: string;
    providerType: string;
    baseUrl: string;
    defaultModel: string;
    priority: number;
    enabled: boolean;
  }>;
  models: Array<{
    id: string;
    name: string;
    contextLength: number;
    enabled: boolean;
    isDefault: boolean;
  }>;
  plans: PlanRow[];
  recentPayments: Array<{
    id: string;
    phone: string;
    amountKes: number;
    receiptNumber: string | null;
    status: string;
    createdAt: string;
  }>;
  logs: Array<{
    id: string;
    action: string;
    targetType: string;
    targetId: string | null;
    createdAt: string;
  }>;
  lipwa: {
    configured: boolean;
    email: string;
    channelId: string;
  };
  workerUrl: string;
  engineStatus?: {
    mode: 'built-in' | 'external' | 'worker_queue' | 'serverless';
    ready: boolean;
    remoteUrl?: string;
    activeSockets?: number;
    lastHeartbeatAt?: string | null;
  };
  workerHeartbeat?: {
    alive: boolean;
    activeSessions: number;
    lastSeenAt: string | null;
  };
  recentMessages?: Array<{
    id: string;
    userId: string;
    remoteJid: string;
    direction: string;
    content: string;
    ownerLabel: string;
    createdAt: string;
  }>;
  geminiConfigured?: boolean;
  aiUsageSummary?: {
    totalTokens: number;
    totalRequests: number;
    totalMessages: number;
  };
  openRouterRecommendedModels?: string[];
  providerPresets: Record<string, ProviderPreset>;
  adminBotPersonality?: {
    botName: string;
    personaPreset: string;
    tone: string;
    systemPrompt: string;
  };
  adminSignaturePresets?: Array<{
    id: string;
    name: string;
    tagline: string;
    tone: string;
    systemPrompt: string;
  }>;
}

const ADMIN_MUSIC_SOUNDS = [
  'Juice WRLD (999)',
  'XXXTentacion',
  'Playboi Carti (Vamp)',
  'Lil Uzi Vert',
  'Kraff Street',
  'Afrobeats & Amapiano',
  'Gengetone & Sheng',
];

type AdminTab = 'overview' | 'ai' | 'users' | 'billing' | 'engine';

const ADMIN_TAB_KEY = 'ub_admin_tab';
const ADMIN_DRAFT_KEY = 'ub_admin_drafts';
const ADMIN_CACHE_KEY = 'ub_admin_overview_cache';
const ADMIN_QUEUE_KEY = 'ub_admin_offline_queue';

interface AdminDraftState {
  providerType: string;
  providerName: string;
  baseUrl: string;
  defaultModel: string;
  priority: number;
  customModelSlug: string;
  userSearch: string;
  modelSearch: string;
  logSearch: string;
  paymentStatusFilter: string;
  lipwaEmail: string;
  lipwaChannel: string;
  testStkPhone: string;
  testStkAmount: number;
  planName: string;
  planDesc: string;
  planPrice: number;
  planDays: number;
  planLimit: number;
  editingPlanId: string | null;
  editPlanDraft: Partial<PlanRow>;
  workerUrlInput: string;
}

interface QueuedAdminOp {
  url: string;
  method: string;
  body: string;
  label: string;
}

export default function AdminDashboard({
  onBackToClient,
  onLogout,
}: {
  onBackToClient: () => void;
  onLogout: () => void;
}) {
  const initialDraft = useMemo(() => readLocalDraft<AdminDraftState>(ADMIN_DRAFT_KEY)?.data, []);

  const [tab, setTab] = useState<AdminTab>(() => {
    const saved = readLocalDraft<AdminTab>(ADMIN_TAB_KEY)?.data;
    return saved && ['overview', 'ai', 'users', 'billing', 'engine'].includes(saved) ? saved : 'overview';
  });
  const [data, setData] = useState<AdminOverviewData | null>(
    () => readLocalDraft<AdminOverviewData>(ADMIN_CACHE_KEY)?.data ?? null
  );
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [draftState, setDraftState] = useState<'saved' | 'saving' | 'offline'>('saved');

  // Add AI Provider form (non-secret fields restored across reloads)
  const [providerType, setProviderType] = useState(initialDraft?.providerType ?? 'openrouter');
  const [providerName, setProviderName] = useState(initialDraft?.providerName ?? 'OpenRouter Pool');
  const [baseUrl, setBaseUrl] = useState(initialDraft?.baseUrl ?? 'https://openrouter.ai/api/v1');
  const [apiKey, setApiKey] = useState('');
  const [defaultModel, setDefaultModel] = useState(initialDraft?.defaultModel ?? 'openai/gpt-4o-mini');
  const [priority, setPriority] = useState(initialDraft?.priority ?? 1);
  const [addingProvider, setAddingProvider] = useState(false);
  const [importingEnv, setImportingEnv] = useState(false);
  const [modelSearch, setModelSearch] = useState(initialDraft?.modelSearch ?? '');
  const [customModelSlug, setCustomModelSlug] = useState(initialDraft?.customModelSlug ?? '');
  const [addingModel, setAddingModel] = useState(false);
  const [confirmDeleteProvider, setConfirmDeleteProvider] = useState<string | null>(null);

  // User filter + assign plan
  const [userSearch, setUserSearch] = useState(initialDraft?.userSearch ?? '');
  const [userPlanDraft, setUserPlanDraft] = useState<Record<string, string>>({});
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<string | null>(null);

  // Lipwa M-Pesa config + Test STK
  const [lipwaEmail, setLipwaEmail] = useState(initialDraft?.lipwaEmail ?? '');
  const [lipwaPassword, setLipwaPassword] = useState('');
  const [lipwaChannel, setLipwaChannel] = useState(initialDraft?.lipwaChannel ?? '');
  const [savingLipwa, setSavingLipwa] = useState(false);
  const [testStkPhone, setTestStkPhone] = useState(initialDraft?.testStkPhone ?? '');
  const [testStkAmount, setTestStkAmount] = useState(initialDraft?.testStkAmount ?? 1);
  const [sendingTestStk, setSendingTestStk] = useState(false);

  // Payment manual confirmation
  const [paymentStatusFilter, setPaymentStatusFilter] = useState(initialDraft?.paymentStatusFilter ?? 'all');
  const [receiptInputs, setReceiptInputs] = useState<Record<string, string>>({});

  // Subscription plans create / edit / delete
  const [planName, setPlanName] = useState(initialDraft?.planName ?? '');
  const [planDesc, setPlanDesc] = useState(initialDraft?.planDesc ?? '');
  const [planPrice, setPlanPrice] = useState(initialDraft?.planPrice ?? 1500);
  const [planDays, setPlanDays] = useState(initialDraft?.planDays ?? 30);
  const [planLimit, setPlanLimit] = useState(initialDraft?.planLimit ?? 5000);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(initialDraft?.editingPlanId ?? null);
  const [editPlanDraft, setEditPlanDraft] = useState<Partial<PlanRow>>(initialDraft?.editPlanDraft ?? {});
  const [confirmDeletePlan, setConfirmDeletePlan] = useState<string | null>(null);

  // WhatsApp Engine URL
  const [workerUrlInput, setWorkerUrlInput] = useState(initialDraft?.workerUrlInput ?? '');
  const [savingWorker, setSavingWorker] = useState(false);
  const [logSearch, setLogSearch] = useState(initialDraft?.logSearch ?? '');

  // Admin-only 999 WRLD × Kraff Sound & Persona Studio
  const [adminMusicPicks, setAdminMusicPicks] = useState<string[]>([
    'Juice WRLD (999)',
    'XXXTentacion',
    'Playboi Carti (Vamp)',
    'Lil Uzi Vert',
    'Kraff Street',
  ]);
  const [adminVibeBusy, setAdminVibeBusy] = useState(false);
  const [adminTestMsg, setAdminTestMsg] = useState('');
  const [adminTestReply, setAdminTestReply] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<AdminOverviewData>('/api/admin/overview');
      setData(res);
      writeLocalDraft(ADMIN_CACHE_KEY, res, false);
      setLipwaEmail((prev) => prev || res.lipwa.email || '');
      setLipwaChannel((prev) => prev || res.lipwa.channelId || '');
      setWorkerUrlInput((prev) => (prev === '' && res.workerUrl ? res.workerUrl : prev));
      setError('');
      setDraftState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'saved');
    } catch (err) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setDraftState('offline');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load admin console');
      }
    }
  }, []);

  const flushOfflineQueue = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const queued = readLocalDraft<QueuedAdminOp[]>(ADMIN_QUEUE_KEY)?.data;
    if (!queued || queued.length === 0) return;
    const remaining: QueuedAdminOp[] = [];
    for (const op of queued) {
      try {
        await apiFetch(op.url, { method: op.method, body: op.body });
      } catch {
        remaining.push(op);
      }
    }
    writeLocalDraft(ADMIN_QUEUE_KEY, remaining, remaining.length > 0);
    if (remaining.length < queued.length) {
      setNotice('Synced offline admin changes back to server.');
      void load();
    }
  }, [load]);

  useEffect(() => {
    void load();
    void flushOfflineQueue();
    const onOnline = () => {
      setDraftState('saved');
      void flushOfflineQueue();
    };
    const onOffline = () => setDraftState('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [load, flushOfflineQueue]);

  // Persist active admin tab immediately
  useEffect(() => {
    writeLocalDraft(ADMIN_TAB_KEY, tab, false);
  }, [tab]);

  // 2-Second Autosave of all non-secret Admin drafts offline so accidental reloads never lose progress
  useEffect(() => {
    setDraftState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'saving');
    const snapshot: AdminDraftState = {
      providerType,
      providerName,
      baseUrl,
      defaultModel,
      priority,
      customModelSlug,
      userSearch,
      modelSearch,
      logSearch,
      paymentStatusFilter,
      lipwaEmail,
      lipwaChannel,
      testStkPhone,
      testStkAmount,
      planName,
      planDesc,
      planPrice,
      planDays,
      planLimit,
      editingPlanId,
      editPlanDraft,
      workerUrlInput,
    };
    const timer = setTimeout(() => {
      writeLocalDraft(ADMIN_DRAFT_KEY, snapshot, false);
      setDraftState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'saved');
    }, 2000);
    return () => clearTimeout(timer);
  }, [
    providerType,
    providerName,
    baseUrl,
    defaultModel,
    priority,
    customModelSlug,
    userSearch,
    modelSearch,
    logSearch,
    paymentStatusFilter,
    lipwaEmail,
    lipwaChannel,
    testStkPhone,
    testStkAmount,
    planName,
    planDesc,
    planPrice,
    planDays,
    planLimit,
    editingPlanId,
    editPlanDraft,
    workerUrlInput,
  ]);

  function queueOfflineOp(op: QueuedAdminOp) {
    const existing = readLocalDraft<QueuedAdminOp[]>(ADMIN_QUEUE_KEY)?.data ?? [];
    writeLocalDraft(ADMIN_QUEUE_KEY, [...existing, op], true);
    setDraftState('offline');
    setNotice(`${op.label} saved offline — will auto-sync when connected.`);
  }

  function onPresetChange(nextType: string) {
    setProviderType(nextType);
    const preset = data?.providerPresets?.[nextType];
    if (preset) {
      setProviderName(preset.label);
      setBaseUrl(preset.baseUrl);
      setDefaultModel(preset.defaultModel);
    }
  }

  async function addProvider(e: React.FormEvent) {
    e.preventDefault();
    setAddingProvider(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ modelsSynced: number }>('/api/admin/ai-providers', {
        method: 'POST',
        body: JSON.stringify({
          name: providerName,
          providerType,
          baseUrl,
          apiKey,
          defaultModel,
          priority: Number(priority),
        }),
      });
      setApiKey('');
      setNotice(`Added "${providerName}" (${res.modelsSynced} models synced) to the multi-AI pool.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add AI provider');
    } finally {
      setAddingProvider(false);
    }
  }

  async function testProvider(id: string, name: string) {
    setError('');
    setNotice(`Testing "${name}"...`);
    try {
      const res = await apiFetch<{ latencyMs: number; model: string; reply: string }>(
        `/api/admin/ai-providers/${id}/test`,
        { method: 'POST' }
      );
      setNotice(`"${name}" verified in ${res.latencyMs}ms using ${res.model}: ${res.reply}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Test failed for "${name}"`);
    }
  }

  async function syncProvider(id: string, name: string) {
    setError('');
    try {
      const res = await apiFetch<{ discovered: number }>(`/api/admin/ai-providers/${id}/sync`, {
        method: 'POST',
      });
      setNotice(`Synced ${res.discovered} model(s) from "${name}".`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Model sync failed');
    }
  }

  async function toggleProvider(id: string, enabled: boolean) {
    await apiFetch(`/api/admin/ai-providers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
    await load();
  }

  async function deleteProvider(id: string) {
    await apiFetch(`/api/admin/ai-providers/${id}`, { method: 'DELETE' });
    setConfirmDeleteProvider(null);
    setNotice('AI provider removed.');
    await load();
  }

  async function importEnvProviders() {
    setImportingEnv(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ importedCount: number }>('/api/admin/ai-providers/import-env', {
        method: 'POST',
      });
      setNotice(
        res.importedCount > 0
          ? `Imported/synced ${res.importedCount} AI key(s) from .env variables successfully.`
          : 'No OPENROUTER_API_KEY, OPENAI_API_KEY, GROQ_API_KEY, or DEEPSEEK_API_KEY found in environment.'
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import .env AI keys');
    } finally {
      setImportingEnv(false);
    }
  }

  async function addCustomModel(e: React.FormEvent) {
    e.preventDefault();
    if (!customModelSlug.trim()) return;
    setAddingModel(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ modelId: string }>('/api/admin/models', {
        method: 'POST',
        body: JSON.stringify({ modelId: customModelSlug.trim() }),
      });
      setCustomModelSlug('');
      setNotice(`Added "${res.modelId}" to available AI models.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add model slug');
    } finally {
      setAddingModel(false);
    }
  }

  async function saveLipwa(e: React.FormEvent) {
    e.preventDefault();
    setSavingLipwa(true);
    setError('');
    setNotice('');
    try {
      await apiFetch('/api/admin/lipwa', {
        method: 'POST',
        body: JSON.stringify({ email: lipwaEmail, password: lipwaPassword, channelId: lipwaChannel }),
      });
      setLipwaPassword('');
      setNotice('Lipwa M-Pesa credentials verified and saved securely.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lipwa verification failed');
    } finally {
      setSavingLipwa(false);
    }
  }

  async function sendTestStk(e: React.FormEvent) {
    e.preventDefault();
    setSendingTestStk(true);
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ pushId: string }>('/api/admin/lipwa/test-stk', {
        method: 'POST',
        body: JSON.stringify({ phone: testStkPhone, amountKes: Number(testStkAmount) }),
      });
      setNotice(`M-Pesa checkout prompt sent! Reference ID: ${res.pushId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test M-Pesa prompt failed');
    } finally {
      setSendingTestStk(false);
    }
  }

  async function confirmPayment(paymentId: string) {
    const receipt = (receiptInputs[paymentId] || '').trim();
    if (receipt.length < 4) {
      setError('Enter the M-Pesa receipt code before confirming.');
      return;
    }
    setError('');
    try {
      await apiFetch(`/api/admin/payments/${paymentId}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ receiptNumber: receipt }),
      });
      setNotice(`Payment confirmed (${receipt.toUpperCase()}) and user subscription activated.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment confirmation failed');
    }
  }

  async function createPlan(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/admin/plans', {
        method: 'POST',
        body: JSON.stringify({
          name: planName,
          description: planDesc,
          priceKes: Number(planPrice),
          durationDays: Number(planDays),
          monthlyMessageLimit: Number(planLimit),
        }),
      });
      setPlanName('');
      setPlanDesc('');
      setNotice('New subscription plan created.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create plan');
    }
  }

  async function saveEditedPlan(planId: string) {
    setError('');
    const body = JSON.stringify({
      name: editPlanDraft.name,
      description: editPlanDraft.description,
      priceKes: Number(editPlanDraft.priceKes),
      durationDays: Number(editPlanDraft.durationDays),
      monthlyMessageLimit: Number(editPlanDraft.monthlyMessageLimit),
    });
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      queueOfflineOp({ url: `/api/admin/plans/${planId}`, method: 'PATCH', body, label: 'Plan edit' });
      setEditingPlanId(null);
      return;
    }
    try {
      await apiFetch(`/api/admin/plans/${planId}`, {
        method: 'PATCH',
        body,
      });
      setEditingPlanId(null);
      setNotice('Subscription plan updated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update plan');
    }
  }

  async function deletePlan(planId: string) {
    setError('');
    try {
      await apiFetch(`/api/admin/plans/${planId}`, { method: 'DELETE' });
      setConfirmDeletePlan(null);
      setNotice('Subscription plan deleted.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot delete active plan; pause it instead.');
    }
  }

  async function saveWorkerConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingWorker(true);
    setError('');
    const body = JSON.stringify({ url: workerUrlInput.trim() });
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      queueOfflineOp({ url: '/api/admin/worker', method: 'POST', body, label: 'Engine setting' });
      setSavingWorker(false);
      return;
    }
    try {
      await apiFetch('/api/admin/worker', {
        method: 'POST',
        body,
      });
      setNotice(
        workerUrlInput.trim()
          ? 'External WhatsApp worker URL saved.'
          : 'Switched back to built-in WhatsApp engine.'
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update WhatsApp engine URL');
    } finally {
      setSavingWorker(false);
    }
  }

  async function checkEngineStatus() {
    setError('');
    try {
      const res = await apiFetch<{
        engine: { mode: string; ready: boolean; remoteUrl?: string };
        remoteHealthy: boolean;
      }>('/api/admin/worker/status');
      setNotice(
        `Engine mode: ${res.engine.mode.toUpperCase()} · Ready: ${res.engine.ready ? 'YES' : 'NO'}${
          res.engine.mode === 'external' ? ` · Remote health: ${res.remoteHealthy ? 'OK' : 'Unreachable'}` : ''
        }`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Engine status check failed');
    }
  }

  async function runAction(payload: Record<string, unknown>, successText?: string) {
    setError('');
    const body = JSON.stringify(payload);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      queueOfflineOp({ url: '/api/admin/actions', method: 'POST', body, label: successText || 'Admin update' });
      return;
    }
    try {
      await apiFetch('/api/admin/actions', {
        method: 'POST',
        body,
      });
      setConfirmDeleteUser(null);
      if (successText) setNotice(successText);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  }

  async function applyAdminSignaturePreset(preset: {
    id: string;
    name: string;
    tone: string;
    systemPrompt: string;
  }) {
    setAdminVibeBusy(true);
    setError('');
    try {
      await apiFetch('/api/bot/config', {
        method: 'PATCH',
        body: JSON.stringify({
          personaPreset: preset.id,
          tone: preset.tone,
          systemPrompt: preset.systemPrompt,
        }),
      });
      setNotice(`Admin bot switched to "${preset.name}".`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch Admin persona');
    } finally {
      setAdminVibeBusy(false);
    }
  }

  async function calibrateAdminSoundPersona() {
    setAdminVibeBusy(true);
    setError('');
    try {
      await apiFetch('/api/bot/survey-train', {
        method: 'POST',
        body: JSON.stringify({
          interests: ['Music & Culture', 'Kenya E-Commerce & M-Pesa', 'Streetwear & Fashion'],
          goals: ['Close Sales & M-Pesa Orders', 'Engage Followers & Fans'],
          musicPreferences: adminMusicPicks,
          favoriteArtists: adminMusicPicks.join(', '),
          preferredVibe: 'auto',
          slangLevel: 85,
          humorLevel: 75,
          depthLevel: 65,
          applyToPersonality: true,
        }),
      });
      setNotice('Admin bot calibrated from your selected artists & sound.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to calibrate Admin sound persona');
    } finally {
      setAdminVibeBusy(false);
    }
  }

  async function testAdminVibeReply(e: React.FormEvent) {
    e.preventDefault();
    if (!adminTestMsg.trim()) return;
    setAdminVibeBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ reply: string }>('/api/bot/test', {
        method: 'POST',
        body: JSON.stringify({ message: adminTestMsg.trim() }),
      });
      setAdminTestReply(res.reply);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview reply failed');
    } finally {
      setAdminVibeBusy(false);
    }
  }

  if (!data) {
    return (
      <NeonBootLoader
        label="Loading Admin Command Center..."
        sublabel="Fetching users, AI pool, Lipwa M-Pesa & audit trail"
      />
    );
  }

  const tabs: Array<{ key: AdminTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
    { key: 'overview', label: 'Overview', shortLabel: 'Overview', icon: <LayoutDashboard className="h-3.5 w-3.5" /> },
    { key: 'ai', label: 'AI Integrations', shortLabel: 'AI Pool', icon: <Cpu className="h-3.5 w-3.5" /> },
    { key: 'users', label: 'Users & Bots', shortLabel: 'Users', icon: <Users className="h-3.5 w-3.5" /> },
    { key: 'billing', label: 'Lipwa & Plans', shortLabel: 'Lipwa', icon: <CreditCard className="h-3.5 w-3.5" /> },
    { key: 'engine', label: 'Engine & Logs', shortLabel: 'Engine', icon: <Server className="h-3.5 w-3.5" /> },
  ];

  const filteredCustomers = data.customers.filter((c) => {
    if (!userSearch.trim()) return true;
    const q = userSearch.toLowerCase();
    return (
      (c.phone || '').toLowerCase().includes(q) ||
      (c.fullName || '').toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q) ||
      (c.subStatus || '').toLowerCase().includes(q)
    );
  });

  const filteredModels = data.models.filter((m) =>
    modelSearch.trim() ? m.id.toLowerCase().includes(modelSearch.toLowerCase()) : true
  );

  const filteredPayments = data.recentPayments.filter((p) =>
    paymentStatusFilter === 'all' ? true : p.status === paymentStatusFilter
  );

  const filteredLogs = data.logs.filter((l) =>
    logSearch.trim()
      ? l.action.toLowerCase().includes(logSearch.toLowerCase()) ||
        l.targetType.toLowerCase().includes(logSearch.toLowerCase())
      : true
  );

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#000000] pb-28 text-zinc-100 lg:pb-16">
      {/* Subtle 3D Ultimate Bot Logo Ambient Backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <img
          src={bot3dBackdrop}
          alt=""
          className="h-full w-full object-cover object-center opacity-[0.08] mix-blend-screen"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/80 to-black" />
      </div>

      {/* Frosted Top Header */}
      <header className="glass-panel pt-safe sticky top-0 z-30 border-x-0 border-t-0">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
          <div className="flex items-center gap-3">
            <img
              src="/icon.svg"
              alt="Ultimate Bot"
              className="h-9 w-9 rounded-xl shadow-[0_0_20px_rgba(0,255,136,0.28)]"
            />
            <div>
              <span className="block font-display text-base sm:text-lg font-semibold text-white">
                Ultimate Bot Admin
              </span>
              <span className="text-xs text-[#00FF88]">Platform Command Center</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="sm:hidden">
              <TextSizeControl compact />
            </div>
            <div className="hidden sm:block">
              <TextSizeControl />
            </div>
            <span
              className={`hidden items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-xs md:inline-flex ${
                draftState === 'offline'
                  ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
                  : draftState === 'saving'
                    ? 'border-[#00A3FF]/40 bg-[#00A3FF]/10 text-[#00A3FF]'
                    : 'border-[#00FF88]/30 bg-[#00FF88]/10 text-[#00FF88]'
              }`}
              title="All admin drafts & offline changes autosave every 2 seconds"
            >
              {draftState === 'offline' ? (
                <Cloud className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span>
                {draftState === 'offline'
                  ? 'Saved Offline'
                  : draftState === 'saving'
                    ? 'Autosaving...'
                    : '2s Autosave On'}
              </span>
            </span>
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => void load()}
              aria-label="Refresh admin data"
              className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-zinc-300 hover:border-[#00FF88] hover:text-[#00FF88]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onBackToClient}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs text-zinc-200 hover:border-[#00FF88]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> <span className="hidden sm:inline">My Bot View</span>
              <span className="sm:hidden">Bot</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/15 px-3 py-2 text-xs text-zinc-400 hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Desktop Navigation Tabs (Mobile uses Telegram Bottom Nav) */}
        <div className="mx-auto hidden max-w-7xl gap-1.5 overflow-x-auto border-t border-white/5 px-6 py-2.5 lg:flex">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${
                tab === t.key
                  ? 'neon-glow-card text-[#00FF88]'
                  : 'text-zinc-400 hover:bg-white/[0.04] hover:text-white'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
        {error && (
          <p className="rounded-xl border border-red-900/60 bg-red-950/35 px-4 py-3 text-xs text-red-400">
            {error}
          </p>
        )}
        {notice && (
          <p className="rounded-xl border border-[#00FF88]/40 bg-[#00FF88]/10 px-4 py-3 text-xs text-[#00FF88]">
            {notice}
          </p>
        )}

        {/* TAB 1: OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="glass-card rounded-2xl p-5">
                <p className="text-xs text-zinc-400">Total Users</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-white">
                  {data.customers.length}
                </p>
              </div>
              <div className="neon-glow-card rounded-2xl p-5">
                <p className="text-xs text-zinc-400">Connected Bots</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#00FF88]">
                  {data.customers.filter((c) => c.botStatus === 'connected').length}
                </p>
              </div>
              <div className="glass-card rounded-2xl p-5">
                <p className="text-xs text-zinc-400">Active AI Providers</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#00FF88]">
                  {data.providers.filter((p) => p.enabled).length}
                </p>
              </div>
              <div className="glass-card rounded-2xl p-5">
                <p className="text-xs text-zinc-400">Confirmed Payments</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-white">
                  {data.recentPayments.filter((p) => p.status === 'CONFIRMED').length}
                </p>
              </div>
            </section>

            <section className="grid gap-4 md:grid-cols-3">
              <div className="glass-card rounded-2xl p-5">
                <p className="text-xs font-semibold text-white">AI Usage &amp; Volume</p>
                <div className="mt-3 space-y-2 text-xs text-zinc-400">
                  <div className="flex justify-between">
                    <span>AI Requests Logged</span>
                    <span className="font-mono text-white">
                      {(data.aiUsageSummary?.totalRequests ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Total Tokens Processed</span>
                    <span className="font-mono text-[#00FF88]">
                      {(data.aiUsageSummary?.totalTokens ?? 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>WhatsApp Messages</span>
                    <span className="font-mono text-white">
                      {(data.aiUsageSummary?.totalMessages ?? 0).toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              <div className="glass-card rounded-2xl p-5">
                <p className="text-xs font-semibold text-white">Platform Integrations</p>
                <div className="mt-3 space-y-2 text-xs text-zinc-400">
                  <div className="flex justify-between">
                    <span>WhatsApp Engine</span>
                    <span className="font-mono text-[#00FF88]">
                      {(data.engineStatus?.mode || 'built-in').replace('_', ' ').toUpperCase()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Worker Heartbeat</span>
                    <span
                      className={`font-mono ${data.workerHeartbeat?.alive ? 'text-[#00FF88]' : 'text-zinc-400'}`}
                    >
                      {data.workerHeartbeat?.alive
                        ? `ALIVE (${data.workerHeartbeat.activeSessions} active)`
                        : 'STANDBY'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Lipwa M-Pesa</span>
                    <span className={`font-mono ${data.lipwa.configured ? 'text-[#00FF88]' : 'text-amber-300'}`}>
                      {data.lipwa.configured ? 'ACTIVE' : 'NEEDS SETUP'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Built-in Gemini Helper</span>
                    <span className={`font-mono ${data.geminiConfigured ? 'text-[#00FF88]' : 'text-zinc-500'}`}>
                      {data.geminiConfigured ? 'READY' : 'POOL FALLBACK'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="glass-card rounded-2xl p-5">
                <p className="text-xs font-semibold text-white">Quick Jump</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('ai')}
                    className="rounded-xl border border-white/10 bg-black/50 py-2 text-xs text-zinc-200 hover:border-[#00FF88]"
                  >
                    + Add AI Key
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('billing')}
                    className="rounded-xl border border-white/10 bg-black/50 py-2 text-xs text-zinc-200 hover:border-[#00FF88]"
                  >
                    Lipwa &amp; Plans
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('users')}
                    className="rounded-xl border border-white/10 bg-black/50 py-2 text-xs text-zinc-200 hover:border-[#00FF88]"
                  >
                    Manage Users
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('engine')}
                    className="rounded-xl border border-white/10 bg-black/50 py-2 text-xs text-zinc-200 hover:border-[#00FF88]"
                  >
                    Engine Status
                  </button>
                </div>
              </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
              <section className="glass-card rounded-2xl p-6">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-white">
                    <Activity className="h-4 w-4 text-[#00FF88]" /> Recent Platform Activity
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('engine')}
                    className="text-xs text-[#00FF88] hover:underline"
                  >
                    View all logs
                  </button>
                </div>
                <div className="mt-3 space-y-2 text-xs">
                  {data.logs.slice(0, 8).map((l) => (
                    <div
                      key={l.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-black/40 px-3 py-2"
                    >
                      <span className="font-mono text-zinc-200">{l.action}</span>
                      <span className="font-mono text-zinc-500">
                        {new Date(l.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="glass-card rounded-2xl p-6">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-white">
                    <Send className="h-4 w-4 text-[#00A3FF]" /> Recent WhatsApp Messages
                  </h2>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {(data.recentMessages ?? []).length} synced
                  </span>
                </div>
                <div className="mt-3 max-h-[300px] space-y-2 overflow-y-auto pr-1 text-xs">
                  {(data.recentMessages ?? []).length === 0 ? (
                    <p className="py-6 text-center text-zinc-500">
                      No WhatsApp messages recorded yet. Connected bots will log inbound &amp; outbound chats here.
                    </p>
                  ) : (
                    (data.recentMessages ?? []).slice(0, 20).map((m) => (
                      <div
                        key={m.id}
                        className="rounded-xl border border-white/5 bg-black/40 px-3 py-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-white">
                            {m.ownerLabel} ·{' '}
                            <span className="text-zinc-400">
                              {m.remoteJid.replace(/@.+$/, '')}
                            </span>
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                              m.direction === 'inbound'
                                ? 'bg-[#00A3FF]/15 text-[#00A3FF]'
                                : 'bg-[#00FF88]/15 text-[#00FF88]'
                            }`}
                          >
                            {m.direction}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-zinc-300">{m.content}</p>
                        <p className="mt-1 font-mono text-[10px] text-zinc-500">
                          {new Date(m.createdAt).toLocaleString()}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* TAB 2: AI INTEGRATIONS */}
        {tab === 'ai' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="neon-glow-card space-y-4 rounded-2xl p-6 lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                    <Cpu className="h-4 w-4 text-[#00FF88]" /> AI Chatbots &amp; OpenRouter Pool (Admin Controlled)
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    Add your OpenRouter and other AI chatbot keys directly right here—no .env AI setup needed. Active
                    keys run simultaneously with round-robin balancing and instant failover.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={importingEnv}
                  onClick={() => void importEnvProviders()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-[11px] font-medium text-zinc-300 transition-colors hover:border-[#00FF88]/50 hover:text-[#00FF88] disabled:opacity-50"
                >
                  <DownloadCloud className="h-3.5 w-3.5" />
                  {importingEnv ? 'Checking .env...' : 'Optional: Sync .env'}
                </button>
              </div>

              <form onSubmit={addProvider} className="grid gap-3 sm:grid-cols-2">
                <select
                  value={providerType}
                  onChange={(e) => onPresetChange(e.target.value)}
                  className="glass-input rounded-xl px-3 py-2 text-xs text-white"
                >
                  {Object.entries(data.providerPresets || {}).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Display Name (e.g. OpenRouter Key 1)"
                  value={providerName}
                  onChange={(e) => setProviderName(e.target.value)}
                  className="glass-input rounded-xl px-3 py-2 text-xs text-white"
                />
                <input
                  required
                  placeholder="API Base URL (https://...)"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  className="glass-input rounded-xl px-3 py-2 font-mono text-xs text-white sm:col-span-2"
                />
                <input
                  required
                  type="password"
                  placeholder="Provider API Key"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="glass-input rounded-xl px-3 py-2 font-mono text-xs text-white"
                />
                <div className="flex gap-2">
                  <input
                    required
                    placeholder="Default Model ID"
                    value={defaultModel}
                    onChange={(e) => setDefaultModel(e.target.value)}
                    className="glass-input flex-1 rounded-xl px-3 py-2 font-mono text-xs text-white"
                  />
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={priority}
                    onChange={(e) => setPriority(Number(e.target.value))}
                    title="Priority"
                    className="glass-input w-16 rounded-xl px-2 py-2 font-mono text-xs text-white"
                  />
                </div>

                {providerType === 'openrouter' && (data.openRouterRecommendedModels?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 sm:col-span-2">
                    <span className="text-[11px] text-zinc-400">OpenRouter Presets:</span>
                    {data.openRouterRecommendedModels!.map((slug) => (
                      <button
                        key={slug}
                        type="button"
                        onClick={() => setDefaultModel(slug)}
                        className={`rounded-lg px-2 py-0.5 font-mono text-[10px] transition-colors ${
                          defaultModel === slug
                            ? 'bg-[#00FF88] font-semibold text-black'
                            : 'border border-white/10 bg-black/50 text-zinc-300 hover:border-[#00FF88]/50'
                        }`}
                      >
                        {slug}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={addingProvider}
                  className="neon-glow-btn inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#00FF88] py-2.5 text-xs font-semibold text-black sm:col-span-2 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" /> {addingProvider ? 'Adding & Syncing...' : 'Add AI Provider'}
                </button>
              </form>

              <div className="space-y-2.5 border-t border-white/10 pt-4">
                {data.providers.length === 0 ? (
                  <p className="text-xs text-zinc-500">No external AI providers added yet.</p>
                ) : (
                  data.providers.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/50 px-3.5 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white">
                          {p.name} <span className="font-mono text-[11px] text-zinc-500">· P{p.priority}</span>
                        </p>
                        <p className="truncate font-mono text-[11px] text-zinc-400">
                          {p.defaultModel} · {p.baseUrl}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void testProvider(p.id, p.name)}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-[#00A3FF] hover:border-[#00A3FF]"
                        >
                          <Zap className="h-3 w-3" /> Test
                        </button>
                        <button
                          type="button"
                          onClick={() => void syncProvider(p.id, p.name)}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-[#00FF88]"
                        >
                          <RefreshCw className="h-3 w-3" /> Sync
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleProvider(p.id, !p.enabled)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                            p.enabled ? 'bg-[#00FF88] text-black' : 'border border-white/15 text-zinc-400'
                          }`}
                        >
                          {p.enabled ? 'Active' : 'Paused'}
                        </button>
                        {confirmDeleteProvider === p.id ? (
                          <button
                            type="button"
                            onClick={() => void deleteProvider(p.id)}
                            className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteProvider(p.id)}
                            className="rounded-lg border border-red-900/60 p-1 text-red-400 hover:bg-red-950/40"
                            aria-label="Delete provider"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Synced Models */}
            <section className="glass-card space-y-4 rounded-2xl p-6 lg:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <h2 className="font-display text-sm font-semibold text-white">
                  Synced AI Models ({data.models.length})
                </h2>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-zinc-500" />
                  <input
                    value={modelSearch}
                    onChange={(e) => setModelSearch(e.target.value)}
                    placeholder="Filter models..."
                    className="glass-input rounded-lg py-1 pr-2.5 pl-7 text-xs text-white"
                  />
                </div>
              </div>

              <form onSubmit={addCustomModel} className="flex gap-2">
                <input
                  value={customModelSlug}
                  onChange={(e) => setCustomModelSlug(e.target.value)}
                  placeholder="Add OpenRouter slug (e.g. anthropic/claude-sonnet-4)"
                  className="glass-input flex-1 rounded-lg px-3 py-1.5 font-mono text-xs text-white placeholder:text-zinc-600"
                />
                <button
                  type="submit"
                  disabled={addingModel || !customModelSlug.trim()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#00FF88]/40 bg-[#00FF88]/10 px-3 py-1.5 text-xs font-semibold text-[#00FF88] hover:bg-[#00FF88] hover:text-black disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" /> {addingModel ? 'Adding...' : 'Add Model'}
                </button>
              </form>

              <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                {filteredModels.length === 0 ? (
                  <p className="text-xs text-zinc-500">Add an AI provider to sync available models.</p>
                ) : (
                  filteredModels.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-xs"
                    >
                      <span className="truncate font-mono text-white">{m.id}</span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void runAction({ type: 'set_default_model', modelId: m.id }, `Default model set to ${m.id}`)
                          }
                          className={`rounded-lg px-2 py-0.5 text-[11px] ${
                            m.isDefault
                              ? 'border border-[#00FF88]/50 text-[#00FF88]'
                              : 'border border-white/10 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {m.isDefault ? 'Default' : 'Set Default'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void runAction({ type: 'toggle_model', modelId: m.id, enabled: !m.enabled })}
                          className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                            m.enabled ? 'bg-[#00FF88] text-black' : 'border border-white/15 text-zinc-500'
                          }`}
                        >
                          {m.enabled ? 'On' : 'Off'}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Exclusive Admin-Side 999 WRLD × Kraff Persona & Music Studio */}
            <section className="neon-glow-card space-y-4 rounded-2xl p-6 lg:col-span-12">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                    <Sparkles className="h-4 w-4 text-[#00FF88]" /> Admin Signature Vibe &amp; Music Studio (Private to Admin)
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Your Kraff, Juice WRLD 999, XXXTentacion, Playboi Carti, and Lil Uzi Vert personas live exclusively
                    here on your admin workspace—customer dashboards stay clean and business-focused.
                  </p>
                </div>
                {data.adminBotPersonality && (
                  <span className="rounded-lg border border-[#00FF88]/30 bg-[#00FF88]/10 px-2.5 py-1 font-mono text-[11px] text-[#00FF88]">
                    Active: {data.adminBotPersonality.personaPreset}
                  </span>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {(data.adminSignaturePresets || []).map((preset) => {
                  const isCurrent = data.adminBotPersonality?.personaPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      disabled={adminVibeBusy}
                      onClick={() => void applyAdminSignaturePreset(preset)}
                      className={`rounded-xl p-3.5 text-left transition-all disabled:opacity-50 ${
                        isCurrent
                          ? 'neon-glow-card'
                          : 'border border-white/10 bg-black/45 hover:border-[#00FF88]/40'
                      }`}
                    >
                      <p className={`text-xs font-semibold ${isCurrent ? 'text-[#00FF88]' : 'text-white'}`}>
                        {preset.name}
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{preset.tagline}</p>
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-4 border-t border-white/10 pt-4 lg:grid-cols-12">
                <div className="space-y-3 lg:col-span-7">
                  <p className="flex items-center gap-2 text-xs font-semibold text-white">
                    <Music className="h-3.5 w-3.5 text-[#00FF88]" /> Admin Sound &amp; Artist Mix
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {ADMIN_MUSIC_SOUNDS.map((sound) => {
                      const picked = adminMusicPicks.includes(sound);
                      return (
                        <button
                          key={sound}
                          type="button"
                          onClick={() =>
                            setAdminMusicPicks((prev) =>
                              prev.includes(sound) ? prev.filter((x) => x !== sound) : [...prev, sound]
                            )
                          }
                          className={`rounded-xl px-3 py-1.5 text-xs transition-all ${
                            picked
                              ? 'bg-[#00FF88] font-semibold text-black'
                              : 'border border-white/10 bg-black/50 text-zinc-300 hover:border-[#00FF88]/40'
                          }`}
                        >
                          {sound}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    disabled={adminVibeBusy || adminMusicPicks.length === 0}
                    onClick={() => void calibrateAdminSoundPersona()}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#00FF88]/40 bg-[#00FF88]/10 px-4 py-2 text-xs font-semibold text-[#00FF88] hover:bg-[#00FF88] hover:text-black disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {adminVibeBusy ? 'Updating...' : 'Apply Music Mix to Admin Bot'}
                  </button>
                </div>

                <form onSubmit={testAdminVibeReply} className="space-y-2.5 lg:col-span-5">
                  <label className="block text-xs font-semibold text-white">Quick Admin Vibe Preview</label>
                  <div className="flex gap-2">
                    <input
                      value={adminTestMsg}
                      onChange={(e) => setAdminTestMsg(e.target.value)}
                      placeholder="Say something to test your Admin bot voice..."
                      className="glass-input flex-1 rounded-xl px-3 py-2 text-xs text-white"
                    />
                    <button
                      type="submit"
                      disabled={adminVibeBusy || !adminTestMsg.trim()}
                      className="rounded-xl bg-[#00FF88] px-3.5 py-2 text-xs font-semibold text-black disabled:opacity-40"
                    >
                      Test
                    </button>
                  </div>
                  {adminTestReply && (
                    <div className="rounded-xl border border-white/10 bg-black/55 p-3 text-xs leading-relaxed text-zinc-200">
                      {adminTestReply}
                    </div>
                  )}
                </form>
              </div>
            </section>
          </div>
        )}

        {/* TAB 3: USERS & BOTS */}
        {tab === 'users' && (
          <section className="glass-card rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Users, Subscriptions &amp; Bot Sessions
                </h2>
                <p className="text-xs text-zinc-400">
                  Assign plans directly, extend days, revoke subscriptions, reconnect/disconnect bots, or suspend
                  accounts.
                </p>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-zinc-500" />
                <input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search phone or status..."
                  className="glass-input rounded-xl py-1.5 pr-3 pl-8 text-xs text-white"
                />
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-zinc-500">
                  <tr>
                    <th className="py-2.5 pr-4">Phone / User</th>
                    <th className="py-2.5 pr-4">Role</th>
                    <th className="py-2.5 pr-4">Bot</th>
                    <th className="py-2.5 pr-4">Subscription</th>
                    <th className="py-2.5 pr-4">Assign Plan</th>
                    <th className="py-2.5 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredCustomers.map((c) => {
                    const selectedPlan = userPlanDraft[c.id] || c.subPlanId || data.plans[0]?.id || '';
                    return (
                      <tr key={c.id}>
                        <td className="py-3 pr-4 font-mono text-white">
                          <div>{c.phone ? `+${c.phone}` : c.email || c.fullName}</div>
                          <div className="text-[11px] text-zinc-500">{c.status}</div>
                        </td>
                        <td className="py-3 pr-4 font-mono text-zinc-400">{c.role}</td>
                        <td
                          className={`py-3 pr-4 font-mono ${
                            c.botStatus === 'connected' ? 'text-[#00FF88]' : 'text-zinc-400'
                          }`}
                        >
                          {c.botStatus || 'disconnected'}
                        </td>
                        <td className="py-3 pr-4 font-mono text-zinc-300">
                          <div>{c.subStatus || 'none'}</div>
                          {(c.currentPeriodEnd || c.trialEndsAt) && (
                            <div className="text-[11px] text-zinc-500">
                              Ends {new Date(c.currentPeriodEnd || c.trialEndsAt || '').toLocaleDateString()}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-1.5">
                            <select
                              value={selectedPlan}
                              onChange={(e) =>
                                setUserPlanDraft((prev) => ({ ...prev, [c.id]: e.target.value }))
                              }
                              className="glass-input rounded-lg px-2 py-1 text-[11px] text-white"
                            >
                              {data.plans.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() =>
                                selectedPlan &&
                                void runAction(
                                  { type: 'assign_plan', userId: c.id, planId: selectedPlan },
                                  'Subscription plan assigned.'
                                )
                              }
                              className="rounded-lg border border-[#00FF88]/40 px-2 py-1 text-[11px] text-[#00FF88] hover:bg-[#00FF88] hover:text-black"
                            >
                              Apply
                            </button>
                          </div>
                        </td>
                        <td className="py-3 text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void runAction({ type: 'extend_subscription', userId: c.id, days: 7 }, '+7 days added.')
                              }
                              className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-[#00FF88]"
                            >
                              +7d
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void runAction({ type: 'extend_subscription', userId: c.id, days: 30 }, '+30 days added.')
                              }
                              className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-[#00FF88]"
                            >
                              +30d
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void runAction({ type: 'revoke_subscription', userId: c.id }, 'Subscription revoked.')
                              }
                              className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-amber-300"
                            >
                              Revoke
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void runAction({
                                  type: 'set_user_status',
                                  userId: c.id,
                                  status: c.status === 'active' ? 'suspended' : 'active',
                                })
                              }
                              className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-zinc-200"
                            >
                              {c.status === 'active' ? 'Suspend' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void runAction({ type: 'reconnect_bot', userId: c.id }, 'Reconnect queued.')}
                              className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-[#00A3FF]"
                            >
                              Reconnect
                            </button>
                            <button
                              type="button"
                              onClick={() => void runAction({ type: 'disconnect_bot', userId: c.id }, 'Bot disconnected.')}
                              className="rounded-lg border border-red-900/60 px-2 py-1 text-[11px] text-red-400"
                            >
                              Disconnect
                            </button>
                            {c.role !== 'admin' && (
                              confirmDeleteUser === c.id ? (
                                <button
                                  type="button"
                                  onClick={() => void runAction({ type: 'delete_user', userId: c.id }, 'User deleted.')}
                                  className="rounded-lg bg-red-600 px-2 py-1 text-[11px] font-semibold text-white"
                                >
                                  Confirm Delete
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUser(c.id)}
                                  className="rounded-lg border border-red-900/60 p-1 text-red-400 hover:bg-red-950/40"
                                  aria-label="Delete user"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* TAB 4: LIPWA M-PESA, PLANS & LEDGER */}
        {tab === 'billing' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Lipwa Setup + Test STK */}
              <section className="neon-glow-card space-y-5 rounded-2xl p-6 lg:col-span-5">
                <div className="border-b border-white/10 pb-3">
                  <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                    <CreditCard className="h-4 w-4 text-[#00FF88]" /> Lipwa M-Pesa Configuration
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    Status:{' '}
                    <span className={data.lipwa.configured ? 'text-[#00FF88]' : 'text-amber-300'}>
                      {data.lipwa.configured ? `Active (${data.lipwa.channelId})` : 'Not configured yet'}
                    </span>
                  </p>
                </div>

                <form onSubmit={saveLipwa} className="space-y-3">
                  <input
                    type="email"
                    required
                    placeholder="Lipwa Account Email"
                    value={lipwaEmail}
                    onChange={(e) => setLipwaEmail(e.target.value)}
                    className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="password"
                    required
                    placeholder="Lipwa Password"
                    value={lipwaPassword}
                    onChange={(e) => setLipwaPassword(e.target.value)}
                    className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
                  />
                  <input
                    required
                    placeholder="Lipwa Channel ID (e.g. CH_...)"
                    value={lipwaChannel}
                    onChange={(e) => setLipwaChannel(e.target.value)}
                    className="glass-input w-full rounded-xl px-3 py-2 font-mono text-xs text-white"
                  />
                  <button
                    type="submit"
                    disabled={savingLipwa}
                    className="neon-glow-btn w-full rounded-xl bg-[#00FF88] py-2.5 text-xs font-semibold text-black disabled:opacity-50"
                  >
                    {savingLipwa ? 'Verifying with Lipwa...' : 'Verify & Save Lipwa'}
                  </button>
                </form>

                <form onSubmit={sendTestStk} className="space-y-2.5 border-t border-white/10 pt-4">
                  <p className="text-sm font-semibold text-white">Test Live M-Pesa Checkout</p>
                  <p className="text-xs text-zinc-400">
                    Pay via M-Pesa — get reconnected instantly test prompt.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      required
                      placeholder="0746100508"
                      value={testStkPhone}
                      onChange={(e) => setTestStkPhone(e.target.value)}
                      className="glass-input flex-1 rounded-xl px-3 py-2 font-mono text-sm text-white"
                    />
                    <input
                      type="number"
                      min={1}
                      value={testStkAmount}
                      onChange={(e) => setTestStkAmount(Number(e.target.value))}
                      className="glass-input w-20 rounded-xl px-2.5 py-2 font-mono text-sm text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={sendingTestStk || !data.lipwa.configured}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#00FF88]/40 bg-black/50 py-2 text-sm font-semibold text-[#00FF88] hover:bg-[#00FF88] hover:text-black disabled:opacity-40"
                  >
                    <Send className="h-4 w-4" />{' '}
                    {sendingTestStk ? 'Sending M-Pesa Prompt...' : 'Send M-Pesa Test Prompt'}
                  </button>
                </form>
              </section>

              {/* Subscription Plans Full CRUD */}
              <section className="glass-card space-y-5 rounded-2xl p-6 lg:col-span-7">
                <div className="border-b border-white/10 pb-3">
                  <h2 className="font-display text-base font-semibold text-white">
                    Subscription Plans ({data.plans.length})
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Create, edit pricing/limits, pause, or remove plans shown to customers.
                  </p>
                </div>

                <form onSubmit={createPlan} className="grid gap-2.5 sm:grid-cols-2">
                  <input
                    required
                    placeholder="Plan Name"
                    value={planName}
                    onChange={(e) => setPlanName(e.target.value)}
                    className="glass-input rounded-xl px-3 py-2 text-xs text-white"
                  />
                  <input
                    required
                    placeholder="Short Description"
                    value={planDesc}
                    onChange={(e) => setPlanDesc(e.target.value)}
                    className="glass-input rounded-xl px-3 py-2 text-xs text-white"
                  />
                  <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                    <input
                      type="number"
                      min={1}
                      value={planPrice}
                      onChange={(e) => setPlanPrice(Number(e.target.value))}
                      placeholder="Price KES"
                      className="glass-input rounded-xl px-2.5 py-2 font-mono text-xs text-white"
                    />
                    <input
                      type="number"
                      min={1}
                      value={planDays}
                      onChange={(e) => setPlanDays(Number(e.target.value))}
                      placeholder="Days"
                      className="glass-input rounded-xl px-2.5 py-2 font-mono text-xs text-white"
                    />
                    <input
                      type="number"
                      min={10}
                      value={planLimit}
                      onChange={(e) => setPlanLimit(Number(e.target.value))}
                      placeholder="Msgs"
                      className="glass-input rounded-xl px-2.5 py-2 font-mono text-xs text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="neon-glow-btn rounded-xl bg-[#00FF88] py-2 text-xs font-semibold text-black sm:col-span-2"
                  >
                    + Create Subscription Plan
                  </button>
                </form>

                <div className="space-y-2.5 border-t border-white/10 pt-4">
                  {data.plans.map((pl) => {
                    const isEditing = editingPlanId === pl.id;
                    return (
                      <div
                        key={pl.id}
                        className="rounded-xl border border-white/10 bg-black/50 p-3.5 text-xs"
                      >
                        {isEditing ? (
                          <div className="space-y-2.5">
                            <div className="grid gap-2 sm:grid-cols-2">
                              <input
                                value={editPlanDraft.name || ''}
                                onChange={(e) =>
                                  setEditPlanDraft((d) => ({ ...d, name: e.target.value }))
                                }
                                className="glass-input rounded-lg px-2.5 py-1.5 text-xs text-white"
                              />
                              <input
                                value={editPlanDraft.description || ''}
                                onChange={(e) =>
                                  setEditPlanDraft((d) => ({ ...d, description: e.target.value }))
                                }
                                className="glass-input rounded-lg px-2.5 py-1.5 text-xs text-white"
                              />
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              <input
                                type="number"
                                value={editPlanDraft.priceKes ?? 0}
                                onChange={(e) =>
                                  setEditPlanDraft((d) => ({ ...d, priceKes: Number(e.target.value) }))
                                }
                                className="glass-input rounded-lg px-2 py-1.5 font-mono text-xs text-white"
                              />
                              <input
                                type="number"
                                value={editPlanDraft.durationDays ?? 30}
                                onChange={(e) =>
                                  setEditPlanDraft((d) => ({ ...d, durationDays: Number(e.target.value) }))
                                }
                                className="glass-input rounded-lg px-2 py-1.5 font-mono text-xs text-white"
                              />
                              <input
                                type="number"
                                value={editPlanDraft.monthlyMessageLimit ?? 1000}
                                onChange={(e) =>
                                  setEditPlanDraft((d) => ({
                                    ...d,
                                    monthlyMessageLimit: Number(e.target.value),
                                  }))
                                }
                                className="glass-input rounded-lg px-2 py-1.5 font-mono text-xs text-white"
                              />
                            </div>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingPlanId(null)}
                                className="rounded-lg border border-white/15 px-3 py-1 text-zinc-300"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => void saveEditedPlan(pl.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#00FF88] px-3 py-1 font-semibold text-black"
                              >
                                <Check className="h-3 w-3" /> Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-semibold text-white">
                                {pl.name}{' '}
                                <span className="font-mono text-[#00FF88]">
                                  · KES {pl.priceKes.toLocaleString()}
                                </span>{' '}
                                <span className="font-mono text-zinc-500">
                                  / {pl.durationDays}d · {pl.monthlyMessageLimit.toLocaleString()} msgs
                                </span>
                              </p>
                              <p className="mt-0.5 text-[11px] text-zinc-400">{pl.description}</p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPlanId(pl.id);
                                  setEditPlanDraft(pl);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-[#00FF88]"
                              >
                                <Edit3 className="h-3 w-3" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void runAction({ type: 'toggle_plan', planId: pl.id, active: !pl.active })
                                }
                                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                                  pl.active ? 'bg-[#00FF88] text-black' : 'border border-white/15 text-zinc-400'
                                }`}
                              >
                                {pl.active ? 'Active' : 'Hidden'}
                              </button>
                              {confirmDeletePlan === pl.id ? (
                                <button
                                  type="button"
                                  onClick={() => void deletePlan(pl.id)}
                                  className="rounded-lg bg-red-600 px-2 py-1 text-[11px] font-semibold text-white"
                                >
                                  Confirm
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePlan(pl.id)}
                                  className="rounded-lg border border-red-900/60 p-1 text-red-400 hover:bg-red-950/40"
                                  aria-label="Delete plan"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* M-Pesa Payments Ledger */}
            <section className="glass-card rounded-2xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <h2 className="font-display text-sm font-semibold text-white">M-Pesa Payments Ledger</h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Payments verify and reconnect users automatically. Manual confirmation below is only for edge overrides.
                  </p>
                </div>
                <select
                  value={paymentStatusFilter}
                  onChange={(e) => setPaymentStatusFilter(e.target.value)}
                  className="glass-input rounded-xl px-3 py-1.5 text-xs text-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="PENDING">PENDING</option>
                  <option value="CONFIRMED">CONFIRMED</option>
                  <option value="TIMEOUT">TIMEOUT</option>
                </select>
              </div>
              <div className="mt-3 overflow-x-auto">
                {filteredPayments.length === 0 ? (
                  <p className="py-4 text-xs text-zinc-500">No payments matching filter.</p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 text-zinc-500">
                      <tr>
                        <th className="py-2 pr-4">Date</th>
                        <th className="py-2 pr-4">Phone</th>
                        <th className="py-2 pr-4">Receipt</th>
                        <th className="py-2 pr-4 text-right">Amount</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 text-right">Manual Confirm</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredPayments.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2.5 pr-4 font-mono text-zinc-400">
                            {new Date(p.createdAt).toLocaleDateString()}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-zinc-200">{p.phone}</td>
                          <td className="py-2.5 pr-4 font-mono text-zinc-300">{p.receiptNumber || '—'}</td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-white">
                            KES {p.amountKes.toLocaleString()}
                          </td>
                          <td
                            className={`py-2.5 pr-4 font-mono font-semibold ${
                              p.status === 'CONFIRMED' ? 'text-[#00FF88]' : 'text-amber-300'
                            }`}
                          >
                            {p.status}
                          </td>
                          <td className="py-2.5 text-right">
                            {p.status !== 'CONFIRMED' ? (
                              <div className="inline-flex items-center gap-1.5">
                                <input
                                  placeholder="Receipt code"
                                  value={receiptInputs[p.id] || ''}
                                  onChange={(e) =>
                                    setReceiptInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                                  }
                                  className="glass-input w-28 rounded-lg px-2 py-1 font-mono text-[11px] text-white"
                                />
                                <button
                                  type="button"
                                  onClick={() => void confirmPayment(p.id)}
                                  className="rounded-lg bg-[#00FF88] px-2.5 py-1 text-[11px] font-semibold text-black"
                                >
                                  Confirm
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-zinc-500">Settled</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 5: ENGINE & AUDIT LOGS */}
        {tab === 'engine' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="neon-glow-card space-y-4 rounded-2xl p-6 lg:col-span-5">
              <div className="border-b border-white/10 pb-3">
                <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                  <Server className="h-4 w-4 text-[#00FF88]" /> WhatsApp Persistent Worker Engine
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Only <code className="text-zinc-200">DATABASE_URL</code> is needed to boot. Encryption keys, signing
                  secrets, and deployed <code className="text-zinc-200">/worker</code> URLs auto-register through your
                  database; enter a URL below only if overriding manually.
                </p>
              </div>

              <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/50 p-3.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-zinc-400">Active Mode</span>
                  <span className="font-mono font-semibold text-[#00FF88]">
                    {(data.engineStatus?.mode || 'built-in').replace('_', ' ').toUpperCase()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Ready For Linking</span>
                  <span className="font-mono text-white">
                    {data.engineStatus?.ready
                      ? `YES (${data.engineStatus.activeSockets ?? 0} active)`
                      : 'WORKER URL REQUIRED'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-400">Worker Heartbeat</span>
                  <span
                    className={`font-mono ${data.workerHeartbeat?.alive ? 'text-[#00FF88]' : 'text-zinc-400'}`}
                  >
                    {data.workerHeartbeat?.alive
                      ? `ALIVE (${data.workerHeartbeat.activeSessions} sockets)`
                      : 'OFFLINE / STANDBY'}
                  </span>
                </div>
                {data.workerHeartbeat?.lastSeenAt && (
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Last Heartbeat</span>
                    <span className="font-mono text-zinc-300">
                      {new Date(data.workerHeartbeat.lastSeenAt).toLocaleTimeString()}
                    </span>
                  </div>
                )}
              </div>

              <form onSubmit={saveWorkerConfig} className="space-y-3">
                <label className="block text-xs text-zinc-400">
                  Optional External Worker URL (Leave empty to use built-in engine)
                </label>
                <input
                  placeholder="https://your-worker.up.railway.app"
                  value={workerUrlInput}
                  onChange={(e) => setWorkerUrlInput(e.target.value)}
                  className="glass-input w-full rounded-xl px-3 py-2 font-mono text-xs text-white"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={savingWorker}
                    className="neon-glow-btn flex-1 rounded-xl bg-[#00FF88] py-2 text-xs font-semibold text-black disabled:opacity-50"
                  >
                    {savingWorker ? 'Saving...' : 'Save Engine Setting'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void checkEngineStatus()}
                    className="rounded-xl border border-white/15 bg-black/50 px-4 py-2 text-xs font-semibold text-white hover:border-[#00FF88]"
                  >
                    Test Engine
                  </button>
                </div>
              </form>
            </section>

            <section className="glass-card space-y-4 rounded-2xl p-6 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <h2 className="font-display text-sm font-semibold text-white">Platform Audit Logs</h2>
                <input
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Filter actions..."
                  className="glass-input rounded-xl px-3 py-1.5 text-xs text-white"
                />
              </div>
              <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1 text-xs">
                {filteredLogs.map((l) => (
                  <div
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/50 px-3.5 py-2.5"
                  >
                    <div>
                      <p className="font-mono font-medium text-white">{l.action}</p>
                      <p className="font-mono text-[11px] text-zinc-500">
                        {l.targetType}
                        {l.targetId ? ` · ${l.targetId}` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] text-zinc-400">
                      {new Date(l.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Telegram-Style Mobile Bottom Navigation */}
      <MobileBottomNav
        activeKey={tab}
        onSelect={(key) => setTab(key as AdminTab)}
        items={tabs.map((t) => ({
          key: t.key,
          label: t.shortLabel,
          icon: t.icon,
        }))}
      />
    </div>
  );
}
