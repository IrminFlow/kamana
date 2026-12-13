import "./polyfills";
/**
 * Firebase phone sign-in. Loaded lazily (dynamic import) the first time someone taps
 * "Send OTP", so normal page loads stay small. Sessions live in memory only.
 */
import { initializeApp } from "firebase/app";
import {
  initializeAuth,
  inMemoryPersistence,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
  type Auth,
  type ConfirmationResult,
} from "firebase/auth";

let auth: Auth | undefined;
let verifier: RecaptchaVerifier | undefined;

function getAuthOnce() {
  if (!auth) {
    const app = initializeApp({
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      appId: import.meta.env.VITE_FIREBASE_APP_ID,
    });
    auth = initializeAuth(app, { persistence: inMemoryPersistence });
  }
  return auth;
}

/** Sends the SMS. `phone` must be E.164 (+91…). */
export async function sendSms(phone: string): Promise<ConfirmationResult> {
  const a = getAuthOnce();
  verifier?.clear();
  let holder = document.getElementById("recaptcha-holder");
  if (!holder) {
    holder = document.createElement("div");
    holder.id = "recaptcha-holder";
    document.body.appendChild(holder);
  }
  holder.replaceChildren();
  const container = document.createElement("div");
  holder.appendChild(container);
  verifier = new RecaptchaVerifier(a, container, { size: "invisible" });
  return signInWithPhoneNumber(a, phone, verifier);
}

/** Confirms the code and returns a short-lived ID token the server verifies. */
export async function confirmCode(confirmation: ConfirmationResult, code: string): Promise<string> {
  const { user } = await confirmation.confirm(code);
  const token = await user.getIdToken();
  await signOut(getAuthOnce());
  return token;
}
