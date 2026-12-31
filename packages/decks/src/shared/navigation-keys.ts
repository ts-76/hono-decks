export type NavigationCommand = "next" | "previous" | "first" | "last";

/**
 * Slide navigation keys, including the Page Up / Page Down sent by presentation clickers.
 * Embedded in page scripts with toString(), so it must stay self-contained.
 */
export function navigationCommand(key: string, shiftKey: boolean): NavigationCommand | null {
  if (key === " ") return shiftKey ? "previous" : "next";
  if (key === "ArrowRight" || key === "PageDown") return "next";
  if (key === "ArrowLeft" || key === "PageUp") return "previous";
  if (key === "Home") return "first";
  if (key === "End") return "last";
  return null;
}
