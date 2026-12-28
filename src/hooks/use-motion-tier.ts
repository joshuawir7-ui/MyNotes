"use client";

import { usePerfTier, resolveEffectiveAttributes } from "@/lib/perf-tier";

export function useMotionTier() {
  const tierState = usePerfTier();
  const attrs = resolveEffectiveAttributes(tierState);
  const motion = attrs.fxMotion;
  return {
    motionTier: motion,
    durationScale: motion === "full" ? 1 : motion === "reduced" ? 0.6 : 0.35,
    enableStagger: motion === "full",
    isReduced: motion === "reduced",
    isMinimal: motion === "minimal",
  };
}

export function useMotion() {
  const tierState = usePerfTier();
  const attrs = resolveEffectiveAttributes(tierState);
  const motion = attrs.fxMotion;
  const durationScale = motion === "full" ? 1 : motion === "reduced" ? 0.6 : 0.35;
  const isMinimal = motion === "minimal";
  const allowBlur = attrs.tier === "high" && attrs.fxBlur === "on";
  const easeEnter = [0.22, 1, 0.36, 1] as const;

  return {
    motionTier: motion,
    durationScale,
    enableStagger: motion === "full",
    isReduced: motion === "reduced",
    isMinimal,
    allowBlur,
    d: (seconds: number) => seconds * durationScale,
    ease: {
      enter: easeEnter,
      exit: [0.4, 0, 1, 1] as const,
    },
    sheet: () => ({
      scrim: {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        transition: { duration: 0.2 * durationScale },
      },
      panel: {
        initial: isMinimal ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 12 },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: isMinimal ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 },
        transition: { duration: 0.24 * durationScale, ease: easeEnter },
      },
    }),
  };
}
