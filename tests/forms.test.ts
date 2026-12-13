// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { setupOtpForm } from "../web/src/otp";
import { setupProfessionSuggestions } from "../web/src/profession-suggest";

const { sendSms, confirmCode } = vi.hoisted(() => ({ sendSms: vi.fn(), confirmCode: vi.fn() }));
vi.mock("../web/src/firebase", () => ({ sendSms, confirmCode }));

function load(path: string) {
  document.body.innerHTML = readFileSync("web/" + path + "/index.html", "utf8");
  return document.querySelector("form")!;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.resetModules();
  history.replaceState(null, "", "/");
  document.body.replaceChildren();
});

function otp(path = "post") {
  const form = load(path);
  const phone = form.querySelector<HTMLInputElement>('[name="phone"]')!;
  phone.value = "9000000001";
  const code = form.querySelector<HTMLInputElement>("[data-otp-code]")!;
  const button = form.querySelector<HTMLButtonElement>("[data-send-otp]")!;
  const message = form.querySelector<HTMLElement>("[data-otp-message]")!;
  const submit = vi.fn().mockResolvedValue({ ok: true });
  const done = vi.fn();
  const fetch = vi.fn(async () => Response.json({ ok: true, phone: "+919000000001", dev: false }));
  vi.stubGlobal("fetch", fetch);
  sendSms.mockResolvedValue({ verificationId: "one" });
  confirmCode.mockResolvedValue("test-token");
  setupOtpForm(form, path === "post" ? "profile" : "delete", submit, done);
  const send = async () => {
    button.click();
    await vi.waitFor(() => expect(button.disabled).toBe(false));
  };
  const save = () => form.dispatchEvent(new Event("submit", { cancelable: true }));
  return { form, phone, code, button, message, fetch, send, save, submit, done };
}

test.each(["post", "delete"])("%s explains a Firebase billing outage and unlocks the form", async (path) => {
  const f = otp(path);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  sendSms.mockRejectedValueOnce({ code: "auth/billing-not-enabled" });
  await f.send();
  expect(f.message.dataset.state).toBe("error");
  expect(f.message.textContent).toContain("info@kamana.in");
  expect(f.message.textContent).toContain("उपलब्ध नहीं");
  expect(f.phone.readOnly).toBe(false);
  expect(f.form.querySelector<HTMLButtonElement>('[type="submit"]')!.disabled).toBe(false);
  expect(f.submit).not.toHaveBeenCalled();
});

test("a refused resend preserves the first code, and a double submit verifies only once", async () => {
  const f = otp();
  await f.send();
  f.code.value = "123456";
  f.fetch.mockResolvedValueOnce(Response.json({ ok: false, message: "Please try again." }, { status: 422 }));
  await f.send();
  expect(f.code.value).toBe("123456");
  f.save();
  f.save();
  await vi.waitFor(() => expect(f.done).toHaveBeenCalledTimes(1));
  expect(confirmCode).toHaveBeenCalledExactlyOnceWith({ verificationId: "one" }, "123456");
  expect(f.submit).toHaveBeenCalledExactlyOnceWith("test-token");
});

test("a successful resend clears earlier input, and editing the mobile invalidates the new code", async () => {
  const f = otp();
  await f.send();
  f.code.value = "123456";
  await f.send();
  expect(f.code.value).toBe("");
  f.phone.value = "9000000002";
  f.phone.dispatchEvent(new Event("input"));
  f.save();
  await vi.waitFor(() => expect(f.message.textContent).toContain("Request a code"));
  expect(confirmCode).not.toHaveBeenCalled();
});

test("contact display is an explicit choice and gets posted with the profile", () => {
  const form = load("post");
  const box = form.querySelector<HTMLInputElement>("[name=contact_consent]")!;
  expect(box.checkValidity()).toBe(false);
  box.click();
  expect(new FormData(form).get("contact_consent")).toBe("yes");
});

test("a hidden profile update never claims the listing is live", async () => {
  history.replaceState(null, "", "/post/success?hidden=1&replaced=1");
  load("post/success");
  await import("../web/src/pages/success");
  expect(document.querySelector("[data-published]")!.hasAttribute("hidden")).toBe(true);
  expect(document.querySelector("[data-hidden]")!.hasAttribute("hidden")).toBe(false);
});

