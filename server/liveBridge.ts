import type { Server as HttpServer, IncomingMessage } from 'node:http';
import {
  Behavior,
  FunctionDeclaration,
  InteractionStatus,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyFirebaseIdToken } from './auth.ts';
import {
  ensureCodeDatasetLoaded,
  getDatasetPageUrl,
  searchCodeDataset,
} from './codeDataset.ts';
import {
  buildHostPageDataBlock,
  getEmbedEntryByRawKey,
  HostPageDataPayload,
  isOriginAllowed,
  sanitizeHostAction,
} from './embedApi.ts';
import { assertGeminiConfigured, ai, liveAi } from './gemini.ts';
import { executeInJsSandbox, OrchestratorMemoryInput } from './orchestrator.ts';
import { RagChunkCandidate, semanticSearchChunks } from './rag.ts';
import type { Artifact, Citation, SupportedLanguage, ThinkingDepth } from '../src/types/bouni.ts';

interface LiveInitPayload {
  type: 'init';
  token: string;
  conversationId: string;
  voiceName?: string;
  language?: SupportedLanguage;
  thinkingLevel?: ThinkingDepth;
  memories?: OrchestratorMemoryInput[];
  knowledgeChunks?: RagChunkCandidate[];
}

const LANGUAGE_HINTS: Record<SupportedLanguage, string> = {
  en: 'English',
  ur: 'Urdu',
  ps: 'Pashto',
  hno: 'Hindko',
};

const liveSearchKnowledgeTool: FunctionDeclaration = {
  name: 'search_knowledge_base',
  description: 'Searches the user private knowledge base documents for relevant excerpts and citations.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: { type: Type.STRING, description: 'Search query' },
    },
    required: ['query'],
  },
};

const liveSearchCodeDatasetTool: FunctionDeclaration = {
  name: 'search_code_dataset',
  description:
    'Searches the built-in CodeAlpaca-20k dataset (20,022 coding instruction/output examples) for verified programming examples and snippets.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: { type: Type.STRING, description: 'Programming question or algorithm query' },
      language: { type: Type.STRING, description: 'Optional language filter (e.g. python, javascript, sql)' },
    },
    required: ['query'],
  },
};

const liveSearchWebTool: FunctionDeclaration = {
  name: 'search_web',
  description:
    'Searches the live web via Google Search for current facts about people, roles, organizations, events, and news, returning grounded answers and source URLs.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: { type: Type.STRING, description: 'Web search query' },
    },
    required: ['query'],
  },
};

const liveCreateArtifactTool: FunctionDeclaration = {
  name: 'create_workspace_artifact',
  description: 'Creates a structured document, code snippet, data table, or project plan in the user workspace.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING },
      artifactType: { type: Type.STRING, description: 'document, code, data_table, project_plan, email_draft' },
      content: { type: Type.STRING },
    },
    required: ['title', 'artifactType', 'content'],
  },
};

const liveRunCodeTool: FunctionDeclaration = {
  name: 'execute_javascript_sandbox',
  description: 'Executes JavaScript code in a safe sandbox to verify calculations or logic.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING },
      code: { type: Type.STRING },
    },
    required: ['title', 'code'],
  },
};

const liveSaveMemoryTool: FunctionDeclaration = {
  name: 'save_user_memory',
  description: 'Saves a durable user preference or project fact to long-term memory.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      memoryType: { type: Type.STRING, description: 'preference, project, fact, workflow' },
      content: { type: Type.STRING },
      importance: { type: Type.NUMBER },
    },
    required: ['memoryType', 'content', 'importance'],
  },
};

const liveApprovalTool: FunctionDeclaration = {
  name: 'request_sensitive_action_approval',
  description: 'Queues sensitive actions (sending email, deleting data, publishing) for explicit user approval.',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      actionType: { type: Type.STRING },
      taskDescription: { type: Type.STRING },
      draftPreview: { type: Type.STRING },
    },
    required: ['actionType', 'taskDescription'],
  },
};

