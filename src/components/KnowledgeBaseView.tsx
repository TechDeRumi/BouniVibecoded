import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  FileText,
  FileUp,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiUrl } from '../lib/api';
import type { DocumentRecord, KnowledgeChunkRecord } from '../types/bouni';

interface CodeDatasetEntry {
  id: number;
  instruction: string;
  input: string;
  output: string;
  language: string;
  score?: number;
}

interface CodeDatasetStats {
  datasetId: string;
  sourceUrl: string;
  loaded: boolean;
  totalEntries: number;
  fileSizeBytes: number;
  lastUpdated: string | null;
  languages: Array<{ language: string; count: number }>;
}

interface KnowledgeBaseViewProps {
  documents: DocumentRecord[];
  chunks: KnowledgeChunkRecord[];
  isUploading: boolean;
  onUploadFile: (file: File) => Promise<void>;
  onDeleteDocument: (documentId: string) => Promise<void>;
  onSemanticSearch: (query: string) => Promise<
    Array<{
      chunkId: string;
      fileName: string;
      chunkIndex: number;
      content: string;
      score: number;
    }>
  >;
  getIdToken: () => Promise<string>;
  onAskBouni?: (prompt: string) => void;
}

const PAGE_SIZE = 12;

export const KnowledgeBaseView: React.FC<KnowledgeBaseViewProps> = ({
  documents,
  chunks,
  isUploading,
  onUploadFile,
  onDeleteDocument,
  onSemanticSearch,
  getIdToken,
  onAskBouni,
}) => {
  const [activeTab, setActiveTab] = useState<'documents' | 'code_alpaca'>('documents');

  // Personal Documents RAG state
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<
    Array<{
      chunkId: string;
      fileName: string;
      chunkIndex: number;
      content: string;
      score: number;
    }>
  >([]);

  // CodeAlpaca-20k Dataset state
  const [codeStats, setCodeStats] = useState<CodeDatasetStats | null>(null);
  const [codeItems, setCodeItems] = useState<CodeDatasetEntry[]>([]);
  const [codeTotal, setCodeTotal] = useState(0);
  const [codeOffset, setCodeOffset] = useState(0);
  const [codeLanguage, setCodeLanguage] = useState('all');
  const [codeQuery, setCodeQuery] = useState('');
  const [isSearchMode, setIsSearchMode] = useState(false);
  const [codeLoading, setCodeLoading] = useState(false);
  const [codeInitialized, setCodeInitialized] = useState(false);
  const [codeSyncing, setCodeSyncing] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const loadCodeStatus = useCallback(async () => {
    try {
      const token = await getIdToken();
      const res = await fetch(apiUrl('/api/datasets/code-alpaca/status'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load dataset status');
      setCodeStats(data as CodeDatasetStats);
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Unable to fetch dataset status');
    }
  }, [getIdToken]);

  const loadCodeBrowse = useCallback(
    async (offset: number, language: string) => {
      setCodeLoading(true);
      setCodeError(null);
      try {
        const token = await getIdToken();
        const params = new URLSearchParams({
          offset: String(offset),
          limit: String(PAGE_SIZE),
          language,
        });
        const res = await fetch(apiUrl(`/api/datasets/code-alpaca/browse?${params.toString()}`), {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load coding examples');
        setCodeItems(Array.isArray(data.items) ? data.items : []);
        setCodeTotal(Number(data.total || 0));
        setCodeOffset(offset);
        setIsSearchMode(false);
      } catch (err) {
        setCodeError(err instanceof Error ? err.message : 'Failed to browse dataset');
      } finally {
        setCodeLoading(false);
      }
    },
    [getIdToken]
  );

  const runCodeSearch = useCallback(
    async (queryText: string, language: string) => {
      if (!queryText.trim()) {
        await loadCodeBrowse(0, language);
        return;
      }
      setCodeLoading(true);
      setCodeError(null);
      try {
        const token = await getIdToken();
        const params = new URLSearchParams({
          q: queryText.trim(),
          language,
          limit: '15',
        });
        const res = await fetch(apiUrl(`/api/datasets/code-alpaca/search?${params.toString()}`), {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Dataset search failed');
        setCodeItems(Array.isArray(data.results) ? data.results : []);
        setCodeTotal(Array.isArray(data.results) ? data.results.length : 0);
        if (data.stats) setCodeStats(data.stats as CodeDatasetStats);
        setIsSearchMode(true);
      } catch (err) {
        setCodeError(err instanceof Error ? err.message : 'Search failed');
      } finally {
        setCodeLoading(false);
      }
    },
    [getIdToken, loadCodeBrowse]
  );

  useEffect(() => {
    void loadCodeStatus();
  }, [loadCodeStatus]);

  useEffect(() => {
    if (activeTab === 'code_alpaca' && !codeInitialized && !codeLoading) {
      setCodeInitialized(true);
      void loadCodeBrowse(0, codeLanguage);
    }
  }, [activeTab, codeInitialized, codeLoading, codeLanguage, loadCodeBrowse]);

  const handleSyncDataset = async () => {
    if (codeSyncing) return;
    setCodeSyncing(true);
    setCodeError(null);
    try {
      const token = await getIdToken();
      const res = await fetch(apiUrl('/api/datasets/code-alpaca/sync'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sync failed');
      if (data.stats) setCodeStats(data.stats as CodeDatasetStats);
      await loadCodeBrowse(0, codeLanguage);
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Failed to sync dataset');
    } finally {
      setCodeSyncing(false);
    }
  };

  const handleCopyCode = async (id: number, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setIsSearching(true);
    setSearchError(null);
    try {
      const hits = await onSemanticSearch(searchQuery.trim());
      setSearchResults(hits);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Semantic search failed');
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-white dark:bg-[#090A0F]">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Header & Segmented Switch */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
          <div>
            <h1 className="text-2xl font-semibold font-display text-slate-900 dark:text-white">
              Knowledge Base &amp; Datasets
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Manage private RAG documents and explore the built-in CodeAlpaca-20k dataset used by Bouni&apos;s Coding Agent.
            </p>
          </div>
          <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#141722] border border-slate-200 dark:border-slate-800 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('documents')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'documents'
                  ? 'bg-white dark:bg-[#1E2232] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>My Documents</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('code_alpaca')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'code_alpaca'
                  ? 'bg-white dark:bg-[#1E2232] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>
                CodeAlpaca-20k
                {codeStats?.totalEntries ? ` (${codeStats.totalEntries.toLocaleString()})` : ''}
              </span>
            </button>
          </div>
        </div>

        {activeTab === 'documents' ? (
          <>
            {/* Upload Bar */}
            <div className="flex justify-end">
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.json,.ts,.tsx,.js,.py"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onUploadFile(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={isUploading}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileUp className="w-4 h-4" />
                <span>{isUploading ? 'Embedding Document...' : 'Upload Document'}</span>
              </button>
            </div>

            {/* Metrics Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C]">
                <div className="text-xs text-slate-500 dark:text-slate-400">Indexed Documents</div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                  {documents.length}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C]">
                <div className="text-xs text-slate-500 dark:text-slate-400">Vector Chunks</div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                  {chunks.length}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C]">
                <div className="text-xs text-slate-500 dark:text-slate-400">Retrieval Model</div>
                <div className="text-sm font-mono text-slate-900 dark:text-white mt-2">
                  gemini-embedding-2
                </div>
              </div>
            </div>

            {/* Semantic Retrieval Tester */}
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0E1118] space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Test Semantic Retrieval
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Query your private vector index directly to inspect retrieved chunks and similarity scores.
                </p>
              </div>
              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Ask a question across your uploaded files..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSearching || chunks.length === 0}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isSearching ? 'Searching...' : 'Search Index'}
                </button>
              </form>

              {searchError && <p className="text-xs text-red-500">{searchError}</p>}

              {searchResults.length > 0 && (
                <div className="space-y-2.5 pt-2">
                  {searchResults.map((hit) => (
                    <div
                      key={hit.chunkId}
                      className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12151F] space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-900 dark:text-white">
                          {hit.fileName} · Chunk {hit.chunkIndex + 1}
                        </span>
                        <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                          {Math.round(hit.score * 100)}% match
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {hit.content}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Documents Table */}
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Uploaded Documents
              </h2>
              {documents.length === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-center space-y-3">
                  <FileText className="w-8 h-8 mx-auto text-slate-400" />
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    No documents indexed yet. Upload a PDF, DOCX, TXT, or CSV file to build your private knowledge base.
                  </p>
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
                  {documents.map((d) => (
                    <div
                      key={d.documentId}
                      className="p-4 bg-white dark:bg-[#10131C] flex items-start justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-white truncate">
                          {d.fileName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                          <span>{d.fileType}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{(d.fileSize / 1024).toFixed(1)} KB</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{d.chunkCount} chunks</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              d.processingStatus === 'ready'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : d.processingStatus === 'error'
                                ? 'text-red-500'
                                : 'text-blue-500'
                            }
                          >
                            {d.processingStatus}
                          </span>
                        </div>
                        {d.summary && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 pt-1 leading-relaxed">
                            {d.summary}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteDocument(d.documentId)}
                        aria-label={`Delete ${d.fileName}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="space-y-6">
            {/* CodeAlpaca Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C]">
                <div className="text-xs text-slate-500 dark:text-slate-400">Code Examples Indexed</div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                  {codeStats ? codeStats.totalEntries.toLocaleString() : '—'}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C]">
                <div className="text-xs text-slate-500 dark:text-slate-400">Detected Languages</div>
                <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                  {codeStats ? codeStats.languages.length : '—'}
                </div>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Source Dataset</div>
                  <div className="text-xs font-mono text-slate-900 dark:text-white mt-1 truncate">
                    sahil2801/CodeAlpaca-20k
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSyncDataset()}
                  disabled={codeSyncing}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${codeSyncing ? 'animate-spin' : ''}`} />
                  <span>{codeSyncing ? 'Syncing...' : 'Sync'}</span>
                </button>
              </div>
            </div>

            {/* Search & Language Filter */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runCodeSearch(codeQuery, codeLanguage);
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={codeQuery}
                  onChange={(e) => setCodeQuery(e.target.value)}
                  placeholder="Search 20,022 coding examples (e.g., binary search, SQL join, quicksort, React hook)..."
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <select
                value={codeLanguage}
                onChange={(e) => {
                  const nextLang = e.target.value;
                  setCodeLanguage(nextLang);
                  if (codeQuery.trim()) {
                    void runCodeSearch(codeQuery, nextLang);
                  } else {
                    void loadCodeBrowse(0, nextLang);
                  }
                }}
                className="px-3 py-2.5 rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
              >
                <option value="all">All Languages</option>
                {(codeStats?.languages || []).map((lang) => (
                  <option key={lang.language} value={lang.language}>
                    {lang.language} ({lang.count.toLocaleString()})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={codeLoading}
                className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                {codeLoading ? 'Searching...' : 'Search'}
              </button>
            </form>

            {codeError && (
              <div className="p-3.5 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-700 dark:text-red-300">
                {codeError}
              </div>
            )}

            {/* Results */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {isSearchMode
                    ? `Showing ${codeItems.length} best matches for "${codeQuery}"`
                    : `Showing ${codeTotal > 0 ? codeOffset + 1 : 0}–${Math.min(
                        codeOffset + PAGE_SIZE,
                        codeTotal
                      )} of ${codeTotal.toLocaleString()} examples`}
                </span>
                {isSearchMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setCodeQuery('');
                      void loadCodeBrowse(0, codeLanguage);
                    }}
                    className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Clear search
                  </button>
                )}
              </div>

              {codeLoading && codeItems.length === 0 ? (
                <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
                  Loading CodeAlpaca-20k examples...
                </div>
              ) : codeItems.length === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-center text-sm text-slate-500">
                  No coding examples matched your search.
                </div>
              ) : (
                <div className="space-y-3">
                  {codeItems.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] overflow-hidden"
                    >
                      <div className="p-4 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                            <span className="font-mono tabular-nums">#{item.id}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium capitalize text-blue-600 dark:text-blue-400">
                              {item.language}
                            </span>
                            {typeof item.score === 'number' && isSearchMode && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  score {item.score.toFixed(1)}
                                </span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(item.id, item.output)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              <span>{copiedId === item.id ? 'Copied' : 'Copy Code'}</span>
                            </button>
                            {onAskBouni && (
                              <button
                                type="button"
                                onClick={() =>
                                  onAskBouni(
                                    `${item.instruction}${item.input ? `\n\nInput:\n${item.input}` : ''}`
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
                              >
                                <Sparkles className="w-3 h-3" />
                                <span>Ask Bouni</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-sm font-medium text-slate-900 dark:text-white leading-snug">
                          {item.instruction}
                        </p>
                        {item.input && (
                          <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 font-mono whitespace-pre-wrap">
                            Input: {item.input}
                          </div>
                        )}
                      </div>
                      <pre className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D0F16] text-xs font-mono text-slate-800 dark:text-slate-200 overflow-x-auto whitespace-pre-wrap leading-relaxed">
                        {item.output}
                      </pre>
                    </div>
                  ))}
                </div>
              )}

              {/* Pagination */}
              {!isSearchMode && codeTotal > PAGE_SIZE && (
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    disabled={codeOffset === 0 || codeLoading}
                    onClick={() => void loadCodeBrowse(Math.max(0, codeOffset - PAGE_SIZE), codeLanguage)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    disabled={codeOffset + PAGE_SIZE >= codeTotal || codeLoading}
                    onClick={() => void loadCodeBrowse(codeOffset + PAGE_SIZE, codeLanguage)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
