import { z } from "zod";

export const moduleDraftSchema = z.object({
  title: z.string().trim().min(1, "Enter a module title.").max(120),
  scenes: z.array(z.object({
    heading: z.string().trim().min(1).max(80),
    narration: z.string().trim().min(1).max(1000),
  })).min(1, "Enter a narration script.").max(12),
  recap: z.array(z.string().trim().min(1).max(240)).min(1).max(12),
});

export type ModuleDraft = z.infer<typeof moduleDraftSchema>;

export class ModuleDraftValidationError extends Error {}

export function createRecapInfographic(title: string, recap: string[]) {
  const escape = (text: string) => text.replace(/[\u0000-\u0008\u000b-\u000c\u000e-\u001f\uD800-\uDFFF\ufffe\uffff]/gu, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const wrap = (text: string, width: number) => {
    const lines: string[] = [];
    for (const word of text.match(new RegExp(`\\S{1,${width}}`, "gu")) ?? []) {
      const last = lines.at(-1);
      if (last && last.length + word.length + 1 <= width) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    return lines;
  };
  const heading = wrap(title, 30);
  let y = 110 + heading.length * 38;
  const rows = recap.map((card, index) => {
    const lines = wrap(card, 43);
    const height = 30 + lines.length * 26;
    const row = `<rect x="36" y="${y}" width="728" height="${height}" rx="14" fill="#1e3a5f"/>` +
      `<circle cx="66" cy="${y + 23}" r="14" fill="#67e8f9"/><text x="66" y="${y + 28}" fill="#13233b" font-size="15" font-weight="700" text-anchor="middle">${index + 1}</text>` +
      lines.map((line, i) => `<text x="94" y="${y + 29 + i * 26}" font-size="21">${escape(line)}</text>`).join("");
    y += height + 12;
    return row;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="${y + 24}" viewBox="0 0 800 ${y + 24}" role="img" aria-labelledby="recap-title">` +
    `<title id="recap-title">${escape(title)}</title><rect width="100%" height="100%" fill="#13233b"/>` +
    `<g font-family="system-ui, sans-serif" fill="#ffffff"><text x="36" y="46" font-size="19" font-weight="700" fill="#67e8f9">MODULE RECAP</text>` +
    heading.map((line, i) => `<text x="36" y="${90 + i * 38}" font-size="34" font-weight="700">${escape(line)}</text>`).join("") +
    rows.join("") + "</g></svg>";
}

export function parseModuleDraft(form: FormData): ModuleDraft {
  const read = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const paragraphs = read("script").split(/\r?\n[ \t]*\r?\n/).map((line) => line.trim()).filter(Boolean);
  const lines = (name: string) => read(name).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const headings = lines("headings");
  const recap = lines("recap");
  if (headings.length && headings.length !== paragraphs.length) {
    throw new ModuleDraftValidationError("Enter one heading per scene, or leave the headings blank.");
  }
  const result = moduleDraftSchema.safeParse({
    title: read("title"),
    scenes: paragraphs.map((narration, index) => ({ heading: headings[index] ?? `Slide ${index + 1}`, narration })),
    recap: recap.length ? recap : paragraphs.map((text) => text.length <= 240 ? text : `${text.slice(0, 237)}...`),
  });
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ModuleDraftValidationError(`${issue.path.join(".")}: ${issue.message}`);
  }
  return result.data;
}
