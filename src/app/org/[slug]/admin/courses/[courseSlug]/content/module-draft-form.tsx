"use client";

import { useActionState, useState } from "react";
import { videoLessonDraftSchema } from "@/modules/video/ai-video-creator";
import { createRecapInfographic, type ModuleDraft } from "@/modules/video/module-draft";

type State = { message: string; error?: boolean };
type Props = {
  action: (previous: State, formData: FormData) => Promise<State>;
  draft?: ModuleDraft;
  aiDraftUrl?: string;
};

const fieldClass = "block w-full rounded-md border border-slate-300 px-3 py-2";

export function ModuleDraftForm({ action, draft, aiDraftUrl }: Props) {
  const [title, setTitle] = useState(draft?.title ?? "");
  const [script, setScript] = useState(draft?.scenes.map(({ narration }) => narration).join("\n\n") ?? "");
  const [headings, setHeadings] = useState(draft?.scenes.map(({ heading }) => heading).join("\n") ?? "");
  const [recap, setRecap] = useState(draft?.recap.join("\n") ?? "");
  const [topic, setTopic] = useState("");
  const [generating, setGenerating] = useState(false);
  const [generationMessage, setGenerationMessage] = useState<{ message: string; error?: boolean } | null>(null);
  const [state, dispatch, pending] = useActionState(async (previous: State, formData: FormData) => {
    const result = await action(previous, formData);
    if (!result.error && !draft) {
      setTitle("");
      setScript("");
      setHeadings("");
      setRecap("");
    }
    return result;
  }, { message: "" });
  const busy = pending || generating;

  async function draftFromTopic() {
    if (!aiDraftUrl || !topic.trim()) return;
    setGenerating(true);
    setGenerationMessage(null);
    try {
      const response = await fetch(aiDraftUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ brief: topic.trim(), audience: "Course learners", tone: "Clear and practical", durationMinutes: 2 }),
      });
      if (!response.ok) throw new Error("Could not draft from this topic. Try again or paste your script.");
      const generated = videoLessonDraftSchema.parse(await response.json());
      setTitle(generated.title.slice(0, 120));
      setScript(generated.scenes.map(({ narration }) => narration.replace(/\s+/g, " ")).join("\n\n"));
      setHeadings(generated.scenes.map((_, index) => `Slide ${index + 1}`).join("\n"));
      setRecap(generated.learningObjectives.map((objective) => objective.replace(/\s+/g, " ")).join("\n"));
      setGenerationMessage({ message: "Review the draft below before saving it." });
    } catch (error) {
      console.error("Could not generate module draft", error instanceof Error ? error.name : typeof error);
      setGenerationMessage({ error: true, message: "Could not draft from this topic. Try again or paste your script." });
    } finally {
      setGenerating(false);
    }
  }

  return (
    <form action={dispatch} className="space-y-3 rounded-md border border-slate-200 bg-white p-4">
      {aiDraftUrl && (
        <div className="space-y-2 rounded-md bg-slate-50 p-3">
          <label className="block text-sm font-medium">
            Topic (optional, sent to your configured AI provider only when you generate)
            <input className={fieldClass} value={topic} onChange={(event) => setTopic(event.target.value)} maxLength={2000} readOnly={busy} />
          </label>
          <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"
            disabled={busy || !topic.trim() || Boolean(script.trim())} onClick={() => void draftFromTopic()}>
            {generating ? "Drafting..." : "Draft from topic"}
          </button>
          {generationMessage && <p role={generationMessage.error ? "alert" : "status"} className="text-sm">{generationMessage.message}</p>}
        </div>
      )}
      <label className="block text-sm font-medium">
        Module title
        <input className={fieldClass} name="title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} readOnly={busy} required />
      </label>
      <label className="block text-sm font-medium">
        Narration script (leave a blank line between slides)
        <textarea className={fieldClass} name="script" rows={5} required
          value={script} onChange={(event) => setScript(event.target.value)} readOnly={busy} />
      </label>
      <label className="block text-sm font-medium">
        Slide headings (optional, one per line)
        <textarea className={fieldClass} name="headings" rows={3}
          value={headings} onChange={(event) => setHeadings(event.target.value)} readOnly={busy} />
      </label>
      <label className="block text-sm font-medium">
        Recap cards (optional, one takeaway per line)
        <textarea className={fieldClass} name="recap" rows={3} value={recap} onChange={(event) => setRecap(event.target.value)} readOnly={busy} />
      </label>
      {draft && (
        <div className="rounded-md bg-slate-50 p-3">
          <h4 className="text-sm font-semibold">Saved recap preview</h4>
          <ol className="mt-2 grid gap-2 sm:grid-cols-2">
            {draft.recap.map((card, index) => (
              <li key={index} className="rounded border border-slate-200 bg-white p-2 text-sm">
                <span className="mr-2 font-semibold">{index + 1}.</span>{card}
              </li>
            ))}
          </ol>
          <a className="mt-2 inline-block text-sm underline" download="module-recap.svg"
            href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(createRecapInfographic(draft.title, draft.recap))}`}>
            Download recap infographic
          </a>
        </div>
      )}
      <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">
        {pending ? "Saving..." : draft ? "Save draft changes" : "Create module draft"}
      </button>
      {state.message && <p role={state.error ? "alert" : "status"} className="text-sm">{state.message}</p>}
    </form>
  );
}
