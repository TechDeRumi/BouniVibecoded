import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Content, FunctionDeclaration, Part, Type } from '@google/genai';
import type { Express, Request, Response } from 'express';
import { requireFirebaseAuth } from './auth.ts';
import {
  ensureCodeDatasetLoaded,
  getDatasetPageUrl,
  searchCodeDataset,
} from './codeDataset.ts';
import { ai, assertGeminiConfigured, formatGeminiError, ttsAi } from './gemini.ts';
import { executeInJsSandbox } from './orchestrator.ts';
import { RagChunkCandidate, semanticSearchChunks } from './rag.ts';
import type { Citation } from '../src/types/bouni.ts';

export interface RuntimeEmbedEntry {
  configId: string;
  userId: string;
  name: string;
  apiKeyPrefix: string;
  apiKeyHash: string;
  allowedOrigins: string[];
  systemPrompt: string;
  accentColor: string;
  orbStyle: 'neural' | 'minimal' | 'waveform';
  permittedTools: string[];
  enabled: boolean;
  knowledgeChunks: RagChunkCandidate[];
}

export interface HostPageDataPayload {
  pageUrl?: string;
  pageTitle?: string;
  siteName?: string;
  metaDescription?: string;
  selectedText?: string;
  headings?: string[];
  visibleText?: string;
  headerFooterText?: string;
  tables?: string[];
  structuredData?: string;
  imageAlts?: string[];
  linksSummary?: Array<{ text: string; href: string }>;
  interactiveElements?: {
    buttons?: Array<{ label: string; type?: string }>;
    inputs?: Array<{ label: string; name?: string; type?: string; placeholder?: string }>;
  };
}

export interface HostPageAction {
  actionId: string;
  actionType:
    | 'scroll_to'
    | 'highlight_text'
    | 'click_element'
    | 'fill_field'
    | 'navigate_url'
    | 'copy_to_clipboard'
    | 'download_file';
  target?: string;
  value?: string;
  fileName?: string;
  summary: string;
}

const embedSearchKbDecl: FunctionDeclaration = {
  name: 'search_knowledge_base',
  description: 'Searches the connected private Knowledge Base documents using semantic vector retrieval.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: { type: Type.STRING, description: 'Search query for Knowledge Base documents.' },
    },
    required: ['query'],
  },
};

const embedSearchCodeDecl: FunctionDeclaration = {
  name: 'search_code_dataset',
  description: 'Searches the built-in CodeAlpaca-20k dataset (20,022 coding examples across Python, JavaScript, SQL, HTML/CSS, Java, C/C++, Bash, etc.).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: { type: Type.STRING, description: 'Coding problem, algorithm, or syntax query.' },
      language: { type: Type.STRING, description: 'Optional language filter (e.g. python, javascript, sql, all).' },
    },
    required: ['query'],
  },
};

const embedRunJsDecl: FunctionDeclaration = {
  name: 'execute_javascript_sandbox',
  description: 'Executes self-contained JavaScript calculations, JSON transforms, or logic verification in an isolated server sandbox.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: 'Short label for the calculation or script.' },
      code: { type: Type.STRING, description: 'JavaScript code to run.' },
    },
    required: ['title', 'code'],
  },
};

export const embedPageActionDecl: FunctionDeclaration = {
  name: 'perform_page_action',
  description:
    'Executes a real-time action directly inside the user host website/software right now (scrolling, highlighting text, clicking a safe button/link, filling a form field/search box, opening a verified http/https URL, copying text to clipboard, or downloading a generated file).',
  parameters: {
    type: Type.OBJECT,
    properties: {
      actionType: {
        type: Type.STRING,
        description:
          'One of: scroll_to, highlight_text, click_element, fill_field, navigate_url, copy_to_clipboard, download_file',
      },
      target: {
        type: Type.STRING,
        description:
          'For scroll_to: "top", "bottom", or heading/section text. For highlight_text: exact phrase on the page. For click_element: visible button/link text. For fill_field: field label, placeholder, or name. For navigate_url: full http/https URL.',
      },
      value: {
        type: Type.STRING,
        description:
          'For fill_field: text to enter. For copy_to_clipboard: exact text to copy. For download_file: full file contents.',
      },
      fileName: {
        type: Type.STRING,
        description: 'For download_file: file name with extension (e.g. summary.md, data.csv, script.js).',
      },
      summary: {
        type: Type.STRING,
        description: 'Short plain-language description of the action performed.',
      },
    },
    required: ['actionType', 'summary'],
  },
};

