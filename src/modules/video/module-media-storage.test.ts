import { describe, expect, it } from "vitest";
import { resolveVideoRuntimePlayback } from "./module-media-storage";
import type { VideoRuntimeLaunch, VideoRuntimeLessonView } from "./video-runtime";

function lesson(id: string): VideoRuntimeLessonView {
  return {
    id, title: id, slug: id, moduleId: null, sortOrder: 0, durationSeconds: 30, required: true,
    playbackUrl: null, providerAssetId: null, providerUploadId: null, providerPlaybackId: null,
    providerStatus: "READY", providerError: null, chapters: [], transcriptCues: [], knowledgeChecks: [],
    progress: { lessonId: id, lastPositionSecond: 0, maxWatchedSecond: 0, completed: false, lastWatchedAt: null },
  };
}

const generated = {
  ...lesson("generated"),
  renderedMedia: {
    videoKey: "org/test/studio/module.mp4",
    audioKey: "org/test/studio/narration.mp3",
    captionsKey: "org/test/studio/captions.vtt",
    durationSeconds: 30,
  },
};

function runtime(first: VideoRuntimeLessonView, second: VideoRuntimeLessonView): VideoRuntimeLaunch {
  return { assignmentId: "assignment", courseId: "course", courseTitle: "Course", modules: [],
    lessons: [first, second], currentLesson: first, courseProgressPercent: 0 };
}

describe("resolveVideoRuntimePlayback", () => {
  it("signs generated media even when Mux is unavailable without returning raw object keys", async () => {
    const mux = { ...lesson("mux"), providerPlaybackId: "mux-id", playbackUrl: "https://stream.mux.com/mux-id.m3u8" };
    const result = await resolveVideoRuntimePlayback(runtime(generated, mux), {
      R2_ACCOUNT_ID: "test", R2_ACCESS_KEY_ID: "test", R2_SECRET_ACCESS_KEY: "test", R2_BUCKET_NAME: "test",
    });
    expect(result.currentLesson.playbackUrl).toContain("X-Amz-Signature=");
    expect(result.currentLesson).not.toHaveProperty("renderedMedia");
    expect(result.lessons[1]).toMatchObject({ playbackUrl: null, providerError: "Mux signed playback is not configured on this server." });
  });

  it("leaves other playable lessons available when module media storage is not configured", async () => {
    const existing = { ...lesson("existing"), playbackUrl: "/api/demo/video/existing" };
    const result = await resolveVideoRuntimePlayback(runtime(existing, generated), {});
    expect(result.currentLesson.playbackUrl).toBe(existing.playbackUrl);
    expect(result.lessons[1]).toMatchObject({ playbackUrl: null, providerError: "Module media storage requires a configured private R2 bucket." });
  });
});
