/** npm run demo:reset  -  refill the demo's sample data now. Refuses to touch any database that isn't the demo's. */
import { demoMode } from "../config/env";
import { prisma } from "../config/db";
import { claimDemoDatabase, resetDemoIfDue } from "./demo-reset";

async function main() {
  if (!demoMode) throw new Error("Set DEMO_MODE=true (and the demo's DATABASE_URL) to reset the demo.");
  await claimDemoDatabase();
  await resetDemoIfDue(true);
  console.log("Demo data refreshed.");
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
