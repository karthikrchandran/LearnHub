import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { hashPassword } from "../src/lib/auth/password";
import { createPrismaClient } from "../src/lib/prisma";
import { createR2ObjectStorageProvider } from "../src/modules/providers/storage/r2-object-storage-provider";
import { processNextModuleRender } from "../src/modules/video/module-render-jobs";

test("publishes and plays a Module Studio lesson while a legacy video is still processing", async ({ page, context }) => {
  const databaseUrl = process.env.E2E_MODULE_STUDIO_DATABASE_URL;
  if (!databaseUrl) {
    test.skip(true, "Set E2E_MODULE_STUDIO_DATABASE_URL to a disposable local database.");
    return;
  }
  test.setTimeout(180_000);

  const prisma = createPrismaClient({ databaseUrl });
  const slug = `studio-${randomUUID()}`;
  const adminEmail = `admin-${slug}@example.test`;
  const learnerEmail = `learner-${slug}@example.test`;
  const password = randomUUID();
  const courseSlug = "module-studio";
  const moduleTitle = "Give actionable feedback";
  const contentUrl = `/org/${slug}/admin/courses/${courseSlug}/content`;
  const courseUrl = `/org/${slug}/learn/courses/${courseSlug}`;

  try {
    expect(await prisma.courseModuleDraft.count({
      where: { renderStatus: { in: ["QUEUED", "RENDERING"] } },
    }), "The render queue in the disposable database must be empty").toBe(0);

    const passwordHash = await hashPassword(password);
    const organization = await prisma.organization.create({
      data: {
        slug,
        name: "Module Studio test",
        memberships: {
          create: ([
            { email: adminEmail, role: "ADMIN" },
            { email: learnerEmail, role: "LEARNER" },
          ] as const).map(({ email, role }) => ({
            roles: [role],
            status: "ACTIVE",
            user: { create: { email, firstName: role, lastName: "Test", passwordHash, status: "ACTIVE" } },
          })),
        },
      },
    });
    const course = await prisma.course.create({
      data: { organizationId: organization.id, slug: courseSlug, title: "Module Studio browser regression", type: "NATIVE_VIDEO" },
    });
    const legacyLesson = await prisma.videoLesson.create({
      data: {
        organizationId: organization.id,
        courseId: course.id,
        title: "Legacy introduction",
        slug: "legacy-introduction",
        durationSeconds: 30,
        providerAssetId: `legacy-${slug}`,
        providerStatus: "PROCESSING",
      },
    });
    const storage = await interceptPrivateMedia(context);

    await signIn(page, adminEmail, password);
    await page.goto(contentUrl);
    const studio = page.locator("section").filter({ has: page.getByRole("heading", { name: "Module studio", exact: true }) });
    await studio.getByLabel("Module title").fill(moduleTitle);
    await studio.getByLabel("Narration script").fill("Describe the action.\n\nAgree on one next step.");
    await studio.getByLabel("Slide headings").fill("Describe\nAgree");
    await studio.getByLabel("Recap cards").fill("Use an example.");
    await studio.getByRole("button", { name: "Create module draft" }).click();

    const draft = studio.locator("details").filter({ hasText: moduleTitle });
    await draft.locator("summary").click();
    await expect(draft.getByRole("link", { name: "Download recap infographic" })).toBeVisible();
    await draft.getByRole("button", { name: "Generate media from saved draft" }).click();
    await expect(draft.getByText("Refresh this page to check again.", { exact: false })).toBeVisible();

    expect(await processNextModuleRender(prisma, storage)).toBe(true);
    await page.reload();
    await draft.locator("summary").click();
    const preview = draft.locator("video");
    await expect(preview.locator('track[kind="captions"]')).toHaveAttribute("src", /captions\.vtt\?/);
    await preview.evaluate((video: HTMLVideoElement) => {
      video.preload = "metadata";
      video.load();
    });
    await expect.poll(() => preview.evaluate((video: HTMLVideoElement) => video.videoWidth)).toBeGreaterThan(0);
    const previewAudio = draft.getByLabel("Narration preview");
    await expect(previewAudio).toHaveAttribute("src", /narration\.mp3\?/);
    await previewAudio.evaluate((audio: HTMLAudioElement) => {
      audio.preload = "metadata";
      audio.load();
    });
    await expect.poll(() => previewAudio.evaluate((audio: HTMLAudioElement) => audio.duration)).toBeGreaterThan(0);
    await draft.getByRole("button", { name: "Publish module" }).click();
    await expect(draft.getByText("A published version is available to learners.")).toBeVisible();

    await page.goto(`/org/${slug}/admin/courses/${courseSlug}`);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Course lifecycle updated.");
    const learner = await prisma.organizationMembership.findFirstOrThrow({
      where: { organizationId: organization.id, roles: { has: "LEARNER" } },
    });
    const assignment = await prisma.courseAssignment.create({
      data: {
        organizationId: organization.id,
        courseId: course.id,
        membershipId: learner.id,
        startDate: new Date(),
        dueDate: new Date(Date.now() + 86_400_000),
      },
    });

    await context.clearCookies();
    await signIn(page, learnerEmail, password);
    await page.goto(courseUrl);
    await page.getByRole("link", { name: "Start lesson" }).click();
    await expect(page.getByRole("heading", { level: 1, name: moduleTitle })).toBeVisible();
    const player = page.locator("[data-video-launch-path]");
    await expect(player.locator("video")).toHaveAttribute("src", /module\.mp4\?/);
    await expect.poll(() => player.locator("video").evaluate((video: HTMLVideoElement) => video.videoWidth)).toBeGreaterThan(0);
    await expect(player.getByText("Use an example.")).toBeVisible();
    await player.getByRole("button", { name: "Listen to narration" }).click();
    const audio = player.getByLabel("Lesson narration");
    await audio.evaluate((element: HTMLAudioElement) => element.play());
    await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.ended)).toBe(true);
    const progress = page.waitForResponse((response) =>
      response.request().method() === "POST" && response.url().endsWith(`/assignments/${assignment.id}/video/progress`));
    await player.getByRole("button", { name: "Save progress" }).click();
    const response = await progress;
    expect(response.ok()).toBe(true);
    const result = await response.json();
    expect(result).toMatchObject({
      courseProgressPercent: 50,
      completed: false,
      lessonProgress: { completed: true },
    });
    expect(result.lessonProgress.lessonId).not.toBe(legacyLesson.id);
    await expect(player.getByText("50% complete / Progress saved")).toBeVisible();
    await page.reload();
    await expect(player.getByText("50% complete / Player ready")).toBeVisible();
  } finally {
    try {
      await prisma.organization.deleteMany({ where: { slug } });
      await prisma.user.deleteMany({ where: { email: { in: [adminEmail, learnerEmail] } } });
    } finally {
      await prisma.$disconnect();
    }
  }
});

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/org(?:\/|$)/, { timeout: 30_000 });
}

