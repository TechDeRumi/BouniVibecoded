import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Link2,
  ListChecks,
  XCircle,
} from 'lucide-react';
import type { ActivityLog, AgentTask, Artifact, Citation } from '../types/bouni';

interface WorkspacePanelProps {
  activities: ActivityLog[];
  artifacts: Artifact[];
  citations: Citation[];
  tasks: AgentTask[];
  onApproveTask: (task: AgentTask) => void;
  onDeclineTask: (task: AgentTask) => void;
}

type WorkspaceTab = 'activity' | 'artifacts' | 'sources' | 'tasks';

export const WorkspacePanel: React.FC<WorkspacePanelProps> = ({
  activities,
  artifacts,
  citations,
  tasks,
  onApproveTask,
  onDeclineTask,
}) => {
  const [tab, setTab] = useState<WorkspaceTab>('activity');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  const handleDownloadArtifact = (art: Artifact) => {
    const ext =
      art.artifactType === 'code'
        ? art.language === 'python'
          ? 'py'
          : 'ts'
        : 'md';
    const blob = new Blob([art.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${art.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ id: WorkspaceTab; label: string; count: number; icon: React.ReactNode }> = [
    { id: 'activity', label: 'Activity', count: activities.length, icon: <Activity className="w-3.5 h-3.5" /> },
    { id: 'artifacts', label: 'Artifacts', count: artifacts.length, icon: <FileCode2 className="w-3.5 h-3.5" /> },
    { id: 'sources', label: 'Sources', count: citations.length, icon: <Link2 className="w-3.5 h-3.5" /> },
    { id: 'tasks', label: 'Tasks', count: tasks.length, icon: <ListChecks className="w-3.5 h-3.5" /> },
  ];

  return (
    <aside className="w-full xl:w-[370px] h-full flex flex-col border-l border-slate-200 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0D0F16] shrink-0">
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between">
        <h2 className="text-sm font-semibold font-display text-slate-900 dark:text-white">
          AI Workspace
        </h2>
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {artifacts.length} files · {tasks.length} tasks
        </span>
      </div>

      {/* Segmented Tabs */}
      <div className="px-3 pt-3">
        <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#141722]">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center justify-center gap-1 py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === t.id
                  ? 'bg-white dark:bg-[#1E2232] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
              {t.count > 0 && (
                <span className="text-[10px] opacity-70 tabular-nums">{t.count}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {tab === 'activity' && (
          <>
            {activities.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Live agent execution steps appear here as Bouni searches your knowledge base, runs code, or delegates work.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {activities.map((act) => (
                  <li
                    key={act.activityId}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12151F] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {act.agentName}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          act.status === 'completed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : act.status === 'failed'
                            ? 'text-red-600 dark:text-red-400'
                            : act.status === 'awaiting_approval'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        {act.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{act.action}</p>
                    {act.detail && (
                      <p className="text-[11px] font-mono text-slate-400 break-words">
                        {act.detail}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {tab === 'artifacts' && (
          <>
            {artifacts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Generated reports, project plans, code deliverables, and email drafts are saved here for download.
              </p>
            ) : (
              <div className="space-y-3">
                {artifacts.map((art) => (
                  <div
                    key={art.artifactId}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12151F] overflow-hidden"
                  >
                    <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {art.title}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {art.artifactType.replace('_', ' ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopy(art.artifactId, art.content)}
                          className="p-1.5 rounded text-slate-500 hover:text-blue-500 cursor-pointer"
                          title="Copy content"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadArtifact(art)}
                          className="p-1.5 rounded text-slate-500 hover:text-blue-500 cursor-pointer"
                          title="Download deliverable"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {copiedId === art.artifactId && (
                      <div className="px-3.5 py-1 text-[11px] text-emerald-500 bg-emerald-500/10">
                        Copied to clipboard
                      </div>
                    )}
                    <pre className="p-3.5 text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-h-64 overflow-y-auto">
                      {art.content}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'sources' && (
          <>
            {citations.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Grounded references from your Knowledge Base and live web research appear here.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {citations.map((cit, idx) => (
                  <li
                    key={`${cit.sourceId}_${idx}`}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12151F] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {cit.title}
                      </span>
                      {cit.uri && (
                        <a
                          href={cit.uri}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-500 hover:text-blue-400 shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-2">
                      <span>{cit.sourceType.replace('_', ' ')}</span>
                      {typeof cit.score === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            relevance {Math.round(cit.score * 100)}%
                          </span>
                        </>
                      )}
                    </div>
                    {cit.snippet && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3">
                        {cit.snippet}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {tab === 'tasks' && (
          <>
            {tasks.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Delegated agent tasks and approval-gated actions appear here.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {tasks.map((t) => (
                  <li
                    key={t.taskId}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12151F] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {t.assignedAgent}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          t.status === 'completed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : t.status === 'awaiting_approval'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {t.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300">
                      {t.taskDescription}
                    </p>
                    {t.status === 'awaiting_approval' && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onApproveTask(t)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 text-white text-xs font-medium cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeclineTask(t)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs cursor-pointer"
                        >
                          <XCircle className="w-3 h-3" />
                          <span>Decline</span>
                        </button>
                      </div>
                    )}
                    {t.result && t.status === 'completed' && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-4">
                        {t.result}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
