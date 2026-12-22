"use client";

import React, { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Activity,
  BarChart3,
  Cpu,
  Droplets,
  Images,
  Sliders,
  Upload,
} from "lucide-react";
import { CrusherLogo } from "@/components/CrusherLogo";
import {
  CountUpNumber,
  LivePulseDot,
  MotionCard,
  RippleButton,
  SkeletonShimmer,
  useMotionSettings,
} from "@/motion";
import { DEFAULT_TRAIL_IMAGES } from "@/motion/effects/PhotoTrail";
import type { BubblyBarDatum } from "@/motion/effects/BubblyBarChart";

// Lazy-load heavy visual effects off the critical path
const PhotoTrail = dynamic(
  () => import("@/motion/effects/PhotoTrail").then((m) => m.PhotoTrail),
  { ssr: false }
);

const PondRipple = dynamic(
  () => import("@/motion/effects/PondRipple").then((m) => m.PondRipple),
  { ssr: false }
);

const BubblyBarChart = dynamic(
  () => import("@/motion/effects/BubblyBarChart").then((m) => m.BubblyBarChart),
  {
    ssr: false,
    loading: () => <SkeletonShimmer className="h-[300px] w-full rounded-xl" />,
  }
);

const DATASETS: Record<string, BubblyBarDatum[]> = {
  monthly: [
    { label: "Jan", primary: 42, secondary: 28 },
    { label: "Feb", primary: 58, secondary: 34 },
    { label: "Mar", primary: 49, secondary: 41 },
    { label: "Apr", primary: 76, secondary: 48 },
    { label: "May", primary: 88, secondary: 52 },
    { label: "Jun", primary: 67, secondary: 59 },
  ],
  studio: [
    { label: "Trail", primary: 94, secondary: 62 },
    { label: "Ripple", primary: 86, secondary: 54 },
    { label: "Springs", primary: 91, secondary: 70 },
    { label: "Charts", primary: 79, secondary: 49 },
    { label: "Cards", primary: 84, secondary: 58 },
  ],
  seasonal: [
    { label: "Q1", primary: 52, secondary: 39 },
    { label: "Q2", primary: 74, secondary: 46 },
    { label: "Q3", primary: 63, secondary: 51 },
    { label: "Q4", primary: 95, secondary: 64 },
  ],
};

