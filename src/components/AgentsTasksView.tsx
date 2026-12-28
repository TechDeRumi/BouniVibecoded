import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { BOUNI_AGENTS } from '../types/bouni';
import type { AgentTask, IntegrationRecord } from '../types/bouni';

interface AgentsTasksViewProps {
  tasks: AgentTask[];
  integrations: IntegrationRecord[];
  onApproveTask: (task: AgentTask) => Promise<void>;
  onDeclineTask: (task: AgentTask) => Promise<void>;
  onToggleIntegration: (provider: string) => Promise<void>;
}

const INTEGRATION_CATALOG = [
  {
    provider: 'Google Search Grounding',
    scope: 'Live web research & source verification',
    nativeReady: true,
  },
  {
    provider: 'Private Knowledge RAG',
    scope: 'Gemini vector search across user-uploaded files',
    nativeReady: true,
  },
  {
    provider: 'CodeAlpaca-20k Dataset',
    scope: 'Built-in 20,022 coding examples for Coding Agent & live voice retrieval',
    nativeReady: true,
  },
  {
    provider: 'Isolated JS Sandbox',
    scope: 'Server-side algorithm & data computation verification',
    nativeReady: true,
  },
  {
    provider: 'Gmail / Workspace Email',
    scope: 'Requires Google Workspace OAuth credentials to send external emails directly',
    nativeReady: false,
  },
  {
    provider: 'Google Calendar & Drive',
    scope: 'Requires Google Workspace OAuth credentials to schedule live calendar events',
    nativeReady: false,
  },
];

export const AgentsTasksView: React.FC<AgentsTasksViewProps> = ({
  tasks,
  integrations,
  onApproveTask,
  onDeclineTask,
  onToggleIntegration,
}) => {
  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-white dark:bg-[#090A0F]">
      <div className="max-w-5xl mx-auto space-y-10">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-6">
          <h1 className="text-2xl font-semibold font-display text-slate-900 dark:text-white">
            Agents, Tasks & Integrations
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Specialized agents orchestrated by Bouni, explicit approval queues for sensitive operations, and authorized tool integrations.
          </p>
        </div>

        {/* 7 Specialized Agents */}
        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Specialized Agent Roster
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {BOUNI_AGENTS.map((agent) => (
              <div
                key={agent.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#10131C] space-y-2"
              >
                <div className="text-xs text-blue-600 dark:text-blue-400 font-medium">
                  {agent.role}
                </div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  {agent.name}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {agent.description}
                </p>
                <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {agent.capabilities.join(' · ')}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Task History & Approvals */}
        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Task Queue & Approval History
          </h2>
          {tasks.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No delegated tasks recorded yet. Ask Bouni to research a topic, create a project plan, or draft an email.
            </p>
          ) : (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
              {tasks.map((t) => (
                <div
                  key={t.taskId}
                  className="p-4 bg-white dark:bg-[#10131C] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {t.assignedAgent}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          t.status === 'completed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : t.status === 'awaiting_approval'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500'
                        }
                      >
                        {t.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-sm text-slate-900 dark:text-white">{t.taskDescription}</p>
                    {t.result && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                        {t.result}
                      </p>
                    )}
                  </div>

                  {t.status === 'awaiting_approval' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onApproveTask(t)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeclineTask(t)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Decline</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Integrations */}
        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Tool & External Application Integrations
          </h2>
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
            {INTEGRATION_CATALOG.map((item) => {
              const saved = integrations.find((i) => i.provider === item.provider);
              const status = item.nativeReady
                ? saved?.connectionStatus || 'connected'
                : 'requires_setup';
              return (
                <div
                  key={item.provider}
                  className="p-4 bg-white dark:bg-[#10131C] flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      {item.provider}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {item.scope}
                    </div>
                  </div>
                  {item.nativeReady ? (
                    <button
                      type="button"
                      onClick={() => void onToggleIntegration(item.provider)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer shrink-0 ${
                        status === 'connected'
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {status === 'connected' ? 'Enabled' : 'Disabled'}
                    </button>
                  ) : (
                    <span className="text-xs text-amber-600 dark:text-amber-400 shrink-0">
                      OAuth Setup Needed
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
