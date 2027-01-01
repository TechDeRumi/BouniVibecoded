import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ExternalLink,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  PhoneOff,
  Send,
  X,
} from 'lucide-react';
import type { ChatMessage, VoiceOrbState } from '../types/bouni';
import { VoiceOrb } from './VoiceOrb';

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
  onOpenFullChat: () => void;
}

const WIN_W = 332;
const WIN_H = 448;

function getDocumentPiP(): DocumentPiPAPI | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { documentPictureInPicture?: DocumentPiPAPI })
    .documentPictureInPicture;
  return candidate && typeof candidate.requestWindow === 'function' ? candidate : null;
}

function copyStylesIntoWindow(targetDoc: Document, isDark: boolean) {
  targetDoc.documentElement.classList.toggle('dark', isDark);
  targetDoc.title = 'Bouni — Floating Assistant';

  // Copy existing stylesheet links and inline style tags
  Array.from(document.styleSheets).forEach((sheet) => {
    try {
      if (sheet.href) {
        const link = targetDoc.createElement('link');
        link.rel = 'stylesheet';
        link.href = sheet.href;
        targetDoc.head.appendChild(link);
      } else {
        const cssRules = Array.from(sheet.cssRules)
          .map((r) => r.cssText)
          .join('\n');
        if (cssRules) {
          const style = targetDoc.createElement('style');
          style.textContent = cssRules;
          targetDoc.head.appendChild(style);
        }
      }
    } catch {
      if (sheet.href) {
        const link = targetDoc.createElement('link');
        link.rel = 'stylesheet';
        link.href = sheet.href;
        targetDoc.head.appendChild(link);
      }
    }
  });

  targetDoc.body.style.margin = '0';
  targetDoc.body.style.overflow = 'hidden';
  targetDoc.body.className = isDark
    ? 'dark bg-[#202124] text-[#e8eaed] antialiased'
    : 'bg-white text-[#202124] antialiased';
}

