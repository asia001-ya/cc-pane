import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useTabViewStateStore } from "@/stores/useTabViewStateStore";
import { subscribeViewFocusEdge, useFocusTerminalOnPaneFocus } from "./useDowngradeVisibility";

describe("subscribeViewFocusEdge", () => {
  beforeEach(() => {
    useTabViewStateStore.setState({ views: {}, aggregate: {} });
  });

  // 分屏两个 pane 各持一个 tab：切 activePane 只让 store 的 visibility 从
  // visible 翻到 active，本组件的 props 一个都没变、不会 render，每帧 effect
  // 够不着——没有这条订阅，用户点了左侧终端而光标仍留在右侧。
  it("fires when the view becomes the focused pane", () => {
    const onEdge = vi.fn();
    const { reportView } = useTabViewStateStore.getState();
    reportView("tab-1", "primary", "visible");

    const unsubscribe = subscribeViewFocusEdge("tab-1", "primary", onEdge);
    reportView("tab-1", "primary", "active");

    expect(onEdge).toHaveBeenCalledWith(true);
    unsubscribe();
  });

  it("fires with false when focus moves to another pane", () => {
    const onEdge = vi.fn();
    const { reportView } = useTabViewStateStore.getState();
    reportView("tab-1", "primary", "active");

    const unsubscribe = subscribeViewFocusEdge("tab-1", "primary", onEdge);
    reportView("tab-1", "primary", "visible");

    expect(onEdge).toHaveBeenCalledWith(false);
    unsubscribe();
  });

  // 可见性档位在 visible/hidden 之间动而焦点归属没变时不得回调，
  // 否则切标签会连带触发一次夺焦（焦点本就不在这个 tab 上）。
  it("stays quiet when the focus verdict does not change", () => {
    const onEdge = vi.fn();
    const { reportView } = useTabViewStateStore.getState();
    reportView("tab-1", "primary", "visible");

    const unsubscribe = subscribeViewFocusEdge("tab-1", "primary", onEdge);
    reportView("tab-1", "primary", "hidden");

    expect(onEdge).not.toHaveBeenCalled();
    unsubscribe();
  });

  // 另一个 tab 的翻转不得惊动本视图的订阅（键是 owner:role）。
  it("ignores visibility changes from other views", () => {
    const onEdge = vi.fn();
    const { reportView } = useTabViewStateStore.getState();
    reportView("tab-1", "primary", "visible");

    const unsubscribe = subscribeViewFocusEdge("tab-1", "primary", onEdge);
    reportView("tab-2", "primary", "active");

    expect(onEdge).not.toHaveBeenCalled();
    unsubscribe();
  });
});

describe("useFocusTerminalOnPaneFocus", () => {
  beforeEach(() => {
    useTabViewStateStore.setState({ views: {}, aggregate: {} });
  });

  function setup(options: { leafFocused?: boolean; readOnly?: boolean } = {}) {
    const focus = vi.fn();
    const ref = { current: { focus } };
    useTabViewStateStore.getState().reportView("tab-1", "primary", "visible");
    renderHook(() =>
      useFocusTerminalOnPaneFocus(
        { visibilityOwnerId: "tab-1", viewRole: "primary", ...options },
        ref,
      ),
    );
    return { focus };
  }

  it("hands the cursor to xterm when the pane takes focus", () => {
    const { focus } = setup();
    useTabViewStateStore.getState().reportView("tab-1", "primary", "active");
    expect(focus).toHaveBeenCalledOnce();
  });

  it("does not steal focus when the pane loses it", () => {
    const focus = vi.fn();
    const ref = { current: { focus } };
    useTabViewStateStore.getState().reportView("tab-1", "primary", "active");
    renderHook(() =>
      useFocusTerminalOnPaneFocus({ visibilityOwnerId: "tab-1", viewRole: "primary" }, ref),
    );
    useTabViewStateStore.getState().reportView("tab-1", "primary", "visible");
    expect(focus).not.toHaveBeenCalled();
  });

  // tab 内终端分屏：非焦点 leaf 不得夺焦，否则多 leaf 同帧互抢。
  it("defers to leaf focus inside a split tab", () => {
    const { focus } = setup({ leafFocused: false });
    useTabViewStateStore.getState().reportView("tab-1", "primary", "active");
    expect(focus).not.toHaveBeenCalled();
  });

  // 只读/镜像面板夺焦会让用户敲不进去还以为卡了。
  it("never focuses a read-only view", () => {
    const { focus } = setup({ readOnly: true });
    useTabViewStateStore.getState().reportView("tab-1", "primary", "active");
    expect(focus).not.toHaveBeenCalled();
  });
});
