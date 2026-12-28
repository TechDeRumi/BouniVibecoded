import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileSearch,
  FileUp,
  Hand,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Pause,
  PhoneOff,
  Play,
  Send,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  AgentTask,
  ChatMessage,
  Conversation,
  SupportedLanguage,
  ThinkingDepth,
  VoiceOrbState,
} from '../types/bouni';
import { VoiceOrb } from './VoiceOrb';

interface ConversationStageProps {
  messages: ChatMessage[];
  recentConversations: Conversation[];
  isSendingText: boolean;
  isUploadingFile: boolean;
  language: SupportedLanguage;
  thinkingLevel: ThinkingDepth;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  onChangeThinkingLevel: (level: ThinkingDepth) => void;
  onSendMessage: (text: string, screenBase64?: string) => void;
  onUploadFile: (file: File) => void;
  onOpenAnalyzeFiles?: () => void;
  onSelectConversation: (conversationId: string) => void;
  onSpeakMessage: (text: string) => void;
  // Live voice props
  isVoiceConnected: boolean;
  isVoiceConnecting: boolean;
  isMuted: boolean;
  isPaused: boolean;
  isScreenSharing: boolean;
  orbState: VoiceOrbState;
  inputLevel: number;
  outputLevel: number;
  liveUserCaption: string;
  liveAssistantCaption: string;
  onStartVoice: () => void;
  onEndVoice: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onInterruptVoice: () => void;
  onToggleScreenShare: () => void;
  pendingApprovalTasks: AgentTask[];
  onApproveTask: (task: AgentTask) => void;
  onDeclineTask: (task: AgentTask) => void;
}

const SUGGESTED_TASKS = [
  'Research the AI voice agent market in 2026 and draft a concise executive brief',
  'Create a project plan for NexHire with architecture milestones and save it to my workspace',
  'Write and verify a JavaScript compound growth calculator in the sandbox',
  'Search my uploaded documents and summarize the key action items with citations',
];

