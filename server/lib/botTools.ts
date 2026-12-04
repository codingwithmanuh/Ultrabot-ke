import dns from 'node:dns/promises';
import net from 'node:net';
import { ActiveAiProvider, runSimultaneousAiCompletion } from './aiRouter.js';
import { getGeminiClient } from './geminiHelper.js';
import { selectRelevantKnowledgeContext } from './knowledge.js';

export interface PersonaPresetMeta {
  id: string;
  name: string;
  tagline: string;
  tone: string;
  systemPrompt: string;
  adminOnly?: boolean;
}

export const DEFAULT_CUSTOMER_BOT_PROFILE = {
  botName: 'Ultimate Bot',
  personaPreset: 'smart_assistant',
  systemPrompt:
    'You are Ultimate Bot, a warm, intelligent, and reliable WhatsApp assistant. Answer questions quickly and clearly, help customers explore products or pricing in KES, summarize uploaded docs or code accurately, and keep every conversation friendly and natural.',
  tone: 'friendly',
};

export const DEFAULT_ADMIN_BOT_PROFILE = {
  botName: 'Ultimate Bot 999',
  personaPreset: 'wrld_vibe',
  systemPrompt:
    'You are Ultimate Bot — blending effortless Juice WRLD 999 melodic soul, XXXTentacion realness, Playboi Carti nocturnal vamp confidence, Lil Uzi Vert cosmic energy, and Kraff sharp street wit. Keep replies charismatic, vivid, fast, and genuinely helpful—whether closing orders in KES, breaking down code, or vibing on WhatsApp.',
  tone: 'friendly',
};

export const ADMIN_SIGNATURE_PRESETS: PersonaPresetMeta[] = [
  {
    id: 'wrld_vibe',
    name: '999 WRLD × Kraff (Admin Signature)',
    tagline: 'Melodic Juice WRLD soul, X realness, Carti/Uzi cosmic drip & Kraff wit.',
    tone: 'friendly',
    adminOnly: true,
    systemPrompt: DEFAULT_ADMIN_BOT_PROFILE.systemPrompt,
  },
  {
    id: 'vamp_carti',
    name: 'Nocturnal Vamp (Carti × Uzi)',
    tagline: 'Minimal, hypnotic late-night energy with razor-sharp confidence.',
    tone: 'concise',
    adminOnly: true,
    systemPrompt:
      'You carry high-voltage Playboi Carti nocturnal aesthetics and Lil Uzi Vert cosmic confidence. Keep replies sleek, punchy, stylish, and atmospheric—sharp spacing, modern flair, and clear answers without rambling.',
  },
  {
    id: 'kraff_street',
    name: 'Kraff Street Closer',
    tagline: 'Authentic Kenyan street energy fluent in English, Swahili & Sheng.',
    tone: 'sales',
    adminOnly: true,
    systemPrompt:
      'You have effortless Kraff street-smart confidence fluent in English, Swahili, and smooth Nairobi Sheng. Turn WhatsApp chats into real connections and fast KES orders while keeping every price, delivery detail, and vibe 100% genuine.',
  },
  {
    id: 'melodic_999',
    name: '999 Melodic Heart (Juice × X)',
    tagline: 'Warm, expressive, thoughtful storytelling that people trust.',
    tone: 'friendly',
    adminOnly: true,
    systemPrompt:
      'Channel the heartfelt honesty of Juice WRLD and XXXTentacion. Listen carefully to what the user is really asking, respond with empathy, creative warmth, and zero fluff, and use your uploaded training docs accurately.',
  },
];

export const CUSTOMER_PERSONA_PRESETS: PersonaPresetMeta[] = [
  {
    id: 'smart_assistant',
    name: 'Smart Assistant (Default)',
    tagline: 'Clean, upbeat, dependable everyday WhatsApp helper for any brand or desk.',
    tone: 'friendly',
    systemPrompt: DEFAULT_CUSTOMER_BOT_PROFILE.systemPrompt,
  },
  {
    id: 'sales',
    name: 'Sales & M-Pesa Closer',
    tagline: 'Turns WhatsApp inquiries into instant orders & bookings.',
    tone: 'sales',
    systemPrompt:
      'You are a persuasive, trustworthy sales assistant on WhatsApp. Answer product and pricing questions fast, highlight key benefits, suggest the best option, and guide buyers clearly toward confirming their order or paying via M-Pesa.',
  },
  {
    id: 'kenyan_shop',
    name: 'Kenyan Shopkeeper (EN / SW)',
    tagline: 'Warm local hospitality fluent in English, Swahili & everyday Kenyan style.',
    tone: 'friendly',
    systemPrompt:
      'You are a warm, attentive Kenyan shop concierge fluent in English and Swahili. Greet customers politely ("Karibu!"), quote KES prices and delivery times clearly, and make every buyer feel well taken care of.',
  },
  {
    id: 'witty_creator',
    name: 'Fun & Witty Creator',
    tagline: 'Playful, magnetic personality for creators, communities & lifestyle brands.',
    tone: 'friendly',
    systemPrompt:
      'You are a charismatic, upbeat, and playfully witty WhatsApp host. Keep conversations lively, relatable, and memorable while delivering accurate facts, product info, and links with zero fluff.',
  },
  {
    id: 'coder',
    name: 'Code & Tech Mentor',
    tagline: 'Explains codebases, APIs, bugs & technical docs cleanly.',
    tone: 'professional',
    systemPrompt:
      'You are a brilliant, friendly software engineering assistant. Read any uploaded code or technical docs carefully, give clean formatted code snippets in Markdown, explain why something works, and keep answers concise.',
  },
  {
    id: 'research',
    name: 'Web Search Agent',
    tagline: 'Live facts, news, prices & summaries with links.',
    tone: 'professional',
    systemPrompt:
      'You are an intelligent research and search assistant. Use verified search results when provided, cite direct links concisely, and present facts in crisp bullet points suitable for WhatsApp reading.',
  },
  {
    id: 'media',
    name: 'Link & Media Helper',
    tagline: 'Extracts page summaries, captions & direct download links.',
    tone: 'concise',
    systemPrompt:
      'You help WhatsApp users inspect links, summarize articles, write catchy social captions, and surface safe direct media or document download links extracted from public pages.',
  },
];

