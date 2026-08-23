import { describe, expect, it } from "vitest";
import {
  isFocusReportingEnabled,
  isXtermFocusReportInput,
  XTERM_FOCUS_IN_REPORT,
  XTERM_FOCUS_OUT_REPORT,
} from "./terminalFocusReport";

describe("terminal focus reports", () => {
  it("detects xterm focus report input sequences", () => {
    expect(isXtermFocusReportInput(XTERM_FOCUS_IN_REPORT)).toBe(true);
    expect(isXtermFocusReportInput(XTERM_FOCUS_OUT_REPORT)).toBe(true);
    expect(isXtermFocusReportInput("\x1b[A")).toBe(false);
    expect(isXtermFocusReportInput("\x1b")).toBe(false);
    expect(isXtermFocusReportInput("@")).toBe(false);
  });

  it("reads the focus reporting mode from xterm's own parser state", () => {
    expect(isFocusReportingEnabled({ modes: { sendFocusMode: true } })).toBe(true);
    expect(isFocusReportingEnabled({ modes: { sendFocusMode: false } })).toBe(false);
  });

  // 读不到就放行：丢弃才是有害的一侧（CLI 索取了却收不到上报 = 永久不知道焦点变化），
  // 多转发一个 CLI 会忽略的序列无害。旧 xterm / 测试替身缺 modes 时不得退化成静默丢弃。
  it("lets focus reports through when the mode is unreadable", () => {
    expect(isFocusReportingEnabled(null)).toBe(true);
    expect(isFocusReportingEnabled({})).toBe(true);
    expect(isFocusReportingEnabled({ modes: {} })).toBe(true);
  });
});
