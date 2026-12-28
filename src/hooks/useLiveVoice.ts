import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Artifact,
  Citation,
  SupportedLanguage,
  ThinkingDepth,
  VoiceOrbState,
} from '../types/bouni';

interface LiveVoiceCallbacks {
  getIdToken: () => Promise<string>;
  onUserTranscript: (text: string) => void;
  onAssistantTranscript: (text: string) => void;
  onActivity: (activity: { agentName: string; action: string; status: string }) => void;
  onCitation: (citation: Citation) => void;
  onArtifact: (artifact: Artifact) => void;
  onMemory: (memory: { memoryId: string; memoryType: string; content: string; importance: number }) => void;
  onTask: (task: {
    taskId: string;
    taskDescription: string;
    assignedAgent: string;
    actionType: string;
    requiresApproval: boolean;
    status: string;
    result?: string;
  }) => void;
  onError: (message: string) => void;
}

interface StartCallConfig {
  conversationId: string;
  voiceName: string;
  language: SupportedLanguage;
  thinkingLevel: ThinkingDepth;
  memories: Array<{ memoryType: string; content: string; importance: number }>;
  knowledgeChunks: Array<{
    chunkId: string;
    documentId: string;
    fileName: string;
    chunkIndex: number;
    content: string;
    embedding: number[];
  }>;
}

