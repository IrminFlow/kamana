/** Hindi for every English message the backend returns (see convex/lib.ts MSG). */
const HINDI: Record<string, string> = {
  "A verification code has been sent by SMS.": "SMS से सत्यापन कोड भेज दिया गया है।",
  "Mobile number verified.": "मोबाइल नंबर सत्यापित हो गया है।",
  "Please wait a minute before requesting another code.": "दूसरा कोड मांगने से पहले एक मिनट प्रतीक्षा करें।",
  "Too many code requests. Please try again later.": "बहुत बार कोड मांगा गया है। कृपया बाद में फिर प्रयास करें।",
  "Request a code for this number, then enter it here.": "इस नंबर के लिए कोड मंगाएँ, फिर उसे यहाँ दर्ज करें।",
  "That code was not accepted. Check it and try again.": "यह कोड स्वीकार नहीं हुआ। जाँचकर फिर प्रयास करें।",
  "Please try again.": "कृपया फिर से प्रयास करें।",
  "The SMS provider could not complete this request. Please try again.": "SMS सेवा यह अनुरोध पूरा नहीं कर सकी। कृपया फिर प्रयास करें।",
  "We could not reach the SMS service. Please try again shortly.": "SMS सेवा से संपर्क नहीं हो सका। कृपया थोड़ी देर बाद प्रयास करें।",
  "Verification could not be completed. Please try again.": "सत्यापन पूरा नहीं हो सका। कृपया फिर प्रयास करें।",
  "Enter a valid 10-digit Indian mobile number.": "भारत का 10 अंकों का सही मोबाइल नंबर दर्ज करें।",
  "A profile already exists for this mobile number. Submitting will replace it.": "इस मोबाइल नंबर से पहले से एक प्रोफ़ाइल है। जमा करने पर वह बदल दी जाएगी।",
  "No profile was found for this mobile number.": "इस मोबाइल नंबर के लिए कोई प्रोफ़ाइल नहीं मिली।",
  "Your profile has been deleted.": "आपकी प्रोफ़ाइल हटा दी गई है।",
  "Too many attempts. Please try again later.": "बहुत अधिक प्रयास हुए। कृपया बाद में फिर प्रयास करें।",
  "Please enter your name.": "कृपया अपना नाम दर्ज करें।",
  "Please choose your state.": "कृपया अपना राज्य चुनें।",
  "Please choose your city.": "कृपया अपना शहर चुनें।",
  "Please enter a valid 6-digit PIN code.": "कृपया 6 अंकों का सही पिन कोड दर्ज करें।",
  "SMS verification is temporarily unavailable. Please contact info@kamana.in or try again later.": "SMS सत्यापन अभी उपलब्ध नहीं है। कृपया info@kamana.in पर संपर्क करें या बाद में फिर प्रयास करें।",
  "The browser check failed. Reload this page and try again.": "ब्राउज़र की जाँच पूरी नहीं हुई। पेज फिर से खोलकर प्रयास करें।",
  "Please agree to display your contact details.": "कृपया अपना संपर्क विवरण दिखाने की सहमति दें।",
  "Please enter your trade or job profile.": "कृपया अपनी कार्य-प्रोफ़ाइल चुनें।",
  "Please enter a valid email address.": "कृपया सही ईमेल पता दर्ज करें।",
  "Please wait…": "कृपया प्रतीक्षा करें…",
  "Could not connect. Please try again.": "संपर्क नहीं हो सका। कृपया फिर प्रयास करें।",
};

const FALLBACK = "कृपया ऊपर दिए निर्देश के अनुसार फिर प्रयास करें।";

export const bilingual = (en: string) => `${en} / ${HINDI[en] || FALLBACK}`;

/** Maps Firebase error codes to our user-facing messages (see convex/lib.ts MSG). */
export function firebaseMessage(err: unknown): string {
  const code = (err as { code?: string })?.code ?? "";
  switch (code) {
    case "auth/billing-not-enabled":
    case "auth/operation-not-allowed":
    case "auth/app-not-authorized":
    case "auth/unauthorized-domain":
    case "auth/invalid-api-key":
      console.warn("Firebase auth error", code);
      return "SMS verification is temporarily unavailable. Please contact info@kamana.in or try again later.";
    case "auth/captcha-check-failed":
    case "auth/invalid-app-credential":
    case "auth/missing-app-credential":
      return "The browser check failed. Reload this page and try again.";
    case "auth/invalid-verification-code":
    case "auth/missing-verification-code":
      return "That code was not accepted. Check it and try again.";
    case "auth/code-expired":
    case "auth/session-expired":
      return "Request a code for this number, then enter it here.";
    case "auth/too-many-requests":
    case "auth/quota-exceeded":
      return "Too many code requests. Please try again later.";
    case "auth/invalid-phone-number":
    case "auth/missing-phone-number":
      return "Enter a valid 10-digit Indian mobile number.";
    case "auth/network-request-failed":
      return "We could not reach the SMS service. Please try again shortly.";
    default:
      console.warn("Firebase auth error", code || "unknown");
      return "The SMS provider could not complete this request. Please try again.";
  }
}