async function interceptPrivateMedia(context: BrowserContext) {
  const objects = new Map<string, { contentType: string; body: Buffer }>();
  const storage = createR2ObjectStorageProvider({
    accountId: "learnhub-e2e",
    accessKeyId: "e2e",
    secretAccessKey: "e2e",
    bucketName: "e2e",
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const key = new URL(request.url).pathname;
      if (request.method === "DELETE") {
        objects.delete(key);
        return new Response(null, { status: 204 });
      }
      const contentType = request.headers.get("content-type");
      if (request.method !== "PUT" || !contentType) throw new Error("Unexpected test storage request.");
      objects.set(key, { contentType, body: Buffer.from(await request.arrayBuffer()) });
      return new Response(null, { status: 201 });
    },
  });
  await context.route("https://learnhub-e2e.r2.cloudflarestorage.com/**", async (route) => {
    const url = new URL(route.request().url());
    const object = objects.get(url.pathname);
    if (!object || !url.searchParams.has("X-Amz-Signature")) {
      await route.fulfill({ status: 404 });
      return;
    }
    const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range ?? "");
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), object.body.length - 1) : object.body.length - 1;
    await route.fulfill({
      status: range ? 206 : 200,
      headers: {
        "access-control-allow-origin": "*",
        "accept-ranges": "bytes",
        ...(range ? { "content-range": `bytes ${start}-${end}/${object.body.length}` } : {}),
      },
      contentType: object.contentType,
      body: object.body.subarray(start, end + 1),
    });
  });
  return storage;
}