const livePageActionTool: FunctionDeclaration = {
  name: 'perform_page_action',
  description:
    'Executes a real-time action directly inside the user host website/software right now (scrolling, highlighting text, clicking a safe button/link, filling a form field/search box, opening a verified http/https URL, copying text to clipboard, or downloading a generated file).',
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      actionType: {
        type: Type.STRING,
        description:
          'One of: scroll_to, highlight_text, click_element, fill_field, navigate_url, copy_to_clipboard, download_file',
      },
      target: { type: Type.STRING },
      value: { type: Type.STRING },
      fileName: { type: Type.STRING },
      summary: { type: Type.STRING },
    },
    required: ['actionType', 'summary'],
  },
};

function mapLiveThinkingLevel(depth?: ThinkingDepth): ThinkingLevel {
  if (depth === 'HIGH') return ThinkingLevel.HIGH;
  if (depth === 'MEDIUM') return ThinkingLevel.MEDIUM;
  return ThinkingLevel.LOW;
}

function attachHeartbeat(clientWs: WebSocket, label: string): () => void {
  let isAlive = true;
  clientWs.on('pong', () => {
    isAlive = true;
  });
  const timer = setInterval(() => {
    if (clientWs.readyState !== WebSocket.OPEN) {
      clearInterval(timer);
      return;
    }
    if (!isAlive) {
      console.warn(`[${label}] Terminating unresponsive WebSocket client`);
      clearInterval(timer);
      try {
        clientWs.terminate();
      } catch {
        // ignore terminate errors
      }
      return;
    }
    isAlive = false;
    try {
      clientWs.ping();
    } catch {
      clearInterval(timer);
    }
  }, 25000);
  timer.unref?.();
  return () => clearInterval(timer);
}

