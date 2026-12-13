import "../polyfills";
import "../options.js";
import { formFields, postJson } from "../http";
import { setupOtpForm } from "../otp";
import { setupProfessionSuggestions } from "../profession-suggest";

setupProfessionSuggestions();

const form = document.querySelector<HTMLFormElement>(".job-application-form")!;

setupOtpForm(
  form,
  "profile",
  (idToken) => postJson("/api/profile", { ...formFields(form), idToken }),
  (result) => {
    const suffix = result.hidden ? "?replaced=1&hidden=1" : result.replaced ? "?replaced=1" : "";
    location.href = "/post/success" + suffix;
  },
);
