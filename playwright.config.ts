import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3100";
const appUrl = new URL(baseURL);
const appHost = appUrl.hostname;
const appPort = appUrl.port || (appUrl.protocol === "https:" ? "443" : "80");
const moduleStudioDatabaseUrl = process.env.E2E_MODULE_STUDIO_DATABASE_URL;
const loopbackHosts = ["127.0.0.1", "localhost", "[::1]"];
if (moduleStudioDatabaseUrl && (
  !loopbackHosts.includes(new URL(moduleStudioDatabaseUrl).hostname) ||
  !loopbackHosts.includes(appHost) ||
  appUrl.protocol !== "http:" ||
  process.env.PLAYWRIGHT_SKIP_WEB_SERVER
)) {
  throw new Error("Module Studio E2E requires a disposable local database and a Playwright-managed local web server.");
}

const webServerEnv = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 90_000,
  expect: {
    timeout: 15_000,
  },
  use: {
    baseURL,
    screenshot: "only-on-failure",
    trace: "on-first-retry",
  },
  webServer: process.env.PLAYWRIGHT_SKIP_WEB_SERVER
    ? undefined
    : {
        command: `npm run dev -- --hostname ${appHost} --port ${appPort}`,
        env: {
          ...webServerEnv,
          APP_BASE_URL: baseURL,
          NEXTAUTH_SECRET: webServerEnv.NEXTAUTH_SECRET ?? "learnhub-local-e2e-secret",
          NEXTAUTH_URL: baseURL,
          ...(moduleStudioDatabaseUrl ? {
            DATABASE_URL: moduleStudioDatabaseUrl,
            NEXTAUTH_SECRET: "learnhub-local-e2e-secret",
            EMAIL_PROVIDER: "console",
            OPENAI_API_KEY: "",
            MUX_TOKEN_ID: "",
            MUX_TOKEN_SECRET: "",
            MUX_WEBHOOK_SECRET: "",
            MUX_SIGNING_KEY_ID: "",
            MUX_SIGNING_PRIVATE_KEY: "",
            R2_ACCOUNT_ID: "learnhub-e2e",
            R2_ACCESS_KEY_ID: "e2e",
            R2_SECRET_ACCESS_KEY: "e2e",
            R2_BUCKET_NAME: "e2e",
          } : {}),
        },
        reuseExistingServer: !process.env.CI && !moduleStudioDatabaseUrl,
        timeout: 120_000,
        url: baseURL,
      },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 1000 },
      },
    },
  ],
});
