import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../config/db";
import { AppError } from "../utils/errors";
import { sendToken } from "../utils/sendToken";
import { DEMO_ACCOUNTS, DEMO_BRANCH_ID } from "./demo-data";

const loginSchema = z.object({ role: z.enum(["OWNER", "RECEPTIONIST", "WORKER"]) });

/** One-click sign-in for visitors. Only registered in demo mode. */
export async function demoRoutes(app: FastifyInstance) {
  app.post("/login", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { role } = loginSchema.parse(req.body);
    // Visitors share these accounts, so undo anything an earlier visitor did that would lock the next one out.
    const staff = await prisma.staff.update({
      where: { id: DEMO_ACCOUNTS[role] },
      data: { role, isActive: true, branchId: DEMO_BRANCH_ID, department: null, mustChangePassword: false, canSwitchBranches: role === "OWNER" },
    });
    sendToken(reply, { sub: staff.id, role: staff.role, branchId: staff.branchId });
    return reply.send({
      user: { id: staff.id, name: staff.name, email: staff.email, role: staff.role, branchId: staff.branchId, canSwitchBranches: staff.canSwitchBranches, department: staff.department, mustChangePassword: false },
    });
  });
}

/** Things that would spoil the demo for the next visitor. */
const BLOCKED: Array<[method: string, path: RegExp]> = [
  ["PATCH", /^\/api\/v1\/auth\/change-password\/?$/],
  ["POST", /^\/api\/v1\/auth\/(request-password-reset|reset-password)\/?$/],
  // A second branch would put a "choose your branch" screen in front of everyone.
  ["POST", /^\/api\/v1\/branches\/?$/],
  ["PATCH", /^\/api\/v1\/branches\/[^/]+\/?$/],
];

export function protectDemo(app: FastifyInstance) {
  app.addHook("onRequest", async (req, reply) => {
    reply.header("X-Robots-Tag", "noindex, nofollow");
    const path = req.url.split("?")[0]!;
    if (BLOCKED.some(([m, p]) => m === req.method && p.test(path))) throw new AppError(403, "This is switched off in the demo.", "DEMO_DISABLED");
  });
}
