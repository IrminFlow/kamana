import { v } from "convex/values";
import { action, internalMutation, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { MSG, assertServer, fail, hashKey, normalizeIndianMobile, rateLimiter, type LimitName } from "./lib";
import { devMode, verifiedPhone } from "./firebase";

/**
 * Checks every limit first and only consumes them if all pass, so a request blocked by
 * one limit doesn't use up the others. Returns the name of the first limit hit.
 */
export async function consumeLimits(
  ctx: ActionCtx,
  limits: { name: LimitName; key?: string }[],
): Promise<LimitName | null> {
  return ctx.runMutation(internal.otp.reserve, { limits });
}

// Keep the checks and updates in one transaction, including concurrent clicks.
const limitArgs = { limits: v.array(v.object({ name: v.string(), key: v.optional(v.string()) })) };
const DAY = 24 * 60 * 60 * 1000;

export const reserve = internalMutation({
  args: limitArgs,
  handler: async (ctx, { limits }): Promise<LimitName | null> => {
    for (const { name, key } of limits) {
      if (!(await rateLimiter.check(ctx, name as LimitName, { key })).ok) return name as LimitName;
    }
    for (const { name, key } of limits) {
      if (!(await rateLimiter.limit(ctx, name as LimitName, { key })).ok) return name as LimitName;
    }
    // The limiter replenishes allowances but keeps keyed rows unless explicitly reset.
    const keyed = limits.filter((limit) => limit.key);
    if (keyed.length) await ctx.scheduler.runAfter(DAY, internal.otp.expireInactive, { limits: keyed });
    return null;
  },
});

export const expireInactive = internalMutation({
  args: limitArgs,
  handler: async (ctx, { limits }) => {
    for (const { name, key } of limits) {
      if (!key) continue;
      const { ts } = await rateLimiter.getValue(ctx, name as LimitName, { key });
      // A more recent request schedules its own cleanup. Never reset an active window.
      if (ts > 0 && ts <= Date.now() - 2 * 60 * 60 * 1000) {
        await rateLimiter.reset(ctx, name as LimitName, { key });
      }
    }
  },
});

/** Rate-limits and checks the Firebase ID token for a phone. Shared by profile submit and delete. */
export async function verifyPhone(ctx: ActionCtx, phone: string, ip: string, idToken: string) {
  const blocked = await consumeLimits(ctx, [
    { name: "verifyPhone", key: await hashKey("phone", phone) },
    { name: "verifyIp", key: await hashKey("ip", ip) },
  ]);
  if (blocked) return fail(MSG.tooManyAttempts);
  return verifiedPhone(idToken.trim(), phone);
}

/**
 * Called by /api/send-otp before the browser asks Firebase to send the SMS. Applies our rate
 * limits and tells the browser whether this number already has a profile. Firebase adds its
 * own reCAPTCHA, quotas and SMS region policy on top.
 */
export const send = action({
  args: {
    secret: v.string(),
    ip: v.string(),
    phone: v.string(),
    purpose: v.union(v.literal("profile"), v.literal("delete")),
  },
  handler: async (ctx, args): Promise<{ ok: boolean; message: string; phone?: string; dev?: boolean; warning?: string }> => {
    assertServer(args.secret);
    const phone = normalizeIndianMobile(args.phone);
    if (!phone) return fail(MSG.invalidPhone);

    const existing: boolean = await ctx.runQuery(internal.profiles.existsByPhone, { phone });
    // Don't spend an SMS on deleting a profile that isn't there.
    if (args.purpose === "delete" && !existing) return fail(MSG.noProfile);

    const phoneKey = await hashKey("phone", phone);
    const blocked = await consumeLimits(ctx, [
      { name: "otpPhoneMinute", key: phoneKey },
      { name: "otpPhoneHour", key: phoneKey },
      { name: "otpIpHour", key: await hashKey("ip", args.ip) },
      { name: "otpGlobalHour" },
    ]);
    if (blocked === "otpPhoneMinute") return fail(MSG.waitMinute);
    if (blocked) return fail(MSG.tooManyCodes);

    return {
      ok: true,
      message: "", // Only the browser knows whether Firebase actually accepted the SMS.
      phone,
      dev: devMode(),
      ...(args.purpose === "profile" && existing ? { warning: MSG.profileExists } : {}),
    };
  },
});
