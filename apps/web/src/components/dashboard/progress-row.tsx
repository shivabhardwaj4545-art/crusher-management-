"use client";

import React from "react";
import { motion } from "framer-motion";
import { MOTION_DURATIONS, MOTION_EASINGS, useMotionSettings } from "@/motion";

export interface ProgressRowProps {
  label: string;
  rightText: string;
  ratio: number; // 0..1+
  danger?: boolean;
  tone?: "teal" | "emerald";
}

export function ProgressRow({
  label,
  rightText,
  ratio,
  danger = false,
  tone = "teal",
}: ProgressRowProps) {
  const { reducedMotion } = useMotionSettings();
  const clamped = Math.max(0.04, Math.min(1, ratio));
  const barColor = danger
    ? "bg-rose-500"
    : tone === "emerald"
      ? "bg-teal-600"
      : "bg-teal-700";

  return (
    <div className="grid grid-cols-12 items-center gap-3 text-xs">
      <span className="col-span-5 truncate font-medium text-slate-700">
        {label}
      </span>
      <div className="col-span-4 h-2.5 overflow-hidden rounded-full bg-slate-100">
        <motion.div
          initial={reducedMotion ? false : { scaleX: 0 }}
          animate={{ scaleX: clamped }}
          transition={{
            duration: reducedMotion ? 0.1 : MOTION_DURATIONS.chart,
            ease: MOTION_EASINGS.easeOut,
          }}
          style={{ transformOrigin: "left center" }}
          className={`h-full w-full rounded-full ${barColor}`}
        />
      </div>
      <span
        className={`col-span-3 text-right font-mono font-semibold ${
          danger ? "text-rose-600" : "text-slate-800"
        }`}
      >
        {rightText}
      </span>
    </div>
  );
}
