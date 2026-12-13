import { convexTest } from "convex-test";
import rateLimiter from "@convex-dev/rate-limiter/test";
import { afterEach, expect, test, vi } from "vitest";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
import { resend } from "../convex/grievances";
import { normalizeIndianMobile } from "../convex/lib";
import { parseApplication } from "../convex/profiles";

const modules = import.meta.glob("../convex/**/*.ts");
const server = { secret: "local-test-only-".repeat(3), ip: "192.0.2.1" };
const admin = { email: "admin@example.com", emailVerified: true, subject: "test-admin" };
const fields = {
  name: "Sample", phone: "9000000001", state: "Delhi", city: "New Delhi",
  profession: "Tailor", job_profile: "", contact_consent: "yes",
};
const complaint = { name: "Example", email: "person@example.com", category: "Other", details: "Test complaint" };

function setup() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  vi.stubEnv("SERVER_SECRET", server.secret);
  vi.stubEnv("ADMIN_EMAILS", admin.email);
  vi.stubEnv("OTP_DEV_MODE", "true");
  vi.stubEnv("RESEND_API_KEY", "mock");
  vi.stubEnv("MAIL_FROM", "testing@example.com");
  vi.stubEnv("GRIEVANCE_INBOX", "team@example.com");
  vi.stubEnv("REPORT_INBOX", "reports@example.com");
  return t;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("mobile and PIN inputs are validated before truncation", () => {
  expect(normalizeIndianMobile("+91 90000-00001")).toBe("+919000000001");
  expect(normalizeIndianMobile("09000000001")).toBe("+919000000001");
  expect(normalizeIndianMobile("9000000001x")).toBeNull();
  expect(parseApplication({ ...fields, city: "__PIN__", pincode: "1100012" }).ok).toBe(false);
});

test("apply, update while hidden, and delete in the isolated OTP environment", async () => {
  const t = setup();
  const phone = fields.phone;
  const send = { ...server, phone, purpose: "profile" as const };
  expect(await t.action(api.otp.send, send)).toMatchObject({ ok: true, dev: true, phone: "+91" + phone });
  expect(await t.action(api.otp.send, send)).toMatchObject({ ok: false, message: expect.stringMatching(/minute/) });
  const args = { ...server, idToken: "dev:000000", fields };
  expect(await t.action(api.profiles.submit, { ...args, fields: { ...fields, contact_consent: "" } }))
    .toMatchObject({ ok: false, message: expect.stringMatching(/agree/) });
  expect(await t.action(api.profiles.submit, args)).toMatchObject({ ok: true, replaced: false, hidden: false });
  const listed = await t.query(api.profiles.search, { state: fields.state, profession: "Tailor" });
  expect(listed).toHaveLength(1);
  expect(listed[0]).not.toHaveProperty("contactConsentAt");
  const saved = await t.run(ctx => ctx.db.get(listed[0].id));
  expect(saved?.contactConsentAt).toBeGreaterThan(0);
  await t.withIdentity(admin).mutation(api.admin.setProfileStatus, { id: listed[0].id, status: "hidden" });
  expect(await t.action(api.profiles.submit, args)).toMatchObject({ ok: true, replaced: true, hidden: true });
  expect(await t.query(api.profiles.search, { state: fields.state })).toHaveLength(0);
  expect(await t.action(api.profiles.remove, { ...server, phone, idToken: args.idToken })).toMatchObject({ ok: true });
  expect(await t.run(ctx => ctx.db.query("profiles").collect())).toHaveLength(0);
});

test("state search returns newest listings first regardless of city", async () => {
  const t = setup();
  for (const [i, city] of ["Z", "B", "A"].entries()) {
    const parsed = parseApplication({ ...fields, city, phone: String(9000000001 + i) });
    if (!parsed.ok) throw new Error(parsed.message);
    await t.mutation(internal.profiles.upsert, { profile: parsed.profile });
  }
  expect((await t.query(api.profiles.search, { state: "Delhi" })).map(r => r.city)).toEqual(["A", "B", "Z"]);
});

