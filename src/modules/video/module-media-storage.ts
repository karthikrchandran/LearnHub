import { z } from "zod";
import { getEnv } from "@/lib/env";
import { createR2ObjectStorageProvider } from "@/modules/providers/storage/r2-object-storage-provider";
import { MuxPlaybackConfigurationError, signMuxRuntimePlayback } from "./mux-playback";
import type { VideoRuntimeLaunch } from "./video-runtime";

type Settings = Pick<ReturnType<typeof getEnv>, "R2_ACCOUNT_ID" | "R2_ACCESS_KEY_ID" | "R2_SECRET_ACCESS_KEY" | "R2_BUCKET_NAME">;
type PlaybackSettings = Settings & Pick<ReturnType<typeof getEnv>, "MUX_SIGNING_KEY_ID" | "MUX_SIGNING_PRIVATE_KEY">;

export class ModuleMediaConfigurationError extends Error {}

export const moduleMediaSchema = z.object({
  videoKey: z.string().min(1),
  audioKey: z.string().min(1),
  captionsKey: z.string().min(1),
  durationSeconds: z.number().int().positive(),
  recap: z.array(z.string()).optional(),
});

export async function signModuleMedia(value: unknown, storage = getModuleMediaStorage()) {
  const media = moduleMediaSchema.parse(value);
  const [playbackUrl, audioUrl, captionsUrl] = await Promise.all([
    storage.getSignedReadUrl(media.videoKey),
    storage.getSignedReadUrl(media.audioKey),
    storage.getSignedReadUrl(media.captionsKey),
  ]);
  return { playbackUrl, audioUrl, captionsUrl, recap: media.recap };
}

export async function resolveVideoRuntimePlayback(runtime: VideoRuntimeLaunch, settings?: PlaybackSettings) {
  const hasMux = runtime.lessons.some((lesson) => lesson.providerPlaybackId);
  const hasRendered = runtime.lessons.some((lesson) => lesson.renderedMedia);
  if (!hasMux && !hasRendered) return runtime;
  const env = settings ?? getEnv();
  const muxConfig = env.MUX_SIGNING_KEY_ID?.trim() && env.MUX_SIGNING_PRIVATE_KEY?.trim()
    ? { keyId: env.MUX_SIGNING_KEY_ID, privateKey: env.MUX_SIGNING_PRIVATE_KEY }
    : null;
  let muxError: MuxPlaybackConfigurationError | undefined;
  let renderedError: ModuleMediaConfigurationError | undefined;
  let muxRuntime = runtime;
  let storage: ReturnType<typeof getModuleMediaStorage> | undefined;
  if (hasMux) {
    try {
      muxRuntime = signMuxRuntimePlayback(runtime, muxConfig);
    } catch (error) {
      if (!(error instanceof MuxPlaybackConfigurationError) || !hasRendered) throw error;
      muxError = error;
    }
  }
  if (hasRendered) {
    try {
      storage = getModuleMediaStorage(env);
    } catch (error) {
      if (!(error instanceof ModuleMediaConfigurationError)) throw error;
      renderedError = error;
    }
  }
  const lessons = await Promise.all(muxRuntime.lessons.map(async ({ renderedMedia, ...lesson }) => {
    if (renderedMedia && storage) return { ...lesson, ...await signModuleMedia(renderedMedia, storage) };
    const configurationError = renderedMedia ? renderedError : lesson.providerPlaybackId ? muxError : undefined;
    return configurationError ? { ...lesson, playbackUrl: null, providerError: configurationError.message } : lesson;
  }));
  const failure = renderedError ?? muxError;
  if (failure && !lessons.some((lesson) => lesson.playbackUrl)) throw failure;
  const currentLesson = lessons.find(({ id }) => id === runtime.currentLesson.id);
  if (!currentLesson) throw new Error("Current lesson is missing from the video runtime.");
  return {
    ...runtime,
    lessons,
    currentLesson,
  };
}

export function getModuleMediaStorage(env: Settings = getEnv()) {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME } = env;
  if (!R2_ACCOUNT_ID?.trim() || !R2_ACCESS_KEY_ID?.trim() || !R2_SECRET_ACCESS_KEY?.trim() || !R2_BUCKET_NAME?.trim()) {
    throw new ModuleMediaConfigurationError("Module media storage requires a configured private R2 bucket.");
  }
  return createR2ObjectStorageProvider({
    accountId: R2_ACCOUNT_ID.trim(),
    accessKeyId: R2_ACCESS_KEY_ID.trim(),
    secretAccessKey: R2_SECRET_ACCESS_KEY.trim(),
    bucketName: R2_BUCKET_NAME.trim(),
    defaultExpiresInSeconds: 3600,
    fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(90_000) }),
  });
}
