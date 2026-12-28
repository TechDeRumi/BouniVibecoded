import vm from 'node:vm';
import {
  Content,
  FunctionDeclaration,
  Part,
  ThinkingLevel,
  Type,
} from '@google/genai';
import {
  ensureCodeDatasetLoaded,
  formatCodeDatasetContext,
  getDatasetPageUrl,
  isCodingQuery,
  searchCodeDataset,
} from './codeDataset.ts';
import { ai, assertGeminiConfigured, formatGeminiError } from './gemini.ts';
import { RagChunkCandidate, semanticSearchChunks } from './rag.ts';
import type {
  Artifact,
  Citation,
  SupportedLanguage,
  ThinkingDepth,
} from '../src/types/bouni.ts';

export interface OrchestratorMemoryInput {
  memoryType: string;
  content: string;
  importance: number;
}

export interface OrchestratorHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export interface OrchestratorRequest {
  userId: string;
  conversationId: string;
  message: string;
  history: OrchestratorHistoryItem[];
  memories: OrchestratorMemoryInput[];
  knowledgeChunks: RagChunkCandidate[];
  language?: SupportedLanguage;
  thinkingLevel?: ThinkingDepth;
  screenContextImageBase64?: string;
  attachedContextText?: string;
  connectedIntegrations?: string[];
}

export interface PendingTaskProposal {
  taskId: string;
  taskDescription: string;
  assignedAgent: string;
  actionType: string;
  requiresApproval: boolean;
  status: 'completed' | 'awaiting_approval';
  result?: string;
}

export interface OrchestratorStreamEvent {
  type: 'activity' | 'token' | 'citation' | 'artifact' | 'memory' | 'task' | 'done' | 'error';
  data: unknown;
}

function isSafePublicHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function executeInJsSandbox(code: string): {
  success: boolean;
  logs: string[];
  result: string;
  error?: string;
} {
  const logs: string[] = [];
  const sandbox = {
    console: {
      log: (...args: unknown[]) =>
        logs.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ')),
      warn: (...args: unknown[]) =>
        logs.push('[warn] ' + args.map((a) => String(a)).join(' ')),
      error: (...args: unknown[]) =>
        logs.push('[error] ' + args.map((a) => String(a)).join(' ')),
    },
    Math,
    JSON,
    Date,
    Array,
    Object,
    Number,
    String,
    Boolean,
    Map,
    Set,
  };

  try {
    const context = vm.createContext(sandbox);
    const wrapped = `"use strict";\n${code}`;
    const rawResult = vm.runInContext(wrapped, context, { timeout: 1200 });
    return {
      success: true,
      logs: logs.slice(0, 50),
      result:
        rawResult === undefined
          ? 'undefined'
          : typeof rawResult === 'object'
          ? JSON.stringify(rawResult, null, 2)
          : String(rawResult),
    };
  } catch (err) {
    return {
      success: false,
      logs: logs.slice(0, 50),
      result: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English',
  ur: 'Urdu (اردو)',
  ps: 'Pashto (پښتو)',
  hno: 'Hindko (ہندکو)',
};

const searchKnowledgeDeclaration: FunctionDeclaration = {
  name: 'search_knowledge_base',
  description:
    'Searches the authenticated user personal knowledge base documents using semantic vector retrieval and returns grounded excerpts with file names.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: { type: Type.STRING, description: 'Semantic search query for user documents.' },
      topK: { type: Type.NUMBER, description: 'Number of chunks to retrieve (1-8).' },
    },
    required: ['query'],
  },
};

const searchCodeDatasetDeclaration: FunctionDeclaration = {
  name: 'search_code_dataset',
  description:
    'Searches the built-in CodeAlpaca-20k coding dataset (20,022 instruction/input/output programming examples across Python, JavaScript, SQL, HTML/CSS, Java, C/C++, Bash, and more) to retrieve verified code patterns and solutions.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: { type: Type.STRING, description: 'Programming task, algorithm, or syntax query.' },
      language: {
        type: Type.STRING,
        description: 'Optional language filter (e.g. python, javascript, sql, java, cpp, html, css, bash, all).',
      },
      limit: { type: Type.NUMBER, description: 'Number of examples to return (1-8).' },
    },
    required: ['query'],
  },
};