test("dashboard filters can reach older complaints even if an entire page has no match", async () => {
  const t = setup();
  const a = t.withIdentity(admin);
  await t.run(async ctx => {
    for (let i = 0; i < 101; i++) {
      await ctx.db.insert("grievances", {
        ...complaint, status: i === 0 ? "received" : "resolved", ticket: "KAM-" + String(i).padStart(12, "A"),
        createdAt: Date.now(), updatedAt: Date.now(),
      });
    }
  });
  const args = { status: "open" as const, q: "Test complaint" };
  const first = await a.query(api.admin.grievances, args);
  expect(first.page).toHaveLength(0);
  expect(first.cursor).toBeTruthy();
  expect((await a.query(api.admin.grievances, { ...args, cursor: first.cursor })).page).toHaveLength(1);
  expect((await a.query(api.admin.stats, { table: "grievances", cursor: null })).counts)
    .toMatchObject({ complaints: 101, open: 1 });
});

test("complaint receipt, team copy, status email and daily report target the right recipients", async () => {
  const t = setup();
  const send = vi.spyOn(resend, "sendEmail").mockResolvedValue("mock" as never);
  const result = await t.action(api.grievances.submit, { ...server, fields: complaint });
  expect(result.ok).toBe(true);
  const ticket = result.ticket!;
  expect(await t.query(api.grievances.track, { ticket })).toMatchObject({ status: "received" });
  const a = t.withIdentity(admin);
  const { page } = await a.query(api.admin.grievances, { status: "open", q: ticket });
  const update = { id: page[0]._id, status: "resolved" as const, resolutionNote: "Done", notify: true };
  await a.mutation(api.admin.updateGrievance, update);
  await a.mutation(api.admin.updateGrievance, update);
  await t.mutation(internal.profileReports.send, {});
  expect(send.mock.calls.map(([, mail]) => (mail as unknown as { to: string }).to)).toEqual([
    complaint.email, "team@example.com", complaint.email, "reports@example.com",
  ]);
  expect(await t.query(api.grievances.track, { ticket })).toMatchObject({ status: "resolved", resolutionNote: "Done" });
});

test("a complaint stays trackable and the team copy is attempted if the receipt cannot be queued", async () => {
  const t = setup();
  const send = vi.spyOn(resend, "sendEmail").mockRejectedValueOnce(new Error("unavailable")).mockResolvedValue("mock" as never);
  vi.spyOn(console, "error").mockImplementation(() => {});
  const result = await t.action(api.grievances.submit, { ...server, fields: complaint });
  expect(send).toHaveBeenCalledTimes(2);
  expect(await t.query(api.grievances.track, { ticket: result.ticket! })).toMatchObject({ status: "received" });
});

test("a rare job on a later search page is reachable", async () => {
  const t = setup();
  await t.run(async ctx => {
    for (let i = 0; i <= 250; i++) {
      const parsed = parseApplication({ ...fields, profession: i === 0 ? "Cook" : "Driver", phone: String(9000000001 + i) });
      if (!parsed.ok) throw new Error(parsed.message);
      await ctx.db.insert("profiles", { ...parsed.profile, createdAt: Date.now(), updatedAt: Date.now(), status: "published" });
    }
  });
  const args = { state: "Delhi", profession: "Cook" };
  const first = await t.query(api.profiles.searchPage, { ...args, cursor: null });
  expect(first.results).toHaveLength(0);
  expect(first.cursor).toBeTruthy();
  const second = await t.query(api.profiles.searchPage, { ...args, cursor: first.cursor });
  expect(second.results).toMatchObject([{ jobProfile: "Cook" }]);
  expect(second.cursor).toBeNull();
});

test("scheduled cleanup resets only inactive counters", async () => {
  vi.useFakeTimers();
  try {
    const t = setup();
    const { rateLimiter: counters } = await import("../convex/lib");
    const name = "otpPhoneMinute";
    const key = "local-test";
    const args = { limits: [{ name, key }] };
    const lastUse = () => t.run(async ctx => (await counters.getValue(ctx, name, { key })).ts);
    await t.mutation(internal.otp.reserve, args);
    await t.mutation(internal.otp.expireInactive, args);
    expect(await lastUse()).toBeGreaterThan(0);
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    await t.mutation(internal.otp.expireInactive, args);
    expect(await lastUse()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
