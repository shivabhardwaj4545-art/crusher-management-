import React from "react";

/**
 * Brand logo badge displaying the official JB Electronics emblem.
 */
export function CrusherLogo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <img
      src="/jb-logo.jpg"
      alt="JB Electronics Logo"
      className={`${className} rounded-full bg-white object-contain`}
    />
  );
}
