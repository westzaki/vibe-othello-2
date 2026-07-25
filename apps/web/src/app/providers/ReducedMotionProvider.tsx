import { createContext, useContext, useEffect, useState } from "react";
import type { PropsWithChildren } from "react";

export const REDUCED_MOTION_MEDIA_QUERY = "(prefers-reduced-motion: reduce)";

const ReducedMotionContext = createContext(false);

export function ReducedMotionProvider({ children }: PropsWithChildren) {
  const [reducedMotion, setReducedMotion] = useState(readReducedMotion);

  useEffect(() => {
    const mediaQuery = reducedMotionMediaQuery();
    if (mediaQuery === null) {
      return;
    }

    const updatePreference = () => setReducedMotion(mediaQuery.matches);
    updatePreference();
    mediaQuery.addEventListener("change", updatePreference);
    return () => mediaQuery.removeEventListener("change", updatePreference);
  }, []);

  return (
    <ReducedMotionContext value={reducedMotion}>
      {children}
    </ReducedMotionContext>
  );
}

export function useReducedMotion(): boolean {
  return useContext(ReducedMotionContext);
}

function readReducedMotion(): boolean {
  return reducedMotionMediaQuery()?.matches ?? false;
}

function reducedMotionMediaQuery(): MediaQueryList | null {
  return typeof window === "undefined" || typeof window.matchMedia !== "function"
    ? null
    : window.matchMedia(REDUCED_MOTION_MEDIA_QUERY);
}