export function attachLiveVoiceWebSocket(server: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });
  const embedWss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req: IncomingMessage, socket, head) => {
    socket.on('error', (err) => {
      console.warn('[ws-upgrade] Socket error during upgrade:', err.message);
      socket.destroy();
    });

    let pathname = '';
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      pathname = reqUrl.pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname === '/ws/live') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
      return;
    }
    if (pathname === '/ws/embed-live') {
      embedWss.handleUpgrade(req, socket, head, (ws) => {
        embedWss.emit('connection', ws, req);
      });
      return;
    }
    socket.destroy();
  });

  // Real-time Call Agent WebSocket for the embedded Bouni AI widget (supports live screen vision!)
  embedWss.on('connection', (clientWs: WebSocket, req: IncomingMessage) => {
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let closed = false;
    const stopHeartbeat = attachHeartbeat(clientWs, 'ws/embed-live');

    const safeSend = (payload: unknown) => {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch (err) {
          console.warn('[ws/embed-live] send failed:', err instanceof Error ? err.message : err);
        }
      }
    };

    clientWs.on('error', (err) => {
      console.warn('[ws/embed-live] client socket error:', err.message);
    });

    clientWs.on('message', async (raw) => {
      let msg:
        | {
            type: 'init';
            apiKey: string;
            pageData?: HostPageDataPayload;
            hostContext?: Record<string, unknown>;
            voiceName?: string;
          }
        | { type: 'audio'; data: string }
        | { type: 'video'; data: string }
        | { type: 'text'; text: string }
        | { type: 'ping' };

      try {
        msg = JSON.parse(raw.toString());
      } catch {
        safeSend({ type: 'error', error: 'Invalid JSON payload received.' });
        return;
      }

      if (msg.type === 'ping') {
        safeSend({ type: 'pong', ts: Date.now() });
        return;
      }

      try {

        if (msg.type === 'init') {
          assertGeminiConfigured();
          const entry = getEmbedEntryByRawKey(msg.apiKey);
          if (!entry || !entry.enabled) {
            safeSend({ type: 'error', error: 'Invalid, unsynced, or disabled Bouni Embed API key.' });
            clientWs.close();
            return;
          }
          if (!isOriginAllowed(req.headers.origin, entry.allowedOrigins)) {
            safeSend({ type: 'error', error: 'Origin not permitted for this Bouni Embed key.' });
            clientWs.close();
            return;
          }

          const kbChunks = entry.knowledgeChunks || [];
          const allowKb = entry.permittedTools.includes('knowledge_base');
          const allowWeb = entry.permittedTools.includes('web_search');

          const { block: pageBlock } = buildHostPageDataBlock(msg.pageData, 10000);

          const hostCtxBlock =
            msg.hostContext && Object.keys(msg.hostContext).length > 0
              ? `\n[HOST APPLICATION CONTEXT]\n${JSON.stringify(msg.hostContext, null, 2).slice(0, 5000)}`
              : '';

          const toolDecls: FunctionDeclaration[] = [
            liveSearchCodeDatasetTool,
            liveRunCodeTool,
            livePageActionTool,
          ];
          if (allowKb) toolDecls.push(liveSearchKnowledgeTool);
          if (allowWeb) toolDecls.push(liveSearchWebTool);

          const systemInstruction = `You are Bouni AI, the real-time voice, live-screen, and action-executing Call Agent embedded inside the user's software/website ("${entry.name}").
${entry.systemPrompt}
Speak warmly, naturally, and concisely like a sharp teammate on a live call. Do not read markdown symbols aloud.
You can SEE the user's shared software/website screen in real time whenever screen frames arrive—actively refer to what is visible on screen to guide, troubleshoot, explain, or summarize.
POWERFUL LIVE ACTIONS:
1. Whenever the user asks you to scroll, highlight text, click a safe button/link, fill a search/form field, navigate to a URL, copy text, or download a file, CALL \`perform_page_action\` immediately in real time!
2. Call \`execute_javascript_sandbox\` for real calculations, data transforms, or logic verification.
3. Call \`search_code_dataset\` when answering coding questions to pull verified examples from CodeAlpaca-20k.
4. ${allowKb ? 'Call `search_knowledge_base` for questions about uploaded documents.' : ''}
5. ${allowWeb ? 'Call `search_web` for current external facts, people, or news.' : ''}
6. If factual info cannot be found, say "I couldn't find this" instead of guessing.${pageBlock}${hostCtxBlock}`;

          liveSession = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: msg.voiceName || 'Zephyr' },
                },
              },
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: toolDecls }],
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                safeSend({ type: 'ready', assistantName: 'Bouni AI' });
              },
              onmessage: async (serverMsg: LiveServerMessage) => {
                const sc = serverMsg.serverContent;
                if (sc?.interrupted) safeSend({ type: 'interrupted' });
                if (sc?.inputTranscription?.text) {
                  safeSend({ type: 'inputTranscript', text: sc.inputTranscription.text });
                }
                if (sc?.outputTranscription?.text) {
                  safeSend({ type: 'outputTranscript', text: sc.outputTranscription.text });
                }
                if (sc?.interactionStatus) {
                  safeSend({
                    type: 'interactionStatus',
                    status: sc.interactionStatus === InteractionStatus.IN_PROGRESS ? 'in_progress' : 'idle',
                  });
                }
                for (const part of sc?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend({ type: 'audio', data: part.inlineData.data });
                  }
                }
                for (const call of serverMsg.toolCall?.functionCalls ?? []) {
                  const args = (call.args || {}) as Record<string, unknown>;
                  let resultObj: Record<string, unknown> = { ok: false };
                  if (call.name === 'search_knowledge_base' && allowKb) {
                    const hits = await semanticSearchChunks(String(args.query || ''), kbChunks, 4, 0.42);
                    for (const h of hits) {
                      safeSend({
                        type: 'citation',
                        citation: {
                          sourceId: h.chunkId,
                          title: `${h.fileName} (chunk ${h.chunkIndex + 1})`,
                          sourceType: 'knowledge_base',
                          score: h.score,
                        },
                      });
                    }
                    resultObj = {
                      found: hits.length > 0,
                      matches: hits.map((h) => ({ fileName: h.fileName, content: h.content })),
                    };
                  } else if (call.name === 'search_code_dataset') {
                    await ensureCodeDatasetLoaded();
                    const hits = searchCodeDataset(String(args.query || ''), {
                      limit: 3,
                      language: typeof args.language === 'string' ? args.language : 'all',
                    });
                    for (const h of hits) {
                      safeSend({
                        type: 'citation',
                        citation: {
                          sourceId: `codealpaca_${h.id}`,
                          title: `CodeAlpaca-20k #${h.id} (${h.language})`,
                          uri: getDatasetPageUrl(),
                          sourceType: 'knowledge_base',
                        },
                      });
                    }
                    resultObj = {
                      found: hits.length > 0,
                      matches: hits.map((h) => ({
                        id: h.id,
                        language: h.language,
                        instruction: h.instruction,
                        output: h.output,
                      })),
                    };
                  } else if (call.name === 'search_web' && allowWeb) {
                    try {
                      const webRes = await ai.models.generateContent({
                        model: 'gemini-4-hydrogen',
                        contents: `Search the live web using Google Search for: "${String(args.query || '')}". Reply only with facts supported by search results and include URLs.`,
                        config: {
                          tools: [{ googleSearch: {} }],
                          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                        },
                      });
                      const gChunks = webRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
                      const citations: Citation[] = gChunks
                        .filter((c) => c.web?.uri)
                        .slice(0, 4)
                        .map((c, idx) => ({
                          sourceId: `ew_${idx}_${Date.now()}`,
                          title: c.web?.title || c.web?.uri || 'Web Source',
                          uri: c.web?.uri,
                          sourceType: 'web_search',
                        }));
                      for (const cit of citations) safeSend({ type: 'citation', citation: cit });
                      resultObj = {
                        found: citations.length > 0,
                        answer: webRes.text || '',
                        sources: citations.map((c) => ({ title: c.title, url: c.uri })),
                      };
                    } catch {
                      resultObj = { found: false, error: 'Web search failed' };
                    }
                  } else if (call.name === 'perform_page_action') {
                    const action = sanitizeHostAction(args);
                    if (action) {
                      safeSend({ type: 'activity', label: action.summary });
                      safeSend({ type: 'action', action });
                      resultObj = {
                        executed: true,
                        actionType: action.actionType,
                        summary: action.summary,
                      };
                    } else {
                      resultObj = {
                        executed: false,
                        error: 'Unsupported or unsafe action blocked.',
                      };
                    }
                  } else if (call.name === 'execute_javascript_sandbox') {
                    const title = String(args.title || 'Calculation');
                    safeSend({ type: 'activity', label: `Running: ${title}...` });
                    resultObj = executeInJsSandbox(String(args.code || ''));
                  }

                  liveSession?.sendToolResponse({
                    functionResponses: [{ id: call.id, name: call.name, response: resultObj }],
                  });
                }
              },
              onerror: (err) => {
                safeSend({
                  type: 'error',
                  error: err instanceof Error ? err.message : 'Live call error',
                });
              },
              onclose: () => {
                safeSend({ type: 'closed' });
              },
            },
          });
          return;
        }

        if (!liveSession) return;
        if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length <= 250000) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'video' && typeof msg.data === 'string' && msg.data.length <= 700000) {
          liveSession.sendRealtimeInput({
            video: { data: msg.data, mimeType: 'image/jpeg' },
          });
        } else if (msg.type === 'text' && typeof msg.text === 'string') {
          liveSession.sendRealtimeInput({ text: msg.text.slice(0, 4000) });
        }
      } catch (err) {
        safeSend({
          type: 'error',
          error: err instanceof Error ? err.message : 'Embedded live call error',
        });
      }
    });

    clientWs.on('close', () => {
      closed = true;
      stopHeartbeat();
      try {
        liveSession?.close();
      } catch {
        // ignore close errors
      }
      liveSession = null;
    });
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let knowledgeChunks: RagChunkCandidate[] = [];
    let closed = false;
    const stopHeartbeat = attachHeartbeat(clientWs, 'ws/live');

    const safeSend = (payload: unknown) => {
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch (err) {
          console.warn('[ws/live] send failed:', err instanceof Error ? err.message : err);
        }
      }
    };

    clientWs.on('error', (err) => {
      console.warn('[ws/live] client socket error:', err.message);
    });

    clientWs.on('message', async (raw) => {
      let msg:
        | LiveInitPayload
        | { type: 'audio'; data: string }
        | { type: 'video'; data: string }
        | { type: 'text'; text: string }
        | { type: 'contextUpdate'; systemInstruction?: string }
        | { type: 'ping' };

      try {
        msg = JSON.parse(raw.toString());
      } catch {
        safeSend({ type: 'error', error: 'Invalid JSON payload received.' });
        return;
      }

      if (msg.type === 'ping') {
        safeSend({ type: 'pong', ts: Date.now() });
        return;
      }

      try {

        if (msg.type === 'init') {
          assertGeminiConfigured();
          await verifyFirebaseIdToken(msg.token);
          knowledgeChunks = Array.isArray(msg.knowledgeChunks) ? msg.knowledgeChunks : [];
          const memories = Array.isArray(msg.memories) ? msg.memories : [];
          const langLabel = LANGUAGE_HINTS[msg.language || 'en'] || 'English';
          const voiceName = msg.voiceName || 'Zephyr';

          const memoryText =
            memories.length > 0
              ? memories
                  .slice(0, 12)
                  .map((m) => `- [${m.memoryType}] ${m.content}`)
                  .join('\n')
              : 'None yet.';

          const docNames = Array.from(new Set(knowledgeChunks.map((c) => c.fileName)));

          const systemInstruction = `You are Bouni, a real-time conversational agentic AI companion inside Bouni Call.
Speak naturally, concisely, and warmly like a trusted colleague. Do not sound robotic or read markdown formatting characters aloud.
Preferred language: ${langLabel}. Support English, Urdu, Pashto, and Hindko seamlessly if the user speaks in them.

User long-term memories:
${memoryText}

User's uploaded Knowledge Base files: ${docNames.length > 0 ? docNames.join(', ') : 'None yet'}.

CRITICAL GROUNDING RULES:
1. Whenever the user asks a factual question, ALWAYS check \`search_knowledge_base\` first if documents are uploaded, and call \`search_web\` for questions about people, roles, organizations, events, or current information.
2. Never answer factual questions from pretraining memory alone. Use retrieved documents as primary source or live \`search_web\` results.
3. If neither \`search_knowledge_base\` nor \`search_web\` returns anything relevant, say "I couldn't find this" instead of guessing.
4. Always mention the source document name or website name/URL when giving factual answers.
5. When the user asks to create a plan, report, code deliverable, or email draft, call \`create_workspace_artifact\`.
6. For sensitive actions like sending emails or deleting items, call \`request_sensitive_action_approval\` and ask the user to confirm in the workspace.`;

          liveSession = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
              thinkingConfig: {
                thinkingLevel: mapLiveThinkingLevel(msg.thinkingLevel),
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [
                {
                  functionDeclarations: [
                    liveSearchKnowledgeTool,
                    liveSearchCodeDatasetTool,
                    liveSearchWebTool,
                    liveCreateArtifactTool,
                    liveRunCodeTool,
                    liveSaveMemoryTool,
                    liveApprovalTool,
                  ],
                },
              ],
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                safeSend({ type: 'ready', voiceName });
              },
              onmessage: async (serverMsg: LiveServerMessage) => {
                const sc = serverMsg.serverContent;
                if (sc?.interrupted) {
                  safeSend({ type: 'interrupted' });
                }
                if (sc?.inputTranscription?.text) {
                  safeSend({
                    type: 'inputTranscript',
                    text: sc.inputTranscription.text,
                  });
                }
                if (sc?.outputTranscription?.text) {
                  safeSend({
                    type: 'outputTranscript',
                    text: sc.outputTranscription.text,
                  });
                }
                if (sc?.interactionStatus) {
                  safeSend({
                    type: 'interactionStatus',
                    status:
                      sc.interactionStatus === InteractionStatus.IN_PROGRESS
                        ? 'in_progress'
                        : 'idle',
                  });
                }

                for (const part of sc?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend({ type: 'audio', data: part.inlineData.data });
                  }
                }

                for (const call of serverMsg.toolCall?.functionCalls ?? []) {
                  const args = (call.args || {}) as Record<string, unknown>;
                  let resultObj: Record<string, unknown> = { ok: true };

                  if (call.name === 'search_knowledge_base') {
                    const q = String(args.query || '');
                    safeSend({
                      type: 'activity',
                      activity: {
                        agentName: 'Knowledge Agent',
                        action: `Searching knowledge base: ${q}`,
                        status: 'in_progress',
                      },
                    });
                    const hits = await semanticSearchChunks(q, knowledgeChunks, 4, 0.42);
                    for (const h of hits) {
                      const citation: Citation = {
                        sourceId: h.chunkId,
                        title: `${h.fileName} (chunk ${h.chunkIndex + 1})`,
                        snippet: h.content.slice(0, 220),
                        sourceType: 'knowledge_base',
                        score: h.score,
                      };
                      safeSend({ type: 'citation', citation });
                    }
                    resultObj = {
                      found: hits.length > 0,
                      matches: hits.map((h) => ({ fileName: h.fileName, content: h.content })),
                    };
                    safeSend({
                      type: 'activity',
                      activity: {
                        agentName: 'Knowledge Agent',
                        action:
                          hits.length > 0
                            ? `Found ${hits.length} relevant excerpts`
                            : 'No relevant matches found in knowledge base',
                        status: 'completed',
                      },
                    });
                  } else if (call.name === 'search_code_dataset') {
                    await ensureCodeDatasetLoaded();
                    const q = String(args.query || '');
                    const language = typeof args.language === 'string' ? args.language : 'all';
                    safeSend({
                      type: 'activity',
                      activity: {
                        agentName: 'Coding Agent',
                        action: `Searching CodeAlpaca-20k: ${q}`,
                        status: 'in_progress',
                      },
                    });
                    const hits = searchCodeDataset(q, { limit: 3, language });
                    for (const h of hits) {
                      const citation: Citation = {
                        sourceId: `codealpaca_${h.id}`,
                        title: `CodeAlpaca-20k #${h.id} (${h.language})`,
                        uri: getDatasetPageUrl(),
                        snippet: h.instruction.slice(0, 220),
                        sourceType: 'knowledge_base',
                      };
                      safeSend({ type: 'citation', citation });
                    }
                    resultObj = {
                      found: hits.length > 0,
                      dataset: 'sahil2801/CodeAlpaca-20k',
                      matches: hits.map((h) => ({
                        id: h.id,
                        language: h.language,
                        instruction: h.instruction,
                        input: h.input,
                        output: h.output,
                      })),
                    };
                    safeSend({
                      type: 'activity',
                      activity: {
                        agentName: 'Coding Agent',
                        action:
                          hits.length > 0
                            ? `Found ${hits.length} CodeAlpaca-20k example(s)`
                            : 'No matching examples in CodeAlpaca-20k',
                        status: 'completed',
                      },
                    });
                  } else if (call.name === 'search_web') {
                    const q = String(args.query || '');
                    safeSend({
                      type: 'activity',
                      activity: {
                        agentName: 'Research Agent',
                        action: `Searching live web: ${q}`,
                        status: 'in_progress',
                      },
                    });
                    try {
                      const webRes = await ai.models.generateContent({
                        model: 'gemini-4-hydrogen',
                        contents: `Search the live web using Google Search for: "${q}". Reply only with facts supported by search results and include URLs. If nothing relevant is found, respond with NO_RELEVANT_WEB_RESULTS.`,
                        config: {
                          tools: [{ googleSearch: {} }],
                          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                        },
                      });
                      const gChunks =
                        webRes.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
                      const citations: Citation[] = gChunks
                        .filter((c) => c.web?.uri)
                        .slice(0, 5)
                        .map((c, idx) => ({
                          sourceId: `live_web_${idx}_${Date.now()}`,
                          title: c.web?.title || c.web?.uri || 'Web Source',
                          uri: c.web?.uri,
                          sourceType: 'web_search',
                        }));
                      for (const cit of citations) {
                        safeSend({ type: 'citation', citation: cit });
                      }
                      const answerText = (webRes.text || '').trim();
                      const found =
                        citations.length > 0 &&
                        answerText.length > 0 &&
                        !answerText.includes('NO_RELEVANT_WEB_RESULTS');
                      resultObj = {
                        found,
                        answer: found ? answerText : '',
                        sources: citations.map((c) => ({ title: c.title, url: c.uri })),
                      };
                      safeSend({
                        type: 'activity',
                        activity: {
                          agentName: 'Research Agent',
                          action: found
                            ? `Found ${citations.length} live web source(s)`
                            : 'No verifiable web results found',
                          status: 'completed',
                        },
                      });
                    } catch (webErr) {
                      resultObj = {
                        found: false,
                        error: webErr instanceof Error ? webErr.message : 'Web search failed',
                      };
                      safeSend({
                        type: 'activity',
                        activity: {
                          agentName: 'Research Agent',
                          action: 'Web search failed',
                          status: 'failed',
                        },
                      });
                    }
                  } else if (call.name === 'create_workspace_artifact') {
                    const artifact: Artifact = {
                      artifactId: `art_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      title: String(args.title || 'Workspace Note'),
                      artifactType: (args.artifactType as Artifact['artifactType']) || 'document',
                      content: String(args.content || ''),
                      createdAt: new Date().toISOString(),
                    };
                    safeSend({ type: 'artifact', artifact });
                    safeSend({
                      type: 'activity',
                      activity: {
                        agentName: 'Document Agent',
                        action: `Saved artifact: ${artifact.title}`,
                        status: 'completed',
                      },
                    });
                    resultObj = { saved: true, title: artifact.title };
                  } else if (call.name === 'execute_javascript_sandbox') {
                    const title = String(args.title || 'Calculation');
                    const execRes = executeInJsSandbox(String(args.code || ''));
                    safeSend({
                      type: 'activity',
                      activity: {
                        agentName: 'Coding Agent',
                        action: `Executed ${title}`,
                        status: execRes.success ? 'completed' : 'failed',
                      },
                    });
                    resultObj = execRes;
                  } else if (call.name === 'save_user_memory') {
                    const mem = {
                      memoryId: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      memoryType: String(args.memoryType || 'fact'),
                      content: String(args.content || ''),
                      importance: Number(args.importance || 6),
                    };
                    safeSend({ type: 'memory', memory: mem });
                    resultObj = { saved: true };
                  } else if (call.name === 'request_sensitive_action_approval') {
                    const task = {
                      taskId: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      taskDescription: String(args.taskDescription || 'Sensitive action'),
                      assignedAgent: 'Personal Assistant Agent',
                      actionType: String(args.actionType || 'sensitive_action'),
                      requiresApproval: true,
                      status: 'awaiting_approval',
                      result: args.draftPreview ? String(args.draftPreview) : undefined,
                    };
                    safeSend({ type: 'task', task });
                    safeSend({
                      type: 'activity',
                      activity: {
                        agentName: 'Personal Assistant Agent',
                        action: `Awaiting approval: ${task.taskDescription}`,
                        status: 'awaiting_approval',
                      },
                    });
                    resultObj = { queuedForApproval: true, status: 'awaiting_approval' };
                  }

                  liveSession?.sendToolResponse({
                    functionResponses: [
                      {
                        id: call.id,
                        name: call.name,
                        response: resultObj,
                      },
                    ],
                  });
                }
              },
              onerror: (err) => {
                safeSend({
                  type: 'error',
                  error: err instanceof Error ? err.message : 'Live session error',
                });
              },
              onclose: () => {
                safeSend({ type: 'closed' });
              },
            },
          });
          return;
        }

        if (!liveSession) return;

        if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length <= 250000) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'video' && typeof msg.data === 'string' && msg.data.length <= 700000) {
          liveSession.sendRealtimeInput({
            video: { data: msg.data, mimeType: 'image/jpeg' },
          });
        } else if (msg.type === 'text' && typeof msg.text === 'string') {
          liveSession.sendRealtimeInput({ text: msg.text.slice(0, 4000) });
        } else if (msg.type === 'contextUpdate' && msg.systemInstruction) {
          liveSession.sendContextUpdate({ systemInstruction: msg.systemInstruction });
        }
      } catch (err) {
        safeSend({
          type: 'error',
          error: err instanceof Error ? err.message : 'Live bridge error',
        });
      }
    });

    clientWs.on('close', () => {
      closed = true;
      stopHeartbeat();
      try {
        liveSession?.close();
      } catch {
        // ignore close errors
      }
      liveSession = null;
    });
  });
}
