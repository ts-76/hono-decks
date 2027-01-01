import { render } from "hono/jsx/dom";
import { computed, signal } from "hono/jsx/signal";
import { Form, useIslandForm } from "void-plugin-hono-jsx";

const params = new URLSearchParams(location.search);
const ja = params.get("lang") === "ja";
const action = "/try/void?lang=" + (ja ? "ja" : "en");
const titles = new Map([
  ["design", ja ? "デザイン" : "Design"],
  ["code", ja ? "コード" : "Code"],
]);

function Demo() {
  const form = useIslandForm(action, { topic: "" });
  const preview = signal(true);
  const title = computed(() => (preview.value ? (titles.get(form.data.topic) ?? "") : ""));
  const submitted = titles.get(params.get("topic") ?? "");
  if (submitted)
    return (
      <section>
        <strong>{ja ? "選んだテーマ" : "Selected topic"}</strong>
        <h2>{submitted}</h2>
        <a href={action}>{ja ? "もう一度試す" : "Try again"}</a>
      </section>
    );
  return (
    <Form
      form={form}
      renderError={() => <p>{form.errors.topic ?? (ja ? "送信できませんでした" : "Submission failed")}</p>}
    >
      <label>
        {ja ? "発表のテーマ" : "Talk topic"}
        <select
          value={form.data.topic}
          onChange={(event: Event) => form.setData("topic", (event.currentTarget as HTMLSelectElement).value)}
        >
          <option value="">{ja ? "選択してください" : "Choose a topic"}</option>
          {[...titles].map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input type="checkbox" checked={preview.value} onChange={() => (preview.value = !preview.value)} />
        {ja ? "プレビュー" : "Preview"} <output>{title}</output>
      </label>
      <button type="submit" disabled={form.pending}>
        {form.pending ? (ja ? "送信中…" : "Sending…") : ja ? "送信" : "Submit"}
      </button>
    </Form>
  );
}

render(<Demo />, document.getElementById("app")!);
