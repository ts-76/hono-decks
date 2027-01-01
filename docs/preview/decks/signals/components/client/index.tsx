import { signal } from "hono/jsx/signal";
import { useDeck } from "hono-decks/client";

export function Controls() {
  const deck = useDeck();
  const count = signal(0);
  const ja = new URLSearchParams(location.search).get("lang") === "ja";
  const labels = ja
    ? { play: "再生", pause: "停止", replay: "再生 ↺" }
    : { play: "Play", pause: "Pause", replay: "Replay" };
  const toggle = () => {
    if (deck.isPlaying.value) return deck.pause();
    if (deck.isLast.value) deck.goTo(1);
    deck.play(3000);
  };
  return (
    <div class="controls">
      <div>
        <button onClick={() => count.value++}>{ja ? "カウント" : "Count"} +1</button>
        <output>{count}</output>
      </div>
      <div>
        <progress aria-label={ja ? "進捗" : "Progress"} max={1} value={deck.progress} />
        <span>
          {deck.page} / {deck.count}
        </span>
      </div>
      <div>
        <button disabled={deck.isFirst} onClick={deck.prev}>
          {ja ? "前へ" : "Back"}
        </button>
        <button class="play" onClick={toggle}>
          {deck.isPlaying.value ? labels.pause : deck.isLast.value ? labels.replay : labels.play}
        </button>
        <button disabled={deck.isLast} onClick={deck.next}>
          {ja ? "次へ" : "Next"}
        </button>
      </div>
    </div>
  );
}