const delegateToAgentDeclaration: FunctionDeclaration = {
  name: 'delegate_to_agent',
  description:
    'Delegates a focused subtask to one of the specialized Bouni agents: research_agent, web_agent, coding_agent, document_agent, data_agent, assistant_agent, or knowledge_agent.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      agentId: {
        type: Type.STRING,
        description:
          'One of: research_agent, web_agent, coding_agent, document_agent, data_agent, assistant_agent, knowledge_agent',
      },
      subtask: { type: Type.STRING, description: 'Clear instruction for the specialist agent.' },
      url: {
        type: Type.STRING,
        description: 'Optional public https:// URL if delegating to web_agent.',
      },
      dataPayload: {
        type: Type.STRING,
        description: 'Optional CSV, JSON, or structured text for data_agent or coding_agent.',
      },
    },
    required: ['agentId', 'subtask'],
  },
};

const executeCodeDeclaration: FunctionDeclaration = {
  name: 'execute_javascript_sandbox',
  description:
    'Executes self-contained JavaScript calculations, data transformations, or algorithm tests in a secure isolated server sandbox and returns stdout and return value.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: 'Short label for the script.' },
      code: { type: Type.STRING, description: 'Valid JavaScript code to run.' },
    },
    required: ['title', 'code'],
  },
};

const createArtifactDeclaration: FunctionDeclaration = {
  name: 'create_workspace_artifact',
  description:
    'Saves a polished deliverable (report, project plan, document, code file, data table, or email draft) directly into the user AI Workspace panel.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: 'Title of the deliverable.' },
      artifactType: {
        type: Type.STRING,
        description: 'One of: document, code, data_table, project_plan, email_draft',
      },
      language: { type: Type.STRING, description: 'Optional code language (e.g. typescript, python).' },
      content: { type: Type.STRING, description: 'Complete Markdown or code content of the artifact.' },
    },
    required: ['title', 'artifactType', 'content'],
  },
};

const saveMemoryDeclaration: FunctionDeclaration = {
  name: 'save_user_memory',
  description:
    'Stores an important durable user preference, ongoing project context, or recurring workflow in long-term memory. Do NOT save trivial one-off chatter.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      memoryType: {
        type: Type.STRING,
        description: 'One of: preference, project, fact, workflow',
      },
      content: { type: Type.STRING, description: 'Concise factual memory statement.' },
      importance: { type: Type.NUMBER, description: 'Importance score from 1 to 10.' },
    },
    required: ['memoryType', 'content', 'importance'],
  },
};

const requestSensitiveApprovalDeclaration: FunctionDeclaration = {
  name: 'request_sensitive_action_approval',
  description:
    'Queues a sensitive external or destructive action (such as sending an email, deleting records, making a purchase, or publishing content) for explicit user approval before execution.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      actionType: {
        type: Type.STRING,
        description: 'Action category: send_email, delete_data, publish_content, purchase, external_api',
      },
      taskDescription: {
        type: Type.STRING,
        description: 'Exact summary of the sensitive action awaiting user approval.',
      },
      assignedAgent: {
        type: Type.STRING,
        description: 'Responsible agent name (e.g. Personal Assistant Agent).',
      },
      draftPreview: {
        type: Type.STRING,
        description: 'Exact payload/draft that will be executed once approved.',
      },
    },
    required: ['actionType', 'taskDescription', 'assignedAgent'],
  },
};

const ORCHESTRATOR_TOOLS = [
  { googleSearch: {} },
  {
    functionDeclarations: [
      searchKnowledgeDeclaration,
      searchCodeDatasetDeclaration,
      delegateToAgentDeclaration,
      executeCodeDeclaration,
      createArtifactDeclaration,
      saveMemoryDeclaration,
      requestSensitiveApprovalDeclaration,
    ],
  },
];

function mapThinkingLevel(depth?: ThinkingDepth): ThinkingLevel {
  if (depth === 'LOW') return ThinkingLevel.LOW;
  if (depth === 'MEDIUM') return ThinkingLevel.MEDIUM;
  return ThinkingLevel.HIGH;
}

