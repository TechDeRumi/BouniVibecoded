export type SupportedLanguage = 'en' | 'ur' | 'ps' | 'hno';

export type ThinkingDepth = 'LOW' | 'MEDIUM' | 'HIGH';

export type VoiceOrbState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'interrupted';

export interface UserPreferences {
  theme: 'dark' | 'light';
  language: SupportedLanguage;
  voiceName: string;
  thinkingLevel: ThinkingDepth;
  proactiveSuggestions: boolean;
}

export interface UserProfile {
  userId: string;
  name: string;
  email: string;
  profileImage?: string;
  subscriptionPlan: 'free' | 'pro' | 'enterprise';
  preferences: UserPreferences;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Conversation {
  conversationId: string;
  userId: string;
  title: string;
  conversationStatus: 'active' | 'paused' | 'archived';
  activeMode?: 'voice' | 'text' | 'multimodal';
  language?: SupportedLanguage;
  lastMessagePreview?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Citation {
  sourceId: string;
  title: string;
  uri?: string;
  snippet?: string;
  sourceType: 'knowledge_base' | 'web_search' | 'url_context';
  score?: number;
}

export interface Artifact {
  artifactId: string;
  title: string;
  artifactType: 'document' | 'code' | 'data_table' | 'project_plan' | 'email_draft';
  language?: string;
  content: string;
  createdAt: string;
}

export interface ChatMessage {
  messageId: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant' | 'agent' | 'system';
  content: string;
  messageType: 'text' | 'voice_transcript' | 'tool_result' | 'document_artifact';
  agentName?: string;
  citations?: Citation[];
  artifacts?: Artifact[];
  timestamp?: unknown;
}

export interface MemoryItem {
  memoryId: string;
  userId: string;
  memoryType: 'preference' | 'project' | 'fact' | 'workflow';
  content: string;
  importance: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DocumentRecord {
  documentId: string;
  userId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  chunkCount: number;
  processingStatus: 'processing' | 'ready' | 'error';
  summary?: string;
  createdAt?: unknown;
}

export interface KnowledgeChunkRecord {
  chunkId: string;
  userId: string;
  documentId: string;
  fileName: string;
  chunkIndex: number;
  content: string;
  embedding: number[];
  metadata?: Record<string, string | number | boolean>;
  createdAt?: unknown;
}

export interface AgentTask {
  taskId: string;
  userId: string;
  conversationId: string;
  taskDescription: string;
  assignedAgent: string;
  actionType?: string;
  status: 'queued' | 'running' | 'awaiting_approval' | 'completed' | 'failed' | 'cancelled';
  requiresApproval: boolean;
  approved: boolean;
  result?: string;
  createdAt?: unknown;
  completedAt?: unknown;
}

export interface ActivityLog {
  activityId: string;
  userId: string;
  conversationId: string;
  taskId?: string;
  agentName: string;
  action: string;
  status: 'started' | 'in_progress' | 'completed' | 'awaiting_approval' | 'failed';
  detail?: string;
  timestamp?: unknown;
}

export interface IntegrationRecord {
  integrationId: string;
  userId: string;
  provider: string;
  permissions: string[];
  connectionStatus: 'connected' | 'disconnected' | 'requires_setup';
  updatedAt?: unknown;
}

export interface EmbedConfig {
  configId: string;
  userId: string;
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AgentDefinition {
  id: string;
  name: string;
  role: string;
  description: string;
  capabilities: string[];
}

export const BOUNI_AGENTS: AgentDefinition[] = [
  {
    id: 'research_agent',
    name: 'Research Agent',
    role: 'Market & Topic Intelligence',
    description: 'Researches markets, academic concepts, and competitive landscapes using live web grounding.',
    capabilities: ['Google Search grounding', 'Multi-source synthesis', 'Citation extraction'],
  },
  {
    id: 'web_agent',
    name: 'Web Agent',
    role: 'Web Reading & Extraction',
    description: 'Reads live web pages and URLs to extract product specs, documentation, and policy details.',
    capabilities: ['URL Context reading', 'Page summarization', 'Structured extraction'],
  },
  {
    id: 'coding_agent',
    name: 'Coding Agent',
    role: 'Engineering & Sandbox Execution',
    description: 'Writes, inspects, and runs JavaScript algorithms in an isolated server sandbox.',
    capabilities: ['Code generation', 'Sandboxed JS execution', 'Architecture & debugging'],
  },
  {
    id: 'document_agent',
    name: 'Document Agent',
    role: 'Reports & Deliverables',
    description: 'Creates structured reports, project plans, SOPs, and downloadable Markdown deliverables.',
    capabilities: ['Executive reports', 'Project plans', 'Downloadable artifacts'],
  },
  {
    id: 'data_agent',
    name: 'Data Agent',
    role: 'Spreadsheets & Metrics',
    description: 'Analyses CSVs, financial models, and structured datasets to surface quantitative insights.',
    capabilities: ['CSV parsing', 'Metric aggregation', 'Tabular summaries'],
  },
  {
    id: 'assistant_agent',
    name: 'Personal Assistant Agent',
    role: 'Tasks, Schedules & Approvals',
    description: 'Organizes schedules, drafts emails, and enforces explicit approval for sensitive actions.',
    capabilities: ['Task planning', 'Email drafting', 'Approval-gated actions'],
  },
  {
    id: 'knowledge_agent',
    name: 'Knowledge Agent',
    role: 'Private RAG Retrieval',
    description: 'Searches your vector-indexed documents and returns grounded answers with source citations.',
    capabilities: ['Gemini Embeddings RAG', 'Semantic reranking', 'User-isolated retrieval'],
  },
];

export interface StructuredFileSection {
  sectionTitle: string;
  summary: string;
  fields: Array<{
    label: string;
    value: string;
  }>;
}

export interface StructuredFileAnalysis {
  documentTitle: string;
  documentType: string;
  executiveSummary: string;
  keyPoints: string[];
  structuredSections: StructuredFileSection[];
  actionItems: string[];
  notableEntities: string[];
}

export interface FileAnalysisResult {
  analysisId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  transport: 'inlineData' | 'filesApi';
  analysis: StructuredFileAnalysis;
}

export interface FileQaMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

