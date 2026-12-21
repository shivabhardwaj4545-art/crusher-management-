import React from "react";

/**
 * Brand logo badge displaying the uploaded JB (Jadumoni / aiKODX) emblem.
 */
export function CrusherLogo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <img
      src="/jb-logo.jpg"
      alt="JB Brand Logo"
      className={`${className} rounded-full bg-white object-contain`}
    />
  );
}