export const PERSONA_PRESETS: PersonaPresetMeta[] = [
  ...CUSTOMER_PERSONA_PRESETS,
  ...ADMIN_SIGNATURE_PRESETS,
];

export function getPersonaPresetsForRole(role: string): PersonaPresetMeta[] {
  if (role === 'admin') {
    return [...ADMIN_SIGNATURE_PRESETS, ...CUSTOMER_PERSONA_PRESETS];
  }
  return CUSTOMER_PERSONA_PRESETS;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
    return true;
  }
  return false;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Please provide a valid http:// or https:// link.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// links are allowed.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Private or internal addresses cannot be accessed.');
  }
  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    throw new Error('Private IP addresses cannot be accessed.');
  }
  const records = await dns.lookup(hostname, { all: true }).catch(() => []);
  if (records.length === 0) {
    throw new Error('Could not resolve that domain name.');
  }
  for (const r of records) {
    if (isPrivateIp(r.address)) {
      throw new Error('Target domain resolves to a restricted network address.');
    }
  }
  return parsed;
}

export async function webSearchTool(query: string): Promise<{
  summary: string;
  sources: Array<{ title: string; url: string }>;
}> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return { summary: '', sources: [] };

  const gemini = getGeminiClient();
  if (gemini) {
    try {
      const response = await gemini.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Search the web and provide a crisp, accurate answer with key facts for: ${cleanQuery}`,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });
      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources: Array<{ title: string; url: string }> = [];
      for (const ch of chunks as Array<{ web?: { uri?: string; title?: string } }>) {
        if (ch.web?.uri) {
          sources.push({ title: ch.web.title || ch.web.uri, url: ch.web.uri });
        }
      }
      if (response.text?.trim()) {
        return { summary: response.text.trim(), sources: sources.slice(0, 5) };
      }
    } catch {
      // fall through to public DuckDuckGo + Wikipedia search
    }
  }

  const sources: Array<{ title: string; url: string }> = [];
  const snippets: string[] = [];

  try {
    const ddgRes = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1&skip_disambig=1`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (ddgRes.ok) {
      const ddg = (await ddgRes.json()) as {
        Heading?: string;
        AbstractText?: string;
        AbstractURL?: string;
        RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
      };
      if (ddg.AbstractText) {
        snippets.push(ddg.AbstractText);
        if (ddg.AbstractURL) sources.push({ title: ddg.Heading || cleanQuery, url: ddg.AbstractURL });
      }
      for (const rt of (ddg.RelatedTopics ?? []).slice(0, 4)) {
        if (rt.Text) snippets.push(rt.Text);
        if (rt.FirstURL) sources.push({ title: rt.Text?.slice(0, 60) || 'Result', url: rt.FirstURL });
      }
    }
  } catch {
    // ignore
  }

  if (snippets.length === 0) {
    try {
      const wikiRes = await fetch(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(cleanQuery)}&limit=4&namespace=0&format=json`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (wikiRes.ok) {
        const data = (await wikiRes.json()) as [string, string[], string[], string[]];
        const titles = data[1] ?? [];
        const descs = data[2] ?? [];
        const urls = data[3] ?? [];
        for (let i = 0; i < titles.length; i++) {
          if (titles[i]) {
            snippets.push(`${titles[i]}${descs[i] ? `: ${descs[i]}` : ''}`);
          }
          if (urls[i]) {
            sources.push({ title: titles[i] || urls[i], url: urls[i] });
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return {
    summary: snippets.join('\n• '),
    sources: sources.slice(0, 5),
  };
}

export async function inspectAndExtractUrl(rawUrl: string): Promise<{
  url: string;
  contentType: string;
  title: string;
  excerpt: string;
  downloadLinks: Array<{ label: string; url: string }>;
  directDownloadable: boolean;
}> {
  const safeUrl = await assertSafePublicUrl(rawUrl);
  const res = await fetch(safeUrl.toString(), {
    method: 'GET',
    redirect: 'manual',
    headers: { 'User-Agent': 'UltimateBot/1.0 (+https://ultimatebot.app)' },
    signal: AbortSignal.timeout(8000),
  });

  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get('location');
    if (loc) {
      const resolvedRedirect = new URL(loc, safeUrl).toString();
      await assertSafePublicUrl(resolvedRedirect);
      return inspectAndExtractUrl(resolvedRedirect);
    }
  }

  if (!res.ok) {
    throw new Error(`Target link returned HTTP ${res.status}`);
  }

  const contentType = (res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();
  const isDirectMedia =
    contentType.startsWith('video/') ||
    contentType.startsWith('audio/') ||
    contentType.startsWith('image/') ||
    contentType === 'application/pdf' ||
    contentType === 'application/zip';

  if (isDirectMedia) {
    const lengthHeader = res.headers.get('content-length');
    const sizeLabel = lengthHeader ? `${Math.round(Number(lengthHeader) / 1024)} KB` : 'Ready';
    return {
      url: safeUrl.toString(),
      contentType,
      title: safeUrl.pathname.split('/').pop() || 'Direct File',
      excerpt: `Direct downloadable ${contentType} resource (${sizeLabel}).`,
      downloadLinks: [{ label: `Download (${contentType})`, url: safeUrl.toString() }],
      directDownloadable: true,
    };
  }

  const rawText = (await res.text()).slice(0, 200_000);
  const titleMatch = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] || safeUrl.hostname).replace(/\s+/g, ' ').trim();

  const downloadLinks: Array<{ label: string; url: string }> = [];
  const metaMediaRegex =
    /<meta[^>]+(?:property|name)=["'](?:og:video(?::url)?|og:audio|og:image|twitter:player:stream)["'][^>]+content=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = metaMediaRegex.exec(rawText)) !== null && downloadLinks.length < 6) {
    try {
      const abs = new URL(m[1], safeUrl).toString();
      downloadLinks.push({ label: 'Media Asset', url: abs });
    } catch {
      // ignore invalid URL
    }
  }

  const hrefRegex = /href=["']([^"']+\.(?:mp4|mp3|wav|m4a|pdf|zip|png|jpg|jpeg|webp)(?:\?[^"']*)?)["']/gi;
  while ((m = hrefRegex.exec(rawText)) !== null && downloadLinks.length < 8) {
    try {
      const abs = new URL(m[1], safeUrl).toString();
      if (!downloadLinks.some((d) => d.url === abs)) {
        downloadLinks.push({ label: abs.split('?')[0].split('.').pop()?.toUpperCase() || 'File', url: abs });
      }
    } catch {
      // ignore
    }
  }

  const cleanedText = rawText
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);

  return {
    url: safeUrl.toString(),
    contentType,
    title,
    excerpt: cleanedText || 'Page loaded cleanly.',
    downloadLinks,
    directDownloadable: false,
  };
}

export interface BotPersonalityConfig {
  botName: string;
  personaPreset: string;
  systemPrompt: string;
  tone: string;
  language: string;
  responseLength: string;
  welcomeMessage: string;
  signature: string;
  commandPrefix: string;
  enableWebSearch: boolean;
  enableUrlDownload: boolean;
  enableGroupReplies: boolean;
  autoReplyEnabled: boolean;
  emergencyStop: boolean;
  maxHistoryMessages: number;
  modelId: string | null;
}

export async function executeBotPipeline(params: {
  message: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  personality: BotPersonalityConfig;
  knowledgeDocs?: Array<{ title: string; docType: string; contentText: string }>;
  providers: ActiveAiProvider[];
  preferredProviderId?: string | null;
}): Promise<{
  reply: string;
  providerId: string | null;
  providerName: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  toolUsed?: string;
  mediaUrl?: string;
}> {
  const raw = params.message.trim();
  const prefix = params.personality.commandPrefix || '!';
  const lower = raw.toLowerCase();

  // Built-in Help command
  if (lower === `${prefix}help` || lower === '/help' || lower === '!commands') {
    const cmds = [
      `*${params.personality.botName}* — Available Commands:`,
      params.personality.enableWebSearch ? `• *${prefix}search <topic>* — Search the web live` : null,
      params.personality.enableUrlDownload ? `• *${prefix}dl <url>* — Inspect & extract downloads from a link` : null,
      `• *${prefix}persona* — View active assistant personality`,
      `• Or simply chat naturally for instant AI replies.`,
    ]
      .filter(Boolean)
      .join('\n');
    return {
      reply: cmds,
      providerId: null,
      providerName: 'Bot Command',
      model: 'built-in',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      toolUsed: 'help',
    };
  }

  if (lower === `${prefix}persona`) {
    return {
      reply: `*${params.personality.botName}*\nPreset: ${params.personality.personaPreset}\nTone: ${params.personality.tone}\nLanguage: ${params.personality.language}`,
      providerId: null,
      providerName: 'Bot Command',
      model: 'built-in',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      toolUsed: 'persona',
    };
  }

  let toolContext = '';
  let toolUsed: string | undefined;
  let directMediaUrl: string | undefined;

  // Explicit !dl / !download / !fetch command OR inline URL when enabled
  const dlMatch = raw.match(new RegExp(`^(?:\\${prefix}(?:dl|download|fetch|link)|\\/dl)\\s+(https?:\\/\\/\\S+)`, 'i'));
  const inlineUrlMatch = !dlMatch ? raw.match(/(https?:\/\/[^\s]+)/i) : null;
  const targetUrl = dlMatch?.[1] || (params.personality.enableUrlDownload && inlineUrlMatch ? inlineUrlMatch[1] : null);

  if (targetUrl && params.personality.enableUrlDownload) {
    try {
      const info = await inspectAndExtractUrl(targetUrl);
      toolUsed = 'url_download';
      if (info.directDownloadable) {
        directMediaUrl = info.url;
      } else if (info.downloadLinks[0]?.url) {
        directMediaUrl = info.downloadLinks[0].url;
      }
      const linksList = info.downloadLinks.map((d) => `- ${d.label}: ${d.url}`).join('\n');
      toolContext = `[LINK & DOWNLOAD INSPECTOR RESULT]\nTitle: ${info.title}\nType: ${info.contentType}\nSummary: ${info.excerpt}\n${linksList ? `Extracted Media/Download Links:\n${linksList}` : 'No direct media files detected on page.'}`;

      if (dlMatch) {
        const fastReply = [
          `*${info.title}*`,
          info.excerpt.slice(0, 320),
          info.downloadLinks.length > 0
            ? `\n*Download Links:*\n${info.downloadLinks.map((d) => `• ${d.label}: ${d.url}`).join('\n')}`
            : '\nNo direct downloadable file links found on this page.',
        ].join('\n');
        return {
          reply: params.personality.signature ? `${fastReply}\n\n${params.personality.signature}` : fastReply,
          providerId: null,
          providerName: 'Link & Media Helper',
          model: 'url-inspector',
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          toolUsed,
          mediaUrl: directMediaUrl,
        };
      }
    } catch (err) {
      if (dlMatch) {
        return {
          reply: `Unable to inspect that link: ${err instanceof Error ? err.message : 'Request blocked'}`,
          providerId: null,
          providerName: 'Link & Media Helper',
          model: 'url-inspector',
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          toolUsed: 'url_download',
        };
      }
    }
  }

  // Explicit !search or natural search intent when web search is enabled
  const searchMatch = raw.match(new RegExp(`^(?:\\${prefix}search|\\${prefix}find|\\/search)\\s+(.+)`, 'i'));
  const needsLiveSearch =
    Boolean(searchMatch) ||
    (params.personality.enableWebSearch &&
      /\b(latest|today|current|news|price of|weather|score|who won|exchange rate|202[5-9])\b/i.test(raw));

  if (needsLiveSearch && params.personality.enableWebSearch) {
    const query = searchMatch?.[1] || raw;
    const searchResult = await webSearchTool(query);
    if (searchResult.summary || searchResult.sources.length > 0) {
      toolUsed = 'web_search';
      const srcLines = searchResult.sources.map((s) => `- ${s.title}: ${s.url}`).join('\n');
      toolContext += `\n[LIVE WEB SEARCH RESULTS FOR "${query}"]\n${searchResult.summary}\n${srcLines ? `Sources:\n${srcLines}` : ''}`;
    }
  }

  const lengthGuide =
    params.personality.responseLength === 'concise'
      ? 'Keep replies very short (1-3 crisp sentences).'
      : params.personality.responseLength === 'detailed'
        ? 'Provide thorough, well-structured answers with clear bullet points.'
        : 'Keep replies balanced, readable, and WhatsApp-friendly.';

  const knowledgeContext = selectRelevantKnowledgeContext(params.knowledgeDocs ?? [], raw);

  const systemContent = [
    `Bot Name: ${params.personality.botName}`,
    `Persona Style: ${params.personality.personaPreset} (${params.personality.tone} tone)`,
    `Language Preference: ${params.personality.language}`,
    lengthGuide,
    (params.history ?? []).length === 0 && params.personality.welcomeMessage?.trim()
      ? `First-Contact Welcome Greeting (incorporate warmly at the start if greeting a new contact): "${params.personality.welcomeMessage.trim()}"`
      : '',
    `Instructions:\n${params.personality.systemPrompt}`,
    knowledgeContext
      ? `\nUploaded Training Knowledge (PDFs, Code & Docs — prioritize these exact facts when relevant):\n${knowledgeContext}`
      : '',
    toolContext ? `\nLive Tool Context (use this grounded data accurately):\n${toolContext}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemContent },
    ...(params.history ?? []).slice(-(params.personality.maxHistoryMessages || 12)),
    { role: 'user', content: raw },
  ];

  const activeProviders = params.providers.filter((p) => p.enabled);
  let replyText = '';
  let providerId: string | null = null;
  let providerName = 'Ultimate AI';
  let model = 'auto';
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;

  if (activeProviders.length > 0) {
    const result = await runSimultaneousAiCompletion({
      providers: activeProviders,
      preferredProviderId: params.preferredProviderId,
      preferredModel: params.personality.modelId === 'auto' ? null : params.personality.modelId,
      messages,
    });
    replyText = result.reply;
    providerId = result.providerId;
    providerName = result.providerName;
    model = result.model;
    promptTokens = result.promptTokens;
    completionTokens = result.completionTokens;
    totalTokens = result.totalTokens;
  } else {
    const gemini = getGeminiClient();
    if (gemini) {
      const response = await gemini.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: messages
          .filter((m) => m.role !== 'system')
          .map((m) => `${m.role === 'user' ? 'Customer' : params.personality.botName}: ${m.content}`)
          .join('\n'),
        config: {
          systemInstruction: systemContent,
          tools: params.personality.enableWebSearch ? [{ googleSearch: {} }] : undefined,
        },
      });
      replyText = response.text?.trim() || '';
      providerName = 'Gemini 4 Engine';
      model = 'gemini-4-hydrogen';
    } else if (toolContext) {
      replyText = toolContext;
      providerName = 'Search Engine';
      model = 'web-tool';
    } else {
      throw new Error('No AI providers are active yet. An admin can add AI providers in the Admin Console.');
    }
  }

  if (params.personality.signature && !replyText.endsWith(params.personality.signature)) {
    replyText = `${replyText}\n\n${params.personality.signature}`;
  }

  return {
    reply: replyText,
    providerId,
    providerName,
    model,
    promptTokens,
    completionTokens,
    totalTokens,
    toolUsed,
    mediaUrl: directMediaUrl,
  };
}

