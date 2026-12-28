import React, { useEffect, useState } from 'react';
import { Copy, ExternalLink, KeyRound, MessageCircle, Play, Plus, Trash2 } from 'lucide-react';
import type { Citation, DocumentRecord, EmbedConfig } from '../types/bouni';

declare global {
  interface Window {
    BouniCall?: {
      __initialized?: boolean;
      init: (opts: {
        apiKey: string;
        apiBaseUrl?: string;
        hostContext?: Record<string, unknown>;
        readPageData?: boolean;
      }) => void;
      setContext: (ctx: Record<string, unknown>) => void;
      startCall: () => void;
      endCall: () => void;
      open: () => void;
      close: () => void;
      destroy: () => void;
    };
  }
}

interface EmbedStudioViewProps {
  configs: EmbedConfig[];
  documents: DocumentRecord[];
  onCreateEmbedConfig: (payload: {
    name: string;
    systemPrompt: string;
    accentColor: string;
    orbStyle: 'neural' | 'minimal' | 'waveform';
    permittedTools: string[];
    knowledgeDocumentIds: string[];
    allowedOrigins: string[];
  }) => Promise<{ rawKey: string; config: EmbedConfig }>;
  onToggleEmbedConfig: (config: EmbedConfig) => Promise<void>;
  onDeleteEmbedConfig: (configId: string) => Promise<void>;
}

const SAMPLE_HOSTS = {
  ecommerce: {
    label: 'E-Commerce Laptop Store',
    samplePrompt: 'Find me a laptop suitable for software engineering under $1,800.',
    context: {
      storeName: 'Apex Dev Hardware',
      currency: 'USD',
      catalog: [
        { sku: 'DEV-14', name: 'AeroBook Pro 14', cpu: 'M4 Pro 12-core', ram: '32GB', ssd: '1TB', price: 1699, bestFor: 'Docker, TypeScript, ML prototyping' },
        { sku: 'AIR-15', name: 'CloudLite 15', cpu: 'Core Ultra 7', ram: '16GB', ssd: '512GB', price: 1099, bestFor: 'Web apps & lightweight frontend' },
        { sku: 'WK-16', name: 'Titan Workstation 16', cpu: 'Ryzen AI 9', ram: '64GB', ssd: '2TB', price: 2499, bestFor: 'Local LLM inference & Rust builds' },
      ],
    },
  },
  university: {
    label: 'University Student Portal',
    samplePrompt: 'What are the admission deadlines and credit requirements for MS Computer Science?',
    context: {
      portal: 'Frontier Tech University Student Portal',
      programs: [
        { name: 'MS Computer Science', credits: 30, fallDeadline: '2027-04-15', scholarshipAvailable: true },
        { name: 'BS Software Engineering', credits: 132, fallDeadline: '2027-05-01', scholarshipAvailable: true },
      ],
      officeEmail: 'admissions@ftu.edu',
    },
  },
};