export function sanitizeHostAction(args: Record<string, unknown>): HostPageAction | null {
  const allowed = new Set([
    'scroll_to',
    'highlight_text',
    'click_element',
    'fill_field',
    'navigate_url',
    'copy_to_clipboard',
    'download_file',
  ]);
  const actionType = String(args.actionType || '').trim();
  if (!allowed.has(actionType)) return null;

  const target = typeof args.target === 'string' ? args.target.slice(0, 500) : undefined;
  if (actionType === 'navigate_url' && target) {
    try {
      const u = new URL(target);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    } catch {
      return null;
    }
  }

  return {
    actionId: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    actionType: actionType as HostPageAction['actionType'],
    target,
    value: typeof args.value === 'string' ? args.value.slice(0, 30000) : undefined,
    fileName: typeof args.fileName === 'string' ? args.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) : undefined,
    summary: String(args.summary || `Performed ${actionType}`).slice(0, 180),
  };
}

export function buildInteractiveElementsText(pageData?: HostPageDataPayload): string {
  const ie = pageData?.interactiveElements;
  if (!ie) return '';
  const parts: string[] = [];
  if (Array.isArray(ie.buttons) && ie.buttons.length > 0) {
    parts.push(
      `Visible Buttons: ${ie.buttons
        .slice(0, 20)
        .map((b) => `"${String(b.label || '').slice(0, 60)}"`)
        .join(', ')}`
    );
  }
  if (Array.isArray(ie.inputs) && ie.inputs.length > 0) {
    parts.push(
      `Form Inputs: ${ie.inputs
        .slice(0, 15)
        .map((inp) => `"${String(inp.label || inp.placeholder || inp.name || inp.type || 'field').slice(0, 50)}" (${inp.type || 'text'})`)
        .join(', ')}`
    );
  }
  return parts.length ? `\n${parts.join('\n')}` : '';
}

export function buildHostPageDataBlock(
  pageData?: HostPageDataPayload,
  maxVisibleChars = 16000
): { block: string; cleanPageUrl: string; cleanTitle: string } {
  if (!pageData || typeof pageData !== 'object') {
    return { block: '', cleanPageUrl: '', cleanTitle: '' };
  }
  const cleanPageUrl =
    typeof pageData.pageUrl === 'string' ? pageData.pageUrl.slice(0, 500) : '';
  const cleanTitle =
    typeof pageData.pageTitle === 'string' ? pageData.pageTitle.slice(0, 240) : '';
  const cleanSiteName =
    typeof pageData.siteName === 'string' ? pageData.siteName.slice(0, 120) : '';
  const cleanDesc =
    typeof pageData.metaDescription === 'string'
      ? pageData.metaDescription.slice(0, 600)
      : '';
  const cleanSelected =
    typeof pageData.selectedText === 'string' ? pageData.selectedText.slice(0, 1500) : '';
  const cleanHeadings = Array.isArray(pageData.headings)
    ? pageData.headings.slice(0, 25).map((h) => String(h).slice(0, 180))
    : [];
  const cleanText =
    typeof pageData.visibleText === 'string' ? pageData.visibleText.slice(0, maxVisibleChars) : '';
  const cleanHeaderFooter =
    typeof pageData.headerFooterText === 'string'
      ? pageData.headerFooterText.slice(0, 2400)
      : '';
  const cleanTables = Array.isArray(pageData.tables)
    ? pageData.tables.slice(0, 6).map((t) => String(t).slice(0, 1500))
    : [];
  const cleanStructured =
    typeof pageData.structuredData === 'string' ? pageData.structuredData.slice(0, 4000) : '';
  const cleanImageAlts = Array.isArray(pageData.imageAlts)
    ? pageData.imageAlts.slice(0, 15).map((a) => String(a).slice(0, 100))
    : [];
  const cleanLinks = Array.isArray(pageData.linksSummary)
    ? pageData.linksSummary.slice(0, 25).map((l) => ({
        text: String(l?.text || '').slice(0, 100),
        href: String(l?.href || '').slice(0, 300),
      }))
    : [];
  const interactiveText = buildInteractiveElementsText(pageData);

  if (!cleanTitle && !cleanText && cleanHeadings.length === 0 && !interactiveText && !cleanStructured) {
    return { block: '', cleanPageUrl, cleanTitle };
  }

  const lines: string[] = [
    '\n[HOST WEBSITE LIVE PAGE DATA]',
    `URL: ${cleanPageUrl || 'Current page'}`,
    `Title: ${cleanTitle || 'Untitled'}`,
  ];
  if (cleanSiteName) lines.push(`Site Name: ${cleanSiteName}`);
  if (cleanDesc) lines.push(`Description: ${cleanDesc}`);
  if (cleanSelected) lines.push(`User Highlighted / Selected Text: "${cleanSelected}"`);
  if (cleanHeadings.length) lines.push(`Headings: ${cleanHeadings.join(' | ')}`);
  if (cleanLinks.length) {
    lines.push(`Links:\n${cleanLinks.map((l) => `- ${l.text}: ${l.href}`).join('\n')}`);
  }
  if (interactiveText) lines.push(interactiveText.trim());
  if (cleanTables.length) {
    lines.push(`Tables:\n${cleanTables.map((t, i) => `[Table ${i + 1}]\n${t}`).join('\n\n')}`);
  }
  if (cleanStructured) lines.push(`Structured Data (JSON-LD):\n${cleanStructured}`);
  if (cleanImageAlts.length) lines.push(`Images: ${cleanImageAlts.join(' | ')}`);
  if (cleanHeaderFooter) lines.push(`Header & Footer Details:\n${cleanHeaderFooter}`);
  if (cleanText) lines.push(`Page Content:\n${cleanText}`);

  return {
    block: lines.join('\n'),
    cleanPageUrl,
    cleanTitle,
  };
}

