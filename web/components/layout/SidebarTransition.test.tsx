import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SidebarTransition from "./SidebarTransition";

type MediaQueryListener = (event: MediaQueryListEvent) => void;

function installMatchMedia(reducedMotion = false) {
  const listeners = new Set<MediaQueryListener>();
  let matches = reducedMotion;
  const mediaQuery = {
    get matches() {
      return matches;
    },
    media: "(prefers-reduced-motion: reduce)",
    onchange: null,
    addEventListener: (_type: string, listener: MediaQueryListener) => listeners.add(listener),
    removeEventListener: (_type: string, listener: MediaQueryListener) => listeners.delete(listener),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  } as unknown as MediaQueryList;

  vi.stubGlobal("matchMedia", vi.fn(() => mediaQuery));
  return {
    setMatches(next: boolean) {
      matches = next;
      listeners.forEach((listener) => listener({ matches } as MediaQueryListEvent));
    },
  };
}

function getTransitionParts(container: HTMLElement) {
  const outer = container.firstElementChild as HTMLElement;
  const inner = outer.firstElementChild as HTMLElement;
  return { outer, inner };
}

describe("SidebarTransition", () => {
  beforeEach(() => {
    installMatchMedia();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("does not mount children before the first reveal", () => {
    render(
      <SidebarTransition visible={false}>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );

    expect(screen.queryByTestId("sidebar-body")).toBeNull();
  });

  it("animates the inner transform without a per-frame layout transition", () => {
    const { container } = render(
      <SidebarTransition visible>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    const { outer, inner } = getTransitionParts(container);

    expect(screen.getByTestId("sidebar-body")).toBeInTheDocument();
    expect(outer).toHaveStyle({ width: "auto" });
    expect(outer.style.transition).toBe("");
    expect(inner.style.transition).toContain("transform");
    expect(inner.style.transform).toBe("translate3d(0, 0, 0)");
  });

  it("keeps children mounted during exit and unmounts after the transform ends", () => {
    const { rerender, container } = render(
      <SidebarTransition visible>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    rerender(
      <SidebarTransition visible={false}>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    const { outer, inner } = getTransitionParts(container);

    expect(screen.getByTestId("sidebar-body")).toBeInTheDocument();
    expect(outer).toHaveStyle({ width: "auto" });
    expect(inner).toHaveAttribute("aria-hidden", "true");
    expect(inner).toHaveAttribute("inert");
    expect(inner).toHaveStyle({
      pointerEvents: "none",
      transform: "translate3d(-100%, 0, 0)",
      visibility: "visible",
    });

    act(() => {
      fireEvent.transitionEnd(inner, { propertyName: "transform" });
    });

    expect(screen.queryByTestId("sidebar-body")).toBeNull();
    expect(container.firstElementChild).toBeNull();
  });

  it("settles a cancelled exit transition", () => {
    const { rerender, container } = render(
      <SidebarTransition visible>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    rerender(
      <SidebarTransition visible={false}>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    const { inner } = getTransitionParts(container);

    act(() => {
      fireEvent.transitionCancel(inner, { propertyName: "transform" });
    });

    expect(screen.queryByTestId("sidebar-body")).toBeNull();
    expect(container.firstElementChild).toBeNull();
  });

  it("ignores a stale exit completion after becoming visible again", () => {
    const { rerender, container } = render(
      <SidebarTransition visible>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    rerender(
      <SidebarTransition visible={false}>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    rerender(
      <SidebarTransition visible>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    const { outer, inner } = getTransitionParts(container);

    act(() => {
      fireEvent.transitionEnd(inner, { propertyName: "transform" });
    });

    expect(outer).toHaveStyle({ width: "auto" });
    expect(inner).not.toHaveAttribute("aria-hidden");
    expect(screen.getByTestId("sidebar-body")).toBeInTheDocument();
  });

  it("collapses immediately when hidden before the entrance frame runs", () => {
    let pendingFrame: FrameRequestCallback | null = null;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      pendingFrame = callback;
      return 1;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
      pendingFrame = null;
    });
    const { rerender, container } = render(
      <SidebarTransition visible={false}>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );

    rerender(
      <SidebarTransition visible>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    expect(pendingFrame).not.toBeNull();
    rerender(
      <SidebarTransition visible={false}>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    expect(pendingFrame).toBeNull();
    expect(screen.queryByTestId("sidebar-body")).toBeNull();
    expect(container.firstElementChild).toBeNull();
  });

  it("skips animation and layout delay when reduced motion is preferred", () => {
    installMatchMedia(true);
    const { rerender, container } = render(
      <SidebarTransition visible>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    rerender(
      <SidebarTransition visible={false}>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    expect(screen.queryByTestId("sidebar-body")).toBeNull();
    expect(container.firstElementChild).toBeNull();
  });

  it("settles an active exit when reduced motion is enabled", () => {
    const media = installMatchMedia();
    const { rerender, container } = render(
      <SidebarTransition visible>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    rerender(
      <SidebarTransition visible={false}>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    const { outer } = getTransitionParts(container);
    expect(outer).toHaveStyle({ width: "auto" });

    act(() => media.setMatches(true));

    expect(screen.queryByTestId("sidebar-body")).toBeNull();
    expect(container.firstElementChild).toBeNull();
  });

  it("unmounts through the fallback when transition events are lost", () => {
    vi.useFakeTimers();
    const { rerender, container } = render(
      <SidebarTransition visible>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    rerender(
      <SidebarTransition visible={false}>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );

    act(() => vi.advanceTimersByTime(319));
    expect(screen.getByTestId("sidebar-body")).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByTestId("sidebar-body")).toBeNull();
    expect(container.firstElementChild).toBeNull();
  });

  it("moves focus out of the sidebar as soon as it starts hiding", () => {
    const { rerender } = render(
      <SidebarTransition visible>
        <button data-testid="sidebar-focus-target">Action</button>
      </SidebarTransition>,
    );
    const button = screen.getByTestId("sidebar-focus-target");
    button.focus();
    expect(document.activeElement).toBe(button);

    rerender(
      <SidebarTransition visible={false}>
        <button data-testid="sidebar-focus-target">Action</button>
      </SidebarTransition>,
    );

    expect(document.activeElement).not.toBe(button);
  });

  it("cancels a pending entrance frame on unmount", () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 42);
    const cancelFrame = vi.spyOn(window, "cancelAnimationFrame");
    const { rerender, unmount } = render(
      <SidebarTransition visible={false}>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );
    rerender(
      <SidebarTransition visible>
        <div data-testid="sidebar-body" />
      </SidebarTransition>,
    );

    unmount();

    expect(cancelFrame).toHaveBeenCalledWith(42);
  });
});
