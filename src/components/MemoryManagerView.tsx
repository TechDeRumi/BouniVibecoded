import React, { useState } from 'react';
import { Brain, Plus, Trash2 } from 'lucide-react';
import type { MemoryItem } from '../types/bouni';

interface MemoryManagerViewProps {
  memories: MemoryItem[];
  onAddMemory: (
    memoryType: MemoryItem['memoryType'],
    content: string,
    importance: number
  ) => Promise<void>;
  onDeleteMemory: (memoryId: string) => Promise<void>;
}

export const MemoryManagerView: React.FC<MemoryManagerViewProps> = ({
  memories,
  onAddMemory,
  onDeleteMemory,
}) => {
  const [filter, setFilter] = useState<'all' | MemoryItem['memoryType']>('all');
  const [memoryType, setMemoryType] = useState<MemoryItem['memoryType']>('preference');
  const [content, setContent] = useState('');
  const [importance, setImportance] = useState(7);
  const [saving, setSaving] = useState(false);

  const visible = memories.filter((m) => filter === 'all' || m.memoryType === filter);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() || saving) return;
    setSaving(true);
    try {
      await onAddMemory(memoryType, content.trim(), importance);
      setContent('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-white dark:bg-[#090A0F]">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-6">
          <h1 className="text-2xl font-semibold font-display text-slate-900 dark:text-white">
            Personal AI Brain & Memory
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Inspect, curate, or delete what Bouni remembers across conversations—your preferences, active projects, and working style.
          </p>
        </div>

        {/* Add Memory Form */}
        <form
          onSubmit={handleSubmit}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#10131C] space-y-3"
        >
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            Add Memory Note
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={memoryType}
              onChange={(e) => setMemoryType(e.target.value as MemoryItem['memoryType'])}
              className="px-3 py-2 rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200"
            >
              <option value="preference">Preference</option>
              <option value="project">Project Context</option>
              <option value="fact">Personal Fact</option>
              <option value="workflow">Workflow</option>
            </select>
            <input
              type="text"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="e.g. Always format executive briefs with bullet takeaways first"
              className="sm:col-span-2 px-3 py-2 rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
            />
            <div className="flex items-center gap-2">
              <select
                value={importance}
                onChange={(e) => setImportance(Number(e.target.value))}
                className="px-2.5 py-2 rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs tabular-nums"
              >
                {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    Priority {n}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!content.trim() || saving}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </div>
        </form>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#141722]">
            {(['all', 'preference', 'project', 'fact', 'workflow'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilter(t)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                  filter === t
                    ? 'bg-white dark:bg-[#1E2232] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {visible.length} stored memories
          </span>
        </div>

        {/* Memory List */}
        {visible.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-center space-y-2">
            <Brain className="w-7 h-7 mx-auto text-slate-400" />
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No memories stored in this category yet.
            </p>
          </div>
        ) : (
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
            {visible.map((m) => (
              <div
                key={m.memoryId}
                className="p-4 bg-white dark:bg-[#10131C] flex items-start justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                    <span className="capitalize font-medium text-blue-600 dark:text-blue-400">
                      {m.memoryType}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">Importance {m.importance}/10</span>
                  </div>
                  <p className="text-sm text-slate-900 dark:text-slate-100">{m.content}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void onDeleteMemory(m.memoryId)}
                  aria-label="Delete memory"
                  className="p-2 rounded-lg text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
