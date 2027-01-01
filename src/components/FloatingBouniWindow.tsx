import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Maximize2,
  Mic,
  Minimize2,
  Send,
  X,
} from 'lucide-react';
import type { ChatMessage, VoiceOrbState } from '../types/bouni';

interface DocumentPiPAPI {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
  window?: Window | null;
}

interface FloatingBouniWindowProps {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  isSendingText: boolean;
  isVoiceConnected: boolean;
  isVoiceConnecting: boolean;
  isMuted: boolean;
  isScreenSharing: boolean;
  orbState: VoiceOrbState;
  inputLevel: number;
  outputLevel: number;
  liveUserCaption: string;
  liveAssistantCaption: string;
  theme: 'dark' | 'light';
  onSendMessage: (text: string) => void;
  onStartVoice: () => void;
  onEndVoice: () => void;
  onToggleMute: () => void;
  onToggleScreenShare: () => void;
  onOpenFullChat: () => void;
}

const WIN_W = 316;
const WIN_H = 536;

const QUICK_PROMPTS = [
  'Sum up our conversation',
  'Give me a quick example',
  'Help me plan my next step',
];

function getDocumentPiP(): DocumentPiPAPI | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { documentPictureInPicture?: DocumentPiPAPI })
    .documentPictureInPicture;
  return candidate && typeof candidate.requestWindow === 'function' ? candidate : null;
}

function isInIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function copyStylesIntoWindow(targetDoc: Document, isDark: boolean) {
  targetDoc.documentElement.classList.toggle('dark', isDark);
  targetDoc.title = 'Bouni';

  const baseStyle = targetDoc.createElement('style');
  baseStyle.textContent = `
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
      background: ${isDark ? '#202124' : '#ffffff'};
      color: ${isDark ? '#e8eaed' : '#111827'};
    }
    *, *::before, *::after { box-sizing: border-box; }
  `;
  targetDoc.head.appendChild(baseStyle);

  Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).forEach((node) => {
    try {
      const clone = node.cloneNode(true) as HTMLElement;
      targetDoc.head.appendChild(clone);
    } catch {
      // Skip restricted style node
    }
  });

  Array.from(document.styleSheets).forEach((sheet) => {
    if (sheet.ownerNode && (sheet.ownerNode as HTMLElement).tagName === 'LINK') return;
    try {
      const rules = Array.from(sheet.cssRules)
        .map((r) => r.cssText)
        .join('\n');
      if (rules) {
        const s = targetDoc.createElement('style');
        s.textContent = rules;
        targetDoc.head.appendChild(s);
      }
    } catch {
      // Cross-origin stylesheet already cloned via <link>
    }
  });

  targetDoc.body.className = isDark
    ? 'dark bg-[#202124] text-[#e8eaed] antialiased'
    : 'bg-white text-[#111827] antialiased';
}

