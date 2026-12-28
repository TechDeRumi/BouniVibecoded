import React, { useEffect, useRef } from 'react';
import type { VoiceOrbState } from '../types/bouni';

interface VoiceOrbProps {
  state: VoiceOrbState;
  inputLevel?: number;
  outputLevel?: number;
  size?: 'lg' | 'sm';
  onClick?: () => void;
  ariaLabel?: string;
}

export const VoiceOrb: React.FC<VoiceOrbProps> = ({
  state,
  inputLevel = 0,
  outputLevel = 0,
  size = 'lg',
  onClick,
  ariaLabel = 'Toggle Bouni voice conversation',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const inputRef = useRef(inputLevel);
  const outputRef = useRef(outputLevel);

  stateRef.current = state;
  inputRef.current = inputLevel;
  outputRef.current = outputLevel;

  const pxSize = size === 'lg' ? 208 : 56;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = pxSize * dpr;
    canvas.height = pxSize * dpr;
    ctx.scale(dpr, dpr);

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let phase = 0;
    let smoothAmp = 0;

    const draw = () => {
      const currentState = stateRef.current;
      const targetAmp =
        currentState === 'speaking'
          ? Math.max(0.18, outputRef.current)
          : currentState === 'listening'
          ? Math.max(0.08, inputRef.current)
          : currentState === 'thinking'
          ? 0.22
          : currentState === 'interrupted'
          ? 0.35
          : 0.04;

      smoothAmp += (targetAmp - smoothAmp) * 0.16;
      phase += reducedMotion
        ? 0.004
        : currentState === 'thinking'
        ? 0.045
        : currentState === 'speaking'
        ? 0.038
        : 0.022;

      ctx.clearRect(0, 0, pxSize, pxSize);
      const cx = pxSize / 2;
      const cy = pxSize / 2;
      const baseR = pxSize * 0.29;

      // Ambient halo
      const haloR = baseR * (1.55 + smoothAmp * 0.45);
      const haloGrad = ctx.createRadialGradient(cx, cy, baseR * 0.4, cx, cy, haloR);
      if (currentState === 'speaking') {
        haloGrad.addColorStop(0, 'rgba(59, 130, 246, 0.34)');
        haloGrad.addColorStop(0.6, 'rgba(99, 102, 241, 0.14)');
        haloGrad.addColorStop(1, 'rgba(99, 102, 241, 0)');
      } else if (currentState === 'thinking') {
        haloGrad.addColorStop(0, 'rgba(139, 92, 246, 0.34)');
        haloGrad.addColorStop(0.6, 'rgba(59, 130, 246, 0.12)');
        haloGrad.addColorStop(1, 'rgba(59, 130, 246, 0)');
      } else if (currentState === 'listening') {
        haloGrad.addColorStop(0, 'rgba(56, 189, 248, 0.3)');
        haloGrad.addColorStop(0.6, 'rgba(59, 130, 246, 0.12)');
        haloGrad.addColorStop(1, 'rgba(59, 130, 246, 0)');
      } else {
        haloGrad.addColorStop(0, 'rgba(99, 102, 241, 0.22)');
        haloGrad.addColorStop(0.7, 'rgba(59, 130, 246, 0.06)');
        haloGrad.addColorStop(1, 'rgba(59, 130, 246, 0)');
      }
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fill();

      // Organic outer harmonic rings
      const ringCount = size === 'lg' ? 3 : 2;
      for (let r = 0; r < ringCount; r++) {
        ctx.beginPath();
        const points = size === 'lg' ? 96 : 48;
        const ringBase = baseR * (1.02 + r * 0.11);
        for (let i = 0; i <= points; i++) {
          const theta = (i / points) * Math.PI * 2;
          const wave1 = Math.sin(theta * (3 + r) + phase * (1.2 + r * 0.35));
          const wave2 = Math.cos(theta * (5 - r) - phase * 0.9);
          const displacement = (wave1 * 0.6 + wave2 * 0.4) * (pxSize * 0.028) * (0.35 + smoothAmp * 2.2);
          const radius = ringBase + displacement;
          const x = cx + Math.cos(theta) * radius;
          const y = cy + Math.sin(theta) * radius;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle =
          currentState === 'thinking'
            ? `rgba(167, 139, 250, ${0.42 - r * 0.11})`
            : currentState === 'speaking'
            ? `rgba(96, 165, 250, ${0.52 - r * 0.12})`
            : `rgba(129, 140, 248, ${0.38 - r * 0.1})`;
        ctx.lineWidth = size === 'lg' ? 1.4 : 1;
        ctx.stroke();
      }

      // Core sphere
      const coreR = baseR * (0.86 + smoothAmp * 0.14);
      const coreGrad = ctx.createRadialGradient(
        cx - coreR * 0.28,
        cy - coreR * 0.28,
        coreR * 0.12,
        cx,
        cy,
        coreR
      );
      if (currentState === 'speaking') {
        coreGrad.addColorStop(0, '#93C5FD');
        coreGrad.addColorStop(0.45, '#3B82F6');
        coreGrad.addColorStop(1, '#1E1B4B');
      } else if (currentState === 'thinking') {
        coreGrad.addColorStop(0, '#C4B5FD');
        coreGrad.addColorStop(0.45, '#6366F1');
        coreGrad.addColorStop(1, '#1E1B4B');
      } else if (currentState === 'listening') {
        coreGrad.addColorStop(0, '#7DD3FC');
        coreGrad.addColorStop(0.5, '#2563EB');
        coreGrad.addColorStop(1, '#0F172A');
      } else {
        coreGrad.addColorStop(0, '#A5B4FC');
        coreGrad.addColorStop(0.5, '#3B82F6');
        coreGrad.addColorStop(1, '#111827');
      }

      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      // Subtle inner specular rim
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR - 0.5, 0, Math.PI * 2);
      ctx.stroke();

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [pxSize, size]);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className="relative inline-flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98] cursor-pointer"
      style={{ width: pxSize, height: pxSize }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: pxSize, height: pxSize }}
        className="block rounded-full"
      />
    </button>
  );
};