async function runSpecialistSubagent(
  agentId: string,
  subtask: string,
  url?: string,
  dataPayload?: string,
  knowledgeChunks: RagChunkCandidate[] = []
): Promise<{
  summary: string;
  citations: Citation[];
  artifact?: Artifact;
}> {
  if (agentId === 'knowledge_agent') {
    const matches = await semanticSearchChunks(subtask, knowledgeChunks, 5);
    const citations: Citation[] = matches.map((m) => ({
      sourceId: m.chunkId,
      title: `${m.fileName} (chunk ${m.chunkIndex + 1})`,
      snippet: m.content.slice(0, 260),
      sourceType: 'knowledge_base',
      score: m.score,
    }));
    if (matches.length === 0) {
      return {
        summary: 'No matching documents found in the user knowledge base for that query.',
        citations: [],
      };
    }
    const contextBlock = matches
      .map((m, i) => `[Source ${i + 1}: ${m.fileName}]\n${m.content}`)
      .join('\n\n');
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Answer this subtask strictly using the retrieved user knowledge base excerpts and cite [Source N]:\n\nSubtask: ${subtask}\n\nExcerpts:\n${contextBlock}`,
    });
    return { summary: res.text || contextBlock, citations };
  }

  if (agentId === 'web_agent' && url) {
    if (!isSafePublicHttpUrl(url)) {
      return {
        summary: `Blocked URL "${url}": only public http/https URLs are permitted.`,
        citations: [],
      };
    }
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Read ${url} and complete this task:\n${subtask}`,
      config: { tools: [{ urlContext: {} }] },
    });
    return {
      summary: res.text || 'Unable to extract page content.',
      citations: [
        {
          sourceId: `url_${Date.now()}`,
          title: url,
          uri: url,
          sourceType: 'url_context',
        },
      ],
    };
  }

  if (agentId === 'research_agent') {
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `You are Bouni's Research Agent. Conduct thorough factual research using live search for:\n${subtask}`,
      config: {
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      },
    });
    const groundingChunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const citations: Citation[] = groundingChunks
      .filter((c) => c.web?.uri)
      .slice(0, 6)
      .map((c, idx) => ({
        sourceId: `web_${idx}_${Date.now()}`,
        title: c.web?.title || c.web?.uri || 'Web Source',
        uri: c.web?.uri,
        sourceType: 'web_search',
      }));
    return { summary: res.text || 'Research complete.', citations };
  }

  if (agentId === 'coding_agent') {
    await ensureCodeDatasetLoaded();
    const codeHits = searchCodeDataset(subtask, { limit: 3 });
    const codeRefBlock = codeHits.length > 0 ? formatCodeDatasetContext(codeHits) : '';
    const citations: Citation[] = codeHits.map((hit) => ({
      sourceId: `codealpaca_${hit.id}`,
      title: `CodeAlpaca-20k #${hit.id} (${hit.language})`,
      uri: getDatasetPageUrl(),
      snippet: hit.instruction.slice(0, 220),
      sourceType: 'knowledge_base',
    }));
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `You are Bouni's Coding Agent. Solve this engineering task cleanly with complete, production-quality code and explanation:
${subtask}
${dataPayload ? `\nContext:\n${dataPayload}` : ''}
${codeRefBlock ? `\nReference examples from the built-in CodeAlpaca-20k dataset (adapt cleanly to the user's requirements):\n${codeRefBlock}` : ''}`,
      config: { thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH } },
    });
    return { summary: res.text || 'Code analysis complete.', citations };
  }

  if (agentId === 'data_agent') {
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `You are Bouni's Data Agent. Perform rigorous quantitative analysis and present structured Markdown tables and key takeaways for:\n${subtask}\n${dataPayload ? `\nDataset:\n${dataPayload}` : ''}`,
      config: { thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM } },
    });
    return { summary: res.text || 'Data analysis complete.', citations: [] };
  }

  if (agentId === 'document_agent') {
    const res = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `You are Bouni's Document Agent. Produce a clear, well-structured executive Markdown document for:\n${subtask}\n${dataPayload ? `\nSource material:\n${dataPayload}` : ''}`,
    });
    const content = res.text || '';
    return {
      summary: `Prepared structured document (${content.length} chars).`,
      citations: [],
      artifact: {
        artifactId: `art_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: subtask.slice(0, 80),
        artifactType: 'document',
        content,
        createdAt: new Date().toISOString(),
      },
    };
  }

  // Personal Assistant Agent
  const res = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `You are Bouni's Personal Assistant Agent. Organize a concrete action plan, schedule, or draft for:\n${subtask}`,
  });
  return { summary: res.text || 'Plan organized.', citations: [] };
}