test("changing the state clears PIN mode and disables hidden validation and submission", async () => {
  history.replaceState(null, "", "/search?state=Delhi&location_mode=pincode&pincode=110001");
  const form = load("search");
  vi.stubGlobal("fetch", async () => Response.json([]));
  await import("../web/src/options.js");
  const pin = form.querySelector<HTMLInputElement>("[name=pincode]")!;
  await vi.waitFor(() => expect(pin.value).toBe("110001"));
  pin.value = "11";
  expect(form.checkValidity()).toBe(false);
  const state = form.querySelector<HTMLSelectElement>("[data-state]")!;
  state.value = "Haryana";
  state.dispatchEvent(new Event("change"));
  expect(form.checkValidity()).toBe(true);
  expect(new FormData(form).get("pincode")).toBeNull();
  expect(new FormData(form).get("city")).toBe("");
});

test("short suggestions use word boundaries and arrow selection works", async () => {
  const form = load("search");
  vi.stubGlobal("fetch", async () => Response.json({ Jobs: ["IT Support", "Security Guard", "Fitter"] }));
  setupProfessionSuggestions();
  const input = form.querySelector<HTMLInputElement>("[name=q]")!;
  await vi.waitFor(() => expect(input.getAttribute("role")).toBe("combobox"));
  input.value = "it";
  input.dispatchEvent(new Event("input"));
  expect(document.querySelectorAll("[role=option]")).toHaveLength(1);
  const item = document.querySelector<HTMLElement>("[role=option]")!;
  item.scrollIntoView = vi.fn();
  for (const key of ["ArrowDown", "Enter"]) input.dispatchEvent(new KeyboardEvent("keydown", { key }));
  expect(input.value).toBe("IT Support");
  expect(input.getAttribute("aria-expanded")).toBe("false");
});

test("the receipt reference survives a failed tracking lookup", async () => {
  history.replaceState(null, "", "/grievance/track?ticket=KAM-AAAAAAAAAAAA&new=1");
  load("grievance/track");
  vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
  await import("../web/src/pages/track");
  const out = document.querySelector("[data-track-result]")!;
  await vi.waitFor(() => expect(out.textContent).toContain("KAM-AAAAAAAAAAAA"));
  expect(out.textContent).toContain("could not check");
});

test("admin loads older matches, ignores stale tab responses and clears records on sign-out", async () => {
  load("admin");
  let userChanged: (user: {} | null) => Promise<void>;
  vi.doMock("../web/src/admin-auth", () => ({
    onUser: (callback: typeof userChanged) => { userChanged = callback; },
    token: async () => "test-token", signIn: vi.fn(), signOutAdmin: vi.fn(),
  }));
  let finish: () => void;
  const delayed = new Promise<void>(resolve => { finish = resolve; });
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { path, args } = JSON.parse(String(init.body));
    const ok = (value: unknown) => Response.json({ status: "success", value });
    if (path === "admin:me") return ok({ email: "admin@example.com" });
    if (path === "admin:stats") return ok({ counts: { profiles: 1, open: 1 }, cursor: null });
    if (path === "admin:profiles") {
      await delayed;
      return ok({ page: [], cursor: null });
    }
    if (path === "admin:grievances" && !args.cursor) return ok({ page: [], cursor: "older" });
    if (path === "admin:grievances") return ok({
      page: [{ _id: "test", ticket: "KAM-BBBBBBBBBBBB", name: "Example", email: "person@example.com", status: "received", createdAt: 1 }],
      cursor: null,
    });
    throw new Error(path);
  });
  await import("../web/src/pages/admin");
  await userChanged!({});
  document.querySelector<HTMLButtonElement>('[data-tab="grievances"]')!.click();
  const list = document.querySelector("[data-list]")!;
  await vi.waitFor(() => expect(list.textContent).toContain("KAM-BBBBBBBBBBBB"));
  finish!();
  await new Promise(resolve => setTimeout(resolve, 5));
  expect(list.textContent).toContain("KAM-BBBBBBBBBBBB");
  await userChanged!(null);
  expect(list.textContent).toBe("");
  expect(document.querySelector("[data-who]")!.textContent).toBe("");
});
