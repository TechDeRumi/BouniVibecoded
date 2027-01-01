import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express, { Request, Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { requireFirebaseAuth } from './server/auth.ts';
import {
  browseCodeDataset,
  ensureCodeDatasetLoaded,
  getCodeDatasetStats,
  searchCodeDataset,
  syncCodeDatasetFromHuggingFace,
} from './server/codeDataset.ts';
import { registerEmbedRoutes } from './server/embedApi.ts';
import { analyzeUploadedFile, askUploadedFileQuestion } from './server/fileAnalyzer.ts';
import { ai, assertGeminiConfigured, formatGeminiError, ttsAi } from './server/gemini.ts';
import { attachLiveVoiceWebSocket } from './server/liveBridge.ts';
import { runAgenticOrchestration } from './server/orchestrator.ts';
import {
  chunkText,
  extractTextFromUpload,
  generateEmbeddings,
  RagChunkCandidate,
  semanticSearchChunks,
  summarizeDocument,
} from './server/rag.ts';

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_FRONTEND_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((raw) => raw.trim())
  .filter(Boolean)
  .map((raw) => {
    try {
      const normalized = raw.includes('://') ? raw : `https://${raw}`;
      const u = new URL(normalized);
      return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : '';
    } catch {
      return '';
    }
  })
  .filter(Boolean);

function isAllowedFrontendOrigin(originHeader: string | undefined): boolean {
  if (!originHeader || ALLOWED_FRONTEND_ORIGINS.length === 0) return false;
  try {
    const parsed = new URL(originHeader).origin;
    return ALLOWED_FRONTEND_ORIGINS.includes(parsed);
  } catch {
    return false;
  }
}
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));
  app.use('/api', (req, res, next) => {
    if (req.path.startsWith('/v1/embed/')) {
      next();
      return;
    }
    const origin = req.headers.origin;
    if (origin && isAllowedFrontendOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-bouni-key');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    } else if (req.method === 'OPTIONS' && origin && ALLOWED_FRONTEND_ORIGINS.length > 0) {
      res.status(403).json({ error: 'Origin not allowed' });
      return;
    }
    next();
  });
  app.use(express.static(path.resolve(process.cwd(), 'public')));

  // Health check (no sensitive details)
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'bouni-call' });
  });

  // 1. Agentic Orchestration Chat (SSE Streaming)
  app.post('/api/chat/stream', requireFirebaseAuth, async (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (event: { type: string; data: unknown }) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    };

    try {
      const {
        conversationId,
        message,
        history,
        memories,
        knowledgeChunks,
        language,
        thinkingLevel,
        screenContextImageBase64,
        attachedContextText,
        connectedIntegrations,
      } = req.body;

      if (!message || typeof message !== 'string') {
        sendEvent({ type: 'error', data: { message: 'Message text is required.' } });
        res.end();
        return;
      }

      await runAgenticOrchestration(
        {
          userId: req.user!.uid,
          conversationId: String(conversationId || 'default'),
          message,
          history: Array.isArray(history) ? history : [],
          memories: Array.isArray(memories) ? memories : [],
          knowledgeChunks: Array.isArray(knowledgeChunks) ? knowledgeChunks : [],
          language,
          thinkingLevel,
          screenContextImageBase64,
          attachedContextText,
          connectedIntegrations: Array.isArray(connectedIntegrations)
            ? connectedIntegrations
            : [],
        },
        sendEvent
      );
      res.end();
    } catch (err) {
      const formatted = formatGeminiError(err);
      sendEvent({ type: 'error', data: { message: formatted.message, status: formatted.status } });
      res.end();
    }
  });

  // 2. RAG Document Ingestion (Extract -> Clean -> Chunk -> Embed via gemini-embedding-2 -> Summarize)
  app.post(
    '/api/documents/ingest',
    requireFirebaseAuth,
    upload.single('file'),
    async (req: Request, res: Response) => {
      try {
        assertGeminiConfigured();
        if (!req.file) {
          res.status(400).json({ error: 'No document file provided.' });
          return;
        }
        const { originalname, mimetype, buffer, size } = req.file;
        const extractedText = await extractTextFromUpload(buffer, originalname, mimetype);
        if (!extractedText) {
          res.status(400).json({ error: 'Could not extract readable text from this file.' });
          return;
        }
        const chunks = chunkText(extractedText);
        const embeddings = await generateEmbeddings(chunks);
        const summary = await summarizeDocument(originalname, extractedText);

        res.json({
          fileName: originalname,
          fileType: mimetype || path.extname(originalname) || 'text/plain',
          fileSize: size,
          summary,
          chunks: chunks.map((content, idx) => ({
            chunkIndex: idx,
            content,
            embedding: embeddings[idx] || [],
          })),
        });
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // 2B. Direct Document & File Analysis (.pdf, .docx, .xlsx, .pptx via gemini-4-hydrogen)
  app.post(
    '/api/files/analyze',
    requireFirebaseAuth,
    upload.single('file'),
    async (req: Request, res: Response) => {
      try {
        assertGeminiConfigured();
        if (!req.file) {
          res.status(400).json({ error: 'Please upload a PDF, DOCX, XLSX, or PPTX file.' });
          return;
        }
        const focusPrompt =
          typeof req.body?.focusPrompt === 'string' ? req.body.focusPrompt : undefined;
        const result = await analyzeUploadedFile({
          userId: req.user!.uid,
          buffer: req.file.buffer,
          fileName: req.file.originalname,
          mimeType: req.file.mimetype,
          focusPrompt,
        });
        res.json(result);
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // 2C. Grounded Follow-Up Q&A on Uploaded Document
  app.post('/api/files/ask', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      assertGeminiConfigured();
      const { analysisId, question, history } = req.body as {
        analysisId?: string;
        question?: string;
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      };
      if (!analysisId || !question?.trim()) {
        res.status(400).json({ error: 'analysisId and question are required.' });
        return;
      }
      const result = await askUploadedFileQuestion({
        userId: req.user!.uid,
        analysisId,
        question: question.trim(),
        history: Array.isArray(history) ? history : [],
      });
      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Semantic Knowledge Search Endpoint (for KB explorer & testing)
  app.post('/api/rag/search', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      assertGeminiConfigured();
      const { query, chunks, topK } = req.body as {
        query?: string;
        chunks?: RagChunkCandidate[];
        topK?: number;
      };
      if (!query || !query.trim()) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }
      const results = await semanticSearchChunks(
        query,
        Array.isArray(chunks) ? chunks : [],
        Math.min(10, Math.max(1, Number(topK || 5)))
      );
      res.json({ results });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. Text-to-Speech endpoint for reading workspace responses or non-Live playback
  app.post('/api/voice/tts', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      assertGeminiConfigured();
      const { text, voiceName } = req.body as { text?: string; voiceName?: string };
      if (!text || !text.trim()) {
        res.status(400).json({ error: 'Text is required for speech generation.' });
        return;
      }
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: text.slice(0, 3500),
                speechMetadata: {
                  style: 'Warm, clear, intelligent conversational companion',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: voiceName || 'Zephyr' },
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

  // 5. Execute Approved Sensitive Task
  app.post('/api/tasks/execute', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      assertGeminiConfigured();
      const { taskDescription, actionType, draftPreview } = req.body as {
        taskDescription?: string;
        actionType?: string;
        draftPreview?: string;
      };
      if (!taskDescription) {
        res.status(400).json({ error: 'Task description is required.' });
        return;
      }
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `The user explicitly approved this action (${actionType || 'task'}): "${taskDescription}".
${draftPreview ? `Approved payload:\n${draftPreview}\n` : ''}
Prepare the finalized execution summary and ready-to-use output. Note clearly if an external provider integration (like SMTP/Gmail) is not connected so the user can copy or authorize it.`,
      });
      res.json({ result: (response.text || 'Task executed.').trim() });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 5B. CodeAlpaca-20k Dataset API (status, search, browse, sync)
  app.get('/api/datasets/code-alpaca/status', requireFirebaseAuth, async (_req: Request, res: Response) => {
    try {
      await ensureCodeDatasetLoaded();
      res.json(getCodeDatasetStats());
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load CodeAlpaca-20k dataset status.',
      });
    }
  });

  app.get('/api/datasets/code-alpaca/search', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      await ensureCodeDatasetLoaded();
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 300) : '';
      const language = typeof req.query.language === 'string' ? req.query.language.slice(0, 32) : 'all';
      const limit = Math.min(30, Math.max(1, Number(req.query.limit || 12)));
      const results = searchCodeDataset(q, { limit, language });
      res.json({ results, stats: getCodeDatasetStats() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to search CodeAlpaca-20k dataset.',
      });
    }
  });

  app.get('/api/datasets/code-alpaca/browse', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      await ensureCodeDatasetLoaded();
      const language = typeof req.query.language === 'string' ? req.query.language.slice(0, 32) : 'all';
      const limit = Math.min(50, Math.max(1, Number(req.query.limit || 12)));
      const offset = Math.max(0, Number(req.query.offset || 0));
      res.json(browseCodeDataset({ limit, offset, language }));
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to browse CodeAlpaca-20k dataset.',
      });
    }
  });

  app.post('/api/datasets/code-alpaca/sync', requireFirebaseAuth, async (_req: Request, res: Response) => {
    try {
      const stats = await syncCodeDatasetFromHuggingFace();
      res.json({ ok: true, stats });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to sync CodeAlpaca-20k from Hugging Face.',
      });
    }
  });

  // 6. Embeddable AI REST API routes
  registerEmbedRoutes(app);

  // Warm-load CodeAlpaca-20k dataset in the background so queries are instant
  void ensureCodeDatasetLoaded();

  const server = http.createServer(app);

  // Vite dev middleware vs production dist
  if (process.env.NODE_ENV !== 'production') {
    // Vite 8 emits wsTransport.connect() to port 24678 inside /@vite/client even when hmr/ws are false.
    // Serve all 5 client exports as a clean no-op HMR shim (keeping full CSS injection via updateStyle)
    // so the preview never logs "WebSocket closed without opened." while /ws/live stays active.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.send(
        [
          'const noop = () => {};',
          'export function createHotContext() {',
          '  return { data: {}, accept: noop, acceptExports: noop, decline: noop, dispose: noop, prune: noop, invalidate: noop, on: noop, off: noop, send: noop };',
          '}',
          'export function updateStyle(id, content) {',
          '  let el = document.querySelector(`style[data-vite-dev-id="${CSS.escape(id)}"]`);',
          '  if (!el) {',
          '    el = document.createElement("style");',
          '    el.setAttribute("data-vite-dev-id", id);',
          '    document.head.appendChild(el);',
          '  }',
          '  el.textContent = content;',
          '}',
          'export function removeStyle(id) {',
          '  document.querySelector(`style[data-vite-dev-id="${CSS.escape(id)}"]`)?.remove();',
          '}',
          'export function injectQuery(url) { return url; }',
          'export class ErrorOverlay {}',
        ].join('\n')
      );
    });

    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  attachLiveVoiceWebSocket(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Bouni Call server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Bouni Call server:', err);
  process.exit(1);
});
