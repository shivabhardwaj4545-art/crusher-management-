"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { MotionConfig } from "framer-motion";

interface MotionContextValue {
  /** True if motion should be reduced (OS preference unless user explicitly overrides) */
  reducedMotion: boolean;
  /** User-controlled global motion toggle */
  userMotionEnabled: boolean;
  setUserMotionEnabled: (enabled: boolean) => void;
  /** Detected or simulated low-end hardware */
  lowEndDevice: boolean;
  simulateLowEnd: boolean;
  setSimulateLowEnd: (sim: boolean) => void;
  /** True if device has coarse/touch primary pointer */
  isTouchDevice: boolean;
  /** True when document tab is visible */
  tabVisible: boolean;
  /** Convenience flag: heavy canvas/trail effects are allowed */
  heavyEffectsAllowed: boolean;
}

const MotionContext = createContext<MotionContextValue | null>(null);

export function MotionProvider({ children }: { children: React.ReactNode }) {
  const [osReducedMotion, setOsReducedMotion] = useState(false);
  const [userOverride, setUserOverride] = useState<boolean | null>(null);
  const [hardwareLowEnd, setHardwareLowEnd] = useState(false);
  const [simulateLowEnd, setSimulateLowEnd] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setOsReducedMotion(mq.matches);
    const onMqChange = (e: MediaQueryListEvent) => setOsReducedMotion(e.matches);
    mq.addEventListener("change", onMqChange);

    const touchMq = window.matchMedia("(pointer: coarse)");
    setIsTouchDevice(touchMq.matches);
    const onTouchChange = (e: MediaQueryListEvent) => setIsTouchDevice(e.matches);
    touchMq.addEventListener("change", onTouchChange);

    const cores = navigator.hardwareConcurrency ?? 4;
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    setHardwareLowEnd(cores <= 2 || mem <= 2);

    const onVisibility = () => setTabVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      mq.removeEventListener("change", onMqChange);
      touchMq.removeEventListener("change", onTouchChange);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const userMotionEnabled =
    userOverride !== null ? userOverride : true;
  const reducedMotion = !userMotionEnabled;
  const lowEndDevice = hardwareLowEnd || simulateLowEnd;
  const heavyEffectsAllowed = !reducedMotion && !lowEndDevice && tabVisible;

  const value = useMemo<MotionContextValue>(
    () => ({
      reducedMotion,
      userMotionEnabled,
      setUserMotionEnabled: (enabled: boolean) => setUserOverride(enabled),
      lowEndDevice,
      simulateLowEnd,
      setSimulateLowEnd,
      isTouchDevice,
      tabVisible,
      heavyEffectsAllowed,
    }),
    [
      reducedMotion,
      userMotionEnabled,
      lowEndDevice,
      simulateLowEnd,
      isTouchDevice,
      tabVisible,
      heavyEffectsAllowed,
    ]
  );

  return (
    <MotionContext.Provider value={value}>
      <MotionConfig reducedMotion={reducedMotion ? "always" : "never"}>
        {children}
      </MotionConfig>
    </MotionContext.Provider>
  );
}

export function useMotionSettings() {
  const ctx = useContext(MotionContext);
  if (!ctx) {
    throw new Error("useMotionSettings must be used inside MotionProvider");
  }
  return ctx;
}
