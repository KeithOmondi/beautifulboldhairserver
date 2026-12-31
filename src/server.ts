import { demoMode, env } from "./config/env"; // must stay first: loads .env and sets TZ
import { prisma } from "./config/db";
import { buildApp } from "./app";
import { startScheduler } from "./jobs/scheduler";
import { claimDemoDatabase, resetDemoIfDue, startDemoJobs } from "./demo/demo-reset";

async function main() {
  // Fail fast: don't start listening if the database is unreachable.
  await prisma.$connect();

  if (demoMode) {
    await claimDemoDatabase(); // refuses to continue on any database that isn't the demo's
    if (await resetDemoIfDue()) console.log("[demo] sample data refreshed");
  }

  const app = await buildApp();
  const stopScheduler = env.NODE_ENV === "test" ? () => {} : startScheduler();
  const stopDemo = demoMode ? startDemoJobs() : () => {};

  const shutdown = async (signal: string) => {
    app.log.info(`${signal} received, shutting down`);
    stopScheduler();
    stopDemo();
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ port: env.PORT, host: "0.0.0.0" });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