function float32ToInt16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(new ArrayBuffer(int16.length * 4));
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export function useLiveVoice(callbacks: LiveVoiceCallbacks) {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [orbState, setOrbState] = useState<VoiceOrbState>('idle');
  const [liveUserCaption, setLiveUserCaption] = useState('');
  const [liveAssistantCaption, setLiveAssistantCaption] = useState('');
  const [inputLevel, setInputLevel] = useState(0);
  const [outputLevel, setOutputLevel] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isMutedRef = useRef(false);
  const isPausedRef = useRef(false);
  const userTranscriptBufRef = useRef('');
  const assistantTranscriptBufRef = useRef('');
  const screenIntervalRef = useRef<number | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const clearPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    setOutputLevel(0);
  }, []);

  const stopScreenShare = useCallback(() => {
    if (screenIntervalRef.current) {
      window.clearInterval(screenIntervalRef.current);
      screenIntervalRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setIsScreenSharing(false);
  }, []);

  const flushTranscriptBuffers = useCallback(() => {
    const u = userTranscriptBufRef.current.trim();
    if (u) {
      callbacksRef.current.onUserTranscript(u);
      userTranscriptBufRef.current = '';
    }
    const a = assistantTranscriptBufRef.current.trim();
    if (a) {
      callbacksRef.current.onAssistantTranscript(a);
      assistantTranscriptBufRef.current = '';
    }
    setLiveUserCaption('');
    setLiveAssistantCaption('');
  }, []);

  const endCall = useCallback(() => {
    flushTranscriptBuffers();
    stopScreenShare();
    clearPlaybackQueue();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setIsConnected(false);
    setIsConnecting(false);
    setIsMuted(false);
    setIsPaused(false);
    isMutedRef.current = false;
    isPausedRef.current = false;
    setInputLevel(0);
    setOutputLevel(0);
    setOrbState('idle');
  }, [clearPlaybackQueue, flushTranscriptBuffers, stopScreenShare]);

  useEffect(() => {
    return () => {
      endCall();
    };
  }, [endCall]);

  const play24kHzChunk = useCallback((base64Audio: string) => {
    const outCtx = outputCtxRef.current;
    if (!outCtx || isPausedRef.current) return;

    const float32 = base64PcmToFloat32(base64Audio);
    if (float32.length === 0) return;

    // Compute peak amplitude for visual orb feedback
    let sumSq = 0;
    for (let i = 0; i < float32.length; i++) {
      sumSq += float32[i] * float32[i];
    }
    const rms = Math.min(1, Math.sqrt(sumSq / float32.length) * 3.5);
    setOutputLevel(rms);
    setOrbState('speaking');

    const buffer = outCtx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32, 0);

    const source = outCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(outCtx.destination);

    const now = outCtx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setOutputLevel(0);
        setOrbState((prev) => (prev === 'speaking' ? 'listening' : prev));
      }
    };
  }, []);

  const startCall = useCallback(
    async (config: StartCallConfig) => {
      if (isConnected || isConnecting) return;
      setIsConnecting(true);

      try {
        const token = await callbacksRef.current.getIdToken();
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            sampleRate: 16000,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        micStreamRef.current = stream;

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;
        nextStartTimeRef.current = outputCtx.currentTime;

        const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${wsProto}//${window.location.host}/ws/live`);
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: 'init',
              token,
              conversationId: config.conversationId,
              voiceName: config.voiceName,
              language: config.language,
              thinkingLevel: config.thinkingLevel,
              memories: config.memories,
              knowledgeChunks: config.knowledgeChunks,
            })
          );
        };

        ws.onmessage = (event) => {
          const msg = JSON.parse(event.data) as Record<string, unknown>;
          if (msg.type === 'ready') {
            setIsConnecting(false);
            setIsConnected(true);
            setOrbState('listening');

            // Start streaming 16kHz PCM audio chunks
            const source = inputCtx.createMediaStreamSource(stream);
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            processor.onaudioprocess = (e) => {
              if (
                isMutedRef.current ||
                isPausedRef.current ||
                ws.readyState !== WebSocket.OPEN
              ) {
                setInputLevel(0);
                return;
              }
              const channel = e.inputBuffer.getChannelData(0);
              let sumSq = 0;
              for (let i = 0; i < channel.length; i++) {
                sumSq += channel[i] * channel[i];
              }
              const rms = Math.min(1, Math.sqrt(sumSq / channel.length) * 4.2);
              setInputLevel(rms);

              const base64 = float32ToInt16Base64(channel);
              ws.send(JSON.stringify({ type: 'audio', data: base64 }));
            };

            source.connect(processor);
            processor.connect(inputCtx.destination);
          } else if (msg.type === 'audio' && typeof msg.data === 'string') {
            play24kHzChunk(msg.data);
          } else if (msg.type === 'interrupted') {
            clearPlaybackQueue();
            setOrbState('interrupted');
            const assistantText = assistantTranscriptBufRef.current.trim();
            if (assistantText) {
              callbacksRef.current.onAssistantTranscript(`${assistantText} [interrupted]`);
              assistantTranscriptBufRef.current = '';
              setLiveAssistantCaption('');
            }
            window.setTimeout(() => {
              setOrbState((prev) => (prev === 'interrupted' ? 'listening' : prev));
            }, 350);
          } else if (msg.type === 'inputTranscript' && typeof msg.text === 'string') {
            // Flush assistant buffer before new user utterance finishes
            if (assistantTranscriptBufRef.current.trim()) {
              callbacksRef.current.onAssistantTranscript(assistantTranscriptBufRef.current.trim());
              assistantTranscriptBufRef.current = '';
              setLiveAssistantCaption('');
            }
            userTranscriptBufRef.current += msg.text;
            setLiveUserCaption(userTranscriptBufRef.current);
          } else if (msg.type === 'outputTranscript' && typeof msg.text === 'string') {
            if (userTranscriptBufRef.current.trim()) {
              callbacksRef.current.onUserTranscript(userTranscriptBufRef.current.trim());
              userTranscriptBufRef.current = '';
              setLiveUserCaption('');
            }
            assistantTranscriptBufRef.current += msg.text;
            setLiveAssistantCaption(assistantTranscriptBufRef.current);
          } else if (msg.type === 'interactionStatus') {
            if (msg.status === 'in_progress') {
              setOrbState((prev) => (prev === 'speaking' ? 'speaking' : 'thinking'));
            } else if (msg.status === 'idle') {
              if (assistantTranscriptBufRef.current.trim()) {
                callbacksRef.current.onAssistantTranscript(assistantTranscriptBufRef.current.trim());
                assistantTranscriptBufRef.current = '';
                setLiveAssistantCaption('');
              }
              if (activeSourcesRef.current.size === 0) {
                setOrbState('listening');
              }
            }
          } else if (msg.type === 'activity' && msg.activity) {
            callbacksRef.current.onActivity(
              msg.activity as { agentName: string; action: string; status: string }
            );
          } else if (msg.type === 'citation' && msg.citation) {
            callbacksRef.current.onCitation(msg.citation as Citation);
          } else if (msg.type === 'artifact' && msg.artifact) {
            callbacksRef.current.onArtifact(msg.artifact as Artifact);
          } else if (msg.type === 'memory' && msg.memory) {
            callbacksRef.current.onMemory(
              msg.memory as {
                memoryId: string;
                memoryType: string;
                content: string;
                importance: number;
              }
            );
          } else if (msg.type === 'task' && msg.task) {
            callbacksRef.current.onTask(
              msg.task as {
                taskId: string;
                taskDescription: string;
                assignedAgent: string;
                actionType: string;
                requiresApproval: boolean;
                status: string;
                result?: string;
              }
            );
          } else if (msg.type === 'error') {
            callbacksRef.current.onError(String(msg.error || 'Voice connection error'));
            endCall();
          } else if (msg.type === 'closed') {
            endCall();
          }
        };

        ws.onerror = () => {
          callbacksRef.current.onError('Unable to maintain real-time voice WebSocket connection.');
          endCall();
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            endCall();
          }
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Microphone or voice session failed.';
        callbacksRef.current.onError(message);
        endCall();
      }
    },
    [clearPlaybackQueue, endCall, isConnected, isConnecting, play24kHzChunk]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      return next;
    });
  }, []);

  const togglePause = useCallback(() => {
    setIsPaused((prev) => {
      const next = !prev;
      isPausedRef.current = next;
      if (next) {
        clearPlaybackQueue();
        setOrbState('idle');
      } else if (isConnected) {
        setOrbState('listening');
      }
      return next;
    });
  }, [clearPlaybackQueue, isConnected]);

  const interruptAssistant = useCallback(() => {
    clearPlaybackQueue();
    setOrbState('listening');
  }, [clearPlaybackQueue]);

  const sendTextDuringCall = useCallback((text: string) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
    }
  }, []);

  const toggleScreenShare = useCallback(async () => {
    if (isScreenSharing) {
      stopScreenShare();
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 2 },
        audio: false,
      });
      screenStreamRef.current = displayStream;
      setIsScreenSharing(true);

      const video = document.createElement('video');
      video.srcObject = displayStream;
      video.muted = true;
      await video.play();

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      displayStream.getVideoTracks()[0].onended = () => {
        stopScreenShare();
      };

      // Stream at ~0.8 FPS (every 1250ms, strictly <= 1 FPS)
      screenIntervalRef.current = window.setInterval(() => {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || !ctx) return;
        const maxW = 960;
        const scale = Math.min(1, maxW / (video.videoWidth || maxW));
        canvas.width = Math.round((video.videoWidth || 960) * scale);
        canvas.height = Math.round((video.videoHeight || 540) * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        const base64 = dataUrl.split(',')[1];
        if (base64) {
          wsRef.current.send(JSON.stringify({ type: 'video', data: base64 }));
        }
      }, 1250);
    } catch {
      stopScreenShare();
    }
  }, [isScreenSharing, stopScreenShare]);

  return {
    isConnected,
    isConnecting,
    isMuted,
    isPaused,
    isScreenSharing,
    orbState,
    liveUserCaption,
    liveAssistantCaption,
    inputLevel,
    outputLevel,
    startCall,
    endCall,
    toggleMute,
    togglePause,
    interruptAssistant,
    sendTextDuringCall,
    toggleScreenShare,
  };
}
