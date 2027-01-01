import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileUp,
  Hand,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Pause,
  PhoneOff,
  Play,
  Search,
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
import { BouniWordmark } from './BouniWordmark';
import { PWAInstallButton } from './PWAInstallButton';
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

const LANGUAGE_OPTIONS: Array<{ code: SupportedLanguage; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'ur', label: 'اردو' },
  { code: 'ps', label: 'پښتو' },
  { code: 'hno', label: 'ہندکو' },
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
  const searchInputRef = useRef<HTMLInputElement | null>(null);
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

  const hiddenFileInput = (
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
  );

  if (isEmptyHome) {
    return (
      <div className="flex-1 flex flex-col min-w-0 h-full bg-white dark:bg-[#202124]">
        {hiddenFileInput}

        <div className="flex-1 flex flex-col items-center justify-center px-5 pb-16 sm:pb-24">
          <div className="w-full max-w-[584px] flex flex-col items-center">
            <div className="mb-7">
              <BouniWordmark />
            </div>

            <form onSubmit={handleSubmit} className="w-full">
              <div className="flex items-center gap-2 h-[48px] px-4 rounded-full bg-white dark:bg-[#303134] border border-[#dfe1e5] dark:border-[#5f6368] hover:shadow-[0_1px_6px_rgba(32,33,36,0.22)] focus-within:shadow-[0_1px_6px_rgba(32,33,36,0.24)] focus-within:border-transparent dark:hover:bg-[#303134] dark:focus-within:border-transparent transition-shadow duration-150">
                <Search className="w-[18px] h-[18px] text-[#9aa0a6] shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Ask Bouni anything, speak, or paste a task..."
                  aria-label="Ask Bouni"
                  className="flex-1 min-w-0 bg-transparent text-[15px] text-[#202124] dark:text-[#e8eaed] placeholder:text-[#70757a] dark:placeholder:text-[#9aa0a6] focus:outline-none"
                />
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploadingFile}
                    title={isUploadingFile ? 'Indexing file...' : 'Upload file to Knowledge Base'}
                    aria-label="Upload file to Knowledge Base"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-[#5f6368] dark:text-[#bdc1c6] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <FileUp className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={captureOneScreenContext}
                    title="Share screen context"
                    aria-label="Share screen context"
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      attachedScreenSnapshot
                        ? 'text-[#1a73e8] dark:text-[#8ab4f8] bg-[#e8f0fe] dark:bg-[#1a73e8]/20'
                        : 'text-[#5f6368] dark:text-[#bdc1c6] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043]'
                    }`}
                  >
                    <Monitor className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={onStartVoice}
                    disabled={isVoiceConnecting}
                    title="Talk to Bouni live"
                    aria-label="Start live voice conversation"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-[#4285f4] dark:text-[#8ab4f8] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043] transition-colors cursor-pointer"
                  >
                    <Mic className="w-[19px] h-[19px]" />
                  </button>
                </div>
              </div>

              {attachedScreenSnapshot && (
                <div className="mt-2.5 flex items-center justify-center gap-2 text-xs text-[#1a73e8] dark:text-[#8ab4f8]">
                  <span>Screen snapshot attached</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setAttachedScreenSnapshot(null)}
                    className="hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              )}

              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="submit"
                  onClick={(e) => {
                    if (!draft.trim()) {
                      e.preventDefault();
                      searchInputRef.current?.focus();
                    }
                  }}
                  disabled={isSendingText}
                  className="h-[36px] px-4 rounded-[4px] bg-[#f8f9fa] dark:bg-[#303134] border border-[#f8f9fa] dark:border-[#303134] hover:border-[#dadce0] dark:hover:border-[#5f6368] hover:shadow-[0_1px_1px_rgba(0,0,0,0.08)] text-[14px] text-[#3c4043] dark:text-[#e8eaed] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isSendingText ? 'Thinking...' : 'Ask Bouni'}
                </button>
                <button
                  type="button"
                  onClick={onStartVoice}
                  disabled={isVoiceConnecting}
                  className="h-[36px] px-4 rounded-[4px] bg-[#f8f9fa] dark:bg-[#303134] border border-[#f8f9fa] dark:border-[#303134] hover:border-[#dadce0] dark:hover:border-[#5f6368] hover:shadow-[0_1px_1px_rgba(0,0,0,0.08)] text-[14px] text-[#3c4043] dark:text-[#e8eaed] transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isVoiceConnecting ? 'Connecting...' : 'Start Voice Call'}
                </button>
              </div>
            </form>

            {/* Google-style offered languages strip */}
            <div className="mt-7 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[13px] text-[#4d5156] dark:text-[#bdc1c6]">
              <span>Bouni offered in:</span>
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => onChangeLanguage(opt.code)}
                  className={`cursor-pointer hover:underline ${
                    language === opt.code
                      ? 'text-[#1a0dab] dark:text-[#8ab4f8] font-medium'
                      : 'text-[#1a0dab] dark:text-[#8ab4f8]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Quiet Google-style footer */}
        <footer className="bg-[#f2f2f2] dark:bg-[#171717] text-[13px] text-[#70757a] dark:text-[#9aa0a6] shrink-0">
          <div className="px-6 py-2.5 border-b border-[#dadce0] dark:border-[#3c4043] flex flex-wrap items-center justify-between gap-3">
            <span>
              {recentConversations.length > 0 ? 'Continue:' : 'Bouni Call'}
            </span>
            {recentConversations.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
                {recentConversations.slice(0, 3).map((c) => (
                  <button
                    key={c.conversationId}
                    type="button"
                    onClick={() => onSelectConversation(c.conversationId)}
                    className="hover:underline text-[#4d5156] dark:text-[#bdc1c6] truncate max-w-[200px] cursor-pointer"
                  >
                    {c.title}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="px-6 py-3 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
              {onOpenAnalyzeFiles && (
                <button
                  type="button"
                  onClick={onOpenAnalyzeFiles}
                  className="hover:underline cursor-pointer whitespace-nowrap"
                >
                  Analyze Files
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingFile}
                className="hover:underline cursor-pointer whitespace-nowrap"
              >
                {isUploadingFile ? 'Indexing file...' : 'Upload Docs'}
              </button>
              <button
                type="button"
                onClick={onStartVoice}
                className="hover:underline cursor-pointer whitespace-nowrap"
              >
                Live Voice
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <label className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span>Reasoning</span>
                <select
                  value={thinkingLevel}
                  onChange={(e) => onChangeThinkingLevel(e.target.value as ThinkingDepth)}
                  className="bg-transparent text-[#4d5156] dark:text-[#bdc1c6] focus:outline-none cursor-pointer"
                >
                  <option value="LOW" className="dark:bg-[#202124]">Fast</option>
                  <option value="MEDIUM" className="dark:bg-[#202124]">Balanced</option>
                  <option value="HIGH" className="dark:bg-[#202124]">Deep</option>
                </select>
              </label>
              <PWAInstallButton variant="link" />
            </div>
          </div>
        </footer>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-white dark:bg-[#202124]">
      {hiddenFileInput}
      {/* Active Live Voice Header Bar */}
      {(isVoiceConnected || isVoiceConnecting) && (
        <div className="border-b border-[#dadce0] dark:border-[#3c4043] bg-[#f8f9fa] dark:bg-[#28292c] px-4 sm:px-6 py-3">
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
                <div className="text-sm font-semibold text-[#202124] dark:text-[#e8eaed] flex items-center gap-2">
                  <span>{isVoiceConnecting ? 'Connecting live voice...' : orbStatusLabel}</span>
                </div>
                {(liveUserCaption || liveAssistantCaption) && (
                  <p className="text-xs text-[#5f6368] dark:text-[#bdc1c6] truncate max-w-md mt-0.5">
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[#fef7e0] text-[#b06000] dark:bg-[#fbbc04]/20 dark:text-[#fdd663] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Hand className="w-3.5 h-3.5" />
                  <span>Interrupt</span>
                </button>
              )}
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`p-2 rounded-full border text-xs transition-colors cursor-pointer ${
                  isMuted
                    ? 'border-[#ea4335]/40 bg-[#fce8e6] text-[#c5221f] dark:bg-[#ea4335]/20 dark:text-[#f28b82]'
                    : 'border-[#dadce0] dark:border-[#5f6368] text-[#3c4043] dark:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043]'
                }`}
              >
                {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onTogglePause}
                aria-label={isPaused ? 'Resume voice' : 'Pause voice'}
                className="p-2 rounded-full border border-[#dadce0] dark:border-[#5f6368] text-[#3c4043] dark:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043] transition-colors cursor-pointer"
              >
                {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onToggleScreenShare}
                aria-label={isScreenSharing ? 'Stop screen share' : 'Share screen context'}
                className={`p-2 rounded-full border transition-colors cursor-pointer ${
                  isScreenSharing
                    ? 'border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8] dark:bg-[#1a73e8]/20 dark:text-[#8ab4f8]'
                    : 'border-[#dadce0] dark:border-[#5f6368] text-[#3c4043] dark:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043]'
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
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#d93025] hover:bg-[#c5221f] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>End Call</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Conversation Stream */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-3xl mx-auto space-y-5">
          {messages.map((m) => {
            const isUser = m.role === 'user';
            return (
              <div
                key={m.messageId}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-2 mb-1 text-[11px] text-[#70757a] dark:text-[#9aa0a6]">
                  <span className="font-medium text-[#3c4043] dark:text-[#bdc1c6]">
                    {isUser ? 'You' : m.agentName || 'Bouni'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {m.messageType === 'voice_transcript' ? 'Voice' : 'Text'}
                  </span>
                </div>

                <div
                  className={`rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap max-w-[92%] ${
                    isUser
                      ? 'bg-[#1a73e8] text-white'
                      : 'bg-[#f8f9fa] dark:bg-[#303134] text-[#202124] dark:text-[#e8eaed] border border-[#e8eaed] dark:border-[#3c4043]'
                  }`}
                >
                  {m.content}
                </div>

                {!isUser && (
                  <div className="mt-1.5 space-y-1.5 max-w-[92%]">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#70757a] dark:text-[#9aa0a6]">
                      <button
                        type="button"
                        onClick={() => onSpeakMessage(m.content)}
                        className="inline-flex items-center gap-1 hover:text-[#1a73e8] dark:hover:text-[#8ab4f8] transition-colors cursor-pointer"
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
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#70757a] dark:text-[#9aa0a6]">
                        <span className="font-medium text-[#3c4043] dark:text-[#bdc1c6]">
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
                                className="text-[#1a0dab] dark:text-[#8ab4f8] hover:underline truncate max-w-[260px]"
                              >
                                {cit.title || cit.uri}
                              </a>
                            ) : (
                              <span className="text-[#3c4043] dark:text-[#bdc1c6] truncate max-w-[260px]">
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
              className="rounded-2xl border border-[#fdd663] bg-[#fef7e0] dark:bg-[#fbbc04]/10 dark:border-[#fbbc04]/40 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-[#b06000] dark:text-[#fdd663] font-medium">
                <span>Approval Required · {task.assignedAgent}</span>
                <span>{task.actionType || 'sensitive_action'}</span>
              </div>
              <p className="text-sm text-[#202124] dark:text-[#e8eaed]">
                {task.taskDescription}
              </p>
              {task.result && (
                <pre className="text-xs font-mono p-3 rounded-lg bg-white dark:bg-[#202124] border border-[#dadce0] dark:border-[#3c4043] overflow-x-auto text-[#3c4043] dark:text-[#bdc1c6]">
                  {task.result}
                </pre>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onApproveTask(task)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#1a73e8] hover:bg-[#1765cc] text-white text-xs font-medium transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve &amp; Execute</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeclineTask(task)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border border-[#dadce0] dark:border-[#5f6368] text-[#3c4043] dark:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043] text-xs font-medium transition-colors cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Decline</span>
                </button>
              </div>
            </div>
          ))}

          {isSendingText && (
            <div className="text-xs text-[#70757a] dark:text-[#9aa0a6] py-2">
              Bouni is reasoning and coordinating agents...
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* Unified Google-Style Rounded Composer */}
      <div className="border-t border-[#dadce0] dark:border-[#3c4043] bg-white dark:bg-[#202124] px-4 sm:px-6 py-3">
        <div className="max-w-3xl mx-auto space-y-2">
          {attachedScreenSnapshot && (
            <div className="flex items-center justify-between px-3.5 py-1.5 rounded-full bg-[#e8f0fe] dark:bg-[#1a73e8]/20 text-xs text-[#1967d2] dark:text-[#8ab4f8]">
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

          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-1.5 min-h-[48px] px-3 py-1 rounded-full bg-white dark:bg-[#303134] border border-[#dfe1e5] dark:border-[#5f6368] focus-within:shadow-[0_1px_6px_rgba(32,33,36,0.2)] transition-shadow"
          >
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploadingFile}
              title="Upload document to Knowledge Base"
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#5f6368] dark:text-[#bdc1c6] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043] transition-colors shrink-0 cursor-pointer"
            >
              <FileUp className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={captureOneScreenContext}
              title="Attach screen context"
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                attachedScreenSnapshot || isScreenSharing
                  ? 'bg-[#e8f0fe] text-[#1a73e8] dark:bg-[#1a73e8]/20 dark:text-[#8ab4f8]'
                  : 'text-[#5f6368] dark:text-[#bdc1c6] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043]'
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
                  : 'Ask Bouni anything...'
              }
              className="flex-1 min-w-0 px-2 py-2 bg-transparent text-sm text-[#202124] dark:text-[#e8eaed] placeholder:text-[#70757a] dark:placeholder:text-[#9aa0a6] focus:outline-none"
            />

            <button
              type="button"
              onClick={isVoiceConnected ? onEndVoice : onStartVoice}
              disabled={isVoiceConnecting}
              title={isVoiceConnected ? 'End voice call' : 'Start live voice call'}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                isVoiceConnected
                  ? 'bg-[#fce8e6] text-[#d93025] dark:bg-[#ea4335]/20 dark:text-[#f28b82]'
                  : 'text-[#4285f4] dark:text-[#8ab4f8] hover:bg-[#f1f3f4] dark:hover:bg-[#3c4043]'
              }`}
            >
              <Mic className="w-4 h-4" />
            </button>

            <button
              type="submit"
              disabled={!draft.trim() || isSendingText}
              aria-label="Send message"
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#1a73e8] hover:bg-[#1765cc] disabled:opacity-40 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>

          {/* Compact Language & Reasoning Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-2 text-xs text-[#70757a] dark:text-[#9aa0a6]">
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5">
                <span>Language</span>
                <select
                  value={language}
                  onChange={(e) => onChangeLanguage(e.target.value as SupportedLanguage)}
                  className="bg-transparent border border-[#dadce0] dark:border-[#5f6368] rounded px-2 py-0.5 text-[#3c4043] dark:text-[#e8eaed] focus:outline-none cursor-pointer"
                >
                  <option value="en" className="dark:bg-[#202124]">English</option>
                  <option value="ur" className="dark:bg-[#202124]">Urdu</option>
                  <option value="ps" className="dark:bg-[#202124]">Pashto</option>
                  <option value="hno" className="dark:bg-[#202124]">Hindko</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5">
                <span>Reasoning</span>
                <select
                  value={thinkingLevel}
                  onChange={(e) => onChangeThinkingLevel(e.target.value as ThinkingDepth)}
                  className="bg-transparent border border-[#dadce0] dark:border-[#5f6368] rounded px-2 py-0.5 text-[#3c4043] dark:text-[#e8eaed] focus:outline-none cursor-pointer"
                >
                  <option value="LOW" className="dark:bg-[#202124]">Fast</option>
                  <option value="MEDIUM" className="dark:bg-[#202124]">Balanced</option>
                  <option value="HIGH" className="dark:bg-[#202124]">Deep</option>
                </select>
              </label>
            </div>

            <span>
              {isVoiceConnected
                ? 'Live duplex voice active — speak naturally or interrupt anytime'
                : 'Bouni Voice & Multi-Agent Workspace'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
