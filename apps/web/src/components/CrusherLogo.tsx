import React from "react";

/**
 * Brand logo badge displaying the official JB Groups emblem.
 */
export function CrusherLogo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <img
      src="/jb-logo.jpg"
      alt="JB Groups Logo"
      className={`${className} rounded-full bg-white object-contain`}
    />
  );
}
