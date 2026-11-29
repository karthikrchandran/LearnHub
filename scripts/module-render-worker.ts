import "dotenv/config";
import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "../src/lib/prisma";
import { getModuleMediaStorage } from "../src/modules/video/module-media-storage";
import { processNextModuleRender } from "../src/modules/video/module-render-jobs";

async function main() {
  const storage = getModuleMediaStorage();
  let stopping = false;
  const stop = () => { stopping = true; };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    while (!stopping) {
      if (!await processNextModuleRender(prisma, storage)) await sleep(5000);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Module render worker stopped", { errorType: error instanceof Error ? error.name : typeof error });
  process.exitCode = 1;
});