export function MotionStudio() {
  const {
    reducedMotion,
    userMotionEnabled,
    setUserMotionEnabled,
    lowEndDevice,
    simulateLowEnd,
    setSimulateLowEnd,
    isTouchDevice,
  } = useMotionSettings();

  const [trailEnabled, setTrailEnabled] = useState(true);
  const [rippleEnabled, setRippleEnabled] = useState(true);
  const [thresholdPx, setThresholdPx] = useState(56);
  const [lifetimeMs, setLifetimeMs] = useState(950);
  const [customImages, setCustomImages] = useState<string[]>([]);

  const [datasetKey, setDatasetKey] = useState<keyof typeof DATASETS>("monthly");
  const [chartData, setChartData] = useState<BubblyBarDatum[]>(DATASETS.monthly);
  const [liveBreathing, setLiveBreathing] = useState(true);

  const activeImages = useMemo(
    () => (customImages.length > 0 ? customImages : DEFAULT_TRAIL_IMAGES),
    [customImages]
  );

  const handleDatasetSwitch = (key: keyof typeof DATASETS) => {
    setDatasetKey(key);
    setChartData(DATASETS[key]);
  };

  const handleUploadImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const urls = Array.from(files)
      .slice(0, 12)
      .map((f) => URL.createObjectURL(f));
    setCustomImages(urls);
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900">
      {/* Top Navigation & Accessibility Controls */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="flex w-full flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-950 text-teal-300 shadow-sm">
              <CrusherLogo className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-tight text-slate-900">
                  JB Electronics Motion Studio
                </h1>
                <LivePulseDot active={!reducedMotion} />
              </div>
              <p className="text-xs text-slate-500">
                Cursor Trail · Pond Ripple · Bubbly Bars · Smooth Motion
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setUserMotionEnabled(reducedMotion)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                !reducedMotion
                  ? "border-teal-200 bg-teal-50 text-teal-800"
                  : "border-slate-200 bg-slate-100 text-slate-700"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Motion: {reducedMotion ? "Reduced (Click to Enable)" : "On"}
            </button>

            <button
              type="button"
              onClick={() => setSimulateLowEnd(!simulateLowEnd)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                lowEndDevice
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              {lowEndDevice ? "Low-End Mode" : "Standard HW"}
            </button>

            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-600"
            >
              ERP Sign In
            </Link>
          </div>
        </div>
      </header>

      <main className="w-full space-y-8 px-4 py-6 sm:px-8">
        {/* 1. Hero Interactive Canvas: Photo Trail + Pond Ripple */}
        <MotionCard index={0}>
          <section className="overflow-hidden rounded-2xl border border-teal-900/40 bg-gradient-to-br from-[#042F2E] via-[#0B1426] to-[#115E59] text-white shadow-xl">
            <PondRipple enabled={rippleEnabled} rippleColor="45, 212, 191" className="min-h-[420px]">
              <PhotoTrail
                enabled={trailEnabled}
                images={activeImages}
                thresholdPx={thresholdPx}
                lifetimeMs={lifetimeMs}
                className="flex min-h-[420px] flex-col justify-between p-6 sm:p-10"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-sky-300 backdrop-blur">
                    <LivePulseDot active={trailEnabled && !reducedMotion} />
                    Move cursor across stage · Click for water ripple
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTrailEnabled((v) => !v)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        trailEnabled
                          ? "bg-teal-600 text-white"
                          : "bg-white/10 text-slate-300 hover:bg-white/15"
                      }`}
                    >
                      Photo Trail: {trailEnabled ? "On" : "Off"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRippleEnabled((v) => !v)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        rippleEnabled
                          ? "bg-teal-600 text-white"
                          : "bg-white/10 text-slate-300 hover:bg-white/15"
                      }`}
                    >
                      Pond Ripple: {rippleEnabled ? "On" : "Off"}
                    </button>
                  </div>
                </div>

                <div className="my-10 max-w-xl space-y-4">
                  <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
                    Fluid motion that feels alive without hurting speed.
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
                    Object-pooled cursor photo trails, canvas water ripples with
                    automatic off-screen pausing, and spring-loaded bubbly bar
                    charts — all respecting{" "}
                    <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs text-sky-300">
                      prefers-reduced-motion
                    </code>
                    .
                  </p>
                  {isTouchDevice && (
                    <p className="text-xs text-sky-300">
                      Touch device detected: cursor Photo Trail is automatically
                      disabled for clean scrolling.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-white/20">
                    <Upload className="h-3.5 w-3.5 text-sky-300" />
                    Use Your Own Photos
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleUploadImages}
                      className="hidden"
                    />
                  </label>

                  {customImages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCustomImages([])}
                      className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-300 hover:bg-white/10"
                    >
                      Reset Curated Set
                    </button>
                  )}
                </div>
              </PhotoTrail>
            </PondRipple>
          </section>
        </MotionCard>

        {/* 2. KPI Strip with Count-Up Numbers */}
        <div className="grid gap-4 sm:grid-cols-3">
          <MotionCard
            index={1}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Target Frame Rate</span>
              <Activity className="h-4 w-4 text-sky-500" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              <CountUpNumber value={reducedMotion ? 0 : 60} suffix=" fps" />
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Transform & opacity only — zero layout thrashing
            </p>
          </MotionCard>

          <MotionCard
            index={2}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Pooled Trail Slots</span>
              <Images className="h-4 w-4 text-sky-500" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              <CountUpNumber value={activeImages.length} suffix=" photos" />
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Capped at 8 live DOM nodes via object pooling
            </p>
          </MotionCard>

          <MotionCard
            index={3}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Spawn Threshold</span>
              <Sliders className="h-4 w-4 text-sky-500" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">
              <CountUpNumber value={thresholdPx} suffix=" px" />
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Fade lifetime: {lifetimeMs} ms
            </p>
          </MotionCard>
        </div>

        {/* 3. Bubbly Bars Up & Down + Trail Tuning */}
        <div className="grid gap-6 lg:grid-cols-3">
          <MotionCard
            index={4}
            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
                  <BarChart3 className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Bubbly Bars Up & Down
                  </h3>
                  <p className="text-xs text-slate-500">
                    Spring overshoot growth, smooth dataset transitions & idle
                    breathing
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(Object.keys(DATASETS) as Array<keyof typeof DATASETS>).map(
                  (key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleDatasetSwitch(key)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                        datasetKey === key
                          ? "bg-teal-700 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {key}
                    </button>
                  )
                )}
              </div>
            </div>

            <BubblyBarChart
              data={chartData}
              primaryLabel="Active Velocity"
              secondaryLabel="Baseline"
              liveBreathing={liveBreathing}
              valueSuffix="%"
              height={290}
            />

            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
              <span>Hover any bar for exact tooltip values</span>
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={liveBreathing}
                  onChange={(e) => setLiveBreathing(e.target.checked)}
                  className="accent-sky-500"
                />
                Live Breathing (±1.5%)
              </label>
            </div>
          </MotionCard>

          {/* Trail Tuning & Standalone Pond Ripple */}
          <div className="space-y-6">
            <MotionCard
              index={5}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <div className="mb-4 flex items-center gap-2">
                <Sliders className="h-4 w-4 text-sky-500" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Photo Trail Controls
                </h3>
              </div>

              <div className="space-y-4">
                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-slate-600">Spawn Distance</span>
                    <span className="font-mono font-medium text-slate-900">
                      {thresholdPx}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={24}
                    max={120}
                    value={thresholdPx}
                    onChange={(e) => setThresholdPx(Number(e.target.value))}
                    className="w-full accent-sky-500"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-slate-600">Fade Lifetime</span>
                    <span className="font-mono font-medium text-slate-900">
                      {lifetimeMs}ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={400}
                    max={1800}
                    step={50}
                    value={lifetimeMs}
                    onChange={(e) => setLifetimeMs(Number(e.target.value))}
                    className="w-full accent-sky-500"
                  />
                </div>
              </div>
            </MotionCard>

            <MotionCard
              index={6}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-[#0F1C36] text-white shadow-sm"
            >
              <PondRipple enabled={rippleEnabled} className="p-6">
                <div className="flex items-center gap-2 text-sky-300">
                  <Droplets className="h-4 w-4" />
                  <h3 className="text-sm font-semibold text-white">
                    Isolated Pond Ripple
                  </h3>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">
                  Move or click inside this panel to test concentric canvas
                  ripples (or CSS ripple fallback in Low-End Mode).
                </p>
                <div className="mt-4">
                  <RippleButton
                    variant="secondary"
                    className="text-xs"
                    onClick={() => {}}
                  >
                    Tactile Click Ripple
                  </RippleButton>
                </div>
              </PondRipple>
            </MotionCard>
          </div>
        </div>
      </main>
    </div>
  );
}