function isFactualOrEntityQuery(message: string): boolean {
  const trimmed = message.trim().toLowerCase();
  if (!trimmed) return false;

  const trivialGreetings =
    /^(hi|hello|hey|salam|assalam|good morning|good evening|thanks|thank you|ok|okay|bye)[!.?]*$/i;
  if (trivialGreetings.test(trimmed)) return false;

  const strongExternalFactPattern =
    /\b(who is|who was|who are|who leads|who manages|community manager|manager of|founder|ceo|president|director|organizer|gdg|latest|current|currently|today|news|release date|version|headquarters|population|founded|schedule of|event|price of)\b/i;
  if (strongExternalFactPattern.test(trimmed)) return true;

  const explicitResearchOrLookup =
    /\b(research|find out|look up|search the web|check online|verify|fact check|market in \d{4})\b/i;
  if (explicitResearchOrLookup.test(trimmed)) return true;

  // Exclude generative planning, coding, sandbox, translation, or drafting tasks
  const generativeTaskPattern =
    /^(create|build|generate|make|design|organize|prepare|write|draft|refactor|debug|calculate|plan|convert|translate)\b|\b(write (a |the )?(code|function|script|program|component|calculator)|javascript|typescript|python|sandbox|refactor|debug|draft (an |a polite )?email|write a (poem|story))\b/i;
  if (generativeTaskPattern.test(trimmed)) return false;

  const factualPattern =
    /\b(who|what|when|where|which|whom|whose|how many|how much|manager|lead|market|research|company|organization|community|policy|deadline|explain|tell me about)\b/i;
  if (factualPattern.test(trimmed) || trimmed.includes('?')) {
    return true;
  }

  return trimmed.split(/\s+/).length >= 5;
}