export const FloatingBouniWindow: React.FC<FloatingBouniWindowProps> = ({
  open,
  onClose,
  messages,
  isSendingText,
  isVoiceConnected,
  isVoiceConnecting,
  isMuted,
  isScreenSharing,
  orbState,
  inputLevel,
  outputLevel,
  liveUserCaption,
  liveAssistantCaption,
  theme,
  onSendMessage,
  onStartVoice,
  onEndVoice,
  onToggleMute,
  onToggleScreenShare,
  onOpenFullChat,
}) => {
  const [view, setView] = useState<'home' | 'chat'>('home');
  const [dockedSide, setDockedSide] = useState<'left' | 'right' | null>(null);
  const [dockY, setDockY] = useState<number>(() => {
    if (typeof window === 'undefined') return 180;
    return Math.round(window.innerHeight * 0.42);
  });
  const [draft, setDraft] = useState('');
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [pipNotice, setPipNotice] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 24, y: 72 };
    return {
      x: Math.max(12, window.innerWidth - WIN_W - 20),
      y: Math.max(68, window.innerHeight - WIN_H - 20),
    };
  });

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
    mode: 'window' | 'dock';
  } | null>(null);
  const suppressClickRef = useRef(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const pipSupported = Boolean(getDocumentPiP());

  const clampWindowPos = useCallback((x: number, y: number) => {
    const w = Math.min(WIN_W, window.innerWidth - 16);
    const h = Math.min(WIN_H, window.innerHeight - 16);
    return {
      x: Math.min(Math.max(8, x), Math.max(8, window.innerWidth - w - 8)),
      y: Math.min(Math.max(8, y), Math.max(8, window.innerHeight - h - 8)),
    };
  }, []);

  const clampDockY = useCallback((y: number) => {
    return Math.min(Math.max(64, y), Math.max(64, window.innerHeight - 120));
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const state = dragRef.current;
      if (!state || e.pointerId !== state.pointerId) return;
      const dx = e.clientX - state.startX;
      const dy = e.clientY - state.startY;
      if (Math.hypot(dx, dy) > 5) {
        state.moved = true;
      }
      if (state.mode === 'window') {
        setPos(clampWindowPos(state.origX + dx, state.origY + dy));
      } else {
        setDockY(clampDockY(state.origY + dy));
        const midX = window.innerWidth / 2;
        setDockedSide(e.clientX < midX ? 'left' : 'right');
      }
    };

    const onEnd = (e: PointerEvent) => {
      const state = dragRef.current;
      if (!state || e.pointerId !== state.pointerId) return;
      if (state.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 140);
      }
      dragRef.current = null;
      setIsDragging(false);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, [clampDockY, clampWindowPos]);

  useEffect(() => {
    const onResize = () => {
      setPos((prev) => clampWindowPos(prev.x, prev.y));
      setDockY((prev) => clampDockY(prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampDockY, clampWindowPos]);

  // Keep PiP window theme synced
  useEffect(() => {
    if (!pipWindow || pipWindow.closed) return;
    const isDark = theme === 'dark';
    pipWindow.document.documentElement.classList.toggle('dark', isDark);
    pipWindow.document.body.style.background = isDark ? '#202124' : '#ffffff';
    pipWindow.document.body.style.color = isDark ? '#e8eaed' : '#111827';
    pipWindow.document.body.className = isDark
      ? 'dark bg-[#202124] text-[#e8eaed] antialiased'
      : 'bg-white text-[#111827] antialiased';
  }, [pipWindow, theme]);

  useEffect(() => {
    if (!open && pipWindow && !pipWindow.closed) {
      pipWindow.close();
      setPipWindow(null);
    }
  }, [open, pipWindow]);

  useEffect(() => {
    if (view === 'chat') {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, liveUserCaption, liveAssistantCaption, view, open, pipWindow]);

  const startHeaderDrag = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
      mode: 'window',
    };
    setIsDragging(true);
  };

  const startDockDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: 0,
      origY: dockY,
      moved: false,
      mode: 'dock',
    };
    setIsDragging(true);
  };

  const handleDockToSide = () => {
    const center = pos.x + WIN_W / 2;
    const nearestSide: 'left' | 'right' = center < window.innerWidth / 2 ? 'left' : 'right';
    setDockY(clampDockY(pos.y + 40));
    setDockedSide(nearestSide);
  };

  const handleRestoreFromDock = () => {
    if (suppressClickRef.current) return;
    const side = dockedSide || 'right';
    const nextX = side === 'left' ? 16 : Math.max(12, window.innerWidth - WIN_W - 16);
    setPos(clampWindowPos(nextX, Math.max(64, Math.min(dockY - 80, window.innerHeight - WIN_H - 16))));
    setDockedSide(null);
  };

  const handleTogglePopOut = async () => {
    setPipNotice(null);
    if (pipWindow && !pipWindow.closed) {
      pipWindow.close();
      setPipWindow(null);
      return;
    }

    const pip = getDocumentPiP();
    if (!pip) {
      setPipNotice(
        isInIframe()
          ? 'Open Bouni in its own Chrome / Edge tab (or installed desktop app) to pop out over other apps.'
          : 'Always-on-top pop-out works in desktop Chrome or Edge. Use the side-dock arrow to tuck Bouni to the edge anytime.'
      );
      return;
    }

    try {
      const win = await pip.requestWindow({ width: 326, height: 552 });
      copyStylesIntoWindow(win.document, theme === 'dark');
      win.addEventListener('pagehide', () => {
        setPipWindow(null);
      });
      win.focus();
      setDockedSide(null);
      setPipWindow(win);
    } catch {
      setPipNotice(
        isInIframe()
          ? 'Preview iframe blocks pop-out windows. Open Bouni directly in Chrome / Edge (or installed desktop app) and click Pop out.'
          : 'Pop-out was blocked by the browser. Allow pop-outs for this site or dock Bouni to the side.'
      );
    }
  };

  const sendPrompt = (text: string) => {
    const clean = text.trim();
    if (!clean || isSendingText) return;
    setView('chat');
    onSendMessage(clean);
    setDraft('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendPrompt(draft);
  };

  if (!open) return null;

  const isPoppedOut = Boolean(pipWindow && !pipWindow.closed);
  const callActive = isVoiceConnected || isVoiceConnecting;
  const activeLevel =
    orbState === 'speaking' ? outputLevel : orbState === 'listening' ? inputLevel : 0;
  const haloScale = callActive ? 1 + Math.min(0.24, activeLevel * 0.65) : 1;

  const callStatusText = isVoiceConnecting
    ? 'Connecting...'
    : isVoiceConnected
    ? orbState === 'speaking'
      ? 'Bouni is speaking...'
      : orbState === 'thinking'
      ? 'Thinking...'
      : isMuted
      ? 'Microphone muted'
      : 'Listening...'
    : '';

  const liveCaptionText = liveAssistantCaption
    ? `Bouni: ${liveAssistantCaption}`
    : liveUserCaption
    ? `You: ${liveUserCaption}`
    : '';

  const recentMessages = messages.slice(-20);

  // Exact Bouni AI Embed Widget Card Design
  const widgetCard = (
    <div
      className={`flex flex-col bg-white dark:bg-[#202124] text-[#111827] dark:text-[#e8eaed] overflow-hidden box-border px-[17px] py-[15px] ${
        isPoppedOut
          ? 'w-full h-full'
          : 'w-[316px] max-w-[calc(100vw-20px)] h-[536px] max-h-[calc(100vh-24px)] rounded-[22px] border border-[#e5e7eb] dark:border-[#3c4043] shadow-[0_22px_54px_rgba(15,23,42,0.18),0_1px_3px_rgba(15,23,42,0.06)]'
      }`}
    >
      {/* Top Bar — matches embed widget header */}
      <div
        onPointerDown={isPoppedOut ? undefined : startHeaderDrag}
        className={`flex items-center justify-between min-h-[26px] shrink-0 select-none touch-none ${
          isPoppedOut ? '' : isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleTogglePopOut()}
            title={
              isPoppedOut
                ? 'Dock back inside app'
                : pipSupported
                ? 'Pop out above other desktop apps'
                : 'Pop out (desktop Chrome / Edge)'
            }
            aria-label={isPoppedOut ? 'Dock back inside app' : 'Pop out always-on-top window'}
            className="h-6 px-1.5 rounded-md inline-flex items-center gap-1 text-[11px] font-medium text-[#6b7280] dark:text-[#bdc1c6] hover:bg-[#f3f4f6] dark:hover:bg-[#303134] transition-colors cursor-pointer whitespace-nowrap"
          >
            {isPoppedOut ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Dock</span>
              </>
            ) : (
              <ExternalLink className="w-3.5 h-3.5" />
            )}
          </button>

          {!isPoppedOut && (
            <button
              type="button"
              onClick={onOpenFullChat}
              title="Open full workspace"
              aria-label="Open full workspace"
              className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[#6b7280] dark:text-[#bdc1c6] hover:bg-[#f3f4f6] dark:hover:bg-[#303134] transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}

          {view === 'chat' && (
            <button
              type="button"
              onClick={() => setView('home')}
              className="px-1.5 py-0.5 rounded-md text-[11.5px] font-medium text-[#6b7280] dark:text-[#bdc1c6] hover:bg-[#f3f4f6] dark:hover:bg-[#303134] transition-colors cursor-pointer"
            >
              Home
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {view === 'chat' && (
            <button
              type="button"
              onClick={callActive ? onEndVoice : onStartVoice}
              className={`px-2.5 py-0.5 rounded-full text-[11.5px] font-medium border-[1.5px] transition-colors cursor-pointer whitespace-nowrap ${
                callActive
                  ? 'border-[#dc2626] text-[#dc2626] bg-white dark:bg-transparent hover:bg-[#fef2f2]'
                  : 'border-[#16a34a] text-[#15803d] bg-white dark:bg-transparent hover:bg-[#f0fdf4]'
              }`}
            >
              {callActive ? 'End Call' : 'Call'}
            </button>
          )}

          {!isPoppedOut && (
            <button
              type="button"
              onClick={handleDockToSide}
              title="Tuck to side edge"
              aria-label="Tuck Bouni to side edge"
              className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[#6b7280] dark:text-[#bdc1c6] hover:bg-[#f3f4f6] dark:hover:bg-[#303134] transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (isPoppedOut && pipWindow) {
                pipWindow.close();
                setPipWindow(null);
              } else {
                onClose();
              }
            }}
            aria-label="Close Bouni"
            className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[#6b7280] dark:text-[#bdc1c6] hover:bg-[#fef2f2] hover:text-[#dc2626] dark:hover:bg-[#ea4335]/20 dark:hover:text-[#f28b82] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {pipNotice && (
        <div className="mt-2 px-2.5 py-2 rounded-xl bg-[#f0f7ff] dark:bg-[#0088FF]/15 text-[11px] leading-snug text-[#030B21] dark:text-[#ccebff] flex items-start justify-between gap-2 shrink-0 border border-[#dbeafe] dark:border-[#0088FF]/30">
          <span>{pipNotice}</span>
          <button
            type="button"
            onClick={() => setPipNotice(null)}
            className="underline font-medium shrink-0 cursor-pointer"
          >
            OK
          </button>
        </div>
      )}

      {/* Home View — exact Bouni AI embed widget design */}
      {view === 'home' ? (
        <div className="flex-1 flex flex-col items-center justify-between pt-1.5 pb-1 min-h-0">
          <div className="flex-1 flex flex-col items-center justify-center w-full gap-3.5">
            <div className="font-display text-[18px] font-semibold tracking-[-0.02em] text-[#030B21] dark:text-white flex items-baseline">
              <span>Boun</span>
              <span className="relative inline-block">
                <span>ı</span>
                <span
                  aria-hidden="true"
                  className="absolute left-1/2 -translate-x-1/2 top-[0.06em] w-[0.22em] h-[0.22em] rounded-full bg-gradient-to-b from-[#00D4FF] to-[#0055FF]"
                />
              </span>
            </div>

            {/* Soft glowing pastel halo + pure Bouni icon */}
            <div className="relative w-[154px] h-[154px] flex items-center justify-center shrink-0">
              <div
                style={{
                  transform: `scale(${haloScale})`,
                  background:
                    'radial-gradient(circle at 28% 24%, rgba(196,181,253,0.48), transparent 55%), radial-gradient(circle at 76% 62%, rgba(125,211,252,0.46), transparent 58%), radial-gradient(circle at 30% 78%, rgba(252,165,165,0.3), transparent 55%)',
                }}
                className="absolute inset-[5px] rounded-full blur-[10px] transition-transform duration-150"
              />
              <div className="relative w-[128px] h-[128px] rounded-full bg-white flex items-center justify-center overflow-hidden shadow-[0_5px_22px_rgba(15,23,42,0.07)] p-3">
                <img
                  src="/bouni-icon.png"
                  alt="Bouni"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
            </div>

            {/* Call Button / Live Call Controls */}
            {!callActive ? (
              <button
                type="button"
                onClick={onStartVoice}
                className="inline-flex items-center justify-center w-[170px] h-[38px] rounded-full border-[1.5px] border-[#16a34a] bg-white dark:bg-transparent text-[#15803d] dark:text-[#4ade80] text-[14px] font-medium hover:bg-[#f0fdf4] dark:hover:bg-[#16a34a]/15 transition-colors cursor-pointer"
              >
                Call
              </button>
            ) : (
              <div className="w-full flex flex-col items-center gap-2">
                <div className="text-[11.5px] font-medium text-[#15803d] dark:text-[#4ade80]">
                  {callStatusText}
                </div>
                <div className="flex items-center justify-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className={`px-2.5 py-1 rounded-full border text-[11.5px] font-medium cursor-pointer transition-colors ${
                      isMuted
                        ? 'border-[#dc2626]/50 bg-[#fef2f2] text-[#dc2626]'
                        : 'border-[#d1d5db] dark:border-[#5f6368] bg-white dark:bg-[#303134] text-[#374151] dark:text-[#e8eaed]'
                    }`}
                  >
                    {isMuted ? 'Unmute' : 'Mute'}
                  </button>
                  <button
                    type="button"
                    onClick={onToggleScreenShare}
                    className={`px-2.5 py-1 rounded-full border text-[11.5px] font-medium cursor-pointer transition-colors ${
                      isScreenSharing
                        ? 'border-[#0066FF] bg-[#e8f0fe] text-[#0066FF]'
                        : 'border-[#d1d5db] dark:border-[#5f6368] bg-white dark:bg-[#303134] text-[#374151] dark:text-[#e8eaed]'
                    }`}
                  >
                    {isScreenSharing ? 'Stop Screen' : 'Share Screen'}
                  </button>
                  <button
                    type="button"
                    onClick={onEndVoice}
                    className="px-2.5 py-1 rounded-full border-[1.5px] border-[#dc2626] bg-white dark:bg-transparent text-[#dc2626] text-[11.5px] font-medium cursor-pointer hover:bg-[#fef2f2]"
                  >
                    End
                  </button>
                </div>
                {liveCaptionText && (
                  <button
                    type="button"
                    onClick={() => setView('chat')}
                    className="w-full text-left bg-[#f8fafc] dark:bg-[#303134] border border-[#e2e8f0] dark:border-[#3c4043] rounded-[10px] px-2.5 py-1.5 text-[11px] text-[#334155] dark:text-[#e8eaed] leading-snug max-h-[50px] overflow-hidden cursor-pointer"
                  >
                    {liveCaptionText}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 3 Rounded Prompt Pills */}
          <div className="w-full space-y-2 mb-2.5 shrink-0">
            {QUICK_PROMPTS.map((label) => (
              <button
                key={label}
                type="button"
                onClick={() => sendPrompt(label)}
                className="w-full h-[36px] px-3 rounded-full border border-[#d1d5db] dark:border-[#5f6368] bg-white dark:bg-transparent hover:bg-[#f9fafb] dark:hover:bg-[#303134] text-[12px] text-[#374151] dark:text-[#e8eaed] text-center transition-colors cursor-pointer truncate"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        /* Active Chat View */
        <div className="flex-1 flex flex-col min-h-0 pt-2 pb-2">
          <div className="flex-1 overflow-y-auto pr-0.5 space-y-2.5">
            {callActive && (
              <div className="px-2.5 py-2 rounded-xl bg-[#f0fdf4] dark:bg-[#16a34a]/15 border border-[#bbf7d0] dark:border-[#16a34a]/30 flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-[#15803d] dark:text-[#4ade80] truncate">
                  {callStatusText}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className="px-2 py-0.5 rounded-full bg-white dark:bg-[#303134] border border-[#d1d5db] dark:border-[#5f6368] text-[#374151] dark:text-[#e8eaed] cursor-pointer"
                  >
                    {isMuted ? 'Unmute' : 'Mute'}
                  </button>
                  <button
                    type="button"
                    onClick={onToggleScreenShare}
                    className="px-2 py-0.5 rounded-full bg-white dark:bg-[#303134] border border-[#d1d5db] dark:border-[#5f6368] text-[#374151] dark:text-[#e8eaed] cursor-pointer"
                  >
                    {isScreenSharing ? 'Stop' : 'Screen'}
                  </button>
                </div>
              </div>
            )}

            {recentMessages.length === 0 && !liveCaptionText ? (
              <p className="text-center text-xs text-[#6b7280] dark:text-[#9aa0a6] py-10">
                Ask anything or tap Call to talk live with Bouni.
              </p>
            ) : (
              recentMessages.map((m) => {
                const isUser = m.role === 'user';
                return (
                  <div
                    key={m.messageId}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-3 py-2 text-[12px] leading-relaxed whitespace-pre-wrap break-words ${
                        isUser
                          ? 'bg-[#0066FF] text-white'
                          : 'bg-[#f3f4f6] dark:bg-[#303134] text-[#111827] dark:text-[#e8eaed]'
                      }`}
                    >
                      {m.content}
                    </div>
                  </div>
                );
              })
            )}

            {liveCaptionText && (
              <div className="rounded-xl px-2.5 py-1.5 bg-[#f8fafc] dark:bg-[#303134] border border-[#e2e8f0] dark:border-[#3c4043] text-[11px] text-[#334155] dark:text-[#e8eaed]">
                {liveCaptionText}
              </div>
            )}

            {isSendingText && (
              <div className="text-[11px] text-[#6b7280] dark:text-[#9aa0a6]">
                Bouni is thinking...
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>
        </div>
      )}

      {/* Bottom Ask Anything Pill Input — shared across Home & Chat */}
      <form onSubmit={handleSubmit} className="shrink-0 pt-1">
        <div className="flex items-center gap-1.5 h-[42px] pl-3.5 pr-1.5 rounded-full bg-[#f3f4f6] dark:bg-[#303134] border border-[#e5e7eb] dark:border-[#5f6368] focus-within:bg-white dark:focus-within:bg-[#303134] focus-within:border-[#0088FF] transition-colors">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask anything..."
            aria-label="Ask Bouni"
            className="flex-1 min-w-0 bg-transparent text-[13px] text-[#111827] dark:text-[#e8eaed] placeholder:text-[#6b7280] dark:placeholder:text-[#9aa0a6] focus:outline-none"
          />
          <button
            type="button"
            onClick={callActive ? onEndVoice : onStartVoice}
            aria-label={callActive ? 'End voice call' : 'Start live voice call'}
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              callActive
                ? 'text-[#dc2626] bg-[#fef2f2]'
                : 'text-[#0066FF] dark:text-[#66CCFF] hover:bg-[#e5e7eb] dark:hover:bg-[#3c4043]'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
          </button>
          <button
            type="submit"
            disabled={!draft.trim() || isSendingText}
            aria-label="Send"
            className="w-7 h-7 rounded-full flex items-center justify-center bg-[#0066FF] hover:bg-[#0055dd] disabled:opacity-40 text-white shrink-0 transition-colors cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>
    </div>
  );

  // Real OS-level Always-On-Top Document PiP window (desktop Chrome/Edge)
  if (isPoppedOut && pipWindow) {
    return createPortal(widgetCard, pipWindow.document.body);
  }

  // Side-Edge Docked Tab (left or right edge — drag vertically or across to switch edge!)
  if (dockedSide) {
    const isLeft = dockedSide === 'left';
    return (
      <div
        style={{ top: dockY }}
        className={`fixed z-50 ${isLeft ? 'left-0' : 'right-0'}`}
      >
        <button
          type="button"
          onPointerDown={startDockDrag}
          onClick={handleRestoreFromDock}
          title="Tap to open Bouni or drag to move"
          aria-label="Open docked Bouni floating widget"
          className={`flex items-center gap-1 py-2 bg-white dark:bg-[#28292c] border border-[#e5e7eb] dark:border-[#3c4043] shadow-[0_6px_24px_rgba(3,11,33,0.2)] touch-none select-none transition-transform ${
            isLeft
              ? 'pl-2 pr-2.5 rounded-r-2xl border-l-0'
              : 'pr-2 pl-2.5 rounded-l-2xl border-r-0'
          } ${isDragging ? 'cursor-grabbing scale-105' : 'cursor-grab hover:scale-105'} ${
            callActive ? 'ring-2 ring-[#16a34a]/50' : ''
          }`}
        >
          {isLeft ? (
            <>
              <img
                src="/bouni-icon.png"
                alt="Bouni"
                draggable={false}
                className="w-8 h-8 rounded-full object-contain bg-white pointer-events-none"
              />
              <ChevronRight className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#bdc1c6] pointer-events-none" />
            </>
          ) : (
            <>
              <ChevronLeft className="w-3.5 h-3.5 text-[#6b7280] dark:text-[#bdc1c6] pointer-events-none" />
              <img
                src="/bouni-icon.png"
                alt="Bouni"
                draggable={false}
                className="w-8 h-8 rounded-full object-contain bg-white pointer-events-none"
              />
            </>
          )}
        </button>
      </div>
    );
  }

  // Open draggable floating Bouni embed-style widget
  return (
    <div style={{ left: pos.x, top: pos.y }} className="fixed z-50">
      {widgetCard}
    </div>
  );
};