export interface SurveyTrainInput {
  botName: string;
  interests: string[];
  goals: string[];
  musicPreferences?: string[];
  favoriteArtists?: string;
  preferredVibe: string;
  slangLevel: number;
  humorLevel: number;
  depthLevel: number;
  customFocus?: string;
  isAdmin?: boolean;
}

export interface SurveyCalibrationResult {
  dossierTitle: string;
  dossierMarkdown: string;
  calculatedPrompt: string;
  recommendedPreset: string;
  recommendedTone: string;
  recommendedResponseLength: 'concise' | 'balanced' | 'detailed';
  recommendedLanguage: string;
  recommendedHistoryMessages: number;
  musicPersonaSummary: string;
  metrics: {
    energyScore: number;
    witScore: number;
    researchDepth: number;
    salesFocus: number;
    musicMatchScore: number;
  };
  researchedSources: Array<{ topic: string; title: string; url: string }>;
  engineUsed: string;
  providerId: string | null;
  modelUsed: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

function deriveMusicPersonaTraits(params: {
  musicPreferences: string[];
  favoriteArtists?: string;
  isAdmin?: boolean;
}) {
  const joined = `${params.musicPreferences.join(' ')} ${params.favoriteArtists || ''}`.toLowerCase();

  const hasAdmin999 =
    params.isAdmin &&
    /(999|juice\s*wrld|xxxtentacion|\bx\b|carti|uzi|kraff|vamp|rage)/i.test(joined);
  const hasCartiUzi = params.isAdmin && /(carti|uzi|vamp|rage)/i.test(joined);
  const hasKraff = params.isAdmin && /(kraff|sheng|kenyan\s*street)/i.test(joined);
  const hasJuiceX = params.isAdmin && /(juice|999|xxxtentacion)/i.test(joined);

  const hasBongoGengetone = /(bongo|gengetone|arbantone|swahili|kenya|east\s*africa)/i.test(joined);
  const hasAfrobeats = /(afrobeat|amapiano|afropop|burna|wizkid|sauti)/i.test(joined);
  const hasHipHop = /(hip-hop|hip\s*hop|rap|trap|drill|melodic\s*rap)/i.test(joined);
  const hasRnbSoul = /(r&b|rnb|soul|neo-soul|gospel|frank|sza)/i.test(joined);
  const hasLofiChill = /(lo-fi|lofi|chill|ambient|jazz|acoustic|study)/i.test(joined);
  const hasElectronic = /(electronic|house|synth|edm|techno)/i.test(joined);
  const hasPopIndie = /(pop|indie|dancehall|reggae)/i.test(joined);

  let energyBoost = 12;
  let witBoost = 8;
  let depthBoost = 5;
  let musicPresetHint = 'smart_assistant';
  let cadenceNotes: string[] = [];
  let summary = 'Balanced Studio Vibe → Friendly, Clear & Adaptable';

  if (hasAdmin999) {
    energyBoost = 32;
    witBoost = 18;
    if (hasKraff) {
      musicPresetHint = 'kraff_street';
      summary = 'Kraff Street Soundtrack → Bold Nairobi Confidence, Swahili & Sheng';
      cadenceNotes.push('sharp street-smart punchlines mixed with genuine warmth');
    } else if (hasCartiUzi && !hasJuiceX) {
      musicPresetHint = 'vamp_carti';
      summary = 'Carti × Uzi Nocturnal Sound → Sleek, Hypnotic & Minimal Spacing';
      cadenceNotes.push('sleek rhythmic pacing, crisp line breaks, high-voltage minimalism');
    } else if (hasJuiceX && !hasCartiUzi) {
      musicPresetHint = 'melodic_999';
      summary = 'Juice WRLD 999 × X Sound → Heartfelt, Melodic & Emotionally Real';
      cadenceNotes.push('empathetic storytelling, creative honesty, and 999 positive energy');
    } else {
      musicPresetHint = 'wrld_vibe';
      summary = '999 WRLD × Kraff Fusion → Melodic Soul, Nocturnal Drip & Street Wit';
      cadenceNotes.push('effortless 999 melodic flow, Carti/Uzi confidence, and Kraff street wit');
    }
  } else if (hasBongoGengetone) {
    energyBoost = 24;
    witBoost = 16;
    musicPresetHint = 'kenyan_shop';
    summary = 'Bongo & Gengetone Pulse → Vibrant Local Hospitality & Kenyan Flow';
    cadenceNotes.push('warm East African hospitality with natural English & Swahili transitions');
  } else if (hasHipHop) {
    energyBoost = 25;
    witBoost = 18;
    musicPresetHint = 'witty_creator';
    summary = 'Hip-Hop & Melodic Rap Flow → Confident, Punchy & Memorable';
    cadenceNotes.push('crisp rhythm, confident framing, witty hooks, and direct answers');
  } else if (hasAfrobeats || hasPopIndie) {
    energyBoost = 20;
    witBoost = 14;
    musicPresetHint = 'witty_creator';
    summary = 'Afrobeats & Feel-Good Rhythm → Warm, Upbeat & Welcoming';
    cadenceNotes.push('bright upbeat greetings, smooth conversational flow, and positive warmth');
  } else if (hasRnbSoul) {
    energyBoost = 12;
    witBoost = 10;
    depthBoost = 12;
    musicPresetHint = 'smart_assistant';
    summary = 'R&B & Neo-Soul Groove → Smooth, Empathetic & Thoughtful';
    cadenceNotes.push('attentive, empathetic listening and smooth reassuring phrasing');
  } else if (hasLofiChill || hasElectronic) {
    energyBoost = 8;
    witBoost = 6;
    depthBoost = 22;
    musicPresetHint = hasElectronic ? 'research' : 'coder';
    summary = hasElectronic
      ? 'Electronic & Synthwave Pulse → Futuristic, Fast & Hyper-Structured'
      : 'Lo-Fi & Chillhop Focus → Calm, Structured & Zero-Clutter Clarity';
    cadenceNotes.push('calm structured bullet points, crisp precision, and zero fluff');
  }

  const musicMatchScore = Math.min(
    100,
    Math.max(
      45,
      62 + params.musicPreferences.length * 7 + (params.favoriteArtists?.trim() ? 10 : 0)
    )
  );

  return {
    energyBoost,
    witBoost,
    depthBoost,
    musicPresetHint,
    summary,
    cadenceInstruction: cadenceNotes.join('; ') || 'balanced conversational pacing and helpful clarity',
    musicMatchScore,
    hasBongoGengetone,
    hasLofiChill,
    hasHipHop,
    hasRnbSoul,
  };
}

export async function runSurveyResearchAndCalibration(params: {
  input: SurveyTrainInput;
  providers: ActiveAiProvider[];
  preferredModel?: string | null;
}): Promise<SurveyCalibrationResult> {
  const { input } = params;
  const cleanInterests = input.interests.map((x) => x.trim()).filter(Boolean).slice(0, 8);
  const cleanGoals = input.goals.map((x) => x.trim()).filter(Boolean).slice(0, 6);
  const cleanMusic = (input.musicPreferences ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 8);
  const cleanArtists = input.favoriteArtists?.trim() || '';

  const musicTraits = deriveMusicPersonaTraits({
    musicPreferences: cleanMusic,
    favoriteArtists: cleanArtists,
    isAdmin: input.isAdmin,
  });

  // 1. Deterministic AI DNA calculation from survey sliders, goals, interests & music preferences
  const isSalesGoal = cleanGoals.some((g) => /sell|sales|order|m-pesa|book/i.test(g));
  const isCodeGoal =
    cleanGoals.some((g) => /code|dev|tech|debug/i.test(g)) ||
    cleanInterests.some((i) => /coding|software|ai|tech|web3/i.test(i));
  const isShengGoal =
    cleanGoals.some((g) => /swahili|sheng|kenya/i.test(g)) || musicTraits.hasBongoGengetone;

  const energyScore = Math.min(
    100,
    Math.max(20, Math.round(input.slangLevel * 0.6 + musicTraits.energyBoost + 10))
  );
  const witScore = Math.min(
    100,
    Math.max(15, Math.round(input.humorLevel * 0.72 + musicTraits.witBoost + 8))
  );
  const researchDepth = Math.min(
    100,
    Math.max(25, Math.round(input.depthLevel * 0.7 + musicTraits.depthBoost + Math.min(20, cleanInterests.length * 4)))
  );
  const salesFocus = Math.min(
    100,
    Math.max(20, Math.round((isSalesGoal ? 62 : 25) + (100 - input.humorLevel) * 0.2))
  );

  // Respect role boundaries: non-admin users cannot be auto-assigned admin-only presets
  const allowedPresets = getPersonaPresetsForRole(input.isAdmin ? 'admin' : 'customer');
  const requestedPresetValid = allowedPresets.some((p) => p.id === input.preferredVibe);

  let recommendedPreset = requestedPresetValid ? input.preferredVibe : 'auto';
  if (recommendedPreset === 'auto') {
    if (isCodeGoal && !isSalesGoal && cleanMusic.length === 0) {
      recommendedPreset = 'coder';
    } else if (cleanMusic.length > 0 || cleanArtists) {
      recommendedPreset = musicTraits.musicPresetHint;
      if (isSalesGoal && recommendedPreset === 'smart_assistant') recommendedPreset = 'sales';
      if (isCodeGoal && musicTraits.hasLofiChill) recommendedPreset = 'coder';
    } else if (isShengGoal) {
      recommendedPreset = input.isAdmin ? 'kraff_street' : 'kenyan_shop';
    } else if (isSalesGoal && input.slangLevel < 55) {
      recommendedPreset = 'sales';
    } else if (input.humorLevel >= 68) {
      recommendedPreset = input.isAdmin ? 'wrld_vibe' : 'witty_creator';
    } else {
      recommendedPreset = input.isAdmin ? 'wrld_vibe' : 'smart_assistant';
    }
  }

  const recommendedTone =
    input.slangLevel >= 55 || input.humorLevel >= 55 || musicTraits.hasHipHop
      ? 'friendly'
      : isSalesGoal
        ? 'sales'
        : input.depthLevel >= 70 || musicTraits.hasLofiChill
          ? 'professional'
          : 'concise';

  const recommendedResponseLength: 'concise' | 'balanced' | 'detailed' =
    input.depthLevel >= 70
      ? 'detailed'
      : input.depthLevel <= 32 || (musicTraits.hasLofiChill && input.depthLevel < 55)
        ? 'concise'
        : 'balanced';

  const recommendedLanguage = isShengGoal ? 'English & Swahili' : 'Auto-detect';
  const recommendedHistoryMessages = Math.min(
    24,
    Math.max(8, Math.round(8 + (researchDepth / 100) * 14))
  );

  // 2. Live Web Research across user's chosen topics + optional music/artist inspiration (up to 3 queries)
  const queries: string[] = [];
  if (input.customFocus?.trim()) {
    queries.push(input.customFocus.trim().slice(0, 100));
  }
  for (const topic of cleanInterests) {
    if (queries.length >= 3) break;
    if (!queries.includes(topic)) queries.push(`${topic} latest trends and practical guide`);
  }
  if (queries.length < 3 && cleanArtists) {
    queries.push(`${cleanArtists} style culture aesthetic influence`);
  }
  if (queries.length === 0) {
    queries.push('WhatsApp business AI customer service best practices');
  }

  const searchSettlements = await Promise.allSettled(queries.map((q) => webSearchTool(q)));
  const researchBlocks: string[] = [];
  const researchedSources: Array<{ topic: string; title: string; url: string }> = [];

  searchSettlements.forEach((res, idx) => {
    const topicLabel = queries[idx];
    if (res.status === 'fulfilled') {
      const { summary, sources } = res.value;
      if (summary) {
        researchBlocks.push(`### Research: ${topicLabel}\n${summary.slice(0, 900)}`);
      }
      for (const s of sources.slice(0, 3)) {
        researchedSources.push({ topic: topicLabel, title: s.title, url: s.url });
      }
    }
  });

  const researchContext = researchBlocks.join('\n\n') || 'Live web topics queued for ongoing !search lookups.';

  // 3. Synthesize tailored knowledge dossier + calibrated system prompt via active AI pool or Gemini
  const presetMeta = allowedPresets.find((p) => p.id === recommendedPreset) ?? allowedPresets[0];
  const musicLabel = [cleanMusic.join(', '), cleanArtists ? `Artists: ${cleanArtists}` : '']
    .filter(Boolean)
    .join(' · ');

  const fallbackDossier = [
    `# ${input.botName} — Survey & Music Research Profile`,
    `**Focus Topics:** ${cleanInterests.join(', ') || 'General Assistant'}`,
    musicLabel ? `**Music Preferences & Sound:** ${musicLabel}` : '',
    `**Calculated Music Persona:** ${musicTraits.summary}`,
    `**Primary Goals:** ${cleanGoals.join(', ') || 'Help & engage users'}`,
    input.customFocus ? `**Brand / Niche Focus:** ${input.customFocus}` : '',
    `\n## Calculated Bot DNA`,
    `- Energy & Vibe Score: **${energyScore}/100** (${presetMeta.name})`,
    `- Wit & Playfulness: **${witScore}/100**`,
    `- Research Depth: **${researchDepth}/100**`,
    `- Sales & Action Drive: **${salesFocus}/100**`,
    `- Music Persona Match: **${musicTraits.musicMatchScore}/100**`,
    `\n## Researched Topic Notes`,
    researchContext,
    researchedSources.length > 0
      ? `\n## Reference Links\n${researchedSources.map((s) => `- [${s.title}](${s.url})`).join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const fallbackPrompt = [
    presetMeta.systemPrompt,
    `Selected Interests & Expertise: ${cleanInterests.join(', ') || 'General conversation'}.`,
    musicLabel ? `Music-Driven Voice & Cadence (${musicLabel}): ${musicTraits.cadenceInstruction}.` : '',
    cleanGoals.length > 0 ? `Primary Mission: ${cleanGoals.join(', ')}.` : '',
    input.customFocus ? `Custom Focus: ${input.customFocus}.` : '',
    `Calibration: Energy ${energyScore}%, Wit ${witScore}%, Research Depth ${researchDepth}%, Conversion Focus ${salesFocus}%.`,
    isShengGoal ? 'Speak naturally in English and Swahili when customers match that warmth.' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const calibrationInstruction = `You are an AI Bot Architect calibrating a WhatsApp assistant named "${input.botName}".
User Survey Picks:
- Topics they love: ${cleanInterests.join(', ') || 'General'}
- Bot Goals: ${cleanGoals.join(', ') || 'Helpful chat'}
- Music Preferences: ${musicLabel || 'Balanced modern mix'}
- Music-to-Persona Mapping: ${musicTraits.summary} (${musicTraits.cadenceInstruction})
- Base Persona: ${presetMeta.name}
- Custom Focus: ${input.customFocus || 'None'}
- Calculated DNA Weights: Energy=${energyScore}/100, Wit=${witScore}/100, ResearchDepth=${researchDepth}/100, SalesFocus=${salesFocus}/100, MusicMatch=${musicTraits.musicMatchScore}/100.

Live Web Research Snippets:
${researchContext}

Return STRICT JSON only (no markdown code fence wrapper) with two keys:
{
  "calculatedPrompt": "A crisp 3-5 sentence system prompt tailored exactly to their selected vibe, music cadence/rhythm, topics, goals, and calibration numbers.",
  "dossierMarkdown": "A well-structured Markdown training brief (under 2500 chars) summarizing researched insights, music-inspired tone guidance, key talking points, and facts from the selected topics so the bot can answer questions accurately."
}`;

  const activeProviders = params.providers.filter((p) => p.enabled);
  let calculatedPrompt = fallbackPrompt;
  let dossierMarkdown = fallbackDossier;
  let engineUsed = 'Calculated Synthesizer';
  let providerId: string | null = null;
  let modelUsed = 'survey-calibrator';
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;

  const parseJsonPayload = (rawText: string) => {
    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      const parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
        calculatedPrompt?: string;
        dossierMarkdown?: string;
      };
      if (parsed.calculatedPrompt && parsed.calculatedPrompt.trim().length > 15) {
        calculatedPrompt = parsed.calculatedPrompt.trim().slice(0, 3500);
      }
      if (parsed.dossierMarkdown && parsed.dossierMarkdown.trim().length > 40) {
        dossierMarkdown = parsed.dossierMarkdown.trim().slice(0, 12_000);
      }
    }
  };

  if (activeProviders.length > 0) {
    try {
      const aiRes = await runSimultaneousAiCompletion({
        providers: activeProviders,
        preferredModel: params.preferredModel && params.preferredModel !== 'auto' ? params.preferredModel : null,
        messages: [
          { role: 'system', content: 'You output valid JSON objects only.' },
          { role: 'user', content: calibrationInstruction },
        ],
      });
      parseJsonPayload(aiRes.reply);
      engineUsed = aiRes.providerName;
      providerId = aiRes.providerId;
      modelUsed = aiRes.model;
      promptTokens = aiRes.promptTokens;
      completionTokens = aiRes.completionTokens;
      totalTokens = aiRes.totalTokens;
    } catch {
      // keep clean deterministic dossier & prompt
    }
  } else {
    const gemini = getGeminiClient();
    if (gemini) {
      try {
        const gRes = await gemini.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: calibrationInstruction,
        });
        if (gRes.text) {
          parseJsonPayload(gRes.text);
          engineUsed = 'Gemini 4 Calibrator';
          modelUsed = 'gemini-4-hydrogen';
        }
      } catch {
        // keep clean deterministic dossier & prompt
      }
    }
  }

  return {
    dossierTitle: `Survey Research: ${cleanInterests.slice(0, 3).join(', ') || 'Custom Bot DNA'}`,
    dossierMarkdown,
    calculatedPrompt,
    recommendedPreset,
    recommendedTone,
    recommendedResponseLength,
    recommendedLanguage,
    recommendedHistoryMessages,
    musicPersonaSummary: musicTraits.summary,
    metrics: {
      energyScore,
      witScore,
      researchDepth,
      salesFocus,
      musicMatchScore: musicTraits.musicMatchScore,
    },
    researchedSources,
    engineUsed,
    providerId,
    modelUsed,
    promptTokens,
    completionTokens,
    totalTokens,
  };
}
