import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import type { ModuleDraft } from "./module-draft";

const exec = promisify(execFile);
type Cue = { narration: string; milliseconds: number };

function timestamp(ms: number) {
  const field = (value: number, width = 2) => String(value).padStart(width, "0");
  return `${field(Math.floor(ms / 3600000))}:${field(Math.floor(ms / 60000) % 60)}:${field(Math.floor(ms / 1000) % 60)}.${field(ms % 1000, 3)}`;
}

export function createModuleCaptions(cues: Cue[]) {
  let end = 0;
  return "WEBVTT\n\n" + cues.map(({ narration, milliseconds }) => {
    const start = end;
    end += milliseconds;
    const text = narration.replace(/\s+/g, " ").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return `${timestamp(start)} --> ${timestamp(end)}\n${text}\n\n`;
  }).join("");
}

function wrapText(text: string, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.match(new RegExp(`\\S{1,${width}}`, "gu")) ?? []) {
    const next = line ? `${line} ${word}` : word;
    if (line && next.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  return [...lines, line].join("\n");
}

export async function renderModule(draft: ModuleDraft) {
  const cwd = await mkdtemp(join(tmpdir(), "learnhub-render-"));
  const run = (binary: string, args: string[]) => exec(binary, args, { cwd, timeout: 120_000, windowsHide: true });
  const ffmpeg = (args: string[]) => run("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", ...args]);
  const cues: Cue[] = [];
  const segments: string[] = [];
  try {
    for (const [index, scene] of draft.scenes.entries()) {
      const base = `slide-${index}`;
      const start = scene.narration.trim().replace(/\s+/g, " ");
      const takeaway = start.length <= 110 ? start : `${start.slice(0, 107).replace(/\s+\S*$/, "")}...`;
      await writeFile(join(cwd, `${base}-heading.txt`), wrapText(scene.heading, 28));
      await writeFile(join(cwd, `${base}-takeaway.txt`), wrapText(takeaway, 36));
      await writeFile(join(cwd, `${base}-script.txt`), scene.narration);
      await run("espeak-ng", ["-v", "en-us", "-f", `${base}-script.txt`, "-w", `${base}.wav`]);
      const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", `${base}.wav`]);
      const duration = Number(stdout.trim());
      if (!Number.isFinite(duration) || duration <= 0 || duration > 120) {
        throw new Error("Narration must be between zero and two minutes per slide.");
      }
      const startMs = cues.reduce((sum, cue) => sum + cue.milliseconds, 0);
      const spokenMilliseconds = Math.ceil(duration * 25) * 40;
      // Pad the final slide to a whole second so integer learner progress can reach completion.
      const milliseconds = index === draft.scenes.length - 1
        ? Math.ceil((startMs + spokenMilliseconds) / 1000) * 1000 - startMs
        : spokenMilliseconds;
      cues.push({ narration: scene.narration, milliseconds });
      await ffmpeg([
        "-f", "lavfi", "-i", "color=c=0x13233b:s=1280x720:r=25",
        "-i", `${base}.wav`,
        "-vf", [
          "drawbox=x=72:y=104:w=100:h=7:color=0x67e8f9:t=fill",
          `drawtext=textfile=${base}-heading.txt:expansion=none:font=DejaVu Sans:fontsize=42:fontcolor=white:line_spacing=10:x=72:y=152`,
          `drawtext=textfile=${base}-takeaway.txt:expansion=none:font=DejaVu Sans:fontsize=30:fontcolor=0xcbd5e1:line_spacing=10:x=72:y=392`,
          `drawtext=text='${index + 1} / ${draft.scenes.length}':font=DejaVu Sans:fontsize=20:fontcolor=0x67e8f9:x=w-tw-72:y=96`,
        ].join(","),
        "-af", "apad", "-t", (milliseconds / 1000).toFixed(3),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "pcm_s16le", `${base}.mkv`,
      ]);
      segments.push(`file '${base}.mkv'`);
    }
    const captions = createModuleCaptions(cues);
    await writeFile(join(cwd, "captions.vtt"), captions);
    await writeFile(join(cwd, "segments.txt"), segments.join("\n"));
    await ffmpeg(["-f", "concat", "-safe", "1", "-i", "segments.txt", "-i", "captions.vtt",
      "-map", "0:v", "-map", "0:a", "-map", "1:s", "-c:v", "copy", "-c:a", "aac",
      "-c:s", "mov_text", "-metadata:s:s:0", "language=eng", "-movflags", "+faststart", "module.mp4"]);
    await ffmpeg(["-f", "concat", "-safe", "1", "-i", "segments.txt", "-vn", "-c:a", "libmp3lame", "narration.mp3"]);
    return {
      video: await readFile(join(cwd, "module.mp4")),
      audio: await readFile(join(cwd, "narration.mp3")),
      captions,
      durationSeconds: Math.ceil(cues.reduce((sum, cue) => sum + cue.milliseconds, 0) / 1000),
    };
  } finally {
    await rm(cwd, { force: true, recursive: true });
  }
}
