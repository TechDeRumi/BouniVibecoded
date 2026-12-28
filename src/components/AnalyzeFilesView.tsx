import React, { useRef, useState } from 'react';
import {
  Copy,
  Database,
  FileSearch,
  FileUp,
  Send,
} from 'lucide-react';
import type { FileAnalysisResult, FileQaMessage } from '../types/bouni';

interface AnalyzeFilesViewProps {
  onAnalyzeFile: (file: File, focusPrompt?: string) => Promise<FileAnalysisResult>;
  onAskFileQuestion: (
    analysisId: string,
    question: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>
  ) => Promise<{ answer: string; fileName: string; mimeType: string }>;
  onSaveToKnowledgeBase?: (file: File) => Promise<void>;
}

const ACCEPTED_FILE_TYPES = '.pdf,.docx,.xlsx,.pptx,.csv,.txt,.md,.json';

const QUICK_QUESTIONS = [
  'Summarize the main takeaways and figures from this file',
  'What action items, deadlines, or owners are specified?',
  'List any risks, gaps, or unresolved items mentioned',
];

export const AnalyzeFilesView: React.FC<AnalyzeFilesViewProps> = ({
  onAnalyzeFile,
  onAskFileQuestion,
  onSaveToKnowledgeBase,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [focusPrompt, setFocusPrompt] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSavingKb, setIsSavingKb] = useState(false);
  const [savedToKb, setSavedToKb] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FileAnalysisResult | null>(null);

  const [qaMessages, setQaMessages] = useState<FileQaMessage[]>([]);
  const [questionDraft, setQuestionDraft] = useState('');
  const [isAsking, setIsAsking] = useState(false);

  const runAnalysis = async (file: File, promptOverride?: string) => {
    setSelectedFile(file);
    setSavedToKb(false);
    setError(null);
    setIsAnalyzing(true);
    setQaMessages([]);
    try {
      const res = await onAnalyzeFile(file, promptOverride ?? focusPrompt);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze uploaded file.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleFilePick = (file: File | undefined) => {
    if (!file) return;
    void runAnalysis(file);
  };

  const handleAsk = async (questionText: string) => {
    if (!result || !questionText.trim() || isAsking) return;
    const cleanQ = questionText.trim();
    setError(null);
    setQuestionDraft('');
    const userMsg: FileQaMessage = {
      id: `q_${Date.now()}`,
      role: 'user',
      content: cleanQ,
    };
    const nextHistory = [...qaMessages, userMsg];
    setQaMessages(nextHistory);
    setIsAsking(true);

    try {
      const reply = await onAskFileQuestion(
        result.analysisId,
        cleanQ,
        qaMessages.map((m) => ({ role: m.role, content: m.content }))
      );
      setQaMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: reply.answer,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to answer question from file.');
    } finally {
      setIsAsking(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!result) return;
    const { analysis } = result;
    const sectionsText = analysis.structuredSections
      .map(
        (s) =>
          `### ${s.sectionTitle}\n${s.summary ? `${s.summary}\n` : ''}${s.fields
            .map((f) => `- **${f.label}:** ${f.value}`)
            .join('\n')}`
      )
      .join('\n\n');

    const md = `# ${analysis.documentTitle}
Source: ${result.fileName} (${result.mimeType})

## Executive Summary
${analysis.executiveSummary}

## Key Points
${analysis.keyPoints.map((p, i) => `${i + 1}. ${p}`).join('\n')}

## Extracted Structured Data
${sectionsText || 'None extracted.'}

## Action Items
${analysis.actionItems.length ? analysis.actionItems.map((a) => `- ${a}`).join('\n') : 'None listed.'}
`;
    await navigator.clipboard.writeText(md);
    setCopiedReport(true);
    window.setTimeout(() => setCopiedReport(false), 1800);
  };

  const handleIndexKb = async () => {
    if (!selectedFile || !onSaveToKnowledgeBase || isSavingKb) return;
    setIsSavingKb(true);
    setError(null);
    try {
      await onSaveToKnowledgeBase(selectedFile);
      setSavedToKb(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to index file to Knowledge Base.');
    } finally {
      setIsSavingKb(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-white dark:bg-[#090A0F]">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
          <div>
            <h1 className="text-2xl font-semibold font-display text-slate-900 dark:text-white">
              Analyze Docs &amp; Files
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Upload PDF (.pdf), Word (.docx), Excel (.xlsx), or PowerPoint (.pptx) files to summarize key points, extract structured data, and ask grounded questions.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_FILE_TYPES}
              className="hidden"
              onChange={(e) => {
                handleFilePick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isAnalyzing}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
              <span>{isAnalyzing ? 'Analyzing File...' : 'Upload Document'}</span>
            </button>
          </div>
        </div>

        {/* Upload & Focus Controls */}
        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={focusPrompt}
              onChange={(e) => setFocusPrompt(e.target.value)}
              placeholder="Optional analysis focus (e.g., Extract quarterly revenue table and key risks)..."
              className="flex-1 px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />
            {selectedFile && (
              <button
                type="button"
                onClick={() => void runAnalysis(selectedFile)}
                disabled={isAnalyzing}
                className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Re-run Analysis
              </button>
            )}
          </div>

          {!result && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFilePick(e.dataTransfer.files?.[0]);
              }}
              onClick={() => !isAnalyzing && fileInputRef.current?.click()}
              className={`p-10 rounded-xl border border-dashed text-center space-y-3 transition-colors cursor-pointer ${
                isDragging
                  ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-500/10'
                  : 'border-slate-300 dark:border-slate-800 bg-white dark:bg-[#10131C] hover:border-blue-500/60'
              }`}
            >
              <FileSearch className="w-9 h-9 mx-auto text-blue-600 dark:text-blue-400" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  {isAnalyzing
                    ? `Analyzing ${selectedFile?.name || 'document'}...`
                    : 'Drop a PDF, Word, Excel, or PowerPoint file here, or click to browse'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Supported formats: .pdf · .docx · .xlsx · .pptx · .csv · .txt (up to 50 MB)
                </p>
              </div>
            </div>
          )}
        </section>

        {error && (
          <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {isAnalyzing && result && (
          <div className="p-4 rounded-xl border border-blue-500/30 bg-blue-500/5 text-xs text-blue-700 dark:text-blue-300">
            Analyzing {selectedFile?.name}...
          </div>
        )}

        {result && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 7 cols: Structured Analysis */}
            <div className="lg:col-span-7 space-y-6">
              {/* File Header & Actions */}
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <h2 className="text-lg font-semibold font-display text-slate-900 dark:text-white break-words">
                      {result.analysis.documentTitle}
                    </h2>
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                      <span>{result.fileName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {result.fileSize >= 1024 * 1024
                          ? `${(result.fileSize / (1024 * 1024)).toFixed(2)} MB`
                          : `${(result.fileSize / 1024).toFixed(1)} KB`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {result.transport === 'filesApi' ? 'Gemini Files API' : 'Inline Multimodal'}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyMarkdown()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedReport ? 'Copied' : 'Copy Report'}</span>
                    </button>
                    {onSaveToKnowledgeBase && selectedFile && (
                      <button
                        type="button"
                        onClick={() => void handleIndexKb()}
                        disabled={isSavingKb || savedToKb}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Database className="w-3.5 h-3.5" />
                        <span>
                          {savedToKb ? 'Saved to Knowledge Base' : isSavingKb ? 'Saving...' : 'Save to Knowledge Base'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Executive Summary */}
              <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] space-y-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Executive Summary
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {result.analysis.executiveSummary}
                </p>
              </section>

              {/* Key Points */}
              {result.analysis.keyPoints.length > 0 && (
                <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Key Points
                  </h3>
                  <ol className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                    {result.analysis.keyPoints.map((pt, idx) => (
                      <li key={idx} className="flex gap-3 leading-relaxed">
                        <span className="font-mono text-xs text-slate-400 tabular-nums pt-0.5 shrink-0">
                          {String(idx + 1).padStart(2, '0')}.
                        </span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              {/* Structured Data Extraction */}
              {result.analysis.structuredSections.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Extracted Structured Data
                  </h3>
                  <div className="space-y-3">
                    {result.analysis.structuredSections.map((sec, sIdx) => (
                      <div
                        key={sIdx}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] overflow-hidden"
                      >
                        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                          <div className="text-sm font-medium text-slate-900 dark:text-white">
                            {sec.sectionTitle}
                          </div>
                          {sec.summary && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              {sec.summary}
                            </p>
                          )}
                        </div>
                        {sec.fields.length > 0 && (
                          <div className="divide-y divide-slate-200 dark:divide-slate-800">
                            {sec.fields.map((f, fIdx) => (
                              <div
                                key={fIdx}
                                className="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs"
                              >
                                <div className="font-medium text-slate-500 dark:text-slate-400">
                                  {f.label}
                                </div>
                                <div className="sm:col-span-2 text-slate-900 dark:text-slate-100 font-mono tabular-nums break-words">
                                  {f.value}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Action Items & Entities */}
              {(result.analysis.actionItems.length > 0 ||
                result.analysis.notableEntities.length > 0) && (
                <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] space-y-4">
                  {result.analysis.actionItems.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Action Items
                      </h3>
                      <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300 list-disc pl-5">
                        {result.analysis.actionItems.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {result.analysis.notableEntities.length > 0 && (
                    <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Notable Entities
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {result.analysis.notableEntities.join(' · ')}
                      </p>
                    </div>
                  )}
                </section>
              )}
            </div>

            {/* Right 5 cols: Grounded Q&A */}
            <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] flex flex-col h-[560px]">
              <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Ask Questions About This File
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  Answers grounded strictly in {result.fileName}
                </p>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {qaMessages.length === 0 ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Ask a specific question or pick a prompt below:
                    </p>
                    <div className="space-y-2">
                      {QUICK_QUESTIONS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => void handleAsk(q)}
                          disabled={isAsking}
                          className="w-full text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 text-xs text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  qaMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap max-w-[92%] ${
                          msg.role === 'user'
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {msg.content}
                      </div>
                    </div>
                  ))
                )}
                {isAsking && (
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Reading {result.fileName}...
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAsk(questionDraft);
                }}
                className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={questionDraft}
                  onChange={(e) => setQuestionDraft(e.target.value)}
                  placeholder={`Ask about ${result.fileName}...`}
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  disabled={!questionDraft.trim() || isAsking}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Ask</span>
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
