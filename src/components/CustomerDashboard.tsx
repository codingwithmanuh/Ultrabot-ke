import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Bot,
  CheckCircle2,
  Cloud,
  Code2,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Globe,
  HelpCircle,
  LogOut,
  MessageCircle,
  MessageSquare,
  Music,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { readLocalDraft, writeLocalDraft } from '../lib/draftStorage';
import type { SessionUser } from './AuthView';
import MarkdownRenderer from './MarkdownRenderer';
import MobileBottomNav from './MobileBottomNav';
import NeonBootLoader from './NeonBootLoader';
import { PWAInstallButton } from './PWAInstallButton';
import TextSizeControl from './TextSizeControl';
import WhatsAppConnectCard from './WhatsAppConnectCard';
import bot3dBackdrop from '../assets/images/bot_3d_backdrop_1795944356076.jpg';
import aiTrainingCore from '../assets/images/ai_training_core_1795944176960.jpg';

interface Plan {
  id: string;
  name: string;
  description: string;
  priceKes: number;
  durationDays: number;
  monthlyMessageLimit: number;
}

interface PaymentItem {
  id: string;
  amountKes: number;
  phone: string;
  status: string;
  receiptNumber: string | null;
  createdAt: string;
}

interface AiModel {
  id: string;
  name: string;
}

interface PersonaPreset {
  id: string;
  name: string;
  tagline: string;
  tone: string;
  systemPrompt: string;
}

interface RecentMessage {
  id: string;
  remoteJid: string;
  direction: string;
  content: string;
  createdAt: string;
}

interface KnowledgeDocItem {
  id: string;
  title: string;
  fileName: string;
  docType: 'pdf' | 'code' | 'markdown' | 'text' | string;
  charCount: number;
  preview: string;
  createdAt: string;
}

type TabKey = 'whatsapp' | 'ai' | 'train' | 'activity' | 'billing';

const WHATSAPP_SUPPORT_URL =
  'https://wa.me/254746100508?text=Hello%20Ultimate%20Bot%20Support%2C%20I%20need%20help%20with%20my%20bot.';

const SANDBOX_PROMPTS = [
  'Hi, what do you offer and what are your prices?',
  'Summarize my uploaded training docs or code!',
  '!search Kenya M-Pesa business tips',
  '!dl https://example.com',
  '!help',
];

const QUICK_OPENROUTER_SLUGS = [
  'openrouter/auto',
  'openai/gpt-4o-mini',
  'anthropic/claude-3.5-sonnet',
  'google/gemini-2.5-flash',
  'deepseek/deepseek-chat-v3-0324',
  'meta-llama/llama-3.3-70b-instruct:free',
];

const SURVEY_INTEREST_OPTIONS = [
  'Music & Entertainment',
  'Streetwear & Fashion',
  'Kenya E-Commerce & M-Pesa',
  'Software & Tech',
  'Finance & Markets',
  'Gaming & Esports',
  'Beauty & Skincare',
  'Food & Express Delivery',
  'Fitness & Wellness',
  'Real Estate & Rentals',
  'Events & Culture',
  'Travel & Hospitality',
];

const SURVEY_GOAL_OPTIONS = [
  'Close Sales & M-Pesa Orders',
  '24/7 Customer Support',
  'Engage Followers & Fans',
  'Explain Docs & Code',
  'Look Up Live Info & Links',
  'Reply in English & Swahili',
];

const MUSIC_GENRE_OPTIONS = [
  'Afrobeats & Amapiano',
  'Bongo & Kenyan Urban',
  'R&B & Neo-Soul',
  'Hip-Hop & Melodic Rap',
  'Lo-Fi & Chillhop',
  'Pop & Feel-Good Indie',
  'Reggae & Dancehall',
  'Gospel & Inspirational',
  'Electronic & House',
  'Acoustic & Rock',
];

function previewMusicPersona(genres: string[], artists: string): string {
  const joined = `${genres.join(' ')} ${artists}`.toLowerCase();
  if (!joined.trim()) {
    return 'Pick one or more genres above to match your assistant’s tone and pacing.';
  }
  if (/(bongo|gengetone|arbantone|kenyan|swahili)/.test(joined)) {
    return 'Warm Kenyan Hospitality — vibrant local rhythm with smooth English & Swahili phrasing.';
  }
  if (/(hip-hop|hip\s*hop|rap|trap|drill)/.test(joined)) {
    return 'Confident & Punchy Creator — sharp phrasing, upbeat openers, and direct answers.';
  }
  if (/(lo-fi|lofi|chill|ambient|acoustic|rock)/.test(joined)) {
    return 'Calm & Structured Guide — clear, focused replies with tidy bullet points and zero fluff.';
  }
  if (/(electronic|house|synth|edm)/.test(joined)) {
    return 'Fast & Precision Assistant — crisp structure, quick facts, and modern clarity.';
  }
  if (/(r&b|rnb|soul|gospel)/.test(joined)) {
    return 'Smooth & Empathetic Host — attentive, reassuring tone customers trust.';
  }
  if (/(afrobeat|amapiano|pop|indie|reggae|dancehall)/.test(joined)) {
    return 'Warm & Upbeat Concierge — friendly greetings, easy flow, and welcoming energy.';
  }
  return 'Balanced Personal Voice — adaptable, clear, and naturally conversational.';
}

function formatContactLabel(jid: string): { label: string; isGroup: boolean } {
  if (!jid) return { label: 'Unknown', isGroup: false };
  if (jid.endsWith('@g.us')) {
    return { label: `Group (${jid.split('@')[0].slice(-8)})`, isGroup: true };
  }
  const bare = jid.split(':')[0].split('@')[0];
  if (/^\d{9,15}$/.test(bare)) {
    return { label: `+${bare}`, isGroup: false };
  }
  return { label: bare || jid, isGroup: false };
}

interface SurveyCalibrationResponse {
  dossierTitle: string;
  calculatedPrompt: string;
  recommendedPreset: string;
  recommendedTone: string;
  recommendedResponseLength: 'concise' | 'balanced' | 'detailed';
  recommendedLanguage: string;
  recommendedHistoryMessages: number;
  musicPersonaSummary?: string;
  metrics: {
    energyScore: number;
    witScore: number;
    researchDepth: number;
    salesFocus: number;
    musicMatchScore?: number;
  };
  researchedSources: Array<{ topic: string; title: string; url: string }>;
  engineUsed: string;
}

interface PersonalityPayload {
  botName: string;
  personaPreset: string;
  systemPrompt: string;
  tone: string;
  language: string;
  responseLength: 'concise' | 'balanced' | 'detailed';
  welcomeMessage: string;
  signature: string;
  commandPrefix: string;
  enableWebSearch: boolean;
  enableUrlDownload: boolean;
  enableGroupReplies: boolean;
  modelId: string;
  maxHistoryMessages: number;
  autoReplyEnabled: boolean;
  emergencyStop: boolean;
}

