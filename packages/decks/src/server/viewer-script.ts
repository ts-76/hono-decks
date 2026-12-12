import runtimeScript from "./viewer-bundle.js";
import { escapeHtml } from "../shared/html";

export function renderViewerScript(nonce?: string): string {
  const nonceAttribute = nonce ? ` nonce="${escapeHtml(nonce)}"` : "";
  return `<script data-hono-decks-viewer-runtime${nonceAttribute}>
${runtimeScript}
  </script>`;
}
