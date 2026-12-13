import React from "react";

/**
 * Detailed Stone Crusher Machine emblem:
 * Feed hopper, heavy jaw/cone chamber, flywheel/rotor, and discharge conveyor.
 */
export function CrusherLogo({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Steel Support Frame */}
      <path
        d="M6 34H34M9 34V18M31 34V22"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      {/* Feed Hopper */}
      <path
        d="M5 7H23L19.5 15H8.5L5 7Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Jaw / Crushing Chamber */}
      <rect
        x="8"
        y="15"
        width="12"
        height="10"
        rx="2"
        fill="currentColor"
        fillOpacity="0.25"
        stroke="currentColor"
        strokeWidth="2"
      />
      {/* Flywheel */}
      <circle
        cx="14"
        cy="20"
        r="2.6"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      {/* Discharge Conveyor Belt */}
      <path
        d="M19 25L33 17"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      {/* Crushed Aggregate Pile */}
      <path
        d="M27 34L31.5 28L36 34H27Z"
        fill="currentColor"
        fillOpacity="0.85"
      />
      <circle cx="33.5" cy="23.5" r="1.4" fill="currentColor" />
      <circle cx="35.5" cy="25.5" r="1.1" fill="currentColor" opacity="0.75" />
    </svg>
  );
}
