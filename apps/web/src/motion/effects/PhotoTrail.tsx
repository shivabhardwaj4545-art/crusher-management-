"use client";

import React, { useCallback, useEffect, useRef } from "react";
import { useMotionSettings } from "../MotionProvider";

export const DEFAULT_TRAIL_IMAGES = [
  "/photos/photo-1.svg",
  "/photos/photo-2.svg",
  "/photos/photo-3.svg",
  "/photos/photo-4.svg",
  "/photos/photo-5.svg",
  "/photos/photo-6.svg",
  "/photos/photo-7.svg",
  "/photos/photo-8.svg",
];

interface PoolSlot {
  el: HTMLDivElement | null;
  img: HTMLImageElement | null;
  active: boolean;
  bornAt: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
}

export interface PhotoTrailProps {
  /** Curated or custom image URLs */
  images?: string[];
  /** Minimum pointer travel distance (px) before spawning next image */
  thresholdPx?: number;
  /** Maximum live pooled elements (default 8) */
  maxActive?: number;
  /** Lifetime of each trail photo in ms */
  lifetimeMs?: number;
  /** Width of each trail card in px */
  cardWidth?: number;
  /** Height of each trail card in px */
  cardHeight?: number;
  /** Manual enable toggle */
  enabled?: boolean;
  /** Children rendered inside the interactive area */
  children?: React.ReactNode;
  className?: string;
}

/**
 * Cursor-following image trail using an object pool (capped at maxActive)
 * and transform/opacity-only rAF updates for 60fps performance.
 * Automatically disabled on touch devices, reduced-motion, and low-end devices.
 */
export function PhotoTrail({
  images = DEFAULT_TRAIL_IMAGES,
  thresholdPx = 56,
  maxActive = 8,
  lifetimeMs = 950,
  cardWidth = 136,
  cardHeight = 170,
  enabled = true,
  children,
  className = "",
}: PhotoTrailProps) {
  const { heavyEffectsAllowed, isTouchDevice } = useMotionSettings();
  const isActive = enabled && heavyEffectsAllowed && !isTouchDevice && images.length > 0;

  const containerRef = useRef<HTMLDivElement>(null);
  const poolRef = useRef<PoolSlot[]>([]);
  const cursorSlotRef = useRef(0);
  const imageIndexRef = useRef(0);
  const lastSpawnRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef<number>(0);

  // Lazy-preload curated images once active
  useEffect(() => {
    if (!isActive) return;
    images.forEach((src) => {
      const pre = new Image();
      pre.src = src;
    });
  }, [images, isActive]);

  // Animation loop for pooled slots
  useEffect(() => {
    if (!isActive) {
      poolRef.current.forEach((slot) => {
        if (slot.el) slot.el.style.opacity = "0";
        slot.active = false;
      });
      return;
    }

    const animate = (now: number) => {
      const slots = poolRef.current;
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        if (!slot.active || !slot.el) continue;

        const age = now - slot.bornAt;
        if (age >= lifetimeMs) {
          slot.active = false;
          slot.el.style.opacity = "0";
          continue;
        }

        const t = age / lifetimeMs;
        // Scale in quickly (0 -> 0.18), then gently settle and fade out
        const scale = t < 0.18 ? 0.55 + (t / 0.18) * 0.45 : 1 - (t - 0.18) * 0.14;
        const opacity = t < 0.15 ? t / 0.15 : Math.max(0, 1 - (t - 0.15) / 0.85);
        const dx = slot.x + slot.vx * t * 28;
        const dy = slot.y + slot.vy * t * 28 + t * 14;

        slot.el.style.opacity = opacity.toFixed(3);
        slot.el.style.transform = `translate3d(${dx - cardWidth / 2}px, ${
          dy - cardHeight / 2
        }px, 0) scale(${scale.toFixed(3)}) rotate(${slot.rotation.toFixed(1)}deg)`;
      }

      rafRef.current = requestAnimationFrame(animate);
    };

    rafRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafRef.current);
  }, [isActive, lifetimeMs, cardWidth, cardHeight]);

  const spawnAt = useCallback(
    (x: number, y: number, vx: number, vy: number) => {
      const slots = poolRef.current;
      if (slots.length === 0) return;

      const idx = cursorSlotRef.current % slots.length;
      cursorSlotRef.current += 1;

      const slot = slots[idx];
      if (!slot || !slot.el || !slot.img) return;

      const src = images[imageIndexRef.current % images.length];
      imageIndexRef.current += 1;

      slot.img.src = src;
      slot.active = true;
      slot.bornAt = performance.now();
      slot.x = x;
      slot.y = y;
      slot.vx = Math.max(-1.5, Math.min(1.5, vx));
      slot.vy = Math.max(-1.5, Math.min(1.5, vy));
      slot.rotation = (Math.random() - 0.5) * 14;
      slot.el.style.zIndex = String(10 + (cursorSlotRef.current % 50));
    },
    [images]
  );

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isActive || e.pointerType === "touch") return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const last = lastSpawnRef.current;

    if (!last) {
      lastSpawnRef.current = { x, y };
      spawnAt(x, y, 0, 0);
      return;
    }

    const dx = x - last.x;
    const dy = y - last.y;
    const dist = Math.hypot(dx, dy);

    if (dist >= thresholdPx) {
      lastSpawnRef.current = { x, y };
      spawnAt(x, y, dx / dist, dy / dist);
    }
  };

  const handlePointerLeave = () => {
    lastSpawnRef.current = null;
  };

  const slotIndices = Array.from({ length: maxActive }, (_, i) => i);

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`relative overflow-hidden ${className}`}
    >
      {/* Pooled Trail Layer */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        {slotIndices.map((i) => (
          <div
            key={i}
            ref={(el) => {
              if (!poolRef.current[i]) {
                poolRef.current[i] = {
                  el,
                  img: null,
                  active: false,
                  bornAt: 0,
                  x: 0,
                  y: 0,
                  vx: 0,
                  vy: 0,
                  rotation: 0,
                };
              } else {
                poolRef.current[i].el = el;
              }
            }}
            style={{
              width: cardWidth,
              height: cardHeight,
              opacity: 0,
              willChange: "transform, opacity",
            }}
            className="absolute top-0 left-0 overflow-hidden rounded-xl border border-white/25 bg-slate-900 shadow-2xl"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={(img) => {
                if (poolRef.current[i]) {
                  poolRef.current[i].img = img;
                }
              }}
              src={images[i % images.length]}
              alt=""
              draggable={false}
              className="h-full w-full object-cover select-none"
            />
          </div>
        ))}
      </div>

      {/* Foreground Content */}
      <div className="relative z-20">{children}</div>
    </div>
  );
}
