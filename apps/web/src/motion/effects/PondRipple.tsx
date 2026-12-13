"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useMotionSettings } from "../MotionProvider";

interface Ripple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  speed: number;
  lineWidth: number;
}

interface CssRipple {
  id: number;
  x: number;
  y: number;
}

export interface PondRippleProps {
  enabled?: boolean;
  rippleColor?: string;
  className?: string;
  children?: React.ReactNode;
}

/**
 * Water-ripple effect using lightweight HTML5 Canvas.
 * Concentric ripples spawn on pointer move/click and fade out smoothly.
 * Auto-pauses when off-screen (IntersectionObserver) or tab hidden.
 * Falls back to CSS ripple rings on low-end devices; disabled under reduced-motion.
 */
export function PondRipple({
  enabled = true,
  rippleColor = "56, 189, 248",
  className = "",
  children,
}: PondRippleProps) {
  const { reducedMotion, lowEndDevice, tabVisible } = useMotionSettings();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ripplesRef = useRef<Ripple[]>([]);
  const lastMoveRef = useRef(0);
  const [inView, setInView] = useState(true);
  const [cssRipples, setCssRipples] = useState<CssRipple[]>([]);

  const useCanvas = enabled && !reducedMotion && !lowEndDevice;
  const useCssFallback = enabled && !reducedMotion && lowEndDevice;

  // Pause when off-screen
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Resize canvas crisply
  useEffect(() => {
    if (!useCanvas) return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    return () => ro.disconnect();
  }, [useCanvas]);

  // Canvas animation loop
  useEffect(() => {
    if (!useCanvas || !inView || !tabVisible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

    const render = () => {
      const rect = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, rect.height);

      const active = ripplesRef.current;
      for (let i = active.length - 1; i >= 0; i--) {
        const r = active[i];
        r.radius += r.speed;
        const progress = r.radius / r.maxRadius;
        const currentAlpha = r.alpha * (1 - progress);

        if (progress >= 1 || currentAlpha <= 0.01) {
          active.splice(i, 1);
          continue;
        }

        // Primary outer ring
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${rippleColor}, ${currentAlpha.toFixed(3)})`;
        ctx.lineWidth = r.lineWidth * (1 - progress * 0.5);
        ctx.stroke();

        // Concentric secondary ring
        if (r.radius > 14) {
          ctx.beginPath();
          ctx.arc(r.x, r.y, r.radius * 0.62, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${rippleColor}, ${(currentAlpha * 0.55).toFixed(3)})`;
          ctx.lineWidth = Math.max(0.75, r.lineWidth * 0.65);
          ctx.stroke();
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [useCanvas, inView, tabVisible, rippleColor]);

  const spawnRipple = useCallback(
    (x: number, y: number, strong: boolean) => {
      if (useCanvas) {
        if (ripplesRef.current.length > 24) {
          ripplesRef.current.shift();
        }
        ripplesRef.current.push({
          x,
          y,
          radius: strong ? 6 : 4,
          maxRadius: strong ? 155 : 92,
          alpha: strong ? 0.55 : 0.32,
          speed: strong ? 2.4 : 1.75,
          lineWidth: strong ? 2.2 : 1.4,
        });
      } else if (useCssFallback && strong) {
        const id = Date.now() + Math.random();
        setCssRipples((prev) => [...prev.slice(-4), { id, x, y }]);
        window.setTimeout(() => {
          setCssRipples((prev) => prev.filter((item) => item.id !== id));
        }, 750);
      }
    },
    [useCanvas, useCssFallback]
  );

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enabled || reducedMotion) return;
    const now = performance.now();
    if (now - lastMoveRef.current < 65) return;
    lastMoveRef.current = now;

    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    spawnRipple(e.clientX - rect.left, e.clientY - rect.top, false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!enabled || reducedMotion) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    spawnRipple(e.clientX - rect.left, e.clientY - rect.top, true);
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      className={`relative overflow-hidden ${className}`}
    >
      {useCanvas && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
      )}

      {useCssFallback &&
        cssRipples.map((r) => (
          <span
            key={r.id}
            aria-hidden="true"
            style={{ left: r.x, top: r.y, width: 160, height: 160 }}
            className="animate-css-ripple pointer-events-none absolute rounded-full border border-sky-400/60"
          />
        ))}

      <div className="relative z-10">{children}</div>
    </div>
  );
}
