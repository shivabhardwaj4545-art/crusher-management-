"use client";

import React from "react";
import { motion } from "framer-motion";
import { CountUpNumber, MOTION_DURATIONS, MOTION_EASINGS, useMotionSettings } from "@/motion";
import { SparkBars, type SparkTone } from "./spark-bars";

const TILE_STYLES: Record<SparkTone, string> = {
  emerald: "bg-emerald-50 text-emerald-600",
  blue: "bg-sky-50 text-sky-600",
  amber: "bg-amber-50 text-amber-600",
  rose: "bg-rose-50 text-rose-600",
  purple: "bg-violet-50 text-violet-600",
};

export interface KpiCardProps {
  title: string;
  value: number;
  prefix?: string;
  suffix?: string;
  sub?: string;
  deltaPct?: number;
  series: number[];
  tone: SparkTone;
  live?: boolean;
  index?: number;
  icon: React.ComponentType<{ className?: string }>;
  onClick?: () => void;
}

export function KpiCard({
  title,
  value,
  prefix = "",
  suffix = "",
  sub,
  deltaPct,
  series,
  tone,
  live = false,
  index = 0,
  icon: Icon,
  onClick,
}: KpiCardProps) {
  const { reducedMotion } = useMotionSettings();

  return (
    <motion.button
      type="button"
      onClick={onClick}
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={{
        duration: reducedMotion ? 0.1 : MOTION_DURATIONS.standard,
        delay: reducedMotion ? 0 : Math.min(index * 0.04, 0.24),
        ease: MOTION_EASINGS.easeOut,
      }}
      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-xs transition-shadow hover:shadow-md"
    >
      <div className="flex min-w-0 items-start gap-3">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TILE_STYLES[tone]}`}
        >
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            {title}
          </p>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-xl font-bold text-slate-900">
              <CountUpNumber prefix={prefix} value={value} suffix={suffix} />
            </span>
            {typeof deltaPct === "number" && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                  deltaPct >= 0
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-rose-50 text-rose-700"
                }`}
              >
                {deltaPct >= 0 ? "+" : ""}
                {deltaPct.toFixed(1)}%
              </span>
            )}
          </div>
          {sub && (
            <p className="mt-0.5 truncate text-[11px] text-slate-400">{sub}</p>
          )}
        </div>
      </div>

      <SparkBars series={series} tone={tone} live={live} />
    </motion.button>
  );
}
