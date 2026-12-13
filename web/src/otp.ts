import { bilingual, firebaseMessage } from "./messages";
import { postJson, type ApiResult } from "./http";
import type { ConfirmationResult } from "firebase/auth";

/**
 * Wires a form with a "Send OTP" button and an OTP input, like the original site:
 * Send OTP → message under the field → Submit verifies the code and saves.
 *
 * 1. /api/send-otp applies our rate limits and warns if the number already has a profile.
 * 2. Firebase sends the SMS (in dev mode the server skips Firebase; use 000000).
 * 3. On submit Firebase confirms the code and gives us an ID token, which the server verifies.
 */
export function setupOtpForm(
  form: HTMLFormElement,
  purpose: "profile" | "delete",
  submit: (idToken: string) => Promise<ApiResult>,
  onSuccess: (result: ApiResult) => void,
) {
  const phone = form.querySelector<HTMLInputElement>('[name="phone"]')!;
  const code = form.querySelector<HTMLInputElement>("[data-otp-code]")!;
  const message = form.querySelector<HTMLElement>("[data-otp-message]")!;
  const send = form.querySelector<HTMLButtonElement>("[data-send-otp]")!;
  const submitButton = form.querySelector<HTMLButtonElement>('button[type="submit"]');

  let confirmation: ConfirmationResult | undefined;
  let devMode = false;
  let sentTo = "";
  let verifiedToken: string | undefined; // reused if the save fails for a non-OTP reason

  const show = (result: ApiResult) => {
    message.textContent = bilingual(result.message || "Please try again.");
    if (typeof result.warning === "string") {
      const warning = document.createElement("strong");
      warning.style.display = "block";
      warning.style.marginTop = "6px";
      warning.style.color = "#8e5447";
      warning.textContent = `⚠ ${bilingual(result.warning)}`;
      message.appendChild(warning);
    }
    message.dataset.state = result.ok ? "ok" : "error";
  };
  let busy = false;
  function setBusy(value: boolean) {
    busy = value;
    send.disabled = value;
    if (submitButton) submitButton.disabled = value;
    // Read-only controls still participate in FormData on submit.
    phone.readOnly = code.readOnly = value;
    if (value) {
      message.textContent = bilingual("Please wait…");
      message.dataset.state = "";
    }
  }

  function resetVerification() {
    confirmation = undefined;
    verifiedToken = undefined;
    devMode = false;
    sentTo = "";
    code.value = "";
  }

  send.addEventListener("click", async () => {
    if (busy || !phone.reportValidity()) return;
    const requestedPhone = phone.value;
    setBusy(true);
    try {
      const result = await postJson("/api/send-otp", { phone: requestedPhone, purpose });
      if (!result.ok) return show(result);
      if (typeof result.phone !== "string") return show({ ok: false });
      // A refused resend (e.g. the one-minute limit) leaves the previous code usable.
      const dev = result.dev === true;
      const next = dev ? undefined : await (await import("./firebase")).sendSms(result.phone);
      if (phone.value !== requestedPhone) return resetVerification();
      resetVerification();
      confirmation = next;
      sentTo = requestedPhone;
      devMode = dev;
      show({ ...result, message: "A verification code has been sent by SMS." });
    } catch (err) {
      show({ ok: false, message: firebaseMessage(err) });
    } finally {
      setBusy(false);
    }
  });

  async function token(): Promise<{ ok: true; idToken: string } | { ok: false; message: string }> {
    const typed = code.value.trim();
    if (phone.value !== sentTo || (!devMode && !confirmation)) {
      return { ok: false, message: "Request a code for this number, then enter it here." };
    }
    if (devMode) return { ok: true, idToken: `dev:${typed}` };
    if (verifiedToken) return { ok: true, idToken: verifiedToken };
    try {
      const { confirmCode } = await import("./firebase");
      verifiedToken = await confirmCode(confirmation!, typed);
      return { ok: true, idToken: verifiedToken };
    } catch (err) {
      return { ok: false, message: firebaseMessage(err) };
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const t = await token();
      const result = t.ok ? await submit(t.idToken) : t;
      if (result.ok) return onSuccess(result);
      if (result.message === "Request a code for this number, then enter it here." ||
          result.message === "Verification could not be completed. Please try again.") {
        resetVerification();
      }
      show(result);
    } catch {
      show({ ok: false, message: "Could not connect. Please try again." });
    } finally {
      setBusy(false);
    }
    code.focus();
  });

  phone.addEventListener("input", resetVerification);
  [phone, code].forEach((input) =>
    input.addEventListener("input", () => {
      message.textContent = "";
      message.dataset.state = "";
    }),
  );
}
