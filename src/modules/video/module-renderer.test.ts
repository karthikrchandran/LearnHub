import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { createModuleCaptions, renderModule } from "./module-renderer";

describe("createModuleCaptions", () => {
  it("uses accumulated audio duration for consecutive WebVTT cues", () => {
    expect(createModuleCaptions([
      { narration: "Describe what happened.", milliseconds: 2180 },
      { narration: "Agree on the next step.", milliseconds: 1600 },
    ])).toBe(
      "WEBVTT\n\n00:00:00.000 --> 00:00:02.180\nDescribe what happened.\n\n" +
      "00:00:02.180 --> 00:00:03.780\nAgree on the next step.\n\n",
    );
  });

  it.skipIf(process.env.LEARNHUB_MODULE_TEST_REAL_RENDER !== "1")("creates decodable video, audio and captions with local tools", async () => {
    const result = await renderModule({
      title: "Test module",
      scenes: [{ heading: "First slide", narration: "Share a specific example." }, {
        heading: "Second slide", narration: "Agree on one next step.",
      }],
      recap: ["Give an example."],
    });
    const dir = await mkdtemp(join(tmpdir(), "learnhub-render-smoke-"));
    const streams = async (path: string) => {
      const { stdout } = await promisify(execFile)("ffprobe", [
        "-v", "error", "-show_entries", "stream=codec_name", "-of", "csv=p=0", path,
      ]);
      return stdout.trim().split(/\r?\n/);
    };
    try {
      const video = join(dir, "test.mp4");
      const audio = join(dir, "test.mp3");
      await Promise.all([writeFile(video, result.video), writeFile(audio, result.audio)]);
      expect(await streams(video)).toEqual(["h264", "aac", "mov_text"]);
      expect(await streams(audio)).toEqual(["mp3"]);
      expect(result.captions).toContain("Agree on one next step.");
      expect(result.durationSeconds).toBeGreaterThan(2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);

  it("keeps author-supplied markup and cue separators as plain caption text", () => {
    expect(createModuleCaptions([{ narration: "A --> B\n\n<b>literal</b>", milliseconds: 500 }]))
      .toContain("A --&gt; B &lt;b&gt;literal&lt;/b&gt;");
  });
});
