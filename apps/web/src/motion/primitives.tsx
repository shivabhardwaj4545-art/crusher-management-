"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useMotionSettings } from "./MotionProvider";
import { MOTION_DURATIONS, MOTION_EASINGS } from "./tokens";

interface MotionCardProps {
  children: React.ReactNode;
  className?: string;
  index?: number;
}

/** Staggered entrance card using transform + opacity only */
export function MotionCard({
  children,
  className = "",
  index = 0,
}: MotionCardProps) {
  const { reducedMotion } = useMotionSettings();

  return (
    <motion.div
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.985 }}
      animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      transition={{
        duration: reducedMotion ? 0.12 : MOTION_DURATIONS.standard,
        delay: reducedMotion ? 0 : Math.min(index * 0.05, 0.3),
        ease: MOTION_EASINGS.easeOut,
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

interface CountUpNumberProps {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  durationMs?: number;
}

/** Smooth count-up KPI number; snaps immediately when reducedMotion is active */
export function CountUpNumber({
  value,
  prefix = "",
  suffix = "",
  decimals = 0,
  durationMs = 650,
}: CountUpNumberProps) {
  const { reducedMotion } = useMotionSettings();
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    if (reducedMotion) {
      prevRef.current = value;
      setDisplay(value);
      return;
    }

    const startVal = prevRef.current;
    const diff = value - startVal;
    if (diff === 0) return;

    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / durationMs, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(startVal + diff * eased);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = value;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs, reducedMotion]);

  return (
    <span>
      {prefix}
      {display.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
      {suffix}
    </span>
  );
}

/** Live accent pulse indicator */
export function LivePulseDot({ active = true }: { active?: boolean }) {
  const { reducedMotion } = useMotionSettings();

  return (
    <span className="relative inline-flex h-2.5 w-2.5 items-center justify-center">
      {active && !reducedMotion && (
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75" />
      )}
      <span
        className={`relative inline-flex h-2 w-2 rounded-full ${
          active ? "bg-sky-500" : "bg-slate-400"
        }`}
      />
    </span>
  );
}

interface RippleButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary";
}

interface ClickRipple {
  id: number;
  x: number;
  y: number;
  size: number;
}

/** Primary/secondary button with subtle Material-style click ripple */
export function RippleButton({
  children,
  className = "",
  variant = "primary",
  onClick,
  ...props
}: RippleButtonProps) {
  const { reducedMotion } = useMotionSettings();
  const [ripples, setRipples] = useState<ClickRipple[]>([]);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!reducedMotion) {
      const rect = e.currentTarget.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 2;
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const id = Date.now() + Math.random();
      setRipples((prev) => [...prev.slice(-4), { id, x, y, size }]);
      window.setTimeout(() => {
        setRipples((prev) => prev.filter((r) => r.id !== id));
      }, 750);
    }
    onClick?.(e);
  };

  const baseStyles =
    variant === "primary"
      ? "bg-[#0B1426] text-white hover:bg-[#13223F] border border-[#1E293B]"
      : "bg-white text-[#0F172A] hover:bg-slate-50 border border-slate-200";

  return (
    <button
      {...props}
      onClick={handleClick}
      className={`relative overflow-hidden rounded-lg px-4 py-2 text-sm font-medium transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${baseStyles} ${className}`}
    >
      <span className="relative z-10 inline-flex items-center gap-2">
        {children}
      </span>
      {ripples.map((r) => (
        <span
          key={r.id}
          aria-hidden="true"
          style={{
            left: r.x,
            top: r.y,
            width: r.size,
            height: r.size,
          }}
          className="animate-css-ripple pointer-events-none absolute rounded-full bg-sky-400/35"
        />
      ))}
    </button>
  );
}

/** Transform-only skeleton shimmer placeholder */
export function SkeletonShimmer({ className = "h-6 w-full" }: { className?: string }) {
  return (
    <div
      className={`skeleton-shimmer relative overflow-hidden rounded-md bg-slate-200/80 ${className}`}
    />
  );
}