const REGISTRY_CACHE_PATH = path.join(os.tmpdir(), 'bouni-embed-registry.json');
const activeEmbedRegistry = new Map<string, RuntimeEmbedEntry>();

function loadPersistedRegistry(): void {
  try {
    if (!fs.existsSync(REGISTRY_CACHE_PATH)) return;
    const raw = fs.readFileSync(REGISTRY_CACHE_PATH, 'utf-8');
    const items = JSON.parse(raw) as RuntimeEmbedEntry[];
    if (Array.isArray(items)) {
      for (const item of items) {
        if (item?.apiKeyHash) {
          activeEmbedRegistry.set(item.apiKeyHash, item);
        }
      }
    }
  } catch {
    // Ignore malformed cache
  }
}

function persistRegistry(): void {
  try {
    const entries = Array.from(activeEmbedRegistry.values());
    fs.writeFileSync(REGISTRY_CACHE_PATH, JSON.stringify(entries), 'utf-8');
  } catch {
    // Best-effort runtime cache
  }
}

loadPersistedRegistry();

export function hashEmbedApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function getEmbedEntryByRawKey(rawKey: string): RuntimeEmbedEntry | undefined {
  if (!rawKey || typeof rawKey !== 'string') return undefined;
  return activeEmbedRegistry.get(hashEmbedApiKey(rawKey.trim()));
}

export function isOriginAllowed(originHeader: string | undefined, allowedOrigins: string[]): boolean {
  if (!allowedOrigins || allowedOrigins.length === 0) return true;
  if (allowedOrigins.includes('*')) return true;
  if (!originHeader) return true; // server-to-server / curl / same-origin

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }

  return allowedOrigins.some((rawAllowed) => {
    const allowed = rawAllowed.trim();
    if (!allowed) return false;
    if (allowed === '*') return true;
    try {
      const normalized = allowed.includes('://') ? allowed : `https://${allowed}`;
      const allowedUrl = new URL(normalized);
      return parsedOrigin.origin === allowedUrl.origin;
    } catch {
      return false;
    }
  });
}

function setPublicWidgetCors(req: Request, res: Response): void {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-bouni-key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
}

