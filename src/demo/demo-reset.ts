import { env } from "../config/env";
import { prisma } from "../config/db";
import { Prisma } from "../generated/prisma/client";
import { addDays, atMinutes, todayString } from "../utils/time";
import { seedDemo } from "./demo-data";

/**
 * The demo wipes and refills its database every night, so it must be impossible to run it on a real one.
 * A database only counts as the demo's when it carries our marker table, and the marker is only ever created
 * in a database that has no salon data in it. Anything else makes the server refuse to start.
 */
const RESET_AT_MINUTES = 3 * 60; // 03:00 in Nairobi
/** Raise this when the sample data changes, so the live demo refreshes on its next start. */
export const DATA_VERSION = 2;
const LOCK_KEY = 727_001;

type Marker = { lastResetAt: Date | null; dataVersion: number };

/** The most recent 03:00 (Nairobi) at or before `now`. */
export function lastResetTime(now = new Date()): Date {
  const today = todayString(now);
  const at = atMinutes(today, RESET_AT_MINUTES);
  return at <= now ? at : atMinutes(addDays(today, -1), RESET_AT_MINUTES);
}

export const isDue = (m: Marker, now = new Date()) => !m.lastResetAt || m.dataVersion !== DATA_VERSION || m.lastResetAt < lastResetTime(now);

/** Confirms this is the demo's own database, claiming it if it is completely empty. Throws for any other database. */
export async function claimDemoDatabase() {
  const schema = new URL(env.DATABASE_URL).searchParams.get("schema") ?? "public";
  if (schema !== "public") throw new Error("DEMO_MODE needs a database of its own, using the default 'public' schema.");

  const found = await prisma.$queryRaw<Array<{ marked: boolean }>>`SELECT to_regclass('public."_DemoDatabase"') IS NOT NULL AS marked`;
  if (found[0]?.marked) return;

  const counts = await Promise.all([prisma.branch.count(), prisma.staff.count(), prisma.client.count(), prisma.booking.count(), prisma.payment.count()]);
  if (counts.some((n) => n > 0)) {
    throw new Error("DEMO_MODE refused to start: this database already holds salon data and is not a demo database. Point DATABASE_URL at a new, empty database. Nothing was changed.");
  }
  await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS public."_DemoDatabase" ("id" int PRIMARY KEY, "lastResetAt" timestamptz, "dataVersion" int NOT NULL DEFAULT 0)`;
  await prisma.$executeRaw`INSERT INTO public."_DemoDatabase" ("id") VALUES (1) ON CONFLICT DO NOTHING`;
}

/**
 * Refills the sample data when the nightly reset is due (or always, with `force`). Runs in one transaction, so visitors
 * see either the old data or the new, never half of it. A free server sleeps through 03:00, so this also runs at start.
 */
export async function resetDemoIfDue(force = false): Promise<boolean> {
  if (!force) {
    const [m] = await prisma.$queryRaw<Marker[]>`SELECT "lastResetAt", "dataVersion" FROM public."_DemoDatabase" WHERE "id" = 1`;
    if (m && !isDue(m)) return false;
  }
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY}::bigint)`;
      // Fails here, before anything is wiped, if the marker is missing.
      const [m] = await tx.$queryRaw<Marker[]>`SELECT "lastResetAt", "dataVersion" FROM public."_DemoDatabase" WHERE "id" = 1`;
      if (!m) throw new Error("This is not a demo database");
      if (!force && !isDue(m)) return false; // another instance just did it
      const tables = Object.values(Prisma.ModelName).map((t) => `public."${t}"`).join(",");
      await tx.$executeRawUnsafe(`TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE`);
      await seedDemo(tx);
      await tx.$executeRaw`UPDATE public."_DemoDatabase" SET "lastResetAt" = ${new Date()}, "dataVersion" = ${DATA_VERSION}::int WHERE "id" = 1`;
      return true;
    },
    { maxWait: 20_000, timeout: 120_000 },
  );
}

/**
 * Keeps the day believable between resets: once an appointment's time has passed it is completed and paid,
 * as a real front desk would do, instead of piling up as "Overdue".
 */
export async function completePastBookings(now = new Date()) {
  const due = await prisma.booking.findMany({
    where: { status: "CONFIRMED", endAt: { lt: new Date(now.getTime() - 5 * 60_000) } },
    include: { payments: { select: { amount: true } } },
    take: 50,
  });
  for (const [i, b] of due.entries()) {
    const balance = Math.max(0, b.price - b.discount - b.payments.reduce((s, p) => s + p.amount, 0));
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.booking.updateMany({ where: { id: b.id, status: "CONFIRMED" }, data: { status: "COMPLETED", paid: true, reviewRequestedAt: now } });
      if (claimed.count === 0 || balance === 0) return;
      await tx.payment.create({ data: { branchId: b.branchId, bookingId: b.id, amount: balance, method: i % 3 === 0 ? "CASH" : "MPESA", kind: "BALANCE", createdAt: b.endAt, paidAt: b.endAt } });
    });
  }
}

export function startDemoJobs() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      if (await resetDemoIfDue()) console.log("[demo] sample data refreshed");
      await completePastBookings();
    } catch (error) {
      console.error("[demo] housekeeping failed", error);
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), 60_000);
  return () => clearInterval(timer);
}
