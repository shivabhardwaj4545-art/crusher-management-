"use client";

import React, { useId, useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { motion } from "framer-motion";
import { useMotionSettings } from "../MotionProvider";
import { MOTION_EASINGS } from "../tokens";

export interface BubblyBarDatum {
  label: string;
  primary: number;
  secondary?: number;
}

export interface BubblyBarChartProps {
  data: BubblyBarDatum[];
  primaryLabel?: string;
  secondaryLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  /** Optional subtle ±1.5% idle breathing on live KPI mode */
  liveBreathing?: boolean;
  height?: number;
  valuePrefix?: string;
  valueSuffix?: string;
}

interface CustomBarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  fill?: string;
  gradientId: string;
  reducedMotion: boolean;
  liveWave: boolean;
}

function BubblyBarShape({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  index = 0,
  gradientId,
  reducedMotion,
  liveWave,
}: CustomBarShapeProps) {
  if (width <= 0 || height <= 0) return null;

  const radius = Math.min(width / 2, height / 2);

  const path = `
    M ${x},${y + height - radius}
    L ${x},${y + radius}
    Q ${x},${y} ${x + radius},${y}
    L ${x + width - radius},${y}
    Q ${x + width},${y} ${x + width},${y + radius}
    L ${x + width},${y + height - radius}
    Q ${x + width},${y + height} ${x + width - radius},${y + height}
    L ${x + radius},${y + height}
    Q ${x},${y + height} ${x},${y + height - radius}
    Z
  `;

  return (
    <motion.g
      initial={reducedMotion ? false : { scaleY: 0.25, opacity: 0.45 }}
      animate={
        reducedMotion
          ? { scaleY: 1, opacity: 1 }
          : liveWave
            ? {
                scaleY: [0.76, 1.04, 0.76],
                opacity: 1,
              }
            : { scaleY: 1, opacity: 1 }
      }
      transition={
        reducedMotion
          ? { duration: 0.1 }
          : liveWave
            ? {
                scaleY: {
                  duration: 1.45,
                  repeat: Infinity,
                  ease: "easeInOut",
                  delay: (index % 8) * 0.16,
                },
                opacity: { duration: 0.25 },
              }
            : {
                scaleY: {
                  ...MOTION_EASINGS.springBubbly,
                  delay: (index % 8) * 0.06,
                },
                opacity: { duration: 0.2 },
              }
      }
      style={{
        transformOrigin: `${x + width / 2}px ${y + height}px`,
      }}
    >
      <path d={path} fill={`url(#${gradientId})`} />
      {/* Subtle top bubble highlight */}
      <rect
        x={x + 2}
        y={y + 2}
        width={Math.max(0, width - 4)}
        height={Math.min(4, height / 3)}
        rx={2}
        fill="rgba(255,255,255,0.35)"
      />
    </motion.g>
  );
}

/**
 * Reusable <BubblyBarChart> built on Recharts + Framer Motion springs.
 * Bars grow from the baseline with a soft spring overshoot, rounded top caps,
 * smooth up/down dataset transitions, and optional live breathing.
 */
export function BubblyBarChart({
  data,
  primaryLabel = "Primary",
  secondaryLabel = "Comparison",
  primaryColor = "#0F766E",
  secondaryColor = "#1E293B",
  liveBreathing = true,
  height = 300,
  valuePrefix = "",
  valueSuffix = "",
}: BubblyBarChartProps) {
  const uid = useId().replace(/:/g, "");
  const { reducedMotion, lowEndDevice, tabVisible } = useMotionSettings();

  const hasSecondary = useMemo(
    () => data.some((d) => typeof d.secondary === "number"),
    [data]
  );

  const liveWave = liveBreathing && !reducedMotion && !lowEndDevice && tabVisible;

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 14, right: 12, left: 0, bottom: 4 }}
          barGap={6}
        >
          <defs>
            <linearGradient id={`grad-p-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#14B8A6" />
              <stop offset="100%" stopColor={primaryColor} />
            </linearGradient>
            <linearGradient id={`grad-s-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#334155" />
              <stop offset="100%" stopColor={secondaryColor} />
            </linearGradient>
          </defs>

          <CartesianGrid
            strokeDasharray="3 3"
            vertical={false}
            stroke="#E2E8F0"
          />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#64748B", fontSize: 12 }}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fill: "#64748B", fontSize: 12 }}
            tickFormatter={(v) => `${valuePrefix}${v}${valueSuffix}`}
          />
          <Tooltip
            cursor={{ fill: "rgba(14, 165, 233, 0.06)" }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              return (
                <div className="rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur">
                  <p className="mb-1 font-semibold text-slate-900">{label}</p>
                  {payload.map((entry) => (
                    <div
                      key={String(entry.dataKey)}
                      className="flex items-center justify-between gap-4 text-slate-600"
                    >
                      <span className="flex items-center gap-1.5">
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{
                            backgroundColor:
                              entry.dataKey === "primary"
                                ? primaryColor
                                : secondaryColor,
                          }}
                        />
                        {entry.name}
                      </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {valuePrefix}
                        {Number(entry.value).toLocaleString()}
                        {valueSuffix}
                      </span>
                    </div>
                  ))}
                </div>
              );
            }}
          />

          <Bar
            dataKey="primary"
            name={primaryLabel}
            isAnimationActive={!reducedMotion}
            animationDuration={650}
            shape={(props: unknown) => {
              const p = props as CustomBarShapeProps;
              return (
                <BubblyBarShape
                  {...p}
                  gradientId={`grad-p-${uid}`}
                  reducedMotion={reducedMotion}
                  liveWave={liveWave}
                />
              );
            }}
          />

          {hasSecondary && (
            <Bar
              dataKey="secondary"
              name={secondaryLabel}
              isAnimationActive={!reducedMotion}
              animationDuration={650}
              shape={(props: unknown) => {
                const p = props as CustomBarShapeProps;
                return (
                  <BubblyBarShape
                    {...p}
                    gradientId={`grad-s-${uid}`}
                    reducedMotion={reducedMotion}
                    liveWave={liveWave}
                  />
                );
              }}
            />
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
