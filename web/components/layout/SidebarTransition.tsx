import { useCallback, useEffect, useRef, useState } from "react";

interface SidebarTransitionProps {
  visible: boolean;
  children: React.ReactNode;
}

const EXIT_TRANSITION_FALLBACK_MS = 320;

function getPrefersReducedMotion() {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function usePrefersReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(getPrefersReducedMotion);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;

    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = () => setReducedMotion(mediaQuery.matches);
    handleChange();
    mediaQuery.addEventListener?.("change", handleChange);
    return () => mediaQuery.removeEventListener?.("change", handleChange);
  }, []);

  return reducedMotion;
}

export default function SidebarTransition({ visible, children }: SidebarTransitionProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const [translatedIn, setTranslatedIn] = useState(visible);
  const rafRef = useRef<number | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const translatedInRef = useRef(visible);
  const visibleRef = useRef(visible);

  visibleRef.current = visible;

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current === null) return;
    window.clearTimeout(fallbackTimerRef.current);
    fallbackTimerRef.current = null;
  }, []);

  const settleHidden = useCallback(() => {
    if (visibleRef.current) return;
    clearFallbackTimer();
    setMounted(false);
  }, [clearFallbackTimer]);

  useEffect(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    clearFallbackTimer();

    if (visible) {
      setMounted(true);

      if (reducedMotion || translatedInRef.current) {
        translatedInRef.current = true;
        setTranslatedIn(true);
        return;
      }

      // Commit the single layout-width change first, then animate only the
      // compositor-friendly inner transform on the following frame.
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        if (!visibleRef.current) return;
        translatedInRef.current = true;
        setTranslatedIn(true);
      });
      return () => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };
    }

    const hadVisibleFrame = translatedInRef.current;
    translatedInRef.current = false;
    setTranslatedIn(false);

    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLElement && innerRef.current?.contains(activeElement)) {
      activeElement.blur();
    }

    // If the entrance frame never ran, there is no transform transition that
    // can finish the exit. Settle immediately instead of retaining the tree.
    if (reducedMotion || !hadVisibleFrame) {
      settleHidden();
      return;
    }

    fallbackTimerRef.current = window.setTimeout(
      settleHidden,
      EXIT_TRANSITION_FALLBACK_MS,
    );
  }, [clearFallbackTimer, reducedMotion, settleHidden, visible]);

  useEffect(() => () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    clearFallbackTimer();
  }, [clearFallbackTimer]);

  if (!mounted) return null;

  const handleTransitionFinish = (event: React.TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.propertyName !== "transform") return;
    settleHidden();
  };

  const handleTransitionCancel = (event: React.TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    settleHidden();
  };

  return (
    <div
      className="h-full min-w-0 shrink-0 overflow-hidden"
      data-state={visible ? "open" : "closed"}
      style={{ width: "auto" }}
    >
      <div
        ref={innerRef}
        aria-hidden={visible ? undefined : true}
        inert={!visible}
        className="h-full min-w-0"
        style={{
          transform: translatedIn ? "translate3d(0, 0, 0)" : "translate3d(-100%, 0, 0)",
          transition: reducedMotion
            ? "none"
            : "transform var(--dur-slow) var(--ease-out)",
          pointerEvents: visible ? "auto" : "none",
        }}
        onTransitionEnd={handleTransitionFinish}
        onTransitionCancel={handleTransitionCancel}
      >
        {children}
      </div>
    </div>
  );
}
