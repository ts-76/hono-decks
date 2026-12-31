import type { CompiledDeck, CompileWarning } from "./model";

/** Warnings worth showing to authors. Unverified external URLs stay in the data only. */
export function visibleWarnings(deck: Pick<CompiledDeck, "warnings">): CompileWarning[] {
  return deck.warnings.filter((warning) => warning.code !== "external-asset-unverified");
}

/** One line per warning, including its hint, for terminal output. Slide numbers are 1-based. */
export function formatDeckWarnings(decks: Pick<CompiledDeck, "sourcePath" | "warnings">[]): string[] {
  return decks.flatMap((deck) =>
    visibleWarnings(deck).map(({ code, message, hint, slideIndex }) => {
      const location = slideIndex === undefined ? deck.sourcePath : `${deck.sourcePath} (slide ${slideIndex + 1})`;
      return `${location}: ${message}${hint ? ` ${hint}` : ""} [${code}]`;
    }),
  );
}
