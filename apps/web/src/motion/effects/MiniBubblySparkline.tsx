"use client";

import React from "react";
import { motion } from "framer-motion";
import { MOTION_EASINGS, useMotionSettings } from "../index";

export type SparklineColor = "emerald" | "blue" | "amber" | "rose" | "purple";

const COLOR_MAP: Record<SparklineColor, { bar: string; muted: string }> = {
  emerald: { bar: "#10B981", muted: "#A7F3D0" },
  blue: { bar: "#0EA5E9", muted: "#BAE6FD" },
  amber: { bar: "#F59E0B", muted: "#FDE68A" },
  rose: { bar: "#F43F5E", muted: "#FECDD3" },
  purple: { bar: "#8B5CF6", muted: "#DDD6FE" },
};

export interface MiniBubblySparklineProps {
  values: number[];
  color?: SparklineColor;
  height?: number;
}

/**
 * Mini pill-bar sparkline matching modern KPI cards:
 * low values render as soft dots, higher values spring up as rounded pill bars.
 */
export function MiniBubblySparkline({
  values,
  color = "emerald",
  height = 36,
}: MiniBubblySparklineProps) {
  const { reducedMotion } = useMotionSettings();
  const max = Math.max(1, ...values);
  const palette = COLOR_MAP[color];

  return (
    <div
      aria-hidden="true"
      style={{ height }}
      className="flex items-end gap-[3px]"
    >
      {values.map((val, idx) => {
        const ratio = Math.max(0.14, Math.min(1, val / max));
        const barHeight = Math.max(5, Math.round(ratio * height));
        const isPeak = ratio > 0.55;

        return (
          <motion.span
            key={idx}
            initial={reducedMotion ? false : { scaleY: 0.2, opacity: 0.4 }}
            animate={{ scaleY: 1, opacity: 1 }}
            transition={
              reducedMotion
                ? { duration: 0.1 }
                : {
                    ...MOTION_EASINGS.springBubbly,
                    delay: idx * 0.03,
                  }
            }
            style={{
              width: 5,
              height: barHeight,
              backgroundColor: isPeak ? palette.bar : palette.muted,
              transformOrigin: "bottom center",
            }}
            className="inline-block rounded-full"
          />
        );
      })}
    </div>
  );
}