export const FloatingBouniWindow: React.FC<FloatingBouniWindowProps> = ({
  open,
  onClose,
  messages,
  isSendingText,
  isVoiceConnected,
  isVoiceConnecting,
  isMuted,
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
  onOpenFullChat,
}) => {
  const [minimized, setMinimized] = useState(false);
  const [draft, setDraft] = useState('');
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [pipNotice, setPipNotice] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 24, y: 24 };
    return {
      x: Math.max(16, window.innerWidth - WIN_W - 24),
      y: Math.max(72, window.innerHeight - WIN_H - 24),
    };
  });

  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const pipSupported = Boolean(getDocumentPiP());

  // Clamp position when window resizes or minimized toggles
  const clampPosition = useCallback((x: number, y: number, isMin: boolean) => {
    const w = isMin ? 64 : Math.min(WIN_W, window.innerWidth - 16);
    const h = isMin ? 64 : Math.min(WIN_H, window.innerHeight - 16);
    return {
      x: Math.min(Math.max(8, x), Math.max(8, window.innerWidth - w - 8)),
      y: Math.min(Math.max(8, y), Math.max(8, window.innerHeight - h - 8)),
    };
  }, []);

  useEffect(() => {
    const onResize = () => setPos((prev) => clampPosition(prev.x, prev.y, minimized));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampPosition, minimized]);

  // Keep PiP window dark/light theme synced
  useEffect(() => {
    if (!pipWindow || pipWindow.closed) return;
    const isDark = theme === 'dark';
    pipWindow.document.documentElement.classList.toggle('dark', isDark);
    pipWindow.document.body.className = isDark
      ? 'dark bg-[#202124] text-[#e8eaed] antialiased'
      : 'bg-white text-[#202124] antialiased';
  }, [pipWindow, theme]);

  // Clean up PiP window when closed
  useEffect(() => {
    if (!open && pipWindow && !pipWindow.closed) {
      pipWindow.close();
      setPipWindow(null);
    }
  }, [open, pipWindow]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, liveUserCaption, liveAssistantCaption, open, pipWindow]);

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setPos(clampPosition(dragRef.current.origX + dx, dragRef.current.origY + dy, minimized));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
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
        'Always-on-top pop-out works in Chrome or Edge. You can still drag this window anywhere.'
      );
      return;
    }

    try {
      const win = await pip.requestWindow({ width: 344, height: 484 });
      copyStylesIntoWindow(win.document, theme === 'dark');
      win.addEventListener('pagehide', () => {
        setPipWindow(null);
      });
      setMinimized(false);
      setPipWindow(win);
    } catch {
      setPipNotice('Could not open pop-out window. Drag this floating window anywhere instead.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || isSendingText) return;
    onSendMessage(draft.trim());
    setDraft('');
  };

  if (!open) return null;

  const isPoppedOut = Boolean(pipWindow && !pipWindow.closed);

  const statusText = isVoiceConnecting
    ? 'Connecting...'
    : isVoiceConnected
    ? orbState === 'speaking'
      ? 'Speaking'
      : orbState === 'thinking'
      ? 'Thinking'
      : isMuted
      ? 'Muted'
      : 'Listening'
    : 'Floating';

  const recentMessages = messages.slice(-8);

  const windowBody = (
    <div
      className={`flex flex-col bg-white dark:bg-[#202124] text-[#202124] dark:text-[#e8eaed] overflow-hidden ${
        isPoppedOut
          ? 'w-screen h-screen'
          : 'w-[332px] max-w-[calc(100vw-16px)] h-[448px] max-h-[calc(100vh-16px)] rounded-3xl border border-[#dadce0] dark:border-[#3c4043] shadow-[0_12px_40px_rgba(32,33,36,0.26)]'
      }`}
    >
      {/* Drag Header */}
      <div
        onPointerDown={isPoppedOut ? undefined : handlePointerDown}
        onPointerMove={isPoppedOut ? undefined : handlePointerMove}
        onPointerUp={isPoppedOut ? undefined : handlePointerUp}
        className={`px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-[#dadce0] dark:border-[#3c4043] bg-[#f8f9fa] dark:bg-[#28292c] shrink-0 select-none ${
          isPoppedOut ? '' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/assets/aistudio/ChatGPT_Image_Aug_22__2026__10_16_56_AM_66c079ad.png"
            alt="Bouni"
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-full object-contain bg-white p-0.5 shrink-0"
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold leading-tight truncate">Bouni</div>
            <div className="text-[11px] text-[#70757a] dark:text-[#9aa0a6] leading-tight">
              {statusText}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleTogglePopOut()}
            title={
              isPoppedOut
                ? 'Dock back inside app'
                : pipSupported
                ? 'Pop out always-on-top window'
                : 'Always-on-top pop-out (Chrome / Edge)'
            }
            aria-label={isPoppedOut ? 'Dock window' : 'Pop out always-on-top window'}
            className="w-7 h-7 rounded-full flex items-center justify-center text-[#5f6368] dark:text-[#bdc1c6] hover:bg-[#e8eaed] dark:hover:bg-[#3c4043] transition-colors cursor-pointer"
          >
            {isPoppedOut ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <ExternalLink className="w-3.5 h-3.5" />
            )}
          </button>

          {!isPoppedOut && (
            <>
              <button
                type="button"
                onClick={onOpenFullChat}
                title="Open full workspace"
                aria-label="Open full workspace"
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#5f6368] dark:text-[#bdc1c6] hover:bg-[#e8eaed] dark:hover:bg-[#3c4043] transition-colors cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setMinimized(true)}
                title="Minimize to bubble"
                aria-label="Minimize floating window"
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#5f6368] dark:text-[#bdc1c6] hover:bg-[#e8eaed] dark:hover:bg-[#3c4043] transition-colors cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
            </>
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
            title="Close"
            aria-label="Close floating window"
            className="w-7 h-7 rounded-full flex items-center justify-center text-[#5f6368] dark:text-[#bdc1c6] hover:bg-[#fce8e6] hover:text-[#c5221f] dark:hover:bg-[#ea4335]/20 dark:hover:text-[#f28b82] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {pipNotice && (
        <div className="px-3.5 py-2 text-[11px] bg-[#e8f0fe] text-[#1967d2] dark:bg-[#1a73e8]/15 dark:text-[#8ab4f8] flex items-center justify-between gap-2 shrink-0">
          <span>{pipNotice}</span>
          <button
            type="button"
            onClick={() => setPipNotice(null)}
            className="underline shrink-0 cursor-pointer"
          >
            OK
          </button>
        </div>
      )}

      {/* Live Voice Mini Strip */}
      {(isVoiceConnected || isVoiceConnecting) && (
        <div className="px-3 py-2 border-b border-[#dadce0] dark:border-[#3c4043] bg-white dark:bg-[#202124] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <VoiceOrb
              state={isVoiceConnecting ? 'thinking' : orbState}
              inputLevel={inputLevel}
              outputLevel={outputLevel}
              size="sm"
              onClick={onToggleMute}
            />
            <p className="text-[11px] text-[#5f6368] dark:text-[#bdc1c6] truncate">
              {liveAssistantCaption || liveUserCaption || 'Speak naturally to Bouni...'}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                isMuted
                  ? 'bg-[#fce8e6] text-[#c5221f] dark:bg-[#ea4335]/20 dark:text-[#f28b82]'
                  : 'text-[#3c4043] dark:text-[#e8eaed] hover:bg-[#f1f3f4] dark:hover:bg-[#303134]'
              }`}
            >
              {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onEndVoice}
              aria-label="End voice call"
              className="w-7 h-7 rounded-full flex items-center justify-center bg-[#d93025] hover:bg-[#c5221f] text-white cursor-pointer"
            >
              <PhoneOff className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5">
        {recentMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-3 space-y-3">
            <VoiceOrb
              state="idle"
              size="sm"
              onClick={onStartVoice}
              ariaLabel="Start voice call with Bouni"
            />
            <div className="space-y-1">
              <p className="text-xs font-medium text-[#202124] dark:text-[#e8eaed]">
                Bouni is floating with you
              </p>
              <p className="text-[11px] text-[#70757a] dark:text-[#9aa0a6] leading-relaxed">
                Ask anything or tap the mic for live voice while you browse or work.
              </p>
            </div>
          </div>
        ) : (
          recentMessages.map((m) => {
            const isUser = m.role === 'user';
            return (
              <div
                key={m.messageId}
                className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                    isUser
                      ? 'bg-[#1a73e8] text-white'
                      : 'bg-[#f1f3f4] dark:bg-[#303134] text-[#202124] dark:text-[#e8eaed]'
                  }`}
                >
                  {m.content}
                </div>
              </div>
            );
          })
        )}

        {isSendingText && (
          <div className="text-[11px] text-[#70757a] dark:text-[#9aa0a6]">
            Bouni is thinking...
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Bottom Rounded Input */}
      <form
        onSubmit={handleSubmit}
        className="p-2.5 border-t border-[#dadce0] dark:border-[#3c4043] bg-white dark:bg-[#202124] shrink-0"
      >
        <div className="flex items-center gap-1 h-[40px] px-2.5 rounded-full bg-[#f1f3f4] dark:bg-[#303134] border border-transparent focus-within:bg-white dark:focus-within:bg-[#303134] focus-within:border-[#dadce0] dark:focus-within:border-[#5f6368] transition-colors">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask Bouni..."
            aria-label="Ask Bouni in floating window"
            className="flex-1 min-w-0 bg-transparent text-xs text-[#202124] dark:text-[#e8eaed] placeholder:text-[#70757a] dark:placeholder:text-[#9aa0a6] focus:outline-none px-1"
          />
          <button
            type="button"
            onClick={isVoiceConnected ? onEndVoice : onStartVoice}
            disabled={isVoiceConnecting}
            aria-label={isVoiceConnected ? 'End voice call' : 'Start voice call'}
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              isVoiceConnected
                ? 'text-[#d93025] bg-[#fce8e6] dark:bg-[#ea4335]/20 dark:text-[#f28b82]'
                : 'text-[#4285f4] dark:text-[#8ab4f8] hover:bg-[#e8eaed] dark:hover:bg-[#3c4043]'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
          </button>
          <button
            type="submit"
            disabled={!draft.trim() || isSendingText}
            aria-label="Send"
            className="w-7 h-7 rounded-full flex items-center justify-center bg-[#1a73e8] hover:bg-[#1765cc] disabled:opacity-40 text-white shrink-0 transition-colors cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>
    </div>
  );

  // If popped out into OS Always-On-Top Document PiP window
  if (isPoppedOut && pipWindow) {
    return createPortal(windowBody, pipWindow.document.body);
  }

  // Minimized draggable floating bubble
  if (minimized) {
    return (
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={{ left: pos.x, top: pos.y }}
        className="fixed z-50 touch-none"
      >
        <button
          type="button"
          onClick={() => {
            setMinimized(false);
            setPos((prev) => clampPosition(prev.x, prev.y, false));
          }}
          title="Restore floating Bouni window"
          aria-label="Restore floating Bouni window"
          className={`w-14 h-14 rounded-full bg-white dark:bg-[#303134] border shadow-[0_6px_22px_rgba(32,33,36,0.28)] flex items-center justify-center transition-transform hover:scale-105 cursor-pointer ${
            isVoiceConnected
              ? 'border-[#1a73e8] ring-2 ring-[#1a73e8]/30'
              : 'border-[#dadce0] dark:border-[#5f6368]'
          }`}
        >
          <img
            src="/assets/aistudio/ChatGPT_Image_Aug_22__2026__10_16_56_AM_66c079ad.png"
            alt="Bouni"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-full object-contain bg-white p-0.5 pointer-events-none"
          />
        </button>
      </div>
    );
  }

  // Full draggable in-app floating window
  return (
    <div style={{ left: pos.x, top: pos.y }} className="fixed z-50 touch-none">
      {windowBody}
    </div>
  );
};