export const EmbedStudioView: React.FC<EmbedStudioViewProps> = ({
  configs,
  documents,
  onCreateEmbedConfig,
  onToggleEmbedConfig,
  onDeleteEmbedConfig,
}) => {
  const [name, setName] = useState('Storefront Voice & Chat Assistant');
  const [systemPrompt, setSystemPrompt] = useState(
    'You are Bouni embedded inside the host website. Use the provided hostContext catalog or bound Knowledge Base to help users find exact answers concisely.'
  );
  const [accentColor, setAccentColor] = useState('#3B82F6');
  const [orbStyle, setOrbStyle] = useState<'neural' | 'minimal' | 'waveform'>('neural');
  const [permittedTools, setPermittedTools] = useState<string[]>([
    'knowledge_base',
    'product_finder',
    'web_search',
  ]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [allowedOriginInput, setAllowedOriginInput] = useState('*');
  const [creating, setCreating] = useState(false);
  const [newlyIssuedKey, setNewlyIssuedKey] = useState<string | null>(null);
  const [widgetPreviewActive, setWidgetPreviewActive] = useState(false);

  // Live Sandbox State
  const [sandboxKey, setSandboxKey] = useState('');
  const [sandboxPreset, setSandboxPreset] = useState<'ecommerce' | 'university'>('ecommerce');
  const [sandboxMessage, setSandboxMessage] = useState(SAMPLE_HOSTS.ecommerce.samplePrompt);
  const [sandboxReply, setSandboxReply] = useState<string | null>(null);
  const [sandboxCitations, setSandboxCitations] = useState<Citation[]>([]);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [sandboxLoading, setSandboxLoading] = useState(false);

  useEffect(() => {
    return () => {
      window.BouniCall?.destroy();
    };
  }, []);

  const toggleTool = (tool: string) => {
    setPermittedTools((prev) =>
      prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || creating) return;
    setCreating(true);
    try {
      const { rawKey } = await onCreateEmbedConfig({
        name: name.trim(),
        systemPrompt: systemPrompt.trim(),
        accentColor,
        orbStyle,
        permittedTools,
        knowledgeDocumentIds: selectedDocIds,
        allowedOrigins: allowedOriginInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setNewlyIssuedKey(rawKey);
      setSandboxKey(rawKey);
    } finally {
      setCreating(false);
    }
  };

  const toggleFloatingWidgetPreview = () => {
    if (widgetPreviewActive) {
      window.BouniCall?.destroy();
      setWidgetPreviewActive(false);
      return;
    }
    const keyToUse = sandboxKey.trim();
    if (!keyToUse) return;

    const launch = () => {
      window.BouniCall?.destroy();
      window.BouniCall?.init({
        apiKey: keyToUse,
        apiBaseUrl: originUrl,
        hostContext: SAMPLE_HOSTS[sandboxPreset].context,
        readPageData: true,
      });
      window.BouniCall?.open();
      setWidgetPreviewActive(true);
    };

    if (window.BouniCall?.__initialized) {
      launch();
      return;
    }

    const script = document.createElement('script');
    script.src = `${originUrl}/bouni-embed.js`;
    script.async = true;
    script.onload = launch;
    document.body.appendChild(script);
  };

  const runSandboxTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sandboxKey.trim() || !sandboxMessage.trim()) return;
    setSandboxLoading(true);
    setSandboxError(null);
    setSandboxReply(null);
    setSandboxCitations([]);
    try {
      const res = await fetch('/api/v1/embed/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-bouni-key': sandboxKey.trim(),
        },
        body: JSON.stringify({
          message: sandboxMessage.trim(),
          hostContext: SAMPLE_HOSTS[sandboxPreset].context,
          pageData: {
            pageUrl: window.location.href,
            pageTitle: document.title,
            visibleText: document.body.innerText.slice(0, 6000),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSandboxError(data.error || 'Embed API request failed');
      } else {
        setSandboxReply(data.reply);
        setSandboxCitations(Array.isArray(data.citations) ? data.citations : []);
      }
    } catch (err) {
      setSandboxError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setSandboxLoading(false);
    }
  };

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-bouni-host';
  const snippetKeyPlaceholder = newlyIssuedKey || 'YOUR_BOUNI_EMBED_KEY';

  const embedSnippet = `<!-- Paste before </body> on any website -->
<script
  src="${originUrl}/bouni-embed.js"
  data-bouni-key="${snippetKeyPlaceholder}"
  data-read-page="true">
</script>
<!-- Optional: pass extra app/store JSON state -->
<script>
  window.BouniCall?.setContext({
    page: document.title,
    catalog: []
  });
</script>`;

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-white dark:bg-[#090A0F]">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-6">
          <h1 className="text-2xl font-semibold font-display text-slate-900 dark:text-white">
            Embeddable Bouni AI &amp; Call Agent
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Add the Bouni AI card as a floating chatbot icon on any website or software. Clicking <strong>Call</strong> activates Bouni&apos;s live voice Call Agent with real-time screen sharing so it can see and guide users right inside the software.
          </p>
        </div>

        {/* Inline Live Card Preview (mirrors exact embedded widget layout) */}
        <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D0F16] flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-3 max-w-md">
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-white">
              Embedded Widget Preview
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Every website with your embed snippet gets this compact <strong>Bouni AI</strong> card featuring real-time streaming typing (ChatGPT-style with formatted code blocks), a live voice &amp; screen-vision <strong>Call</strong> agent with instant word-by-word captions, and real-time actions right inside the page (scroll, highlight, fill fields, click safe buttons, run JS sandbox, copy &amp; download files).
            </p>
            <button
              type="button"
              onClick={toggleFloatingWidgetPreview}
              disabled={!sandboxKey.trim() && !widgetPreviewActive}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>
                {widgetPreviewActive
                  ? 'Hide Live Floating Widget'
                  : sandboxKey.trim()
                  ? 'Launch Live Floating Widget'
                  : 'Generate or Paste a Key to Launch Live'}
              </span>
            </button>
          </div>

          <div className="w-[262px] bg-white rounded-[20px] border border-slate-200 shadow-lg p-3.5 flex flex-col gap-2.5 shrink-0">
            <div className="flex items-center justify-between text-slate-400 text-[11px]">
              <span aria-hidden="true">⌜</span>
              <span aria-hidden="true">×</span>
            </div>
            <div className="flex flex-col items-center gap-2.5 py-0.5">
              <div className="text-[15px] font-medium text-slate-900">Bouni AI</div>
              <div className="relative w-28 h-28 flex items-center justify-center">
                <div className="absolute inset-1 rounded-full bg-gradient-to-tr from-rose-200/50 via-violet-200/55 to-sky-200/60 blur-md" />
                <div className="relative w-[86px] h-[86px] rounded-full bg-white shadow-sm flex items-center justify-center p-2">
                  <img
                    src="/assets/aistudio/ChatGPT_Image_Aug_22__2026__10_16_56_AM_66c079ad.png"
                    alt="Bouni AI"
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
              <div className="w-36 h-8 rounded-full border-[1.5px] border-green-600 text-green-700 text-xs font-medium flex items-center justify-center bg-white">
                Call
              </div>
            </div>
            <div className="space-y-1.5">
              {['Sum up this page', 'Give me an example', 'Quiz me on this page'].map((label) => (
                <div
                  key={label}
                  className="w-full py-1 px-2.5 rounded-full border border-slate-300 text-center text-[10.5px] text-slate-600"
                >
                  {label}
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-slate-100 text-[10.5px] text-slate-500">
              <span>Ask Bouni AI</span>
              <span aria-hidden="true" className="text-slate-900">➤</span>
            </div>
          </div>
        </section>

        {/* Newly Issued Key Alert */}
        {newlyIssuedKey && (
          <div className="p-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <span className="inline-flex items-center gap-1.5">
                <KeyRound className="w-4 h-4" />
                <span>API Key Created — Copy now (only its SHA-256 hash is stored)</span>
              </span>
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(newlyIssuedKey)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>Copy Key</span>
              </button>
            </div>
            <code className="block text-xs font-mono break-all text-slate-900 dark:text-white bg-white/70 dark:bg-[#0D0F16] p-2.5 rounded-lg">
              {newlyIssuedKey}
            </code>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Create Embed Config */}
          <form
            onSubmit={handleCreate}
            className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] space-y-4"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Create Embeddable Assistant
            </h2>

            <div className="space-y-1">
              <label className="text-xs text-slate-600 dark:text-slate-400">Assistant Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Configurable AI Instructions
              </label>
              <textarea
                rows={3}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-slate-600 dark:text-slate-400">Accent Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="w-9 h-9 rounded border border-slate-200 dark:border-slate-800 cursor-pointer"
                  />
                  <span className="text-xs font-mono text-slate-600 dark:text-slate-300">
                    {accentColor}
                  </span>
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-600 dark:text-slate-400">Orb Style</label>
                <select
                  value={orbStyle}
                  onChange={(e) => setOrbStyle(e.target.value as 'neural' | 'minimal' | 'waveform')}
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                >
                  <option value="neural">Neural Orb</option>
                  <option value="minimal">Minimal Dot</option>
                  <option value="waveform">Waveform</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-slate-600 dark:text-slate-400">Permitted Tools</label>
              <div className="flex flex-wrap gap-2">
                {['knowledge_base', 'web_search', 'product_finder'].map((tool) => (
                  <button
                    key={tool}
                    type="button"
                    onClick={() => toggleTool(tool)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      permittedTools.includes(tool)
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {tool.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>

            {documents.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs text-slate-600 dark:text-slate-400">
                  Bind Knowledge Base Documents (optional)
                </label>
                <div className="max-h-24 overflow-y-auto space-y-1">
                  {documents.map((d) => (
                    <label key={d.documentId} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={selectedDocIds.includes(d.documentId)}
                        onChange={(e) => {
                          setSelectedDocIds((prev) =>
                            e.target.checked
                              ? [...prev, d.documentId]
                              : prev.filter((id) => id !== d.documentId)
                          );
                        }}
                      />
                      <span className="truncate">{d.fileName}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs text-slate-600 dark:text-slate-400">
                Allowed Origins (comma-separated, or *)
              </label>
              <input
                type="text"
                value={allowedOriginInput}
                onChange={(e) => setAllowedOriginInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{creating ? 'Generating Key...' : 'Generate Embed Key & Config'}</span>
            </button>
          </form>

          {/* SDK Snippet + Live Host Sandbox */}
          <div className="space-y-5">
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Website Embed Code (Floating Chatbot Icon)
                </h2>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(embedSnippet)}
                  className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Snippet</span>
                </button>
              </div>
              <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                {embedSnippet}
              </pre>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Note: For another external domain to reach your deployed Bouni backend without sign-in prompts, publish/share your app and use your deployed Shared App URL as the script host.
              </p>
            </div>

            {/* Live Host Integration Sandbox */}
            <form
              onSubmit={runSandboxTest}
              className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#10131C] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Live Website &amp; Widget Tester
                </h2>
                <div className="inline-flex gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#141722]">
                  {(['ecommerce', 'university'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setSandboxPreset(preset);
                        setSandboxMessage(SAMPLE_HOSTS[preset].samplePrompt);
                      }}
                      className={`px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${
                        sandboxPreset === preset
                          ? 'bg-white dark:bg-[#1E2232] text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {preset === 'ecommerce' ? 'E-Commerce' : 'University'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={sandboxKey}
                  onChange={(e) => setSandboxKey(e.target.value)}
                  placeholder="Paste your generated bc_live_... API key"
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={toggleFloatingWidgetPreview}
                  disabled={!sandboxKey.trim() && !widgetPreviewActive}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141722] hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>{widgetPreviewActive ? 'Hide Chatbot Icon' : 'Preview Chatbot Icon'}</span>
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={sandboxMessage}
                  onChange={(e) => setSandboxMessage(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={sandboxLoading || !sandboxKey.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{sandboxLoading ? 'Testing...' : 'Test API'}</span>
                </button>
              </div>

              {sandboxError && <p className="text-xs text-red-500">{sandboxError}</p>}
              {sandboxReply && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#141722] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 space-y-2">
                  <div className="whitespace-pre-wrap leading-relaxed">{sandboxReply}</div>
                  {sandboxCitations.length > 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <span>Sources:</span>
                      {sandboxCitations.map((c, idx) =>
                        c.uri ? (
                          <a
                            key={`${c.sourceId}_${idx}`}
                            href={c.uri}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            <span>{c.title}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span key={`${c.sourceId}_${idx}`}>{c.title}</span>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </form>
          </div>
        </div>

        {/* Active Embed Keys Table */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Configured Embed Deployments
          </h2>
          {configs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No embed deployments configured yet.
            </p>
          ) : (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
              {configs.map((cfg) => (
                <div
                  key={cfg.configId}
                  className="p-4 bg-white dark:bg-[#10131C] flex items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      {cfg.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono flex flex-wrap items-center gap-2">
                      <span>{cfg.apiKeyPrefix}...</span>
                      <span aria-hidden="true">·</span>
                      <span>{cfg.orbStyle}</span>
                      <span aria-hidden="true">·</span>
                      <span>{cfg.permittedTools.join(', ')}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void onToggleEmbedConfig(cfg)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                        cfg.enabled
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : 'border-slate-300 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      {cfg.enabled ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteEmbedConfig(cfg.configId)}
                      aria-label={`Delete ${cfg.name}`}
                      className="p-2 rounded-lg text-slate-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
