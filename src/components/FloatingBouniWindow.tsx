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

const WIN_W = 336;
const WIN_H = 456;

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

  // Guaranteed base CSS so the popped-out window never renders collapsed or blank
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
      color: ${isDark ? '#e8eaed' : '#202124'};
    }
    *, *::before, *::after { box-sizing: border-box; }
  `;
  targetDoc.head.appendChild(baseStyle);

  // Copy active stylesheets (Vite CSS bundle / Google Fonts / Tailwind)
  Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).forEach((node) => {
    try {
      const clone = node.cloneNode(true) as HTMLElement;
      targetDoc.head.appendChild(clone);
    } catch {
      // Skip restricted style node
    }
  });

  // Also serialize any dynamic CSSStyleSheet rules created via CSSOM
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
  const [isDragging, setIsDragging] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 24, y: 80 };
    return {
      x: Math.max(12, window.innerWidth - WIN_W - 24),
      y: Math.max(72, window.innerHeight - WIN_H - 24),
    };
  });

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
    isMin: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const pipSupported = Boolean(getDocumentPiP());

  const clampPosition = useCallback((x: number, y: number, isMin: boolean) => {
    const w = isMin ? 60 : Math.min(WIN_W, window.innerWidth - 16);
    const h = isMin ? 60 : Math.min(WIN_H, window.innerHeight - 16);
    return {
      x: Math.min(Math.max(8, x), Math.max(8, window.innerWidth - w - 8)),
      y: Math.min(Math.max(8, y), Math.max(8, window.innerHeight - h - 8)),
    };
  }, []);

  // Reliable global pointer move / up listeners for mouse, trackpad, and mobile touch
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const state = dragRef.current;
      if (!state || e.pointerId !== state.pointerId) return;
      const dx = e.clientX - state.startX;
      const dy = e.clientY - state.startY;
      if (Math.hypot(dx, dy) > 5) {
        state.moved = true;
      }
      setPos(clampPosition(state.origX + dx, state.origY + dy, state.isMin));
    };

    const onEnd = (e: PointerEvent) => {
      const state = dragRef.current;
      if (!state || e.pointerId !== state.pointerId) return;
      if (state.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 120);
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
  }, [clampPosition]);

  useEffect(() => {
    const onResize = () => setPos((prev) => clampPosition(prev.x, prev.y, minimized));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampPosition, minimized]);

  // Keep PiP window theme synced
  useEffect(() => {
    if (!pipWindow || pipWindow.closed) return;
    const isDark = theme === 'dark';
    pipWindow.document.documentElement.classList.toggle('dark', isDark);
    pipWindow.document.body.style.background = isDark ? '#202124' : '#ffffff';
    pipWindow.document.body.style.color = isDark ? '#e8eaed' : '#202124';
    pipWindow.document.body.className = isDark
      ? 'dark bg-[#202124] text-[#e8eaed] antialiased'
      : 'bg-white text-[#202124] antialiased';
  }, [pipWindow, theme]);

  useEffect(() => {
    if (!open && pipWindow && !pipWindow.closed) {
      pipWindow.close();
      setPipWindow(null);
    }
  }, [open, pipWindow]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, liveUserCaption, liveAssistantCaption, open, pipWindow]);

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
      isMin: false,
    };
    setIsDragging(true);
  };

  const startBubbleDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
      isMin: true,
    };
    setIsDragging(true);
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
          : 'Always-on-top pop-out works in Chrome or Edge on desktop. You can still drag this window anywhere.'
      );
      return;
    }

    try {
      const win = await pip.requestWindow({ width: 348, height: 492 });
      copyStylesIntoWindow(win.document, theme === 'dark');
      win.addEventListener('pagehide', () => {
        setPipWindow(null);
      });
      win.focus();
      setMinimized(false);
      setPipWindow(win);
    } catch {
      setPipNotice(
        isInIframe()
          ? 'Preview iframe blocks pop-out windows. Open Bouni directly in Chrome / Edge (or the installed desktop app) and click Pop out.'
          : 'Pop-out was blocked by the browser. Allow pop-outs for this site or keep dragging this window.'
      );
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
    : isPoppedOut
    ? 'Always on top'
    : 'Drag header to move';

  const recentMessages = messages.slice(-10);

  const windowBody = (
    <div
      className={`flex flex-col bg-white dark:bg-[#202124] text-[#202124] dark:text-[#e8eaed] overflow-hidden ${
        isPoppedOut
          ? 'w-full h-full'
          : 'w-[336px] max-w-[calc(100vw-16px)] h-[456px] max-h-[calc(100vh-16px)] rounded-3xl border border-[#dadce0] dark:border-[#3c4043] shadow-[0_14px_42px_rgba(3,11,33,0.24)]'
      }`}
    >
      {/* Drag Header */}
      <div
        onPointerDown={isPoppedOut ? undefined : startHeaderDrag}
        className={`px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-[#dadce0] dark:border-[#3c4043] bg-[#f8f9fa] dark:bg-[#28292c] shrink-0 select-none touch-none ${
          isPoppedOut ? '' : isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 pointer-events-none">
          <img
            src="/bouni-icon.png"
            alt="Bouni"
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-full object-contain bg-white shrink-0"
          />
          <div className="min-w-0">
            <div className="text-xs font-bold leading-tight text-[#030B21] dark:text-white truncate">
              Bouni
            </div>
            <div className="text-[10.5px] text-[#70757a] dark:text-[#9aa0a6] leading-tight truncate">
              {statusText}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void handleTogglePopOut()}
            title={
              isPoppedOut
                ? 'Dock back inside app'
                : pipSupported
                ? 'Pop out above other desktop apps'
                : 'Always-on-top pop-out (Chrome / Edge)'
            }
            aria-label={isPoppedOut ? 'Dock window' : 'Pop out always-on-top window'}
            className="h-7 px-2 rounded-full flex items-center gap-1 text-[11px] font-medium bg-[#e8f0fe] text-[#0055FF] dark:bg-[#0088FF]/20 dark:text-[#66CCFF] hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
          >
            {isPoppedOut ? (
              <>
                <Minimize2 className="w-3 h-3" />
                <span>Dock</span>
              </>
            ) : (
              <>
                <ExternalLink className="w-3 h-3" />
                <span>Pop out</span>
              </>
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
                onClick={() => {
                  setMinimized(true);
                  setPos((prev) => clampPosition(prev.x, prev.y, true));
                }}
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
        <div className="px-3.5 py-2 text-[11px] leading-snug bg-[#e8f0fe] text-[#030B21] dark:bg-[#0088FF]/15 dark:text-[#ccebff] flex items-start justify-between gap-2 shrink-0 border-b border-[#dadce0]/60 dark:border-[#3c4043]">
          <span>{pipNotice}</span>
          <button
            type="button"
            onClick={() => setPipNotice(null)}
            className="underline shrink-0 cursor-pointer font-medium"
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
              <p className="text-xs font-semibold text-[#030B21] dark:text-white">
                Bouni is floating with you
              </p>
              <p className="text-[11px] text-[#70757a] dark:text-[#9aa0a6] leading-relaxed">
                Drag the header to move anywhere, ask a quick question, or click Pop out on desktop Chrome / Edge to float over other apps.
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
                      ? 'bg-[#0066FF] text-white'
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
                : 'text-[#0066FF] dark:text-[#66CCFF] hover:bg-[#e8eaed] dark:hover:bg-[#3c4043]'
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

  // Real OS-level Always-On-Top Document PiP window
  if (isPoppedOut && pipWindow) {
    return createPortal(windowBody, pipWindow.document.body);
  }

  // Minimized draggable floating icon bubble (both drag and tap work cleanly!)
  if (minimized) {
    return (
      <div style={{ left: pos.x, top: pos.y }} className="fixed z-50">
        <button
          type="button"
          onPointerDown={startBubbleDrag}
          onClick={() => {
            if (suppressClickRef.current) return;
            setMinimized(false);
            setPos((prev) => clampPosition(prev.x, prev.y, false));
          }}
          title="Drag to move or tap to open Bouni"
          aria-label="Restore floating Bouni window"
          className={`w-15 h-15 rounded-full bg-white border shadow-[0_6px_24px_rgba(3,11,33,0.28)] flex items-center justify-center touch-none select-none transition-transform ${
            isDragging ? 'cursor-grabbing scale-105' : 'cursor-grab hover:scale-105'
          } ${
            isVoiceConnected
              ? 'border-[#00A8FF] ring-2 ring-[#00A8FF]/35'
              : 'border-[#dadce0]'
          }`}
        >
          <img
            src="/bouni-icon.png"
            alt="Bouni"
            referrerPolicy="no-referrer"
            draggable={false}
            className="w-11 h-11 rounded-full object-contain pointer-events-none select-none"
          />
        </button>
      </div>
    );
  }

  // Full draggable in-app floating window
  return (
    <div style={{ left: pos.x, top: pos.y }} className="fixed z-50">
      {windowBody}
    </div>
  );
};