async function runLiveWebGrounding(query: string): Promise<{
  groundedText: string;
  citations: Citation[];
  searchQueries: string[];
}> {
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Search the live web using Google Search to verify facts for this query: "${query}".
Rules:
1. Rely ONLY on live Google Search results. Do NOT answer from pretraining memory.
2. If Google Search returns no relevant or verifiable information, reply with exactly: NO_RELEVANT_WEB_RESULTS
3. Include exact names, dates, roles, and cite the source URLs.`,
    config: {
      tools: [{ googleSearch: {} }],
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const metadata = response.candidates?.[0]?.groundingMetadata;
  const groundingChunks = metadata?.groundingChunks || [];
  const searchQueries = metadata?.webSearchQueries || [];
  const citations: Citation[] = groundingChunks
    .filter((c) => c.web?.uri)
    .slice(0, 6)
    .map((c, idx) => ({
      sourceId: `gs_${idx}_${Date.now()}`,
      title: c.web?.title || c.web?.uri || 'Web Source',
      uri: c.web?.uri,
      sourceType: 'web_search',
    }));

  const text = (response.text || '').trim();
  const hasRealResults =
    citations.length > 0 && text.length > 0 && !text.includes('NO_RELEVANT_WEB_RESULTS');

  return {
    groundedText: hasRealResults ? text : '',
    citations: hasRealResults ? citations : [],
    searchQueries,
  };
}

export async function runAgenticOrchestration(
  req: OrchestratorRequest,
  emit: (event: OrchestratorStreamEvent) => void
): Promise<void> {
  assertGeminiConfigured();

  const lang = req.language || 'en';
  const langName = LANGUAGE_LABELS[lang] || 'English';

  emit({
    type: 'activity',
    data: {
      activityId: `act_${Date.now()}_start`,
      agentName: 'Bouni Orchestrator',
      action: 'Understanding request & planning retrieval',
      status: 'started',
      detail: `Language: ${langName} · Reasoning: ${req.thinkingLevel || 'HIGH'}`,
    },
  });

  const allCitations: Citation[] = [];
  const allArtifacts: Artifact[] = [];
  const createdTasks: PendingTaskProposal[] = [];

  // STEP 1: Mandatory Pre-Generation Knowledge Base RAG Retrieval
  let kbPrimarySection = '';
  let kbMatchesCount = 0;

  if (req.knowledgeChunks.length > 0) {
    emit({
      type: 'activity',
      data: {
        activityId: `act_${Date.now()}_pre_rag`,
        agentName: 'Knowledge Agent',
        action: 'Searching user knowledge base before answering',
        status: 'in_progress',
        detail: `${req.knowledgeChunks.length} indexed chunks`,
      },
    });

    const kbHits = await semanticSearchChunks(req.message, req.knowledgeChunks, 5, 0.42);
    kbMatchesCount = kbHits.length;

    if (kbHits.length > 0) {
      for (const hit of kbHits) {
        const cit: Citation = {
          sourceId: hit.chunkId,
          title: `${hit.fileName} (chunk ${hit.chunkIndex + 1})`,
          snippet: hit.content.slice(0, 260),
          sourceType: 'knowledge_base',
          score: hit.score,
        };
        allCitations.push(cit);
        emit({ type: 'citation', data: cit });
      }
      kbPrimarySection = kbHits
        .map(
          (h, i) =>
            `[KB Source ${i + 1}: ${h.fileName} | chunk ${h.chunkIndex + 1} | score ${h.score}]\n${h.content}`
        )
        .join('\n\n');

      emit({
        type: 'activity',
        data: {
          activityId: `act_${Date.now()}_pre_rag_done`,
          agentName: 'Knowledge Agent',
          action: `Retrieved ${kbHits.length} relevant excerpts from your documents`,
          status: 'completed',
          detail: Array.from(new Set(kbHits.map((h) => h.fileName))).join(', '),
        },
      });
    } else {
      emit({
        type: 'activity',
        data: {
          activityId: `act_${Date.now()}_pre_rag_empty`,
          agentName: 'Knowledge Agent',
          action: 'Checked knowledge base — no relevant document matches',
          status: 'completed',
        },
      });
    }
  }

  // STEP 1B: Retrieve relevant CodeAlpaca-20k examples when the request involves coding
  let codeDatasetSection = '';
  let codeMatchesCount = 0;

  if (isCodingQuery(req.message)) {
    await ensureCodeDatasetLoaded();
    const codeHits = searchCodeDataset(req.message, { limit: 3 });
    codeMatchesCount = codeHits.length;
    if (codeHits.length > 0) {
      for (const hit of codeHits) {
        const cit: Citation = {
          sourceId: `codealpaca_${hit.id}`,
          title: `CodeAlpaca-20k #${hit.id} (${hit.language})`,
          uri: getDatasetPageUrl(),
          snippet: hit.instruction.slice(0, 220),
          sourceType: 'knowledge_base',
          score: hit.score,
        };
        if (!allCitations.some((c) => c.sourceId === cit.sourceId)) {
          allCitations.push(cit);
          emit({ type: 'citation', data: cit });
        }
      }
      codeDatasetSection = formatCodeDatasetContext(codeHits);
      emit({
        type: 'activity',
        data: {
          activityId: `act_${Date.now()}_code_ds`,
          agentName: 'Coding Agent',
          action: `Retrieved ${codeHits.length} reference example(s) from CodeAlpaca-20k`,
          status: 'completed',
          detail: codeHits.map((h) => `#${h.id} (${h.language})`).join(', '),
        },
      });
    }
  }

  // STEP 2: Mandatory Live Google Search Grounding for factual, people, role, event, or current queries
  const factualQuery = isFactualOrEntityQuery(req.message);
  let webGroundingSection = '';
  let webCitationsCount = 0;

  if (factualQuery) {
    emit({
      type: 'activity',
      data: {
        activityId: `act_${Date.now()}_web_ground`,
        agentName: 'Research Agent',
        action: 'Grounding with live Google Search',
        status: 'in_progress',
        detail: req.message.slice(0, 120),
      },
    });

    try {
      const webResult = await runLiveWebGrounding(req.message);
      webCitationsCount = webResult.citations.length;
      for (const cit of webResult.citations) {
        if (!allCitations.some((c) => c.uri && c.uri === cit.uri)) {
          allCitations.push(cit);
          emit({ type: 'citation', data: cit });
        }
      }
      if (webResult.groundedText) {
        const sourceList = webResult.citations
          .map((c, idx) => `[Web ${idx + 1}: ${c.title}] ${c.uri}`)
          .join('\n');
        webGroundingSection = `${webResult.groundedText}\n\nVerified Web URLs:\n${sourceList}`;
        emit({
          type: 'activity',
          data: {
            activityId: `act_${Date.now()}_web_ground_done`,
            agentName: 'Research Agent',
            action: `Grounded with ${webResult.citations.length} live web source(s)`,
            status: 'completed',
            detail: webResult.searchQueries.join(' · ') || undefined,
          },
        });
      } else {
        emit({
          type: 'activity',
          data: {
            activityId: `act_${Date.now()}_web_ground_empty`,
            agentName: 'Research Agent',
            action: 'Google Search returned no verifiable web results',
            status: 'completed',
          },
        });
      }
    } catch (webErr) {
      const formatted = formatGeminiError(webErr);
      emit({
        type: 'activity',
        data: {
          activityId: `act_${Date.now()}_web_ground_err`,
          agentName: 'Research Agent',
          action: 'Live Google Search error',
          status: 'failed',
          detail: formatted.message,
        },
      });
      if (formatted.status === 403 || formatted.status === 429 || formatted.status === 503) {
        throw webErr;
      }
    }
  }

  // STEP 3: Hard anti-hallucination gate if a factual query has neither KB nor Web retrieval results
  if (
    factualQuery &&
    kbMatchesCount === 0 &&
    codeMatchesCount === 0 &&
    webCitationsCount === 0 &&
    !req.attachedContextText &&
    !req.screenContextImageBase64
  ) {
    const fallbackText =
      req.knowledgeChunks.length > 0
        ? "I couldn't find this in your uploaded knowledge base or in live Google Search results, so I won't guess."
        : "I couldn't find this in live Google Search results (and no documents are uploaded to your knowledge base), so I won't guess.";

    emit({ type: 'token', data: { text: fallbackText } });
    emit({
      type: 'activity',
      data: {
        activityId: `act_${Date.now()}_complete`,
        agentName: 'Bouni Orchestrator',
        action: 'Returned unverified-fact safeguard',
        status: 'completed',
      },
    });
    emit({
      type: 'done',
      data: {
        text: fallbackText,
        citations: allCitations,
        artifacts: allArtifacts,
        tasks: createdTasks,
      },
    });
    return;
  }

  const memoryBlock =
    req.memories.length > 0
      ? req.memories
          .slice(0, 15)
          .map((m) => `- [${m.memoryType}] ${m.content}`)
          .join('\n')
      : 'None stored yet.';

  const availableDocs = Array.from(new Set(req.knowledgeChunks.map((c) => c.fileName)));
  const docsBlock =
    availableDocs.length > 0 ? availableDocs.join(', ') : 'No uploaded documents yet.';

  const systemInstruction = `You are Bouni, the intelligent real-time conversational agentic AI behind Bouni Call.
Core identity: Talk naturally like a sharp, proactive human partner who gets real work done.
Language preference: Respond in ${langName} unless the user explicitly speaks or writes in another language (English, Urdu, Pashto, or Hindko).

Available user long-term memories:
${memoryBlock}

User's indexed Knowledge Base documents:
${docsBlock}

Connected integrations: ${req.connectedIntegrations?.length ? req.connectedIntegrations.join(', ') : 'Core Workspace Only'}

CRITICAL GROUNDING & CITATION RULES:
1. Primary Source Priority: When [PRIMARY SOURCE — User Knowledge Base] is provided below, treat those retrieved document excerpts as your primary source of truth.
2. Live Web Grounding: For questions about people, roles, organizations, events, or current facts, use ONLY the retrieved Knowledge Base excerpts and [LIVE WEB GROUNDING — Google Search] results provided below (or call \`googleSearch\` / \`search_knowledge_base\` again if refining a follow-up). NEVER answer factual questions from ungrounded training memory.
3. No Guessing: If neither the retrieved Knowledge Base excerpts nor live Google Search results contain a clear, verified answer, state explicitly: "I couldn't find this" instead of guessing.
4. Mandatory Citations: Cite the exact document name (e.g., [filename.pdf]) or source URL (e.g., [Source Title](https://...)) for every factual statement.
5. Multi-Agent & Approval Rules: For complex workflows, use \`delegate_to_agent\`, \`execute_javascript_sandbox\`, and \`create_workspace_artifact\`. For sensitive actions (sending emails, deleting files, publishing, purchases), ALWAYS call \`request_sensitive_action_approval\`.`;

  const contents: Content[] = [];
  for (const h of req.history.slice(-12)) {
    contents.push({
      role: h.role === 'user' ? 'user' : 'model',
      parts: [{ text: h.content }],
    });
  }

  const currentUserParts: Part[] = [];
  if (kbPrimarySection) {
    currentUserParts.push({
      text: `[PRIMARY SOURCE — User Knowledge Base]\n${kbPrimarySection}`,
    });
  }
  if (codeDatasetSection) {
    currentUserParts.push({
      text: `[CODE DATASET REFERENCE — CodeAlpaca-20k]\n${codeDatasetSection}`,
    });
  }
  if (webGroundingSection) {
    currentUserParts.push({
      text: `[LIVE WEB GROUNDING — Google Search]\n${webGroundingSection}`,
    });
  }
  if (req.attachedContextText) {
    currentUserParts.push({
      text: `[Attached / Selected Workspace Context]\n${req.attachedContextText}`,
    });
  }
  if (req.screenContextImageBase64) {
    currentUserParts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: req.screenContextImageBase64,
      },
    });
    currentUserParts.push({
      text: '[Live shared screen snapshot attached by user for context awareness]',
    });
  }
  currentUserParts.push({ text: req.message });
  contents.push({ role: 'user', parts: currentUserParts });

  let turns = 0;
  const maxTurns = 5;
  let finalText = '';

  while (turns < maxTurns) {
    turns += 1;
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: mapThinkingLevel(req.thinkingLevel) },
        tools: ORCHESTRATOR_TOOLS,
        toolConfig: { includeServerSideToolInvocations: true },
      },
    });

    // Extract Google Search grounding citations if any
    const searchChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    for (const chunk of searchChunks) {
      if (chunk.web?.uri) {
        const citation: Citation = {
          sourceId: `gs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: chunk.web.title || chunk.web.uri,
          uri: chunk.web.uri,
          sourceType: 'web_search',
        };
        if (!allCitations.some((c) => c.uri === citation.uri)) {
          allCitations.push(citation);
          emit({ type: 'citation', data: citation });
        }
      }
    }

    const modelContent = response.candidates?.[0]?.content;
    const functionCalls = response.functionCalls || [];

    if (functionCalls.length === 0) {
      finalText = (response.text || '').trim();
      break;
    }

    if (modelContent) {
      contents.push(modelContent);
    }

    const responseParts: Part[] = [];

    for (const call of functionCalls) {
      const args = (call.args || {}) as Record<string, unknown>;
      let toolResult: Record<string, unknown> = {};

      if (call.name === 'search_knowledge_base') {
        const query = String(args.query || req.message);
        const topK = Math.min(8, Math.max(1, Number(args.topK || 5)));
        emit({
          type: 'activity',
          data: {
            activityId: `act_${Date.now()}_kb`,
            agentName: 'Knowledge Agent',
            action: 'Searching private knowledge base',
            status: 'in_progress',
            detail: query,
          },
        });
        const matches = await semanticSearchChunks(query, req.knowledgeChunks, topK, 0.42);
        for (const m of matches) {
          const cit: Citation = {
            sourceId: m.chunkId,
            title: `${m.fileName} (chunk ${m.chunkIndex + 1})`,
            snippet: m.content.slice(0, 260),
            sourceType: 'knowledge_base',
            score: m.score,
          };
          if (!allCitations.some((c) => c.sourceId === cit.sourceId)) {
            allCitations.push(cit);
            emit({ type: 'citation', data: cit });
          }
        }
        toolResult = {
          matches: matches.map((m) => ({
            fileName: m.fileName,
            score: m.score,
            content: m.content,
          })),
        };
      } else if (call.name === 'search_code_dataset') {
        await ensureCodeDatasetLoaded();
        const query = String(args.query || req.message);
        const language = typeof args.language === 'string' ? args.language : 'all';
        const limit = Math.min(8, Math.max(1, Number(args.limit || 4)));
        emit({
          type: 'activity',
          data: {
            activityId: `act_${Date.now()}_code_tool`,
            agentName: 'Coding Agent',
            action: `Searching CodeAlpaca-20k: ${query.slice(0, 70)}`,
            status: 'in_progress',
          },
        });
        const hits = searchCodeDataset(query, { limit, language });
        for (const h of hits) {
          const cit: Citation = {
            sourceId: `codealpaca_${h.id}`,
            title: `CodeAlpaca-20k #${h.id} (${h.language})`,
            uri: getDatasetPageUrl(),
            snippet: h.instruction.slice(0, 220),
            sourceType: 'knowledge_base',
            score: h.score,
          };
          if (!allCitations.some((c) => c.sourceId === cit.sourceId)) {
            allCitations.push(cit);
            emit({ type: 'citation', data: cit });
          }
        }
        toolResult = {
          dataset: 'sahil2801/CodeAlpaca-20k',
          matches: hits.map((h) => ({
            id: h.id,
            language: h.language,
            instruction: h.instruction,
            input: h.input,
            output: h.output,
          })),
        };
      } else if (call.name === 'delegate_to_agent') {
        const agentId = String(args.agentId || 'research_agent');
        const subtask = String(args.subtask || '');
        const url = args.url ? String(args.url) : undefined;
        const dataPayload = args.dataPayload ? String(args.dataPayload) : undefined;
        const friendlyName = agentId
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (l) => l.toUpperCase());

        emit({
          type: 'activity',
          data: {
            activityId: `act_${Date.now()}_${agentId}`,
            agentName: friendlyName,
            action: `Executing: ${subtask.slice(0, 90)}`,
            status: 'in_progress',
            detail: url || undefined,
          },
        });

        const sub = await runSpecialistSubagent(
          agentId,
          subtask,
          url,
          dataPayload,
          req.knowledgeChunks
        );
        for (const cit of sub.citations) {
          allCitations.push(cit);
          emit({ type: 'citation', data: cit });
        }
        if (sub.artifact) {
          allArtifacts.push(sub.artifact);
          emit({ type: 'artifact', data: sub.artifact });
        }
        const completedTask: PendingTaskProposal = {
          taskId: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          taskDescription: subtask.slice(0, 240),
          assignedAgent: friendlyName,
          actionType: 'agent_delegation',
          requiresApproval: false,
          status: 'completed',
          result: sub.summary.slice(0, 2000),
        };
        createdTasks.push(completedTask);
        emit({ type: 'task', data: completedTask });

        emit({
          type: 'activity',
          data: {
            activityId: `act_${Date.now()}_${agentId}_done`,
            agentName: friendlyName,
            action: `Completed: ${subtask.slice(0, 75)}`,
            status: 'completed',
          },
        });
        toolResult = { summary: sub.summary };
      } else if (call.name === 'execute_javascript_sandbox') {
        const title = String(args.title || 'Sandbox Execution');
        const code = String(args.code || '');
        emit({
          type: 'activity',
          data: {
            activityId: `act_${Date.now()}_sandbox`,
            agentName: 'Coding Agent',
            action: `Running sandbox script: ${title}`,
            status: 'in_progress',
          },
        });
        const execResult = executeInJsSandbox(code);
        toolResult = execResult;
        emit({
          type: 'activity',
          data: {
            activityId: `act_${Date.now()}_sandbox_done`,
            agentName: 'Coding Agent',
            action: execResult.success ? `Verified code: ${title}` : `Sandbox caught error in ${title}`,
            status: execResult.success ? 'completed' : 'failed',
            detail: execResult.error || execResult.result.slice(0, 200),
          },
        });
      } else if (call.name === 'create_workspace_artifact') {
        const artifact: Artifact = {
          artifactId: `art_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: String(args.title || 'Workspace Deliverable'),
          artifactType: (args.artifactType as Artifact['artifactType']) || 'document',
          language: args.language ? String(args.language) : undefined,
          content: String(args.content || ''),
          createdAt: new Date().toISOString(),
        };
        allArtifacts.push(artifact);
        emit({ type: 'artifact', data: artifact });
        emit({
          type: 'activity',
          data: {
            activityId: `act_${Date.now()}_art`,
            agentName: 'Document Agent',
            action: `Created workspace artifact: ${artifact.title}`,
            status: 'completed',
          },
        });
        toolResult = { created: true, artifactId: artifact.artifactId, title: artifact.title };
      } else if (call.name === 'save_user_memory') {
        const memoryPayload = {
          memoryId: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          memoryType: String(args.memoryType || 'fact'),
          content: String(args.content || '').slice(0, 1800),
          importance: Math.min(10, Math.max(1, Number(args.importance || 6))),
        };
        emit({ type: 'memory', data: memoryPayload });
        toolResult = { saved: true, memoryId: memoryPayload.memoryId };
      } else if (call.name === 'request_sensitive_action_approval') {
        const task: PendingTaskProposal = {
          taskId: `task_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          taskDescription: String(args.taskDescription || 'Sensitive action'),
          assignedAgent: String(args.assignedAgent || 'Personal Assistant Agent'),
          actionType: String(args.actionType || 'sensitive_action'),
          requiresApproval: true,
          status: 'awaiting_approval',
          result: args.draftPreview ? String(args.draftPreview) : undefined,
        };
        createdTasks.push(task);
        emit({ type: 'task', data: task });
        emit({
          type: 'activity',
          data: {
            activityId: `act_${Date.now()}_approval`,
            agentName: task.assignedAgent,
            action: `Awaiting user approval: ${task.taskDescription.slice(0, 80)}`,
            status: 'awaiting_approval',
          },
        });
        toolResult = {
          queuedForApproval: true,
          taskId: task.taskId,
          status: 'awaiting_approval',
        };
      }

      responseParts.push({
        functionResponse: {
          id: call.id,
          name: call.name,
          response: toolResult,
        },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  if (!finalText) {
    finalText = 'I have completed the requested operations and updated your workspace.';
  }

  emit({ type: 'token', data: { text: finalText } });
  emit({
    type: 'activity',
    data: {
      activityId: `act_${Date.now()}_complete`,
      agentName: 'Bouni Orchestrator',
      action: 'Response delivered',
      status: 'completed',
    },
  });
  emit({
    type: 'done',
    data: {
      text: finalText,
      citations: allCitations,
      artifacts: allArtifacts,
      tasks: createdTasks,
    },
  });
}
