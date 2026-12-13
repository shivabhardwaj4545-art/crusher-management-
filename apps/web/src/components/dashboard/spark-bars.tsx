"use client";

import React from "react";
import { motion } from "framer-motion";
import { MOTION_EASINGS, useMotionSettings } from "@/motion";

export type SparkTone = "emerald" | "blue" | "amber" | "rose" | "purple";

const TONE_COLORS: Record<SparkTone, { active: string; dot: string }> = {
  emerald: { active: "#10B981", dot: "#A7F3D0" },
  blue: { active: "#0EA5E9", dot: "#BAE6FD" },
  amber: { active: "#F59E0B", dot: "#FDE68A" },
  rose: { active: "#F43F5E", dot: "#FECDD3" },
  purple: { active: "#8B5CF6", dot: "#DDD6FE" },
};

export interface SparkBarsProps {
  series: number[];
  tone?: SparkTone;
  live?: boolean;
  height?: number;
}

/**
 * 10-day mini sparkbar graph:
 * - Empty (0) days render as soft dots.
 * - Days with data spring up as rounded pill bars.
 * - Newest bar pulses only when `live` is true.
 */
export function SparkBars({
  series,
  tone = "emerald",
  live = false,
  height = 36,
}: SparkBarsProps) {
  const { reducedMotion } = useMotionSettings();
  const values = series.length > 0 ? series : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const max = Math.max(1, ...values);
  const palette = TONE_COLORS[tone];

  return (
    <div
      aria-hidden="true"
      style={{ height }}
      className="flex items-end gap-[3px]"
    >
      {values.map((val, idx) => {
        const isNewest = idx === values.length - 1;
        const isZero = val <= 0;
        const targetH = isZero
          ? 5
          : Math.max(8, Math.round((val / max) * height));

        return (
          <motion.span
            key={idx}
            initial={reducedMotion ? false : { height: 5, opacity: 0.4 }}
            animate={
              reducedMotion
                ? { height: targetH, opacity: 1 }
                : !isZero
                  ? {
                      height: [
                        Math.max(8, Math.round(targetH * 0.55)),
                        targetH,
                        Math.max(8, Math.round(targetH * 0.55)),
                      ],
                      opacity: live && isNewest ? [1, 0.72, 1] : 1,
                    }
                  : { height: targetH, opacity: 1 }
            }
            transition={
              reducedMotion
                ? { duration: 0.1 }
                : !isZero
                  ? {
                      height: {
                        duration: 1.35,
                        repeat: Infinity,
                        ease: "easeInOut",
                        delay: idx * 0.12,
                      },
                      opacity: { duration: 1.35, repeat: Infinity },
                    }
                  : {
                      ...MOTION_EASINGS.springBubbly,
                      delay: idx * 0.04,
                    }
            }
            style={{
              width: 5,
              backgroundColor: isZero ? palette.dot : palette.active,
            }}
            className="inline-block rounded-full"
          />
        );
      })}
    </div>
  );
}
