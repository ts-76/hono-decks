/** @jsxImportSource hono/jsx/dom */
import { signal } from "hono/jsx/signal";
import type { SlideComponentProps } from "hono-decks";

export function Counter(props: SlideComponentProps) {
  const label = typeof props.label === "string" ? props.label : "Count";
  const initial = typeof props.initial === "number" ? props.initial : 0;
  const count = signal(initial);

  return (
    <div class="sample-counter" data-sample-counter>
      <span>{label}</span>
      <button
        type="button"
        data-sample-counter-button
        aria-label={`${label}: ${count.value}`}
        onClick={() => count.value++}
      >
        {count}
      </button>
    </div>
  );
}
