/**
 * The public demo: its data guard, nightly reset, one-click sign-in and simulated payments.
 * Creates (and drops) a database of its own next to TEST_DATABASE_URL, because the demo insists on an empty one.
 */
import { execSync } from "node:child_process";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("public demo (integration)", () => {
  const dbName = `demo_test_${Math.random().toString(36).slice(2, 10)}`;
  let app: Awaited<ReturnType<typeof import("../app").buildApp>>;
  let prisma: typeof import("../config/db").prisma;
  let reset: typeof import("../demo/demo-reset");
  let envModule: typeof import("../config/env");

  const admin = async (sql: string) => {
    const c = new Client({ connectionString: url!.split("?")[0]! });
    await c.connect();
    try { await c.query(sql); } finally { await c.end(); }
  };
  const call = (method: string, path: string, body?: unknown, cookie?: string) =>
    app.inject({ method: method as "GET", url: `/api/v1${path}`, ...(body !== undefined ? { payload: body as object } : {}), headers: cookie ? { cookie } : {} });
  const signIn = async (role: string) => {
    const res = await call("POST", "/demo/login", { role });
    expect(res.statusCode).toBe(200);
    return { user: res.json().user as { id: string; role: string }, cookie: res.cookies.map((c) => `${c.name}=${c.value}`).join("; ") };
  };

  beforeAll(async () => {
    await admin(`CREATE DATABASE "${dbName}"`);
    const own = new URL(url!);
    own.pathname = `/${dbName}`;
    process.env.DATABASE_URL = own.toString();
    process.env.JWT_SECRET = "integration-test-secret-integration-test-secret";
    process.env.NODE_ENV = "test";
    process.env.DEMO_MODE = "true";
    // As if someone copied the real settings over: the demo must ignore every one of these.
    Object.assign(process.env, {
      TALKSASA_API_TOKEN: "x", TALKSASA_SENDER_ID: "x", SMS_PROVIDER_API_KEY: "x", SMS_USERNAME: "x", BREVO_API_KEY: "x", BREVO_SENDER_EMAIL: "a@b.co",
      CLOUDINARY_CLOUD_NAME: "x", CLOUDINARY_API_KEY: "x", CLOUDINARY_API_SECRET: "x", MPESA_CONSUMER_KEY: "", MPESA_CALLBACK_SECRET: "",
    });
    execSync("npx prisma migrate deploy", { env: process.env, stdio: "pipe" });
    envModule = await import("../config/env");
    ({ prisma } = await import("../config/db"));
    reset = await import("../demo/demo-reset");
    app = await (await import("../app")).buildApp();
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    await admin(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  }, 30_000);

  it("refuses a database that already holds salon data, and changes nothing in it", async () => {
    const real = await prisma.branch.create({ data: { name: "A real salon", slug: "real" } });
    await expect(reset.claimDemoDatabase()).rejects.toThrow(/already holds salon data/);
    await expect(reset.resetDemoIfDue(true)).rejects.toThrow();
    expect(await prisma.branch.findUnique({ where: { id: real.id } })).not.toBeNull();
    await prisma.branch.delete({ where: { id: real.id } });
  });

  it("fills an empty database once, then leaves it alone until the next reset", async () => {
    await reset.claimDemoDatabase();
    expect(await reset.resetDemoIfDue()).toBe(true);
    expect(await prisma.booking.count()).toBeGreaterThan(200);
    expect(await reset.resetDemoIfDue()).toBe(false);
    // Deposits must not all carry the same time, which looks fake on the Money page.
    const deposits = await prisma.payment.findMany({ where: { kind: "DEPOSIT" }, select: { createdAt: true } });
    expect(new Set(deposits.map((p) => p.createdAt.getTime())).size).toBeGreaterThan(deposits.length * 0.8);
    expect(deposits.every((p) => p.createdAt <= new Date())).toBe(true);
  }, 60_000);

  it("is due again after 03:00 in Nairobi", () => {
    const at = (iso: string) => new Date(iso);
    const seededAt = { lastResetAt: at("2026-12-30T09:00:00+03:00"), dataVersion: reset.DATA_VERSION };
    expect(reset.isDue(seededAt, at("2026-12-31T02:59:00+03:00"))).toBe(false);
    expect(reset.isDue(seededAt, at("2026-12-31T03:01:00+03:00"))).toBe(true);
  });

  it("turns off every outside service even when real keys are present", () => {
    expect([envModule.smsEnabled, envModule.emailEnabled, envModule.cloudinaryEnabled]).toEqual([false, false, false]);
    expect(envModule.mpesaEnabled).toBe(true); // simulated
  });

  it("signs visitors in with one click, and repairs an account an earlier visitor broke", async () => {
    const owner = await signIn("OWNER");
    expect((await call("GET", "/dashboard", undefined, owner.cookie)).statusCode).toBe(200);
    const desk = await signIn("RECEPTIONIST");
    expect((await call("PATCH", `/staff/${desk.user.id}`, { isActive: false, role: "WORKER" }, owner.cookie)).statusCode).toBe(200);
    expect((await signIn("RECEPTIONIST")).user.role).toBe("RECEPTIONIST");
    expect((await call("POST", "/demo/login", { role: "MANAGER" })).statusCode).toBe(400);
  });

  it("blocks what would spoil it for the next visitor", async () => {
    const { cookie } = await signIn("OWNER");
    for (const [m, p] of [["PATCH", "/auth/change-password"], ["POST", "/auth/request-password-reset"], ["POST", "/branches"], ["PATCH", "/branches/abc?x=1"]] as const) {
      const res = await call(m, p, {}, cookie);
      expect([p, res.statusCode, res.json().error]).toEqual([p, 403, "DEMO_DISABLED"]);
    }
  });

  it("names the customer and order on a shop payment", async () => {
    const { cookie } = await signIn("OWNER");
    const rows = (await call("GET", "/payments", undefined, cookie)).json() as Array<{ shopOrder: { orderNo: number; name: string } | null }>;
    expect(rows.find((r) => r.shopOrder)?.shopOrder).toMatchObject({ orderNo: expect.any(Number), name: expect.any(String) });
  });

  it("lets a sample product be edited while keeping its picture", async () => {
    const { cookie } = await signIn("OWNER");
    const p = await prisma.stockItem.findFirstOrThrow();
    const save = (images: string[]) => call("PATCH", `/shop/products/${p.id}`, { salePrice: p.salePrice, images }, cookie);
    expect((await save(p.images)).statusCode).toBe(200);
    expect((await save(["https://evil.example/x.svg"])).statusCode).toBe(400);
  });

  it("takes a booking with a deposit that approves itself", async () => {
    const services = (await call("GET", "/public/services")).json() as Array<{ id: string; durationMin: number }>;
    const service = services.find((s) => s.durationMin === 60)!;
    let startAt = "";
    for (let d = 2; d < 14 && !startAt; d++) {
      const date = new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
      startAt = (await call("GET", `/public/availability?serviceId=${service.id}&date=${date}`)).json().slots[0]?.startAt ?? "";
    }
    expect(startAt).not.toBe("");
    const res = await call("POST", "/public/bookings", { serviceId: service.id, startAt, name: "Test Visitor", phone: "0712345678" });
    expect(res.json()).toMatchObject({ requiresPayment: true, depositAmount: 500 });
    await expect.poll(async () => (await call("GET", `/public/holds/${res.json().holdId}`)).json().status, { timeout: 12_000, interval: 500 }).toBe("PAID");
    const booking = await prisma.booking.findFirstOrThrow({ where: { client: { phone: "+254712345678" } }, include: { payments: true } });
    expect(booking).toMatchObject({ status: "CONFIRMED", depositPaid: 500, payments: [{ amount: 500, method: "MPESA" }] });
  }, 20_000);

  it("completes appointments whose time has passed", async () => {
    await reset.completePastBookings(new Date(Date.now() + 2 * 86_400_000));
    const left = await prisma.booking.count({ where: { status: "CONFIRMED", endAt: { lt: new Date() } } });
    expect(left).toBe(0);
    const [paid] = await prisma.$queryRaw<Array<{ wrong: number }>>`
      SELECT count(*)::int AS wrong FROM "Booking" b WHERE b.paid AND b.status = 'COMPLETED'
      AND b.price - b.discount <> (SELECT coalesce(sum(p.amount), 0) FROM "Payment" p WHERE p."bookingId" = b.id)`;
    expect(paid!.wrong).toBe(0);
  });

  it("wipes what visitors did, and keeps them signed in", async () => {
    const { cookie } = await signIn("OWNER");
    await prisma.branch.updateMany({ data: { name: "Changed by a visitor" } });
    expect(await reset.resetDemoIfDue(true)).toBe(true);
    expect((await call("GET", "/public/info")).json().name).toBe("Kanga Lane Studio");
    expect(await prisma.client.count({ where: { phone: "+254712345678" } })).toBe(0);
    expect((await call("GET", "/auth/me", undefined, cookie)).statusCode).toBe(200);
  }, 60_000);
});