export const ConversationStage: React.FC<ConversationStageProps> = ({
  messages,
  recentConversations,
  isSendingText,
  isUploadingFile,
  language,
  thinkingLevel,
  onChangeLanguage,
  onChangeThinkingLevel,
  onSendMessage,
  onUploadFile,
  onOpenAnalyzeFiles,
  onSelectConversation,
  onSpeakMessage,
  isVoiceConnected,
  isVoiceConnecting,
  isMuted,
  isPaused,
  isScreenSharing,
  orbState,
  inputLevel,
  outputLevel,
  liveUserCaption,
  liveAssistantCaption,
  onStartVoice,
  onEndVoice,
  onToggleMute,
  onTogglePause,
  onInterruptVoice,
  onToggleScreenShare,
  pendingApprovalTasks,
  onApproveTask,
  onDeclineTask,
}) => {
  const [draft, setDraft] = useState('');
  const [attachedScreenSnapshot, setAttachedScreenSnapshot] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, liveUserCaption, liveAssistantCaption, isSendingText]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || isSendingText) return;
    onSendMessage(draft.trim(), attachedScreenSnapshot || undefined);
    setDraft('');
    setAttachedScreenSnapshot(null);
  };

  const captureOneScreenContext = async () => {
    if (isVoiceConnected) {
      onToggleScreenShare();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      const canvas = document.createElement('canvas');
      const maxW = 1024;
      const scale = Math.min(1, maxW / (video.videoWidth || maxW));
      canvas.width = Math.round((video.videoWidth || 1024) * scale);
      canvas.height = Math.round((video.videoHeight || 576) * scale);
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
      const base64 = dataUrl.split(',')[1];
      stream.getTracks().forEach((t) => t.stop());
      if (base64) setAttachedScreenSnapshot(base64);
    } catch {
      // User cancelled screen capture
    }
  };

  const isEmptyHome = messages.length === 0 && !isVoiceConnected && !isVoiceConnecting;

  const orbStatusLabel = isPaused
    ? 'Paused'
    : orbState === 'speaking'
    ? 'Bouni is speaking'
    : orbState === 'thinking'
    ? 'Bouni is thinking'
    : orbState === 'listening'
    ? isMuted
      ? 'Microphone muted'
      : 'Listening live'
    : orbState === 'interrupted'
    ? 'Interrupted — listening'
    : 'Ready';

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-white dark:bg-[#090A0F]">
      {/* Active Live Voice Header Bar */}
      {(isVoiceConnected || isVoiceConnecting) && (
        <div className="border-b border-slate-200 dark:border-slate-800/80 bg-slate-50/90 dark:bg-[#0E1118]/90 px-4 sm:px-6 py-3">
          <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <VoiceOrb
                state={isVoiceConnecting ? 'thinking' : orbState}
                inputLevel={inputLevel}
                outputLevel={outputLevel}
                size="sm"
                onClick={orbState === 'speaking' ? onInterruptVoice : onToggleMute}
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <span>{isVoiceConnecting ? 'Connecting live voice...' : orbStatusLabel}</span>
                </div>
                {(liveUserCaption || liveAssistantCaption) && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 truncate max-w-md mt-0.5">
                    {liveAssistantCaption || liveUserCaption}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {orbState === 'speaking' && (
                <button
                  type="button"
                  onClick={onInterruptVoice}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-600 dark:text-amber-300 hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Hand className="w-3.5 h-3.5" />
                  <span>Interrupt</span>
                </button>
              )}
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`p-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                  isMuted
                    ? 'border-red-500/40 bg-red-500/10 text-red-500'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onTogglePause}
                aria-label={isPaused ? 'Resume voice' : 'Pause voice'}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onToggleScreenShare}
                aria-label={isScreenSharing ? 'Stop screen share' : 'Share screen context'}
                className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                  isScreenSharing
                    ? 'border-blue-500 bg-blue-500/15 text-blue-500'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                {isScreenSharing ? (
                  <MonitorOff className="w-4 h-4" />
                ) : (
                  <Monitor className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={onEndVoice}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>End Call</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Stage */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        {isEmptyHome ? (
          <div className="max-w-2xl mx-auto min-h-full flex flex-col items-center justify-center text-center py-6 space-y-8">
            <div className="space-y-5 flex flex-col items-center">
              <div className="flex items-center justify-center gap-5">
                <img
                  src="/assets/aistudio/ChatGPT_Image_Aug_22__2026__10_16_56_AM_66c079ad.png"
                  alt="Bouni"
                  referrerPolicy="no-referrer"
                  className="h-24 w-auto object-contain rounded-2xl bg-white p-1.5 border border-slate-200/80"
                />
                <VoiceOrb
                  state="idle"
                  onClick={onStartVoice}
                  ariaLabel="Start live voice conversation with Bouni"
                />
              </div>
              <h1 className="text-2xl sm:text-3xl font-semibold font-display text-slate-900 dark:text-white tracking-tight text-balance max-w-lg">
                Hello! I&apos;m Bouni. What would you like to work on today?
              </h1>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onStartVoice}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                  <span>Start Voice Conversation</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploadingFile}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12151E] hover:bg-slate-50 dark:hover:bg-[#181C28] text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileUp className="w-4 h-4" />
                  <span>{isUploadingFile ? 'Indexing file...' : 'Upload Files'}</span>
                </button>
                {onOpenAnalyzeFiles && (
                  <button
                    type="button"
                    onClick={onOpenAnalyzeFiles}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12151E] hover:bg-slate-50 dark:hover:bg-[#181C28] text-slate-700 dark:text-slate-200 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileSearch className="w-4 h-4" />
                    <span>Analyze Docs &amp; Files</span>
                  </button>
                )}
              </div>
            </div>

            {/* Suggested Tasks */}
            <div className="w-full space-y-2.5 text-left">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Suggested tasks
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {SUGGESTED_TASKS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => onSendMessage(prompt)}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#10131C] hover:border-blue-500/60 hover:bg-slate-50/70 text-left text-xs leading-relaxed text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            {/* Recent Conversations */}
            {recentConversations.length > 0 && (
              <div className="w-full space-y-2 text-left">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Recent conversations
                </p>
                <div className="divide-y divide-slate-200 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800/80 rounded-xl bg-white dark:bg-[#10131C]">
                  {recentConversations.slice(0, 3).map((c) => (
                    <button
                      key={c.conversationId}
                      type="button"
                      onClick={() => onSelectConversation(c.conversationId)}
                      className="w-full px-4 py-2.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                        {c.title}
                      </span>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {c.activeMode || 'voice'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-5">
            {messages.map((m) => {
              const isUser = m.role === 'user';
              return (
                <div
                  key={m.messageId}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-2 mb-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {isUser ? 'You' : m.agentName || 'Bouni'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {m.messageType === 'voice_transcript' ? 'Voice' : 'Text'}
                    </span>
                  </div>

                  <div
                    className={`rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap max-w-[92%] ${
                      isUser
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-50 dark:bg-[#131620] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800/80'
                    }`}
                  >
                    {m.content}
                  </div>

                  {!isUser && (
                    <div className="mt-1.5 space-y-1.5 max-w-[92%]">
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <button
                          type="button"
                          onClick={() => onSpeakMessage(m.content)}
                          className="inline-flex items-center gap-1 hover:text-blue-500 transition-colors cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Listen</span>
                        </button>
                        {m.artifacts && m.artifacts.length > 0 && (
                          <span>
                            {m.artifacts.length} deliverable{m.artifacts.length > 1 ? 's' : ''} saved
                          </span>
                        )}
                      </div>

                      {m.citations && m.citations.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-medium text-slate-600 dark:text-slate-300">
                            Sources:
                          </span>
                          {m.citations.map((cit, idx) => (
                            <React.Fragment key={`${cit.sourceId}_${idx}`}>
                              {idx > 0 && <span aria-hidden="true">·</span>}
                              {cit.uri ? (
                                <a
                                  href={cit.uri}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-blue-600 dark:text-blue-400 hover:underline truncate max-w-[260px]"
                                >
                                  {cit.title || cit.uri}
                                </a>
                              ) : (
                                <span className="text-slate-600 dark:text-slate-300 truncate max-w-[260px]">
                                  {cit.title}
                                </span>
                              )}
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Pending Sensitive Action Approvals */}
            {pendingApprovalTasks.map((task) => (
              <div
                key={task.taskId}
                className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-amber-700 dark:text-amber-300 font-medium">
                  <span>Approval Required · {task.assignedAgent}</span>
                  <span>{task.actionType || 'sensitive_action'}</span>
                </div>
                <p className="text-sm text-slate-900 dark:text-slate-100">
                  {task.taskDescription}
                </p>
                {task.result && (
                  <pre className="text-xs font-mono p-3 rounded-lg bg-white/80 dark:bg-[#0D0F16] border border-slate-200 dark:border-slate-800 overflow-x-auto text-slate-700 dark:text-slate-300">
                    {task.result}
                  </pre>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onApproveTask(task)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Approve & Execute</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeclineTask(task)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Decline</span>
                  </button>
                </div>
              </div>
            ))}

            {isSendingText && (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-2">
                Bouni is reasoning and coordinating agents...
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>
        )}
      </div>

      {/* Unified Multimodal Composer */}
      <div className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B0D14] px-4 sm:px-6 py-3">
        <div className="max-w-3xl mx-auto space-y-2.5">
          {attachedScreenSnapshot && (
            <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-blue-600/10 border border-blue-500/30 text-xs text-blue-600 dark:text-blue-400">
              <span>Screen context snapshot attached to next message</span>
              <button
                type="button"
                onClick={() => setAttachedScreenSnapshot(null)}
                className="underline cursor-pointer"
              >
                Remove
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.xlsx,.pptx,.txt,.md,.csv,.json,.ts,.tsx,.js,.py"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadFile(file);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploadingFile}
              title="Upload document to Knowledge Base"
              className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={captureOneScreenContext}
              title="Attach screen context"
              className={`p-2.5 rounded-lg border transition-colors shrink-0 cursor-pointer ${
                attachedScreenSnapshot || isScreenSharing
                  ? 'border-blue-500 bg-blue-500/10 text-blue-500'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Monitor className="w-4 h-4" />
            </button>

            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                isVoiceConnected
                  ? 'Type extra context or links during your voice call...'
                  : 'Ask Bouni to research, write code, analyze data, or organize a plan...'
              }
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-[#131620] border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />

            <button
              type="button"
              onClick={isVoiceConnected ? onEndVoice : onStartVoice}
              disabled={isVoiceConnecting}
              title={isVoiceConnected ? 'End voice call' : 'Start live voice call'}
              className={`p-2.5 rounded-lg border transition-colors shrink-0 cursor-pointer ${
                isVoiceConnected
                  ? 'border-red-500/50 bg-red-500/15 text-red-500'
                  : 'border-blue-600/40 bg-blue-600/10 text-blue-600 dark:text-blue-400 hover:bg-blue-600/20'
              }`}
            >
              <Mic className="w-4 h-4" />
            </button>

            <button
              type="submit"
              disabled={!draft.trim() || isSendingText}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>

          {/* Compact Language & Reasoning Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5">
                <span>Language</span>
                <select
                  value={language}
                  onChange={(e) => onChangeLanguage(e.target.value as SupportedLanguage)}
                  className="bg-transparent border border-slate-200 dark:border-slate-800 rounded px-2 py-0.5 text-slate-700 dark:text-slate-200 focus:outline-none"
                >
                  <option value="en" className="dark:bg-[#11131A]">English</option>
                  <option value="ur" className="dark:bg-[#11131A]">Urdu</option>
                  <option value="ps" className="dark:bg-[#11131A]">Pashto</option>
                  <option value="hno" className="dark:bg-[#11131A]">Hindko</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5">
                <span>Reasoning</span>
                <select
                  value={thinkingLevel}
                  onChange={(e) => onChangeThinkingLevel(e.target.value as ThinkingDepth)}
                  className="bg-transparent border border-slate-200 dark:border-slate-800 rounded px-2 py-0.5 text-slate-700 dark:text-slate-200 focus:outline-none"
                >
                  <option value="LOW" className="dark:bg-[#11131A]">Fast</option>
                  <option value="MEDIUM" className="dark:bg-[#11131A]">Balanced</option>
                  <option value="HIGH" className="dark:bg-[#11131A]">Deep</option>
                </select>
              </label>
            </div>

            <span>
              {isVoiceConnected
                ? 'Live duplex voice active — speak naturally or interrupt anytime'
                : 'Voice + Multi-Agent Workspace'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
