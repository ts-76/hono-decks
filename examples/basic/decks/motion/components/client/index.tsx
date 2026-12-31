/** @jsxImportSource hono/jsx/dom */
import { signal } from "hono/jsx/signal";
import type { SlideComponentProps } from "hono-decks";

export function MotionMeter(props: SlideComponentProps) {
  const label = typeof props.label === "string" ? props.label : "Animation";
  const initial = typeof props.initial === "number" ? props.initial : 40;
  const percent = signal(initial);

  return (
    <div class="motion-meter" data-motion-meter data-motion-active={percent.value > initial ? "true" : "false"}>
      <span>{label}</span>
      <div class="motion-meter-track" aria-hidden="true">
        <span class="motion-meter-fill" style={`width:${percent.value}%`} />
      </div>
      <button
        type="button"
        data-motion-meter-button
        aria-label={`${label}: ${percent.value}%`}
        onClick={() => (percent.value = percent.value >= 95 ? 20 : percent.value + 15)}
      >
        {percent}%
      </button>
    </div>
  );
}
