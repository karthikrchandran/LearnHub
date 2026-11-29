import { describe, expect, it } from "vitest";
import { createRecapInfographic, parseModuleDraft } from "./module-draft";

describe("parseModuleDraft", () => {
  it("turns a pasted script into ordered storyboard scenes and recap cards", () => {
    const form = new FormData();
    form.set("title", "  Giving feedback  ");
    form.set("script", "Describe what happened.\r\n\r\nAgree on the next step.");
    expect(parseModuleDraft(form)).toEqual({
      title: "Giving feedback",
      scenes: [
        { heading: "Slide 1", narration: "Describe what happened." },
        { heading: "Slide 2", narration: "Agree on the next step." },
      ],
      recap: ["Describe what happened.", "Agree on the next step."],
    });
  });

  it("keeps author-supplied slide headings and recap cards", () => {
    const form = new FormData();
    form.set("title", "Giving feedback");
    form.set("script", "Describe what happened.");
    form.set("headings", "Be specific");
    form.set("recap", "Use an example.\nAsk for their perspective.");
    expect(parseModuleDraft(form)).toMatchObject({
      scenes: [{ heading: "Be specific", narration: "Describe what happened." }],
      recap: ["Use an example.", "Ask for their perspective."],
    });
  });

  it("does not silently discard headings that have no scene", () => {
    const form = new FormData();
    form.set("title", "Giving feedback");
    form.set("script", "Use examples.");
    form.set("headings", "One\nTwo");
    expect(() => parseModuleDraft(form)).toThrow("one heading per scene");
  });
});

it("exports an accessible infographic containing the approved recap without executing its text", () => {
  const graphic = createRecapInfographic("Feedback & coaching", ["Use <real> examples.", "Agree on one next step."]);
  expect(graphic).toContain('id="recap-title">Feedback &amp; coaching</title>');
  expect(graphic).toContain("Use &lt;real&gt; examples.");
  expect(graphic).toContain("Agree on one next step.");
  expect(graphic).not.toContain("<real>");
});