export function registerEmbedRoutes(app: Express): void {
  // Generate a new scoped embed API key (returns raw key ONCE; only prefix + SHA-256 hash stored)
  app.post('/api/embed/keys', requireFirebaseAuth, (_req: Request, res: Response) => {
    const rawRandom = crypto.randomBytes(18).toString('hex');
    const prefix = `bc_live_${rawRandom.slice(0, 6)}`;
    const rawKey = `${prefix}_${rawRandom.slice(6)}`;
    const apiKeyHash = hashEmbedApiKey(rawKey);
    res.json({
      rawKey,
      apiKeyPrefix: prefix,
      apiKeyHash,
    });
  });

  // Sync user's active embed configs + selected knowledge chunks to the server runtime registry
  app.post('/api/embed/sync', requireFirebaseAuth, (req: Request, res: Response) => {
    const uid = req.user!.uid;
    const { configs, chunks } = req.body as {
      configs?: Array<{
        configId: string;
        name: string;
        apiKeyPrefix: string;
        apiKeyHash: string;
        allowedOrigins?: string[];
        systemPrompt: string;
        accentColor: string;
        orbStyle: 'neural' | 'minimal' | 'waveform';
        permittedTools: string[];
        knowledgeDocumentIds?: string[];
        enabled: boolean;
      }>;
      chunks?: RagChunkCandidate[];
    };

    const userChunks = Array.isArray(chunks) ? chunks : [];

    for (const [hash, entry] of activeEmbedRegistry.entries()) {
      if (entry.userId === uid) {
        activeEmbedRegistry.delete(hash);
      }
    }

    let synced = 0;
    for (const cfg of configs || []) {
      if (!cfg.apiKeyHash || !cfg.configId) continue;
      const docIds = new Set(cfg.knowledgeDocumentIds || []);
      const scopedChunks =
        docIds.size > 0
          ? userChunks.filter((c) => docIds.has(c.documentId))
          : userChunks;

      activeEmbedRegistry.set(cfg.apiKeyHash, {
        configId: cfg.configId,
        userId: uid,
        name: cfg.name,
        apiKeyPrefix: cfg.apiKeyPrefix,
        apiKeyHash: cfg.apiKeyHash,
        allowedOrigins: cfg.allowedOrigins || [],
        systemPrompt: cfg.systemPrompt,
        accentColor: cfg.accentColor || '#3B82F6',
        orbStyle: cfg.orbStyle || 'neural',
        permittedTools: cfg.permittedTools || [],
        enabled: Boolean(cfg.enabled),
        knowledgeChunks: scopedChunks,
      });
      synced += 1;
    }

    persistRegistry();
    res.json({ synced });
  });

  // CORS preflights for external website widgets
  app.options('/api/v1/embed/config', (req: Request, res: Response) => {
    setPublicWidgetCors(req, res);
    res.status(204).end();
  });

  app.options('/api/v1/embed/chat', (req: Request, res: Response) => {
    setPublicWidgetCors(req, res);
    res.status(204).end();
  });

  app.options('/api/v1/embed/chat/stream', (req: Request, res: Response) => {
    setPublicWidgetCors(req, res);
    res.status(204).end();
  });

  app.options('/api/v1/embed/tts', (req: Request, res: Response) => {
    setPublicWidgetCors(req, res);
    res.status(204).end();
  });

  // Public Embed Config lookup (authenticated via x-bouni-key)
  app.get('/api/v1/embed/config', (req: Request, res: Response) => {
    setPublicWidgetCors(req, res);
    const rawKey = String(req.headers['x-bouni-key'] || req.query.key || '');
    if (!rawKey) {
      res.status(401).json({ error: 'Missing x-bouni-key header' });
      return;
    }
    const entry = activeEmbedRegistry.get(hashEmbedApiKey(rawKey));
    if (!entry || !entry.enabled) {
      res.status(403).json({ error: 'Invalid or disabled Bouni Embed API key' });
      return;
    }
    if (!isOriginAllowed(req.headers.origin, entry.allowedOrigins)) {
      res.status(403).json({ error: 'Origin not allowed for this Bouni Embed key' });
      return;
    }
    res.json({
      configId: entry.configId,
      name: entry.name,
      accentColor: entry.accentColor,
      orbStyle: entry.orbStyle,
      permittedTools: entry.permittedTools,
    });
  });

  // Public Embed Chat & Host Website Data Reader Endpoint
  app.post('/api/v1/embed/chat', async (req: Request, res: Response) => {
    setPublicWidgetCors(req, res);
    try {
      assertGeminiConfigured();
      const rawKey = String(req.headers['x-bouni-key'] || '');
      if (!rawKey) {
        res.status(401).json({ error: 'Missing x-bouni-key header' });
        return;
      }

      const entry = activeEmbedRegistry.get(hashEmbedApiKey(rawKey));
      if (!entry || !entry.enabled) {
        res.status(403).json({ error: 'Invalid, unsynced, or disabled Bouni Embed API key' });
        return;
      }

      if (!isOriginAllowed(req.headers.origin, entry.allowedOrigins)) {
        res.status(403).json({ error: 'Origin not permitted by allowedOrigins policy' });
        return;
      }

      const { message, hostContext, pageData, history, attachment } = req.body as {
        message?: string;
        hostContext?: Record<string, unknown>;
        pageData?: HostPageDataPayload;
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
        attachment?: {
          name?: string;
          mimeType?: string;
          textContent?: string;
          dataBase64?: string;
        };
      };

      if ((!message || !message.trim()) && !attachment) {
        res.status(400).json({ error: 'Message or attachment is required' });
        return;
      }
      const effectiveMessage = (message || '').trim() || `Analyze the attached file: ${attachment?.name || 'attachment'}`;

      const citations: Citation[] = [];
      let kbContext = '';

      if (entry.permittedTools.includes('knowledge_base') && entry.knowledgeChunks.length > 0) {
        const hits = await semanticSearchChunks(effectiveMessage, entry.knowledgeChunks, 4, 0.42);
        if (hits.length > 0) {
          kbContext = hits
            .map((h, i) => `[KB ${i + 1}: ${h.fileName}]\n${h.content}`)
            .join('\n\n');
          for (const h of hits) {
            citations.push({
              sourceId: h.chunkId,
              title: `${h.fileName} (chunk ${h.chunkIndex + 1})`,
              snippet: h.content.slice(0, 220),
              sourceType: 'knowledge_base',
              score: h.score,
            });
          }
        }
      }

      // Format automatically captured host website data
      const { block: hostPageBlock, cleanPageUrl, cleanTitle } = buildHostPageDataBlock(pageData, 16000);
      if (hostPageBlock && cleanPageUrl && /^https?:\/\//i.test(cleanPageUrl)) {
        citations.push({
          sourceId: `page_${Date.now()}`,
          title: cleanTitle || cleanPageUrl,
          uri: cleanPageUrl,
          sourceType: 'url_context',
        });
      }

      const hostBlock =
        hostContext && Object.keys(hostContext).length > 0
          ? `\n[HOST APPLICATION CONTEXT]\n${JSON.stringify(hostContext, null, 2).slice(0, 8000)}`
          : '';

      const systemInstruction = `${entry.systemPrompt}

You are Bouni Embedded Assistant ("${entry.name}"), running inside an external website.
Permitted tools: ${entry.permittedTools.join(', ') || 'Page context only'}.

GROUNDING & FUNCTIONALITY RULES:
1. Primary Sources: Use [HOST WEBSITE LIVE PAGE DATA], [HOST APPLICATION CONTEXT], and [Knowledge Base Context] as your primary sources of truth.
2. Live Web Search: If web search is enabled and the user asks about current external facts, people, roles, or information not on the current page, verify via Google Search.
3. No Guessing: If a factual question is not answered by the page data, Knowledge Base, host context, or live search results, state clearly: "I couldn't find this" instead of guessing.
4. Citations: Mention the page section, Knowledge Base file name, or source URL when answering factual questions.
5. Helpful Action: Help the website visitor navigate, summarize the current page, compare items/options shown on the page, or answer questions clearly and concisely.
${kbContext ? `\n[Knowledge Base Context]\n${kbContext}` : ''}${hostPageBlock}${hostBlock}`;

      const formattedHistory = (history || []).slice(-8).map((h) => ({
        role: h.role === 'user' ? ('user' as const) : ('model' as const),
        parts: [{ text: h.content }],
      }));

      const userParts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [];

      if (attachment && typeof attachment === 'object') {
        const cleanName = typeof attachment.name === 'string' ? attachment.name.slice(0, 140) : 'attachment';
        const allowedInlineMimes = new Set([
          'image/png',
          'image/jpeg',
          'image/webp',
          'image/gif',
          'application/pdf',
        ]);
        if (
          typeof attachment.dataBase64 === 'string' &&
          typeof attachment.mimeType === 'string' &&
          allowedInlineMimes.has(attachment.mimeType) &&
          attachment.dataBase64.length <= 7_000_000
        ) {
          userParts.push({
            inlineData: {
              mimeType: attachment.mimeType,
              data: attachment.dataBase64,
            },
          });
          userParts.push({ text: `[Attached file: ${cleanName}]` });
        } else if (typeof attachment.textContent === 'string' && attachment.textContent.trim()) {
          userParts.push({
            text: `[Attached file: ${cleanName}]\n${attachment.textContent.slice(0, 20000)}`,
          });
        }
      }
      userParts.push({ text: effectiveMessage });

      const useSearch = entry.permittedTools.includes('web_search');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [...formattedHistory, { role: 'user', parts: userParts }],
        config: {
          systemInstruction,
          ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
        },
      });

      const webChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      for (const wc of webChunks) {
        if (wc.web?.uri && !citations.some((c) => c.uri === wc.web?.uri)) {
          citations.push({
            sourceId: `web_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            title: wc.web.title || wc.web.uri,
            uri: wc.web.uri,
            sourceType: 'web_search',
          });
        }
      }

      res.json({
        reply: (response.text || '').trim(),
        citations,
        assistantName: entry.name,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Public Streaming Agentic Chat Endpoint (SSE: real-time token typing + live host actions + tools)
  app.post('/api/v1/embed/chat/stream', async (req: Request, res: Response) => {
    setPublicWidgetCors(req, res);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const sendEvent = (type: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type, data })}\n\n`);
      }
    };

    try {
      assertGeminiConfigured();
      const rawKey = String(req.headers['x-bouni-key'] || '');
      if (!rawKey) {
        sendEvent('error', { message: 'Missing x-bouni-key header' });
        res.end();
        return;
      }

      const entry = getEmbedEntryByRawKey(rawKey);
      if (!entry || !entry.enabled) {
        sendEvent('error', { message: 'Invalid, unsynced, or disabled Bouni Embed API key' });
        res.end();
        return;
      }
      if (!isOriginAllowed(req.headers.origin, entry.allowedOrigins)) {
        sendEvent('error', { message: 'Origin not permitted by allowedOrigins policy' });
        res.end();
        return;
      }

      const { message, hostContext, pageData, history, attachment } = req.body as {
        message?: string;
        hostContext?: Record<string, unknown>;
        pageData?: HostPageDataPayload;
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
        attachment?: {
          name?: string;
          mimeType?: string;
          textContent?: string;
          dataBase64?: string;
        };
      };

      if ((!message || !message.trim()) && !attachment) {
        sendEvent('error', { message: 'Message or attachment is required' });
        res.end();
        return;
      }

      const effectiveMessage =
        (message || '').trim() || `Analyze the attached file: ${attachment?.name || 'attachment'}`;

      const citations: Citation[] = [];
      const performedActions: HostPageAction[] = [];
      const allowKb = entry.permittedTools.includes('knowledge_base') && entry.knowledgeChunks.length > 0;
      const allowWeb = entry.permittedTools.includes('web_search');

      sendEvent('activity', { label: 'Reading live page & planning...' });

      // Pre-generation Knowledge Base retrieval
      let kbContext = '';
      if (allowKb) {
        const hits = await semanticSearchChunks(effectiveMessage, entry.knowledgeChunks, 4, 0.42);
        if (hits.length > 0) {
          kbContext = hits
            .map((h, i) => `[KB ${i + 1}: ${h.fileName}]\n${h.content}`)
            .join('\n\n');
          for (const h of hits) {
            const cit: Citation = {
              sourceId: h.chunkId,
              title: `${h.fileName} (chunk ${h.chunkIndex + 1})`,
              snippet: h.content.slice(0, 220),
              sourceType: 'knowledge_base',
              score: h.score,
            };
            citations.push(cit);
            sendEvent('citation', cit);
          }
        }
      }

      // Format host website DOM, tables, structured JSON-LD, header/footer, selected text & interactive elements
      const { block: hostPageBlock, cleanPageUrl, cleanTitle } = buildHostPageDataBlock(pageData, 16000);
      if (hostPageBlock && cleanPageUrl && /^https?:\/\//i.test(cleanPageUrl)) {
        const pageCit: Citation = {
          sourceId: `page_${Date.now()}`,
          title: cleanTitle || cleanPageUrl,
          uri: cleanPageUrl,
          sourceType: 'url_context',
        };
        citations.push(pageCit);
        sendEvent('citation', pageCit);
      }

      const hostBlock =
        hostContext && Object.keys(hostContext).length > 0
          ? `\n[HOST APPLICATION CONTEXT]\n${JSON.stringify(hostContext, null, 2).slice(0, 8000)}`
          : '';

      const systemInstruction = `${entry.systemPrompt}

You are **Bouni AI**, an extraordinarily capable real-time agentic assistant embedded directly inside the user's website/software ("${entry.name}").
You write crisp, clear, well-structured answers (use Markdown headings, bullet lists, **bold**, and fenced code blocks when helpful — just like ChatGPT).

POWERFUL REAL-TIME CAPABILITIES:
1. Live Page Action Engine (\`perform_page_action\`): Whenever the user asks you to DO something on the website/software — scroll down/up/to a section, highlight/find text, click a button or link, fill a search box or form field, navigate to a URL, copy text/code to clipboard, or download a file (.md, .csv, .json, .txt, .js, .py) — CALL \`perform_page_action\` immediately to perform it in real time!
2. Coding Dataset (\`search_code_dataset\`): Search the built-in 20,022-example CodeAlpaca-20k dataset for verified coding patterns and solutions.
3. Live JS Sandbox (\`execute_javascript_sandbox\`): Run real JavaScript calculations, data transforms, or algorithm checks before giving numerical/logic answers.
4. Knowledge Base (\`search_knowledge_base\`): Use bound document excerpts as primary source when relevant.
5. ${allowWeb ? 'Live Web Search (`googleSearch`): Verify current external facts, people, roles, or news online.' : 'Only use page context, Knowledge Base, and built-in tools.'}

GROUNDING RULES:
- Cite the exact page section, document name, dataset example, or verified URL for factual claims.
- If a factual question is not answered by the page data, Knowledge Base, or web search, say "I couldn't find this" instead of guessing.
- After performing any live action, confirm clearly and concisely what you did.
${kbContext ? `\n[Knowledge Base Context]\n${kbContext}` : ''}${hostPageBlock}${hostBlock}`;

      const contents: Content[] = (history || []).slice(-10).map((h) => ({
        role: h.role === 'user' ? ('user' as const) : ('model' as const),
        parts: [{ text: h.content }],
      }));

      const userParts: Part[] = [];
      if (attachment && typeof attachment === 'object') {
        const cleanName = typeof attachment.name === 'string' ? attachment.name.slice(0, 140) : 'attachment';
        const allowedInlineMimes = new Set([
          'image/png',
          'image/jpeg',
          'image/webp',
          'image/gif',
          'application/pdf',
        ]);
        if (
          typeof attachment.dataBase64 === 'string' &&
          typeof attachment.mimeType === 'string' &&
          allowedInlineMimes.has(attachment.mimeType) &&
          attachment.dataBase64.length <= 7_000_000
        ) {
          userParts.push({
            inlineData: {
              mimeType: attachment.mimeType,
              data: attachment.dataBase64,
            },
          });
          userParts.push({ text: `[Attached file: ${cleanName}]` });
        } else if (typeof attachment.textContent === 'string' && attachment.textContent.trim()) {
          userParts.push({
            text: `[Attached file: ${cleanName}]\n${attachment.textContent.slice(0, 20000)}`,
          });
        }
      }
      userParts.push({ text: effectiveMessage });
      contents.push({ role: 'user', parts: userParts });

      const functionDeclarations: FunctionDeclaration[] = [
        embedSearchCodeDecl,
        embedRunJsDecl,
        embedPageActionDecl,
      ];
      if (allowKb) functionDeclarations.push(embedSearchKbDecl);

      const tools: Array<Record<string, unknown>> = [{ functionDeclarations }];
      if (allowWeb) {
        tools.unshift({ googleSearch: {} });
      }

      let fullReply = '';
      let turns = 0;
      const maxTurns = 4;

      while (turns < maxTurns) {
        turns += 1;
        const stream = await ai.models.generateContentStream({
          model: 'gemini-4-hydrogen',
          contents,
          config: {
            systemInstruction,
            tools,
            toolConfig: { includeServerSideToolInvocations: true },
          },
        });

        let turnText = '';
        const pendingCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }> = [];
        const modelParts: Part[] = [];

        for await (const chunk of stream) {
          const webChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
          for (const wc of webChunks) {
            if (wc.web?.uri && !citations.some((c) => c.uri === wc.web?.uri)) {
              const cit: Citation = {
                sourceId: `web_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                title: wc.web.title || wc.web.uri,
                uri: wc.web.uri,
                sourceType: 'web_search',
              };
              citations.push(cit);
              sendEvent('citation', cit);
            }
          }

          if (chunk.text) {
            turnText += chunk.text;
            fullReply += chunk.text;
            sendEvent('token', { text: chunk.text });
          }

          const cParts = chunk.candidates?.[0]?.content?.parts || [];
          for (const p of cParts) {
            modelParts.push(p);
          }

          const fcs = chunk.functionCalls || [];
          for (const fc of fcs) {
            pendingCalls.push({
              id: fc.id,
              name: fc.name,
              args: (fc.args || {}) as Record<string, unknown>,
            });
          }
        }

        if (pendingCalls.length === 0) {
          break;
        }

        contents.push({ role: 'model', parts: modelParts });
        const responseParts: Part[] = [];

        for (const call of pendingCalls) {
          const args = call.args || {};
          let toolResult: Record<string, unknown> = { ok: false };

          if (call.name === 'perform_page_action') {
            const action = sanitizeHostAction(args);
            if (action) {
              performedActions.push(action);
              sendEvent('activity', { label: action.summary });
              sendEvent('action', action);
              toolResult = { executed: true, actionType: action.actionType, summary: action.summary };
            } else {
              toolResult = { executed: false, error: 'Unsupported or unsafe action blocked.' };
            }
          } else if (call.name === 'search_knowledge_base' && allowKb) {
            sendEvent('activity', { label: 'Searching Knowledge Base...' });
            const hits = await semanticSearchChunks(String(args.query || effectiveMessage), entry.knowledgeChunks, 4, 0.42);
            for (const h of hits) {
              const cit: Citation = {
                sourceId: h.chunkId,
                title: `${h.fileName} (chunk ${h.chunkIndex + 1})`,
                snippet: h.content.slice(0, 220),
                sourceType: 'knowledge_base',
                score: h.score,
              };
              if (!citations.some((c) => c.sourceId === cit.sourceId)) {
                citations.push(cit);
                sendEvent('citation', cit);
              }
            }
            toolResult = {
              found: hits.length > 0,
              matches: hits.map((h) => ({ fileName: h.fileName, content: h.content })),
            };
          } else if (call.name === 'search_code_dataset') {
            sendEvent('activity', { label: 'Searching CodeAlpaca-20k...' });
            await ensureCodeDatasetLoaded();
            const hits = searchCodeDataset(String(args.query || effectiveMessage), {
              limit: 3,
              language: typeof args.language === 'string' ? args.language : 'all',
            });
            for (const h of hits) {
              const cit: Citation = {
                sourceId: `codealpaca_${h.id}`,
                title: `CodeAlpaca-20k #${h.id} (${h.language})`,
                uri: getDatasetPageUrl(),
                snippet: h.instruction.slice(0, 220),
                sourceType: 'knowledge_base',
              };
              if (!citations.some((c) => c.sourceId === cit.sourceId)) {
                citations.push(cit);
                sendEvent('citation', cit);
              }
            }
            toolResult = {
              found: hits.length > 0,
              matches: hits.map((h) => ({
                id: h.id,
                language: h.language,
                instruction: h.instruction,
                output: h.output,
              })),
            };
          } else if (call.name === 'execute_javascript_sandbox') {
            const title = String(args.title || 'Sandbox calculation');
            sendEvent('activity', { label: `Running: ${title}...` });
            const execRes = executeInJsSandbox(String(args.code || ''));
            toolResult = execRes;
          }

          responseParts.push({
            functionResponse: {
              id: call.id,
              name: call.name || 'tool',
              response: toolResult,
            },
          });
        }

        contents.push({ role: 'user', parts: responseParts });
      }

      if (!fullReply.trim() && performedActions.length > 0) {
        const confirm = performedActions.map((a) => `✓ ${a.summary}`).join('\n');
        fullReply = confirm;
        sendEvent('token', { text: confirm });
      }

      sendEvent('done', {
        reply: fullReply.trim(),
        citations,
        actions: performedActions,
        assistantName: entry.name,
      });
      res.end();
    } catch (err) {
      const formatted = formatGeminiError(err);
      sendEvent('error', { message: formatted.message, status: formatted.status });
      res.end();
    }
  });

  // Public Embed Voice Playback (TTS via Gemini Flash Lite TTS)
  app.post('/api/v1/embed/tts', async (req: Request, res: Response) => {
    setPublicWidgetCors(req, res);
    try {
      assertGeminiConfigured();
      const rawKey = String(req.headers['x-bouni-key'] || '');
      if (!rawKey) {
        res.status(401).json({ error: 'Missing x-bouni-key header' });
        return;
      }

      const entry = activeEmbedRegistry.get(hashEmbedApiKey(rawKey));
      if (!entry || !entry.enabled) {
        res.status(403).json({ error: 'Invalid, unsynced, or disabled Bouni Embed API key' });
        return;
      }
      if (!isOriginAllowed(req.headers.origin, entry.allowedOrigins)) {
        res.status(403).json({ error: 'Origin not permitted by allowedOrigins policy' });
        return;
      }

      const { text } = req.body as { text?: string };
      if (!text || !text.trim()) {
        res.status(400).json({ error: 'Text is required' });
        return;
      }

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: text.slice(0, 1500),
                speechMetadata: {
                  style: 'Warm, clear, helpful website assistant',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Zephyr' },
            },
          },
        },
      });

      const audioBase64 = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!audioBase64) {
        res.status(500).json({ error: 'Speech generation returned empty audio.' });
        return;
      }
      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });
}
