/**
 * Central Motion & Visual Effects Design System Tokens
 * Palette: Navy, White, Neutral Grey + one accent (#0EA5E9) for live/active states.
 * All animations strictly use `transform` and `opacity` to avoid layout thrashing.
 */

export const MOTION_PALETTE = {
  navy: "#0B1426",
  navySoft: "#13223F",
  white: "#FFFFFF",
  greyLight: "#F4F6F9",
  greyMid: "#64748B",
  greyDark: "#1E293B",
  accent: "#0EA5E9",
  accentLight: "#38BDF8",
} as const;

export const MOTION_DURATIONS = {
  /** Micro interactions: hover, tap, badge pop (120–180 ms) */
  micro: 0.15,
  /** Standard UI transitions: cards, drawers, tabs (200–300 ms) */
  standard: 0.25,
  /** Chart & data transitions (600–900 ms) */
  chart: 0.75,
} as const;

export const MOTION_EASINGS = {
  easeOut: [0.22, 1, 0.36, 1] as const,
  springSoft: {
    type: "spring" as const,
    stiffness: 260,
    damping: 24,
    mass: 0.9,
  },
  springBubbly: {
    type: "spring" as const,
    stiffness: 320,
    damping: 16,
    mass: 0.8,
  },
};
