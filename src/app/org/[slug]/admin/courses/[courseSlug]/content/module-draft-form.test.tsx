import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ModuleDraftForm } from "./module-draft-form";

describe("ModuleDraftForm", () => {
  const action = async () => ({ message: "" });

  it("offers a Mux-independent way to start a module draft", () => {
    const markup = renderToStaticMarkup(<ModuleDraftForm action={action} />);
    expect(markup).toContain("Create module draft");
    expect(markup).toContain('name="script"');
  });

  it("reopens the saved storyboard and recap for editing", () => {
    const markup = renderToStaticMarkup(<ModuleDraftForm action={action} draft={{
      title: "Giving feedback",
      scenes: [{ heading: "Be specific", narration: "Describe what happened." }],
      recap: ["Use a real example."],
    }} />);
    expect(markup).toContain("Save draft changes");
    expect(markup).toContain("Be specific");
    expect(markup).toContain("Describe what happened.");
    expect(markup).toContain("Use a real example.");
  });
});
