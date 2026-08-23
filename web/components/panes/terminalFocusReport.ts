export const XTERM_FOCUS_IN_REPORT = "\x1b[I";
export const XTERM_FOCUS_OUT_REPORT = "\x1b[O";

/** 这段输入是否为 xterm 的焦点上报（DECSET 1004 的 focus in / focus out）。 */
export function isXtermFocusReportInput(data: string): boolean {
  return data === XTERM_FOCUS_IN_REPORT || data === XTERM_FOCUS_OUT_REPORT;
}

/**
 * focus reporting（DECSET 1004）当前是否开启——读 xterm 自己的解析结果。
 *
 * 别在应用层另建一份「见过 `\x1b[?1004h` 吗」的影子状态：PTY 会把序列切成任意
 * 两段（逐 chunk 正则必漏），而恢复回放是 snapshot 直写 xterm、**根本不经输出
 * 管线**，影子状态必然与 xterm 漂移。一旦漂到 false，该实例的焦点上报会被永久
 * 丢弃且不可自愈——CLI 索取过一次就不会再发 1004h，于是它从此不知道焦点变化，
 * 分屏时两个 TUI 各自画光标，用户分不清焦点在哪。
 *
 * 读不到就放行：丢弃才是有害的一侧，多转发一个 CLI 会忽略的序列无害。
 */
export function isFocusReportingEnabled(
  term: { modes?: { sendFocusMode?: boolean } } | null | undefined,
): boolean {
  return term?.modes?.sendFocusMode !== false;
}