export default function CustomerDashboard({
  user,
  onLogout,
  onOpenAdmin,
}: {
  user: SessionUser;
  onLogout: () => void;
  onOpenAdmin?: () => void;
}) {
  const tabKey = `ub_cust_tab_${user.id}`;
  const personalityDraftKey = `ub_cust_personality_${user.id}`;
  const trainDraftKey = `ub_cust_train_${user.id}`;
  const surveyDraftKey = `ub_cust_survey_${user.id}`;
  const miscDraftKey = `ub_cust_misc_${user.id}`;

  const [tab, setTab] = useState<TabKey>(() => {
    const saved = readLocalDraft<TabKey>(tabKey)?.data;
    return saved && ['whatsapp', 'ai', 'train', 'activity', 'billing'].includes(saved) ? saved : 'whatsapp';
  });
  const [loadingWorkspace, setLoadingWorkspace] = useState(true);

  const [botName, setBotName] = useState(user.role === 'admin' ? 'Ultimate Bot 999' : 'Ultimate Bot');
  const [personaPreset, setPersonaPreset] = useState(
    user.role === 'admin' ? 'wrld_vibe' : 'smart_assistant'
  );
  const [systemPrompt, setSystemPrompt] = useState('');
  const [tone, setTone] = useState('friendly');
  const [language, setLanguage] = useState('Auto-detect');
  const [responseLength, setResponseLength] = useState<'concise' | 'balanced' | 'detailed'>('balanced');
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [signature, setSignature] = useState('');
  const [commandPrefix, setCommandPrefix] = useState('!');
  const [enableWebSearch, setEnableWebSearch] = useState(true);
  const [enableUrlDownload, setEnableUrlDownload] = useState(true);
  const [enableGroupReplies, setEnableGroupReplies] = useState(false);
  const [modelId, setModelId] = useState('auto');
  const [maxHistoryMessages, setMaxHistoryMessages] = useState(12);
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(true);
  const [emergencyStop, setEmergencyStop] = useState(false);

  const [personaPresets, setPersonaPresets] = useState<PersonaPreset[]>([]);
  const [models, setModels] = useState<AiModel[]>([]);
  const [activeProviderCount, setActiveProviderCount] = useState(0);
  const [builtInAiReady, setBuiltInAiReady] = useState(false);
  const [recentMessages, setRecentMessages] = useState<RecentMessage[]>([]);
  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDocItem[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [paymentHistory, setPaymentHistory] = useState<PaymentItem[]>([]);
  const [lipwaConfigured, setLipwaConfigured] = useState(false);

  const [subStatus, setSubStatus] = useState('active');
  const [subEnd, setSubEnd] = useState<string | null>(null);

  const [savingConfig, setSavingConfig] = useState(false);
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saving' | 'saved' | 'offline'>('idle');
  const [lastAutosavedAt, setLastAutosavedAt] = useState<number | null>(null);
  const [configNotice, setConfigNotice] = useState('');
  const [configError, setConfigError] = useState('');

  // Train AI state (restored from offline draft)
  const initialTrainDraft = useMemo(
    () => readLocalDraft<{ docTitle: string; docFileName: string; docRawText: string }>(trainDraftKey)?.data,
    [trainDraftKey]
  );
  const [docTitle, setDocTitle] = useState(initialTrainDraft?.docTitle || '');
  const [docFileName, setDocFileName] = useState(initialTrainDraft?.docFileName || 'notes.md');
  const [docRawText, setDocRawText] = useState(initialTrainDraft?.docRawText || '');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [trainNotice, setTrainNotice] = useState('');
  const [trainError, setTrainError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Topic & Music Style Survey State (restored from offline draft)
  const initialSurveyDraft = useMemo(() => {
    const d = readLocalDraft<{
      interests: string[];
      goals: string[];
      musicPreferences?: string[];
      favoriteArtists?: string;
      preferredVibe: string;
      slangLevel: number;
      humorLevel: number;
      depthLevel: number;
      customFocus: string;
      result: SurveyCalibrationResponse | null;
    }>(surveyDraftKey)?.data;
    if (!d) return undefined;
    if (user.role !== 'admin') {
      const cleanedInterests = (d.interests || []).filter((x) => !/999|kraff|carti|uzi|juice/i.test(x));
      const cleanVibe = ['wrld_vibe', 'vamp_carti', 'kraff_street', 'melodic_999'].includes(d.preferredVibe)
        ? 'auto'
        : d.preferredVibe;
      return { ...d, interests: cleanedInterests, preferredVibe: cleanVibe };
    }
    return d;
  }, [surveyDraftKey, user.role]);

  const [surveyInterests, setSurveyInterests] = useState<string[]>(
    initialSurveyDraft?.interests?.length
      ? initialSurveyDraft.interests
      : ['Kenya E-Commerce & M-Pesa', 'Music & Entertainment']
  );
  const [customTopicInput, setCustomTopicInput] = useState('');
  const [surveyGoals, setSurveyGoals] = useState<string[]>(
    initialSurveyDraft?.goals ?? ['Close Sales & M-Pesa Orders', '24/7 Customer Support']
  );
  const [musicPreferences, setMusicPreferences] = useState<string[]>(
    initialSurveyDraft?.musicPreferences ?? ['Afrobeats & Amapiano']
  );
  const [favoriteArtists, setFavoriteArtists] = useState(initialSurveyDraft?.favoriteArtists ?? '');
  const [surveyVibe, setSurveyVibe] = useState(initialSurveyDraft?.preferredVibe ?? 'auto');
  const [slangLevel, setSlangLevel] = useState(initialSurveyDraft?.slangLevel ?? 60);
  const [humorLevel, setHumorLevel] = useState(initialSurveyDraft?.humorLevel ?? 55);
  const [depthLevel, setDepthLevel] = useState(initialSurveyDraft?.depthLevel ?? 65);
  const [customFocus, setCustomFocus] = useState(initialSurveyDraft?.customFocus ?? '');
  const [surveyTraining, setSurveyTraining] = useState(false);
  const [surveyResult, setSurveyResult] = useState<SurveyCalibrationResponse | null>(
    initialSurveyDraft?.result ?? null
  );
  const [surveyError, setSurveyError] = useState('');

  // Misc drafts (Sandbox & Billing phone)
  const initialMiscDraft = useMemo(
    () => readLocalDraft<{ testInput: string; mpesaPhone: string }>(miscDraftKey)?.data,
    [miscDraftKey]
  );

  // Sandbox state
  const [testInput, setTestInput] = useState(initialMiscDraft?.testInput || '');
  const [testResult, setTestResult] = useState<{
    reply: string;
    providerName: string;
    model: string;
    totalTokens: number;
    toolUsed?: string;
    mediaUrl?: string;
  } | null>(null);
  const [testError, setTestError] = useState('');
  const [testingAi, setTestingAi] = useState(false);

  // Messages & live inbox state
  const [msgFilter, setMsgFilter] = useState<'all' | 'inbound' | 'outbound'>('all');
  const [msgQuery, setMsgQuery] = useState('');
  const [msgViewMode, setMsgViewMode] = useState<'threads' | 'table'>('threads');
  const [selectedContact, setSelectedContact] = useState<string>('');
  const [newRecipient, setNewRecipient] = useState<string>('');
  const [replyText, setReplyText] = useState<string>('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [msgError, setMsgError] = useState('');
  const [waStatus, setWaStatus] = useState<string>('disconnected');

  // Billing state
  const [mpesaPhone, setMpesaPhone] = useState(initialMiscDraft?.mpesaPhone || user.phone || '');
  const [payNotice, setPayNotice] = useState('');
  const [payingPlanId, setPayingPlanId] = useState<string | null>(null);
  const payPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hydratedRef = useRef(false);
  const lastSavedJsonRef = useRef('');

  const stopPayPoll = useCallback(() => {
    if (payPollRef.current) {
      clearInterval(payPollRef.current);
      payPollRef.current = null;
    }
  }, []);

  useEffect(() => stopPayPoll, [stopPayPoll]);

  const loadWorkspace = useCallback(async () => {
    try {
      const [botData, payData] = await Promise.all([
        apiFetch<{
          personality: {
            botName: string;
            personaPreset: string;
            systemPrompt: string;
            tone: string;
            language: string;
            responseLength: 'concise' | 'balanced' | 'detailed';
            welcomeMessage: string;
            signature: string;
            commandPrefix: string;
            enableWebSearch: boolean;
            enableUrlDownload: boolean;
            enableGroupReplies: boolean;
            modelId: string | null;
            maxHistoryMessages: number;
            autoReplyEnabled: boolean;
            emergencyStop: boolean;
          };
          subscription: { status: string; trialEndsAt: string | null; currentPeriodEnd: string | null };
          models: AiModel[];
          activeProviderCount: number;
          builtInAiReady: boolean;
          personaPresets: PersonaPreset[];
          knowledgeDocs: KnowledgeDocItem[];
          recentMessages: RecentMessage[];
        }>('/api/bot/config'),
        apiFetch<{
          plans: Plan[];
          subscription: { status: string; trialEndsAt: string | null; currentPeriodEnd: string | null } | null;
          payments: PaymentItem[];
          lipwaConfigured: boolean;
        }>('/api/payments'),
      ]);

      const pendingDraft = readLocalDraft<PersonalityPayload>(personalityDraftKey);
      const fallbackPreset = user.role === 'admin' ? 'wrld_vibe' : 'smart_assistant';
      if (pendingDraft?.pendingSync && pendingDraft.data) {
        const d = pendingDraft.data;
        setBotName(d.botName);
        setPersonaPreset(d.personaPreset || fallbackPreset);
        setSystemPrompt(d.systemPrompt);
        setTone(d.tone);
        setLanguage(d.language || 'Auto-detect');
        setResponseLength(d.responseLength || 'balanced');
        setWelcomeMessage(d.welcomeMessage || '');
        setSignature(d.signature || '');
        setCommandPrefix(d.commandPrefix || '!');
        setEnableWebSearch(d.enableWebSearch);
        setEnableUrlDownload(d.enableUrlDownload);
        setEnableGroupReplies(d.enableGroupReplies);
        setModelId(d.modelId || 'auto');
        setMaxHistoryMessages(d.maxHistoryMessages);
        setAutoReplyEnabled(d.autoReplyEnabled);
        setEmergencyStop(d.emergencyStop);
        setAutoSaveState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'saving');
      } else if (botData.personality) {
        const p = botData.personality;
        const normalized: PersonalityPayload = {
          botName: p.botName,
          personaPreset: p.personaPreset || fallbackPreset,
          systemPrompt: p.systemPrompt,
          tone: p.tone,
          language: p.language || 'Auto-detect',
          responseLength: p.responseLength || 'balanced',
          welcomeMessage: p.welcomeMessage || '',
          signature: p.signature || '',
          commandPrefix: p.commandPrefix || '!',
          enableWebSearch: p.enableWebSearch ?? true,
          enableUrlDownload: p.enableUrlDownload ?? true,
          enableGroupReplies: p.enableGroupReplies ?? false,
          modelId: p.modelId || 'auto',
          maxHistoryMessages: p.maxHistoryMessages,
          autoReplyEnabled: p.autoReplyEnabled,
          emergencyStop: p.emergencyStop,
        };
        setBotName(normalized.botName);
        setPersonaPreset(normalized.personaPreset);
        setSystemPrompt(normalized.systemPrompt);
        setTone(normalized.tone);
        setLanguage(normalized.language);
        setResponseLength(normalized.responseLength);
        setWelcomeMessage(normalized.welcomeMessage);
        setSignature(normalized.signature);
        setCommandPrefix(normalized.commandPrefix);
        setEnableWebSearch(normalized.enableWebSearch);
        setEnableUrlDownload(normalized.enableUrlDownload);
        setEnableGroupReplies(normalized.enableGroupReplies);
        setModelId(normalized.modelId);
        setMaxHistoryMessages(normalized.maxHistoryMessages);
        setAutoReplyEnabled(normalized.autoReplyEnabled);
        setEmergencyStop(normalized.emergencyStop);
        lastSavedJsonRef.current = JSON.stringify(normalized);
        writeLocalDraft(personalityDraftKey, normalized, false);
      }
      setPersonaPresets(botData.personaPresets || []);
      setModels(botData.models || []);
      setActiveProviderCount(botData.activeProviderCount ?? 0);
      setBuiltInAiReady(Boolean(botData.builtInAiReady));
      setKnowledgeDocs(botData.knowledgeDocs || []);
      setRecentMessages(botData.recentMessages || []);
      setPlans(payData.plans || []);
      setPaymentHistory(payData.payments || []);
      setLipwaConfigured(payData.lipwaConfigured);

      const sub = payData.subscription || botData.subscription;
      if (sub) {
        setSubStatus(sub.status);
        setSubEnd(sub.currentPeriodEnd || sub.trialEndsAt);
      }
    } catch {
      // Offline reload fallback: restore local personality draft even when network is unreachable
      const cached = readLocalDraft<PersonalityPayload>(personalityDraftKey);
      if (cached?.data) {
        const d = cached.data;
        setBotName(d.botName);
        setPersonaPreset(d.personaPreset || (user.role === 'admin' ? 'wrld_vibe' : 'smart_assistant'));
        setSystemPrompt(d.systemPrompt);
        setTone(d.tone);
        setLanguage(d.language || 'Auto-detect');
        setResponseLength(d.responseLength || 'balanced');
        setWelcomeMessage(d.welcomeMessage || '');
        setSignature(d.signature || '');
        setCommandPrefix(d.commandPrefix || '!');
        setEnableWebSearch(d.enableWebSearch);
        setEnableUrlDownload(d.enableUrlDownload);
        setEnableGroupReplies(d.enableGroupReplies);
        setModelId(d.modelId || 'auto');
        setMaxHistoryMessages(d.maxHistoryMessages);
        setAutoReplyEnabled(d.autoReplyEnabled);
        setEmergencyStop(d.emergencyStop);
      }
      setAutoSaveState('offline');
    } finally {
      hydratedRef.current = true;
      setLoadingWorkspace(false);
    }
  }, [personalityDraftKey, user.role]);

  const loadMessages = useCallback(async () => {
    try {
      const res = await apiFetch<{
        messages: RecentMessage[];
        connectionStatus?: string;
      }>('/api/messages?limit=120');
      setRecentMessages(res.messages || []);
      if (res.connectionStatus) setWaStatus(res.connectionStatus);
    } catch {
      // ignore transient message poll errors
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Live WhatsApp message streaming poll (faster on WhatsApp & Messages tabs)
  useEffect(() => {
    const intervalMs = tab === 'whatsapp' || tab === 'activity' ? 3000 : 10000;
    const timer = setInterval(() => {
      void loadMessages();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [loadMessages, tab]);

  // Persist active tab locally
  useEffect(() => {
    writeLocalDraft(tabKey, tab, false);
  }, [tab, tabKey]);

  const currentPersonalityPayload = useMemo<PersonalityPayload>(
    () => ({
      botName,
      personaPreset,
      systemPrompt,
      tone,
      language,
      responseLength,
      welcomeMessage,
      signature,
      commandPrefix: commandPrefix || '!',
      enableWebSearch,
      enableUrlDownload,
      enableGroupReplies,
      modelId: modelId || 'auto',
      maxHistoryMessages: Number(maxHistoryMessages) || 12,
      autoReplyEnabled,
      emergencyStop,
    }),
    [
      botName,
      personaPreset,
      systemPrompt,
      tone,
      language,
      responseLength,
      welcomeMessage,
      signature,
      commandPrefix,
      enableWebSearch,
      enableUrlDownload,
      enableGroupReplies,
      modelId,
      maxHistoryMessages,
      autoReplyEnabled,
      emergencyStop,
    ]
  );

  const syncPersonalityPayload = useCallback(
    async (payload: PersonalityPayload, isManual = false) => {
      const json = JSON.stringify(payload);
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        writeLocalDraft(personalityDraftKey, payload, true);
        setAutoSaveState('offline');
        if (isManual) {
          setConfigNotice('Saved offline — will automatically sync when you are back online.');
        }
        return;
      }
      if (payload.botName.trim().length < 2 || payload.systemPrompt.trim().length < 5) {
        writeLocalDraft(personalityDraftKey, payload, true);
        return;
      }
      setAutoSaveState('saving');
      try {
        await apiFetch('/api/bot/config', {
          method: 'PATCH',
          body: json,
        });
        lastSavedJsonRef.current = json;
        writeLocalDraft(personalityDraftKey, payload, false);
        setAutoSaveState('saved');
        setLastAutosavedAt(Date.now());
        setConfigError('');
        if (isManual) {
          setConfigNotice('Your bot personality, model, and skills have been saved.');
        }
      } catch (err) {
        writeLocalDraft(personalityDraftKey, payload, true);
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setAutoSaveState('offline');
        } else {
          setAutoSaveState('offline');
          if (isManual) {
            setConfigError(err instanceof Error ? err.message : 'Unable to save settings');
          }
        }
      }
    },
    [personalityDraftKey]
  );

  // 2-Second Autosave + Instant Offline Draft Protection for Personality
  useEffect(() => {
    if (!hydratedRef.current || loadingWorkspace) return;
    const json = JSON.stringify(currentPersonalityPayload);
    if (json === lastSavedJsonRef.current) return;

    writeLocalDraft(personalityDraftKey, currentPersonalityPayload, true);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setAutoSaveState('offline');
      return;
    }
    setAutoSaveState('saving');
    const timer = setTimeout(() => {
      void syncPersonalityPayload(currentPersonalityPayload, false);
    }, 2000);
    return () => clearTimeout(timer);
  }, [currentPersonalityPayload, loadingWorkspace, personalityDraftKey, syncPersonalityPayload]);

  // 2-Second Offline Draft Autosave for Training Notes, Survey & Misc Forms
  useEffect(() => {
    const timer = setTimeout(() => {
      writeLocalDraft(trainDraftKey, { docTitle, docFileName, docRawText }, false);
    }, 2000);
    return () => clearTimeout(timer);
  }, [docTitle, docFileName, docRawText, trainDraftKey]);

  useEffect(() => {
    const timer = setTimeout(() => {
      writeLocalDraft(
        surveyDraftKey,
        {
          interests: surveyInterests,
          goals: surveyGoals,
          musicPreferences,
          favoriteArtists,
          preferredVibe: surveyVibe,
          slangLevel,
          humorLevel,
          depthLevel,
          customFocus,
          result: surveyResult,
        },
        false
      );
    }, 2000);
    return () => clearTimeout(timer);
  }, [
    surveyInterests,
    surveyGoals,
    musicPreferences,
    favoriteArtists,
    surveyVibe,
    slangLevel,
    humorLevel,
    depthLevel,
    customFocus,
    surveyResult,
    surveyDraftKey,
  ]);

  useEffect(() => {
    const timer = setTimeout(() => {
      writeLocalDraft(miscDraftKey, { testInput, mpesaPhone }, false);
    }, 2000);
    return () => clearTimeout(timer);
  }, [testInput, mpesaPhone, miscDraftKey]);

  // Flush pending offline personality changes as soon as connection comes back
  useEffect(() => {
    const handleOnline = () => {
      const pending = readLocalDraft<PersonalityPayload>(personalityDraftKey);
      if (pending?.pendingSync && pending.data) {
        void syncPersonalityPayload(pending.data, false);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [personalityDraftKey, syncPersonalityPayload]);

  function applyPreset(preset: PersonaPreset) {
    setPersonaPreset(preset.id);
    setTone(preset.tone);
    setSystemPrompt(preset.systemPrompt);
    setConfigNotice(`Loaded "${preset.name}" persona — autosaving in 2s.`);
    setConfigError('');
  }

  async function saveBotConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingConfig(true);
    setConfigNotice('');
    setConfigError('');
    await syncPersonalityPayload(currentPersonalityPayload, true);
    setSavingConfig(false);
  }

  function toggleSurveyInterest(topic: string) {
    setSurveyInterests((prev) =>
      prev.includes(topic) ? prev.filter((x) => x !== topic) : prev.length < 8 ? [...prev, topic] : prev
    );
  }

  function addCustomSurveyInterest() {
    const clean = customTopicInput.trim();
    if (!clean) return;
    if (!surveyInterests.includes(clean) && surveyInterests.length < 8) {
      setSurveyInterests((prev) => [...prev, clean]);
    }
    setCustomTopicInput('');
  }

  function toggleSurveyGoal(goal: string) {
    setSurveyGoals((prev) =>
      prev.includes(goal) ? prev.filter((x) => x !== goal) : prev.length < 6 ? [...prev, goal] : prev
    );
  }

  function toggleMusicPreference(genre: string) {
    setMusicPreferences((prev) =>
      prev.includes(genre) ? prev.filter((x) => x !== genre) : prev.length < 6 ? [...prev, genre] : prev
    );
  }

  async function runSurveyTrain(e: React.FormEvent) {
    e.preventDefault();
    if (surveyInterests.length === 0) {
      setSurveyError('Pick or add at least one topic to research.');
      return;
    }
    setSurveyTraining(true);
    setSurveyError('');
    setTrainNotice('');
    try {
      const res = await apiFetch<{
        calibration: SurveyCalibrationResponse;
        updatedPersonality: PersonalityPayload;
        doc: KnowledgeDocItem;
      }>('/api/bot/survey-train', {
        method: 'POST',
        body: JSON.stringify({
          interests: surveyInterests,
          goals: surveyGoals,
          musicPreferences,
          favoriteArtists,
          preferredVibe: surveyVibe,
          slangLevel,
          humorLevel,
          depthLevel,
          customFocus,
          applyToPersonality: true,
        }),
      });
      setSurveyResult(res.calibration);
      setKnowledgeDocs((prev) => [res.doc, ...prev]);
      if (res.updatedPersonality) {
        setPersonaPreset(res.updatedPersonality.personaPreset);
        setTone(res.updatedPersonality.tone);
        setResponseLength(res.updatedPersonality.responseLength);
        setLanguage(res.updatedPersonality.language);
        setMaxHistoryMessages(res.updatedPersonality.maxHistoryMessages);
        setSystemPrompt(res.updatedPersonality.systemPrompt);
        setEnableWebSearch(true);
        const synced: PersonalityPayload = {
          ...currentPersonalityPayload,
          personaPreset: res.updatedPersonality.personaPreset,
          tone: res.updatedPersonality.tone,
          responseLength: res.updatedPersonality.responseLength,
          language: res.updatedPersonality.language,
          maxHistoryMessages: res.updatedPersonality.maxHistoryMessages,
          systemPrompt: res.updatedPersonality.systemPrompt,
          enableWebSearch: true,
        };
        lastSavedJsonRef.current = JSON.stringify(synced);
        writeLocalDraft(personalityDraftKey, synced, false);
        setAutoSaveState('saved');
      }
      setTrainNotice(
        `Updated your assistant profile from ${surveyInterests.length} topic(s) and your music taste, and saved "${res.doc.title}".`
      );
    } catch (err) {
      setSurveyError(err instanceof Error ? err.message : 'Unable to update profile right now');
    } finally {
      setSurveyTraining(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDoc(true);
    setTrainError('');
    setTrainNotice('');
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read the selected file'));
        reader.readAsDataURL(file);
      });

      const res = await apiFetch<{ doc: KnowledgeDocItem }>('/api/bot/knowledge', {
        method: 'POST',
        body: JSON.stringify({
          title: docTitle.trim() || file.name,
          fileName: file.name,
          mimeType: file.type,
          base64Data,
        }),
      });
      setKnowledgeDocs((prev) => [res.doc, ...prev]);
      setDocTitle('');
      setTrainNotice(
        `Trained on "${res.doc.fileName}" (${res.doc.charCount.toLocaleString()} chars extracted). Test it in your Sandbox!`
      );
    } catch (err) {
      setTrainError(err instanceof Error ? err.message : 'Failed to process file');
    } finally {
      setUploadingDoc(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handlePasteTrainingSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!docRawText.trim()) return;
    setUploadingDoc(true);
    setTrainError('');
    setTrainNotice('');
    try {
      const fileName = docFileName.trim() || 'notes.md';
      const res = await apiFetch<{ doc: KnowledgeDocItem }>('/api/bot/knowledge', {
        method: 'POST',
        body: JSON.stringify({
          title: docTitle.trim() || fileName,
          fileName,
          rawText: docRawText,
        }),
      });
      setKnowledgeDocs((prev) => [res.doc, ...prev]);
      setDocTitle('');
      setDocRawText('');
      setTrainNotice(`Saved "${res.doc.title}" (${res.doc.charCount.toLocaleString()} chars) into your bot's memory!`);
    } catch (err) {
      setTrainError(err instanceof Error ? err.message : 'Unable to save training notes');
    } finally {
      setUploadingDoc(false);
    }
  }

  async function removeKnowledgeDoc(id: string) {
    setTrainError('');
    try {
      await apiFetch(`/api/bot/knowledge/${id}`, { method: 'DELETE' });
      setKnowledgeDocs((prev) => prev.filter((d) => d.id !== id));
      setTrainNotice('Training item removed.');
    } catch (err) {
      setTrainError(err instanceof Error ? err.message : 'Unable to delete training item');
    }
  }

  async function runSandboxTest(messageOverride?: string) {
    const msg = (messageOverride ?? testInput).trim();
    if (!msg) return;
    if (messageOverride) setTestInput(messageOverride);
    setTestingAi(true);
    setTestError('');
    setTestResult(null);
    try {
      const res = await apiFetch<{
        reply: string;
        providerName: string;
        model: string;
        totalTokens: number;
        toolUsed?: string;
        mediaUrl?: string;
      }>('/api/bot/test', {
        method: 'POST',
        body: JSON.stringify({ message: msg }),
      });
      setTestResult(res);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'AI test failed');
    } finally {
      setTestingAi(false);
    }
  }

  async function checkPaymentStatus(paymentId: string) {
    try {
      const check = await apiFetch<{ payment: PaymentItem; botReconnected?: boolean }>(
        `/api/payments/${paymentId}`
      );
      if (check.payment.status === 'CONFIRMED') {
        stopPayPoll();
        setPayingPlanId(null);
        setPayNotice(
          check.botReconnected
            ? `Payment confirmed (Receipt: ${check.payment.receiptNumber})! Your plan is active and your bot reconnected automatically.`
            : `Payment confirmed (Receipt: ${check.payment.receiptNumber})! Your subscription is active automatically.`
        );
        void loadWorkspace();
      } else if (check.payment.status === 'TIMEOUT' || check.payment.status === 'FAILED') {
        stopPayPoll();
        setPayingPlanId(null);
        setPayNotice(
          'Payment did not complete within 2 minutes. If you entered your M-Pesa PIN, tap Verify M-Pesa in your payment history below.'
        );
        void loadWorkspace();
      }
    } catch {
      // continue polling
    }
  }

  async function initiatePayment(plan: Plan) {
    stopPayPoll();
    setPayingPlanId(plan.id);
    const isFree = plan.priceKes <= 0;
    setPayNotice(
      isFree
        ? `Activating ${plan.name}...`
        : 'Sending M-Pesa prompt to your phone — pay via M-Pesa to get reconnected instantly...'
    );
    try {
      const res = await apiFetch<{
        paymentId?: string;
        freeActivated?: boolean;
        message?: string;
      }>('/api/payments/initiate', {
        method: 'POST',
        body: JSON.stringify({ planId: plan.id, phone: mpesaPhone }),
      });

      if (res.freeActivated || isFree) {
        setPayingPlanId(null);
        setPayNotice(res.message || `${plan.name} activated immediately!`);
        void loadWorkspace();
        return;
      }

      setPayNotice('M-Pesa prompt sent! Approve on your phone to get reconnected instantly...');

      if (res.paymentId) {
        const payId = res.paymentId;
        payPollRef.current = setInterval(() => {
          void checkPaymentStatus(payId);
        }, 3000);
      }
    } catch (err) {
      setPayingPlanId(null);
      setPayNotice(err instanceof Error ? err.message : 'Unable to initiate payment');
    }
  }

  async function sendWhatsAppReply(e: React.FormEvent) {
    e.preventDefault();
    const target = (selectedContact === '__new__' ? newRecipient : selectedContact).trim();
    const text = replyText.trim();
    if (!target || !text) return;
    setSendingMsg(true);
    setMsgError('');
    try {
      const res = await apiFetch<{ ok: boolean; remoteJid: string }>('/api/messages/send', {
        method: 'POST',
        body: JSON.stringify({ to: target, text }),
      });
      setReplyText('');
      if (res.remoteJid) {
        setSelectedContact(res.remoteJid);
        setNewRecipient('');
      }
      await loadMessages();
    } catch (err) {
      setMsgError(err instanceof Error ? err.message : 'Unable to send WhatsApp message');
    } finally {
      setSendingMsg(false);
    }
  }

  if (loadingWorkspace) {
    return (
      <NeonBootLoader
        label="Loading your workspace..."
        sublabel="Syncing WhatsApp status, notes, and billing"
      />
    );
  }

  const navItems: Array<{ key: TabKey; label: string; shortLabel: string; icon: React.ReactNode }> = [
    { key: 'whatsapp', label: 'WhatsApp Link', shortLabel: 'WhatsApp', icon: <MessageSquare className="h-4 w-4" /> },
    { key: 'ai', label: 'Style & Replies', shortLabel: 'Style', icon: <Sparkles className="h-4 w-4" /> },
    { key: 'train', label: 'Training & Survey', shortLabel: 'Training', icon: <BookOpen className="h-4 w-4" /> },
    { key: 'activity', label: 'Messages', shortLabel: 'Messages', icon: <Activity className="h-4 w-4" /> },
    { key: 'billing', label: 'Billing & Plans', shortLabel: 'Billing', icon: <CreditCard className="h-4 w-4" /> },
  ];

  const filteredMessages = recentMessages.filter((m) => {
    if (msgFilter !== 'all' && m.direction !== msgFilter) return false;
    if (msgQuery.trim()) {
      const q = msgQuery.toLowerCase();
      return (
        m.content.toLowerCase().includes(q) ||
        m.remoteJid.toLowerCase().includes(q) ||
        formatContactLabel(m.remoteJid).label.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const conversationThreads = (() => {
    const map = new Map<
      string,
      {
        remoteJid: string;
        label: string;
        isGroup: boolean;
        lastMessage: RecentMessage;
        count: number;
      }
    >();
    for (const m of recentMessages) {
      const existing = map.get(m.remoteJid);
      const formatted = formatContactLabel(m.remoteJid);
      if (!existing) {
        map.set(m.remoteJid, {
          remoteJid: m.remoteJid,
          label: formatted.label,
          isGroup: formatted.isGroup,
          lastMessage: m,
          count: 1,
        });
      } else {
        existing.count += 1;
        if (m.createdAt > existing.lastMessage.createdAt) {
          existing.lastMessage = m;
        }
      }
    }
    const list = [...map.values()].sort((a, b) =>
      b.lastMessage.createdAt.localeCompare(a.lastMessage.createdAt)
    );
    if (!msgQuery.trim()) return list;
    const q = msgQuery.toLowerCase();
    return list.filter(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        t.remoteJid.toLowerCase().includes(q) ||
        t.lastMessage.content.toLowerCase().includes(q)
    );
  })();

  const activeThreadContact =
    selectedContact || conversationThreads[0]?.remoteJid || '__new__';

  const activeThreadMessages = recentMessages
    .filter((m) => m.remoteJid === activeThreadContact)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const aiReadyLabel =
    activeProviderCount > 0
      ? `${activeProviderCount} AI engine${activeProviderCount > 1 ? 's' : ''} active`
      : builtInAiReady
        ? 'Built-in AI engine ready'
        : 'Waiting for admin to enable AI engines';

  const availableOpenRouterChips = QUICK_OPENROUTER_SLUGS.filter((slug) =>
    models.some((m) => m.id === slug)
  );

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-[#000000] text-zinc-100 lg:flex-row">
      {/* Subtle 3D Ultimate Bot Logo Ambient Backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <img
          src={bot3dBackdrop}
          alt=""
          className="h-full w-full object-cover object-center opacity-[0.09] mix-blend-screen"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/75 to-black" />
      </div>

      {/* Desktop Frosted Glass Sidebar */}
      <aside className="glass-panel relative z-20 hidden w-64 shrink-0 flex-col justify-between border-t-0 border-b-0 border-l-0 p-5 lg:flex">
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <img
              src="/icon.svg"
              alt="Ultimate Bot"
              className="h-9 w-9 rounded-xl shadow-[0_0_20px_rgba(0,255,136,0.28)]"
            />
            <div>
              <span className="block font-display text-base font-semibold text-white">Ultimate Bot</span>
              <span className="text-[11px] text-[#00FF88]">Personal Workspace</span>
            </div>
          </div>

          <nav className="flex flex-col gap-1.5">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`flex items-center justify-between gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-all ${
                  tab === item.key
                    ? 'neon-glow-card text-[#00FF88]'
                    : 'text-zinc-400 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.key === 'train' && knowledgeDocs.length > 0 && (
                  <span className="rounded-md bg-[#00FF88]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#00FF88]">
                    {knowledgeDocs.length}
                  </span>
                )}
                {item.key === 'activity' && recentMessages.length > 0 && (
                  <span className="rounded-md bg-[#00A3FF]/15 px-1.5 py-0.5 font-mono text-[10px] text-[#00A3FF]">
                    {recentMessages.length}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="mt-6 space-y-3 border-t border-white/10 pt-4">
          <TextSizeControl />
          <div className="text-xs">
            <p className="truncate font-mono font-medium text-white">
              {user.phone ? `+${user.phone}` : user.fullName}
            </p>
            <p className="truncate text-[#00FF88]">Always-Online Account</p>
          </div>
          {onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="flex w-full items-center gap-2 rounded-xl border border-[#00FF88]/40 bg-[#00FF88]/10 px-3 py-2.5 text-xs font-semibold text-[#00FF88] hover:bg-[#00FF88]/20"
            >
              <ShieldCheck className="h-4 w-4" /> Admin Console
            </button>
          )}
          <a
            href={WHATSAPP_SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-zinc-300 transition-colors hover:border-[#00FF88]/40 hover:text-[#00FF88]"
          >
            <MessageCircle className="h-4 w-4 text-[#00FF88]" /> WhatsApp Help
          </a>
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-black/50 px-3 py-2.5 text-xs text-zinc-300 hover:border-red-900/60 hover:text-white"
          >
            <LogOut className="h-4 w-4" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="relative z-10 min-w-0 flex-1">
        <header className="glass-panel pt-safe sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2.5 border-x-0 border-t-0 px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/icon.svg"
              alt="Ultimate Bot"
              className="h-8 w-8 shrink-0 rounded-lg lg:hidden"
            />
            <div className="min-w-0 text-sm text-zinc-400">
              <span className="hidden sm:inline">Bot Console / </span>
              <span className="truncate font-semibold text-white">
                {navItems.find((n) => n.key === tab)?.label}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="sm:hidden">
              <TextSizeControl compact />
            </div>
            <div className="hidden sm:block lg:hidden">
              <TextSizeControl />
            </div>
            <span
              className={`hidden items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-xs sm:inline-flex ${
                autoSaveState === 'offline'
                  ? 'border-amber-500/40 bg-amber-950/30 text-amber-300'
                  : autoSaveState === 'saving'
                    ? 'border-[#00A3FF]/40 bg-[#00A3FF]/10 text-[#00A3FF]'
                    : 'border-[#00FF88]/30 bg-[#00FF88]/10 text-[#00FF88]'
              }`}
              title={
                lastAutosavedAt
                  ? `Last synced ${new Date(lastAutosavedAt).toLocaleTimeString()}`
                  : 'Changes autosave every 2s & offline'
              }
            >
              {autoSaveState === 'offline' ? (
                <Cloud className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span>
                {autoSaveState === 'offline'
                  ? 'Saved Offline'
                  : autoSaveState === 'saving'
                    ? 'Autosaving...'
                    : '2s Autosave On'}
              </span>
            </span>
            <span className="text-zinc-400">
              <span className="hidden sm:inline">Plan: </span>
              <span className="font-mono font-semibold text-[#00FF88]">
                {subStatus === 'pending_trial' ? 'FREE ACTIVE' : subStatus.replace(/_/g, ' ').toUpperCase()}
              </span>
              {subEnd ? <span className="hidden md:inline"> · Ends {new Date(subEnd).toLocaleDateString()}</span> : ''}
            </span>
            <PWAInstallButton compact />
            {onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="rounded-lg border border-[#00FF88]/30 bg-[#00FF88]/10 px-2.5 py-1.5 font-semibold text-[#00FF88] hover:bg-[#00FF88]/20 lg:hidden"
              >
                Admin
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="rounded-lg border border-white/10 px-2.5 py-1.5 text-zinc-300 hover:text-white lg:hidden"
            >
              Sign Out
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-5xl space-y-6 p-3.5 pb-28 sm:p-6 lg:pb-12">
          {tab === 'whatsapp' && (
            <div className="space-y-6">
              <WhatsAppConnectCard
                onConnectedChange={() => {
                  void loadWorkspace();
                  void loadMessages();
                }}
              />

              {/* Live WhatsApp Messages Preview right inside WhatsApp Link tab */}
              <section className="glass-card rounded-2xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
                  <div>
                    <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-white">
                      <MessageCircle className="h-4 w-4 text-[#00FF88]" /> Live WhatsApp Messages (
                      {recentMessages.length})
                    </h3>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Incoming chats and bot replies appear here automatically in real time.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void loadMessages()}
                      className="rounded-lg border border-white/10 bg-black/50 p-2 text-zinc-300 hover:border-[#00FF88] hover:text-[#00FF88]"
                      aria-label="Refresh live messages"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('activity')}
                      className="rounded-xl border border-[#00FF88]/40 bg-[#00FF88]/10 px-3.5 py-1.5 text-xs font-semibold text-[#00FF88] hover:bg-[#00FF88] hover:text-black"
                    >
                      Open Inbox &amp; Reply
                    </button>
                  </div>
                </div>

                {recentMessages.length === 0 ? (
                  <p className="py-6 text-center text-xs text-zinc-500">
                    No WhatsApp messages logged yet. Once linked, any incoming chat or bot reply will show up here automatically.
                  </p>
                ) : (
                  <div className="mt-4 space-y-2.5">
                    {recentMessages.slice(0, 5).map((m) => {
                      const who = formatContactLabel(m.remoteJid);
                      return (
                        <div
                          key={m.id}
                          onClick={() => {
                            setSelectedContact(m.remoteJid);
                            setTab('activity');
                          }}
                          className="flex cursor-pointer flex-wrap items-start justify-between gap-2 rounded-xl border border-white/10 bg-black/45 px-4 py-3 text-xs transition-colors hover:border-[#00FF88]/40"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-mono text-[10px] font-semibold uppercase ${
                                  m.direction === 'inbound' ? 'text-[#00A3FF]' : 'text-[#00FF88]'
                                }`}
                              >
                                {m.direction === 'inbound' ? 'Inbound' : 'Bot Reply'}
                              </span>
                              <span className="font-mono text-zinc-300">{who.label}</span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-zinc-200">{m.content}</p>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-zinc-500">
                            {new Date(m.createdAt).toLocaleTimeString()}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'ai' && (
            <div className="space-y-6">
              {/* Persona Presets Selector */}
              {personaPresets.length > 0 && (
                <section className="glass-card rounded-2xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3.5">
                    <div>
                      <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                        <Sparkles className="h-4 w-4 text-[#00FF88]" /> Choose a Reply Style
                      </h2>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        Pick a starting voice below, then adjust tone, model, or instructions to sound like you.
                      </p>
                    </div>
                    <span className="font-mono text-xs text-[#00FF88]">{aiReadyLabel}</span>
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {personaPresets.map((preset) => {
                      const active = personaPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyPreset(preset)}
                          className={`rounded-xl p-3.5 text-left transition-all ${
                            active
                              ? 'neon-glow-card'
                              : 'border border-white/10 bg-black/40 hover:border-[#00FF88]/40'
                          }`}
                        >
                          <p className={`text-xs font-semibold ${active ? 'text-[#00FF88]' : 'text-white'}`}>
                            {preset.name}
                          </p>
                          <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{preset.tagline}</p>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              <div className="grid gap-6 lg:grid-cols-12">
                {/* Personality Form */}
                <form
                  onSubmit={saveBotConfig}
                  className="neon-glow-card space-y-4 rounded-2xl p-6 lg:col-span-7"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
                    <div>
                      <h2 className="font-display text-base font-semibold text-white">
                        Assistant Setup
                      </h2>
                      <p className="text-xs text-zinc-400">
                        {autoSaveState === 'offline'
                          ? 'Saved locally offline — auto-syncs when reconnected.'
                          : autoSaveState === 'saving'
                            ? 'Autosaving changes...'
                            : 'Changes save automatically every 2 seconds.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEmergencyStop((v) => !v)}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold ${
                        emergencyStop
                          ? 'bg-red-600 text-white'
                          : 'border border-white/15 bg-black/50 text-zinc-300 hover:border-red-900/60'
                      }`}
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {emergencyStop ? 'Replies Paused' : 'Pause All Replies'}
                    </button>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-400">Bot Display Name</label>
                      <input
                        value={botName}
                        onChange={(e) => setBotName(e.target.value)}
                        className="glass-input w-full rounded-xl px-3.5 py-2 text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-400">AI Model (OpenRouter / Pool)</label>
                      <select
                        value={modelId}
                        onChange={(e) => setModelId(e.target.value)}
                        className="glass-input w-full rounded-xl px-3 py-2 text-sm text-white"
                      >
                        <option value="auto">Auto (Best Active AI Engine)</option>
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name || m.id}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {availableOpenRouterChips.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-zinc-400">Quick Models:</span>
                      {availableOpenRouterChips.map((slug) => (
                        <button
                          key={slug}
                          type="button"
                          onClick={() => setModelId(slug)}
                          className={`rounded-lg px-2 py-1 font-mono text-[10px] transition-colors ${
                            modelId === slug
                              ? 'bg-[#00FF88] font-semibold text-black'
                              : 'border border-white/10 bg-black/50 text-zinc-300 hover:border-[#00FF88]/50'
                          }`}
                        >
                          {slug}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-400">Reply Tone</label>
                      <select
                        value={tone}
                        onChange={(e) => setTone(e.target.value)}
                        className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value="professional">Professional</option>
                        <option value="friendly">Friendly &amp; Fun</option>
                        <option value="concise">Short &amp; Direct</option>
                        <option value="sales">Sales &amp; Bookings</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-400">Language</label>
                      <select
                        value={language}
                        onChange={(e) => setLanguage(e.target.value)}
                        className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value="Auto-detect">Auto-detect</option>
                        <option value="English">English</option>
                        <option value="Swahili">Swahili</option>
                        <option value="English & Swahili">English + Swahili</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-400">Reply Length</label>
                      <select
                        value={responseLength}
                        onChange={(e) =>
                          setResponseLength(e.target.value as 'concise' | 'balanced' | 'detailed')
                        }
                        className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value="concise">Concise</option>
                        <option value="balanced">Balanced</option>
                        <option value="detailed">Detailed</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">Business Instructions</label>
                    <textarea
                      rows={4}
                      value={systemPrompt}
                      onChange={(e) => setSystemPrompt(e.target.value)}
                      placeholder="Describe your products, prices, working hours, delivery areas, or fun personality traits..."
                      className="glass-input w-full rounded-xl p-3 text-sm text-white"
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-xs text-zinc-400">
                        Custom Footer Signature (Optional)
                      </label>
                      <input
                        value={signature}
                        onChange={(e) => setSignature(e.target.value)}
                        placeholder="e.g. Reply !help for commands"
                        className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-600"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-400">Command Prefix</label>
                      <select
                        value={commandPrefix}
                        onChange={(e) => setCommandPrefix(e.target.value)}
                        className="glass-input w-full rounded-xl px-3 py-2 font-mono text-xs text-white"
                      >
                        <option value="!">! (e.g. !search)</option>
                        <option value="/">/ (e.g. /search)</option>
                        <option value=".">. (e.g. .search)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">
                      First-Time Greeting (Optional)
                    </label>
                    <input
                      value={welcomeMessage}
                      onChange={(e) => setWelcomeMessage(e.target.value)}
                      placeholder="e.g. Karibu! Ask about our catalog or type !search to look up anything."
                      className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-600"
                    />
                  </div>

                  {/* Skill Toggles */}
                  <div className="grid gap-2.5 rounded-xl border border-white/10 bg-black/40 p-3.5 sm:grid-cols-2">
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200">
                      <input
                        type="checkbox"
                        checked={enableWebSearch}
                        onChange={(e) => setEnableWebSearch(e.target.checked)}
                        className="accent-[#00FF88]"
                      />
                      <Globe className="h-3.5 w-3.5 text-[#00FF88]" />
                      Live Web Search ({commandPrefix}search)
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200">
                      <input
                        type="checkbox"
                        checked={enableUrlDownload}
                        onChange={(e) => setEnableUrlDownload(e.target.checked)}
                        className="accent-[#00FF88]"
                      />
                      <Download className="h-3.5 w-3.5 text-[#00FF88]" />
                      Link &amp; Media Helper ({commandPrefix}dl)
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200">
                      <input
                        type="checkbox"
                        checked={enableGroupReplies}
                        onChange={(e) => setEnableGroupReplies(e.target.checked)}
                        className="accent-[#00FF88]"
                      />
                      <Users className="h-3.5 w-3.5 text-[#00FF88]" />
                      Reply in WhatsApp Groups
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200">
                      <input
                        type="checkbox"
                        checked={autoReplyEnabled}
                        onChange={(e) => setAutoReplyEnabled(e.target.checked)}
                        className="accent-[#00FF88]"
                      />
                      <Bot className="h-3.5 w-3.5 text-[#00FF88]" />
                      Auto-Reply to Direct Chats
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                    <div className="flex items-center gap-2 text-xs text-zinc-400">
                      <span>Chat memory:</span>
                      <input
                        type="number"
                        min={2}
                        max={30}
                        value={maxHistoryMessages}
                        onChange={(e) => setMaxHistoryMessages(Number(e.target.value))}
                        className="glass-input w-16 rounded-lg px-2 py-1 text-center font-mono text-xs text-white"
                      />
                      <span>msgs</span>
                    </div>
                    <button
                      type="submit"
                      disabled={savingConfig}
                      className="neon-glow-btn whitespace-nowrap rounded-xl bg-[#00FF88] px-5 py-2.5 text-xs font-semibold text-black disabled:opacity-50"
                    >
                      {savingConfig ? 'Saving...' : 'Save Settings'}
                    </button>
                  </div>

                  {configNotice && <p className="text-xs text-[#00FF88]">{configNotice}</p>}
                  {configError && <p className="text-xs text-red-400">{configError}</p>}
                </form>

                {/* Live Markdown Sandbox */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runSandboxTest();
                  }}
                  className="glass-card flex flex-col justify-between space-y-4 rounded-2xl p-6 lg:col-span-5"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                      <h2 className="font-display text-base font-semibold text-white">Preview Chat</h2>
                      <span className="font-mono text-[11px] text-[#00FF88]">
                        {knowledgeDocs.length} Docs Loaded
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      Test normal questions, your uploaded PDF/code docs,{' '}
                      <span className="font-mono text-zinc-200">{commandPrefix}search</span>, or{' '}
                      <span className="font-mono text-zinc-200">{commandPrefix}dl &lt;url&gt;</span>.
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {SANDBOX_PROMPTS.map((sample) => (
                        <button
                          key={sample}
                          type="button"
                          onClick={() => void runSandboxTest(sample)}
                          className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-300 transition-colors hover:border-[#00FF88]/50 hover:text-[#00FF88]"
                        >
                          {sample.length > 26 ? `${sample.slice(0, 26)}…` : sample}
                        </button>
                      ))}
                    </div>

                    <textarea
                      rows={3}
                      placeholder={`Try asking a question or type ${commandPrefix}search Nairobi weather...`}
                      value={testInput}
                      onChange={(e) => setTestInput(e.target.value)}
                      className="glass-input w-full rounded-xl p-3 text-sm text-white"
                    />
                    <button
                      type="submit"
                      disabled={testingAi || !testInput.trim()}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#00FF88]/40 bg-black/50 py-2.5 text-xs font-semibold text-[#00FF88] transition-colors hover:bg-[#00FF88] hover:text-black disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" /> {testingAi ? 'Running Bot...' : 'Test Bot Reply'}
                    </button>
                  </div>

                  <div className="min-h-48 space-y-2.5 rounded-xl border border-white/10 bg-black/60 p-4 text-xs">
                    {testError && <p className="text-red-400">{testError}</p>}
                    {testResult ? (
                      <>
                        {testResult.toolUsed && (
                          <p className="font-mono text-[11px] text-[#00A3FF]">
                            Skill triggered: {testResult.toolUsed}
                          </p>
                        )}
                        <MarkdownRenderer content={testResult.reply} className="text-zinc-200" />
                        {testResult.mediaUrl && (
                          <a
                            href={testResult.mediaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#00FF88] hover:underline"
                          >
                            <ExternalLink className="h-3 w-3" /> Open extracted media link
                          </a>
                        )}
                        <p className="border-t border-white/10 pt-2 font-mono text-[11px] text-zinc-500">
                          {testResult.providerName} · {testResult.model} · {testResult.totalTokens} tokens
                        </p>
                      </>
                    ) : (
                      !testError && (
                        <p className="text-zinc-500">Your formatted bot preview response will appear here.</p>
                      )
                    )}
                  </div>
                </form>
              </div>

              <div className="glass-card rounded-2xl p-5 text-xs text-zinc-400">
                <p className="flex items-center gap-1.5 font-semibold text-white">
                  <HelpCircle className="h-3.5 w-3.5 text-[#00FF88]" /> WhatsApp Commands Cheat Sheet
                </p>
                <p className="mt-1.5 leading-relaxed">
                  Anyone chatting with your bot can type <span className="font-mono text-zinc-200">{commandPrefix}help</span>{' '}
                  for commands, <span className="font-mono text-zinc-200">{commandPrefix}persona</span> to see your
                  bot&apos;s profile, <span className="font-mono text-zinc-200">{commandPrefix}search &lt;topic&gt;</span>{' '}
                  for live web info, or <span className="font-mono text-zinc-200">{commandPrefix}dl &lt;url&gt;</span>{' '}
                  to inspect links and extract downloadable media.
                </p>
              </div>
            </div>
          )}

          {/* TAB 3: TRAINING & SURVEY — TOPICS + MUSIC PREFERENCES + PDFs/CODE */}
          {tab === 'train' && (
            <div className="space-y-6">
              {/* Topic & Music Style Survey Trainer */}
              <section className="neon-glow-card space-y-5 rounded-2xl p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#00FF88]">
                      Topic &amp; Music Style Setup
                    </p>
                    <h2 className="mt-0.5 flex items-center gap-2 font-display text-lg font-semibold text-white">
                      <SlidersHorizontal className="h-4 w-4 text-[#00FF88]" /> Tailor Your Assistant From Topics &amp; Music Taste
                    </h2>
                    <p className="mt-1 text-xs text-zinc-400">
                      Pick the topics you cover and the music that matches your brand. We look up fresh context
                      online, tune your tone and reply rhythm, and save a summary note to your assistant&apos;s memory.
                    </p>
                  </div>
                  <span className="rounded-lg border border-white/10 bg-black/50 px-2.5 py-1 font-mono text-[11px] text-zinc-300">
                    {surveyInterests.length} / 8 topics · {musicPreferences.length} genres
                  </span>
                </div>

                <form onSubmit={runSurveyTrain} className="space-y-5">
                  <div>
                    <p className="mb-2 text-xs font-semibold text-white">1. Topics You Cover</p>
                    <div className="flex flex-wrap gap-2">
                      {Array.from(new Set([...SURVEY_INTEREST_OPTIONS, ...surveyInterests])).map((topic) => {
                        const selected = surveyInterests.includes(topic);
                        return (
                          <button
                            key={topic}
                            type="button"
                            onClick={() => toggleSurveyInterest(topic)}
                            className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-all ${
                              selected
                                ? 'bg-[#00FF88] font-semibold text-black shadow-[0_0_16px_rgba(0,255,136,0.28)]'
                                : 'border border-white/10 bg-black/45 text-zinc-300 hover:border-[#00FF88]/50'
                            }`}
                          >
                            {topic}
                          </button>
                        );
                      })}
                    </div>

                    <div className="mt-3 flex gap-2">
                      <input
                        value={customTopicInput}
                        onChange={(e) => setCustomTopicInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addCustomSurveyInterest();
                          }
                        }}
                        placeholder="Add your own topic (e.g. Nairobi Sneakers, Solar Kits, Catering)..."
                        className="glass-input flex-1 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-600"
                      />
                      <button
                        type="button"
                        onClick={addCustomSurveyInterest}
                        className="rounded-xl border border-[#00FF88]/40 bg-[#00FF88]/10 px-3.5 py-2 text-xs font-semibold text-[#00FF88] hover:bg-[#00FF88] hover:text-black"
                      >
                        + Add Topic
                      </button>
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-semibold text-white">2. Main Goals</p>
                    <div className="flex flex-wrap gap-2">
                      {SURVEY_GOAL_OPTIONS.map((goal) => {
                        const selected = surveyGoals.includes(goal);
                        return (
                          <button
                            key={goal}
                            type="button"
                            onClick={() => toggleSurveyGoal(goal)}
                            className={`rounded-xl px-3 py-1.5 text-xs transition-all ${
                              selected
                                ? 'border border-[#00A3FF] bg-[#00A3FF]/15 font-semibold text-[#00A3FF]'
                                : 'border border-white/10 bg-black/45 text-zinc-300 hover:border-white/25'
                            }`}
                          >
                            {goal}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Step 3: Music Preferences that shape persona */}
                  <div className="space-y-3 rounded-xl border border-white/10 bg-black/40 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex items-center gap-2 text-xs font-semibold text-white">
                        <Music className="h-3.5 w-3.5 text-[#00FF88]" /> 3. Music Preferences (Determines Voice &amp; Rhythm)
                      </p>
                      <span className="text-[11px] text-zinc-400">Up to 6 styles</span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {MUSIC_GENRE_OPTIONS.map((genre) => {
                        const picked = musicPreferences.includes(genre);
                        return (
                          <button
                            key={genre}
                            type="button"
                            onClick={() => toggleMusicPreference(genre)}
                            className={`rounded-xl px-3 py-1.5 text-xs transition-all ${
                              picked
                                ? 'border border-[#00FF88] bg-[#00FF88]/15 font-semibold text-[#00FF88]'
                                : 'border border-white/10 bg-black/50 text-zinc-300 hover:border-[#00FF88]/40'
                            }`}
                          >
                            {genre}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid gap-3 pt-1 sm:grid-cols-2 sm:items-center">
                      <input
                        value={favoriteArtists}
                        onChange={(e) => setFavoriteArtists(e.target.value)}
                        placeholder="Favorite artists or mood (optional, e.g. Sauti Sol, Burna Boy, Frank Ocean)"
                        className="glass-input rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-zinc-600"
                      />
                      <div className="rounded-xl border border-white/10 bg-black/55 px-3 py-2 text-[11px] text-zinc-300">
                        <span className="font-semibold text-[#00FF88]">Matched Voice: </span>
                        {previewMusicPersona(musicPreferences, favoriteArtists)}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-4">
                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-300">Starting Style</label>
                      <select
                        value={surveyVibe}
                        onChange={(e) => setSurveyVibe(e.target.value)}
                        className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
                      >
                        <option value="auto">Auto-match from music &amp; topics</option>
                        {personaPresets.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="rounded-xl border border-white/10 bg-black/40 p-3">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-zinc-400">Casualness</span>
                        <span className="font-mono text-[#00FF88]">{slangLevel}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={slangLevel}
                        onChange={(e) => setSlangLevel(Number(e.target.value))}
                        className="mt-2 w-full accent-[#00FF88]"
                      />
                    </div>

                    <div className="rounded-xl border border-white/10 bg-black/40 p-3">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-zinc-400">Playfulness</span>
                        <span className="font-mono text-[#00FF88]">{humorLevel}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={humorLevel}
                        onChange={(e) => setHumorLevel(Number(e.target.value))}
                        className="mt-2 w-full accent-[#00FF88]"
                      />
                    </div>

                    <div className="rounded-xl border border-white/10 bg-black/40 p-3">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-zinc-400">Answer Detail</span>
                        <span className="font-mono text-[#00A3FF]">{depthLevel}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={depthLevel}
                        onChange={(e) => setDepthLevel(Number(e.target.value))}
                        className="mt-2 w-full accent-[#00A3FF]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row">
                    <input
                      value={customFocus}
                      onChange={(e) => setCustomFocus(e.target.value)}
                      placeholder="Optional shop or brand focus (e.g. 'Nairobi sneaker store, KES 3,500, same-day delivery')..."
                      className="glass-input flex-1 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-600"
                    />
                    <button
                      type="submit"
                      disabled={surveyTraining || surveyInterests.length === 0}
                      className="neon-glow-btn inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#00FF88] px-5 py-2.5 text-xs font-semibold text-black disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {surveyTraining ? 'Researching & Updating...' : 'Research Topics & Update Style'}
                    </button>
                  </div>
                </form>

                {surveyError && (
                  <p className="rounded-xl border border-red-900/60 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-400">
                    {surveyError}
                  </p>
                )}

                {surveyResult && (
                  <div className="space-y-4 rounded-xl border border-[#00FF88]/30 bg-black/60 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                      <span className="font-semibold text-[#00FF88]">
                        Updated Assistant Profile ({surveyResult.engineUsed})
                      </span>
                      <span className="font-mono text-[11px] text-zinc-400">
                        Style: {surveyResult.recommendedPreset} · Tone: {surveyResult.recommendedTone} · Memory:{' '}
                        {surveyResult.recommendedHistoryMessages} msgs
                      </span>
                    </div>

                    {surveyResult.musicPersonaSummary && (
                      <p className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-zinc-200">
                        <span className="font-semibold text-[#00FF88]">Music Profile: </span>
                        {surveyResult.musicPersonaSummary}
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                      {[
                        { label: 'Warmth', val: surveyResult.metrics.energyScore },
                        { label: 'Playfulness', val: surveyResult.metrics.witScore },
                        { label: 'Detail Level', val: surveyResult.metrics.researchDepth },
                        { label: 'Sales Focus', val: surveyResult.metrics.salesFocus },
                        { label: 'Music Fit', val: surveyResult.metrics.musicMatchScore ?? 85 },
                      ].map((stat) => (
                        <div key={stat.label} className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5">
                          <div className="flex justify-between text-[11px]">
                            <span className="text-zinc-400">{stat.label}</span>
                            <span className="font-mono font-semibold text-[#00FF88]">{stat.val}%</span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                            <div
                              className="h-full rounded-full bg-[#00FF88]"
                              style={{ width: `${stat.val}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {surveyResult.researchedSources.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-zinc-300">Sources Checked:</p>
                        <div className="flex flex-wrap gap-2">
                          {surveyResult.researchedSources.slice(0, 6).map((src, i) => (
                            <a
                              key={`${src.url}-${i}`}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/50 px-2.5 py-1 text-[11px] text-[#00A3FF] hover:border-[#00A3FF]"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span className="max-w-[180px] truncate">{src.title}</span>
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>

              <div className="grid gap-6 lg:grid-cols-12">
                <section className="neon-glow-card overflow-hidden rounded-2xl lg:col-span-5">
                  <div className="relative h-44 w-full border-b border-white/10">
                    <img
                      src={aiTrainingCore}
                      alt="Train AI with PDFs and Source Code"
                      className="h-full w-full object-cover object-center"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-transparent" />
                    <div className="absolute inset-x-5 bottom-3.5 flex items-center justify-between">
                      <div>
                        <p className="text-[11px] font-semibold text-[#00FF88]">Knowledge Base</p>
                        <h2 className="font-display text-base font-semibold text-white">
                          Upload PDFs, Code or Docs
                        </h2>
                      </div>
                      <img src="/icon.svg" alt="" className="h-8 w-8 rounded-lg" />
                    </div>
                  </div>

                  <div className="space-y-4 p-6 text-xs">
                    <p className="leading-relaxed text-zinc-300">
                      Teach your bot your prices, catalog PDFs, TypeScript/Python/JSON codebases, or Markdown FAQs.
                      Uploaded knowledge is automatically searched when customers chat on WhatsApp or in the Sandbox.
                    </p>

                    <div>
                      <label className="mb-1.5 block text-zinc-400">Optional Document Title</label>
                      <input
                        value={docTitle}
                        onChange={(e) => setDocTitle(e.target.value)}
                        placeholder="e.g. 2026 Price Catalog or API Guide"
                        className="glass-input w-full rounded-xl px-3.5 py-2 text-xs text-white"
                      />
                    </div>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.txt,.md,.mdx,.csv,.json,.ts,.tsx,.js,.jsx,.py,.sql,.html,.css,.yml,.yaml,.sh"
                      onChange={(e) => void handleFileSelect(e)}
                      className="hidden"
                    />

                    <button
                      type="button"
                      disabled={uploadingDoc}
                      onClick={() => fileInputRef.current?.click()}
                      className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#00FF88]/50 bg-[#00FF88]/[0.06] px-4 py-6 text-center transition-colors hover:bg-[#00FF88]/10 disabled:opacity-50"
                    >
                      <Upload className="h-6 w-6 text-[#00FF88]" />
                      <span className="font-semibold text-white">
                        {uploadingDoc ? 'Extracting Knowledge...' : 'Tap to Upload PDF, Code or Markdown'}
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        Max 4.5 MB · Supports .pdf, .ts, .py, .js, .json, .sql, .md, .txt
                      </span>
                    </button>

                    {trainNotice && (
                      <p className="rounded-xl border border-[#00FF88]/40 bg-[#00FF88]/10 px-3.5 py-2.5 text-[#00FF88]">
                        {trainNotice}
                      </p>
                    )}
                    {trainError && (
                      <p className="rounded-xl border border-red-900/60 bg-red-950/35 px-3.5 py-2.5 text-red-400">
                        {trainError}
                      </p>
                    )}
                  </div>
                </section>

                {/* Paste Code / Markdown / Notes Directly */}
                <form
                  onSubmit={handlePasteTrainingSubmit}
                  className="glass-card flex flex-col justify-between space-y-4 rounded-2xl p-6 lg:col-span-7"
                >
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                      <div>
                        <h3 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                          <Code2 className="h-4 w-4 text-[#00A3FF]" /> Or Paste Code, Markdown &amp; FAQs
                        </h3>
                        <p className="mt-0.5 text-xs text-zinc-400">
                          Great for fast price lists, product scripts, jokes, or code snippets.
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-zinc-400">
                        {knowledgeDocs.length} / 15 docs
                      </span>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs text-zinc-400">Label / Title</label>
                        <input
                          value={docTitle}
                          onChange={(e) => setDocTitle(e.target.value)}
                          placeholder="e.g. Delivery Rules & Prices"
                          className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-zinc-400">File Type Extension</label>
                        <select
                          value={docFileName}
                          onChange={(e) => setDocFileName(e.target.value)}
                          className="glass-input w-full rounded-xl px-3 py-2 font-mono text-xs text-white"
                        >
                          <option value="notes.md">Markdown (.md)</option>
                          <option value="snippet.ts">TypeScript (.ts)</option>
                          <option value="script.py">Python (.py)</option>
                          <option value="catalog.json">JSON (.json)</option>
                          <option value="faq.txt">Plain Text (.txt)</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs text-zinc-400">Training Content</label>
                      <textarea
                        rows={8}
                        value={docRawText}
                        onChange={(e) => setDocRawText(e.target.value)}
                        placeholder={`Paste your FAQ, product prices, or source code here...\n\nExample:\n# Glow Kit Prices\n- 3-Piece Glow Kit: KES 2,850\n- Westlands Delivery: KES 200`}
                        className="glass-input w-full rounded-xl p-3 font-mono text-xs text-white placeholder:text-zinc-600"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={uploadingDoc || docRawText.trim().length < 10}
                    className="neon-glow-btn inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#00FF88] py-2.5 text-xs font-semibold text-black disabled:opacity-45"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {uploadingDoc ? 'Saving Training Note...' : 'Add to Bot Memory'}
                  </button>
                </form>
              </div>

              {/* Uploaded Knowledge List */}
              <section className="glass-card rounded-2xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-white">
                      Trained Knowledge Files ({knowledgeDocs.length})
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Your bot automatically references these files when answering WhatsApp chats.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('ai')}
                    className="rounded-xl border border-[#00FF88]/40 px-3 py-1.5 text-xs font-semibold text-[#00FF88] hover:bg-[#00FF88] hover:text-black"
                  >
                    Test in Sandbox →
                  </button>
                </div>

                {knowledgeDocs.length === 0 ? (
                  <p className="py-8 text-center text-xs text-zinc-500">
                    No training files uploaded yet. Add a PDF, code snippet, or FAQ above!
                  </p>
                ) : (
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    {knowledgeDocs.map((doc) => (
                      <div
                        key={doc.id}
                        className="flex flex-col justify-between gap-2.5 rounded-xl border border-white/10 bg-black/50 p-4 text-xs"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              {doc.docType === 'code' ? (
                                <Code2 className="h-3.5 w-3.5 shrink-0 text-[#00A3FF]" />
                              ) : (
                                <FileText className="h-3.5 w-3.5 shrink-0 text-[#00FF88]" />
                              )}
                              <p className="truncate font-semibold text-white">{doc.title}</p>
                            </div>
                            <p className="mt-1 font-mono text-[11px] text-zinc-400">
                              {doc.docType.toUpperCase()} · {doc.charCount.toLocaleString()} chars ·{' '}
                              {new Date(doc.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void removeKnowledgeDoc(doc.id)}
                            aria-label={`Delete ${doc.title}`}
                            className="shrink-0 rounded-lg border border-red-900/60 p-1.5 text-red-400 hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <p className="line-clamp-2 rounded-lg bg-white/[0.03] p-2 font-mono text-[11px] text-zinc-400">
                          {doc.preview}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === 'activity' && (
            <section className="glass-card rounded-2xl p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    WhatsApp Messages ({recentMessages.length})
                  </h2>
                  <p className="text-sm text-zinc-400">
                    Live incoming chats, AI replies, and manual WhatsApp replies synced 24/7.
                  </p>
                </div>
                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <div className="flex rounded-xl border border-white/10 bg-black/50 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setMsgViewMode('threads')}
                      className={`min-h-[36px] rounded-lg px-3 py-1 font-semibold transition-colors ${
                        msgViewMode === 'threads' ? 'bg-[#00FF88] text-black' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Chats
                    </button>
                    <button
                      type="button"
                      onClick={() => setMsgViewMode('table')}
                      className={`min-h-[36px] rounded-lg px-3 py-1 font-semibold transition-colors ${
                        msgViewMode === 'table' ? 'bg-[#00FF88] text-black' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      All Log
                    </button>
                  </div>
                  <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-initial">
                    <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-zinc-500" />
                    <input
                      value={msgQuery}
                      onChange={(e) => setMsgQuery(e.target.value)}
                      placeholder="Filter messages or number..."
                      className="glass-input w-full rounded-xl py-2 pr-3 pl-9 text-sm text-white"
                    />
                  </div>
                  {msgViewMode === 'table' && (
                    <select
                      value={msgFilter}
                      onChange={(e) => setMsgFilter(e.target.value as 'all' | 'inbound' | 'outbound')}
                      className="glass-input min-h-[38px] rounded-xl px-3 py-1.5 text-sm text-white"
                    >
                      <option value="all">All</option>
                      <option value="inbound">Inbound</option>
                      <option value="outbound">Outbound</option>
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => void loadMessages()}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-black/50 text-zinc-300 hover:border-[#00FF88] hover:text-[#00FF88]"
                    aria-label="Refresh messages"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {msgViewMode === 'threads' ? (
                <div className="mt-5 grid gap-4 lg:grid-cols-12">
                  {/* Conversation List */}
                  <div className="space-y-2.5 lg:col-span-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Conversations ({conversationThreads.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedContact('__new__');
                          setMsgError('');
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#00FF88]/40 bg-[#00FF88]/10 px-3 py-1 text-xs font-semibold text-[#00FF88] hover:bg-[#00FF88] hover:text-black"
                      >
                        <Plus className="h-3.5 w-3.5" /> New Chat
                      </button>
                    </div>

                    <div className="max-h-[220px] space-y-2 overflow-y-auto pr-1 lg:max-h-[440px]">
                      {conversationThreads.length === 0 ? (
                        <div className="rounded-xl border border-white/10 bg-black/40 p-5 text-center text-sm text-zinc-400">
                          <p>No conversations yet.</p>
                          {waStatus !== 'connected' && (
                            <button
                              type="button"
                              onClick={() => setTab('whatsapp')}
                              className="neon-glow-btn mt-3 min-h-[40px] rounded-xl bg-[#00FF88] px-4 py-2 text-xs font-semibold text-black"
                            >
                              Connect WhatsApp
                            </button>
                          )}
                        </div>
                      ) : (
                        conversationThreads.map((t) => {
                          const active = activeThreadContact === t.remoteJid;
                          return (
                            <button
                              key={t.remoteJid}
                              type="button"
                              onClick={() => {
                                setSelectedContact(t.remoteJid);
                                setMsgError('');
                              }}
                              className={`min-h-[52px] w-full rounded-xl p-3 text-left text-sm transition-all ${
                                active
                                  ? 'neon-glow-card'
                                  : 'border border-white/10 bg-black/45 hover:border-[#00FF88]/40'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-mono font-semibold text-white">{t.label}</span>
                                <span className="shrink-0 font-mono text-xs text-zinc-400">{t.count}</span>
                              </div>
                              <p className="mt-1 truncate text-xs text-zinc-400">
                                {t.lastMessage.direction === 'outbound' ? 'You: ' : ''}
                                {t.lastMessage.content}
                              </p>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Active Thread & Composer */}
                  <div className="flex flex-col justify-between rounded-xl border border-white/10 bg-black/50 p-3.5 sm:p-4 lg:col-span-8">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                      {activeThreadContact === '__new__' ? (
                        <input
                          type="tel"
                          value={newRecipient}
                          onChange={(e) => setNewRecipient(e.target.value)}
                          placeholder="Recipient WhatsApp number (e.g. 254712345678)"
                          className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-white"
                        />
                      ) : (
                        <div>
                          <p className="font-mono text-base font-semibold text-white">
                            {formatContactLabel(activeThreadContact).label}
                          </p>
                          <p className="font-mono text-xs text-zinc-500">{activeThreadContact}</p>
                        </div>
                      )}
                    </div>

                    <div className="my-4 max-h-[340px] min-h-[210px] space-y-3 overflow-y-auto pr-1 text-sm">
                      {activeThreadContact === '__new__' ? (
                        <p className="py-12 text-center text-zinc-400">
                          Enter a WhatsApp number above and type your message below to send directly.
                        </p>
                      ) : activeThreadMessages.length === 0 ? (
                        <p className="py-12 text-center text-zinc-400">No messages in this thread yet.</p>
                      ) : (
                        activeThreadMessages.map((m) => (
                          <div
                            key={m.id}
                            className={`flex ${m.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}
                          >
                            <div
                              className={`max-w-[88%] rounded-2xl px-4 py-2.5 ${
                                m.direction === 'outbound'
                                  ? 'border border-[#00FF88]/40 bg-[#00FF88]/10 text-zinc-100'
                                  : 'border border-white/10 bg-white/[0.04] text-zinc-200'
                              }`}
                            >
                              <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                              <p className="mt-1 text-right font-mono text-[11px] tabular-nums text-zinc-400">
                                {m.direction === 'outbound' ? 'Sent · ' : 'Received · '}
                                {new Date(m.createdAt).toLocaleTimeString()}
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    <form onSubmit={sendWhatsAppReply} className="space-y-2 border-t border-white/10 pt-3">
                      {msgError && (
                        <p className="rounded-lg border border-red-900/60 bg-red-950/35 px-3 py-2 text-xs text-red-400">
                          {msgError}
                        </p>
                      )}
                      <div className="flex gap-2">
                        <input
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder={
                            waStatus === 'connected'
                              ? 'Type a manual WhatsApp reply...'
                              : 'Connect WhatsApp first to send messages directly'
                          }
                          className="glass-input min-w-0 flex-1 rounded-xl px-3.5 py-2.5 text-sm text-white"
                        />
                        <button
                          type="submit"
                          disabled={
                            sendingMsg ||
                            !replyText.trim() ||
                            (activeThreadContact === '__new__' && !newRecipient.trim())
                          }
                          className="neon-glow-btn inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-[#00FF88] px-4 py-2 text-sm font-semibold text-black disabled:opacity-40"
                        >
                          <Send className="h-4 w-4" />
                          <span>{sendingMsg ? 'Sending...' : 'Send'}</span>
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              ) : filteredMessages.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-base text-zinc-400">
                    {recentMessages.length === 0
                      ? 'No messages recorded for your bot yet.'
                      : 'No messages match your filter.'}
                  </p>
                  {recentMessages.length === 0 && (
                    <button
                      type="button"
                      onClick={() => setTab('whatsapp')}
                      className="neon-glow-btn mt-4 min-h-[44px] rounded-xl bg-[#00FF88] px-5 py-2.5 text-sm font-semibold text-black"
                    >
                      Connect WhatsApp
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 text-zinc-500">
                      <tr>
                        <th className="py-2.5 pr-4">Direction</th>
                        <th className="py-2.5 pr-4">Contact</th>
                        <th className="py-2.5 pr-4">Message</th>
                        <th className="py-2.5 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredMessages.map((m) => (
                        <tr key={m.id}>
                          <td
                            className={`py-2.5 pr-4 font-mono font-medium ${
                              m.direction === 'inbound' ? 'text-[#00A3FF]' : 'text-[#00FF88]'
                            }`}
                          >
                            {m.direction.toUpperCase()}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-zinc-300">
                            {formatContactLabel(m.remoteJid).label}
                          </td>
                          <td className="py-2.5 pr-4 text-zinc-200">{m.content}</td>
                          <td className="py-2.5 text-right font-mono tabular-nums text-zinc-500">
                            {new Date(m.createdAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {tab === 'billing' && (
            <div className="space-y-6">
              <section className="neon-glow-card rounded-2xl p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-white">
                      Plans &amp; Instant M-Pesa Reconnection
                    </h2>
                    <p className="mt-0.5 text-sm text-zinc-400">
                      Your Free Plan is included automatically on signup. Pay via M-Pesa — get reconnected instantly.
                    </p>
                  </div>
                  {!lipwaConfigured && (
                    <a
                      href={WHATSAPP_SUPPORT_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-amber-300 hover:underline"
                    >
                      M-Pesa checkout activating soon · Need help? WhatsApp +254 746 100 508
                    </a>
                  )}
                </div>

                <div className="mt-4 max-w-sm">
                  <label className="mb-1.5 block text-sm text-zinc-300">
                    M-Pesa Phone Number (for paid upgrades)
                  </label>
                  <input
                    type="tel"
                    placeholder="0712345678 or 254712345678"
                    value={mpesaPhone}
                    onChange={(e) => setMpesaPhone(e.target.value)}
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-base text-white"
                  />
                </div>

                {payNotice && (
                  <p className="mt-4 rounded-xl border border-[#00FF88]/40 bg-black/60 px-4 py-3 text-sm text-[#00FF88]">
                    {payNotice}
                  </p>
                )}

                <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {plans.map((p) => {
                    const isFree = p.priceKes <= 0;
                    return (
                      <div
                        key={p.id}
                        className={`flex flex-col justify-between rounded-xl border p-4 ${
                          isFree
                            ? 'border-[#00FF88]/35 bg-[#00FF88]/[0.06]'
                            : 'border-white/10 bg-black/50'
                        }`}
                      >
                        <div>
                          <p className="text-base font-semibold text-white">{p.name}</p>
                          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#00FF88]">
                            {isFree ? 'FREE' : `KES ${p.priceKes.toLocaleString()}`}{' '}
                            <span className="text-xs font-normal text-zinc-400">
                              / {p.durationDays}d
                            </span>
                          </p>
                          <p className="mt-2 text-sm text-zinc-300">{p.description}</p>
                          <p className="mt-1.5 font-mono text-xs text-zinc-400">
                            Up to {p.monthlyMessageLimit.toLocaleString()} replies
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={payingPlanId !== null}
                          onClick={() => initiatePayment(p)}
                          className="neon-glow-btn mt-4 min-h-[44px] w-full rounded-xl bg-[#00FF88] py-2.5 text-sm font-semibold text-black disabled:opacity-50"
                        >
                          {payingPlanId === p.id
                            ? isFree
                              ? 'Activating...'
                              : 'Waiting for M-Pesa...'
                            : isFree
                              ? 'Activate Free Plan'
                              : 'Pay via M-Pesa'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="glass-card rounded-2xl p-6">
                <h3 className="border-b border-white/10 pb-3 text-sm font-semibold text-white">
                  Your Payment History
                </h3>
                {paymentHistory.length === 0 ? (
                  <p className="pt-4 text-xs text-zinc-500">No payments made yet.</p>
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/10 text-zinc-500">
                        <tr>
                          <th className="py-2">Date</th>
                          <th>Phone</th>
                          <th>Receipt</th>
                          <th className="text-right">Amount</th>
                          <th className="text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {paymentHistory.map((p) => (
                          <tr key={p.id}>
                            <td className="py-2.5 font-mono tabular-nums text-zinc-400">
                              {new Date(p.createdAt).toLocaleDateString()}
                            </td>
                            <td className="font-mono text-zinc-300">{p.phone}</td>
                            <td className="font-mono text-zinc-300">{p.receiptNumber || '—'}</td>
                            <td className="text-right font-mono tabular-nums text-white">
                              KES {p.amountKes.toLocaleString()}
                            </td>
                            <td
                              className={`text-right font-mono font-semibold ${
                                p.status === 'CONFIRMED' ? 'text-[#00FF88]' : 'text-zinc-400'
                              }`}
                            >
                              <div className="inline-flex items-center gap-2">
                                <span>{p.status}</span>
                                {(p.status === 'PENDING' || p.status === 'TIMEOUT') && (
                                  <button
                                    type="button"
                                    onClick={() => void checkPaymentStatus(p.id)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-xs font-normal text-[#00FF88] hover:border-[#00FF88]"
                                  >
                                    <RefreshCw className="h-3 w-3" /> Verify M-Pesa
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}
        </main>
      </div>

      {/* Telegram-Style Mobile Bottom Navigation */}
      <MobileBottomNav
        activeKey={tab}
        onSelect={(key) => setTab(key as TabKey)}
        items={navItems.map((n) => ({
          key: n.key,
          label: n.shortLabel,
          icon: n.icon,
          badge:
            n.key === 'train' && knowledgeDocs.length > 0
              ? knowledgeDocs.length
              : n.key === 'activity' && recentMessages.length > 0
                ? recentMessages.length
                : undefined,
        }))}
      />
    </div>
  );
}
