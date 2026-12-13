import "../polyfills";
import "../options.js";
import { convexQuery, escapeHtml } from "../http";
import { setupProfessionSuggestions } from "../profession-suggest";

type Profile = {
  id: string;
  name: string;
  state: string;
  city?: string;
  pincode?: string;
  trade?: string;
  jobProfile: string;
  experience?: string;
  expectedSalary?: string;
  specialisation?: string;
  email?: string;
  phone: string;
};

const p = new URLSearchParams(location.search);
const get = (k: string) => (p.get(k) || "").trim();
const main = document.querySelector("main")!;

/** Resolve the "Other / PIN code" dropdown choices the same way the form submits them. */
const state = get("state") === "__OTHER_STATE__" ? get("state_other") : get("state");
const byPin = get("location_mode") === "pincode" || get("city") === "__PIN__";
const pincode = byPin ? get("pincode") : "";
const city = byPin ? "" : get("city") === "__OTHER__" ? get("city_other") : get("city");
// Older links used separate Trade and Job dropdowns; treat them as a typed trade / job.
const legacyTrade = get("trade") === "__OTHER_TRADE__" ? get("trade_other") : get("trade");
const legacyJob = get("job") === "__OTHER__" ? get("job_other") : get("job");
const profession = get("q") || legacyJob || legacyTrade;

const box = document.querySelector<HTMLInputElement>("[data-profession-search]");
if (box) box.value = profession;
setupProfessionSuggestions();

function card(r: Profile) {
  const role = r.trade && r.trade.toLowerCase() !== r.jobProfile.toLowerCase() ? `${r.trade} · ${r.jobProfile}` : r.jobProfile;
  const where = r.city ? `${r.city}, ${r.state}` : `PIN ${r.pincode}, ${r.state}`;
  const digits = r.phone.replace(/\D/g, "");
  return (
    `<article class="profile"><div class="profile-top"><span class="initial">${escapeHtml(r.name.charAt(0).toUpperCase())}</span>` +
    (r.experience ? `<span class="tag">${escapeHtml(r.experience)}</span>` : "") +
    `</div><h3>${escapeHtml(r.name)}</h3><div class="role">${escapeHtml(role)}</div>` +
    `<div class="location">⌖ ${escapeHtml(where)}</div>` +
    (r.expectedSalary ? `<p class="salary">Expected salary: ${escapeHtml(r.expectedSalary)}</p>` : "") +
    (r.specialisation ? `<p>${escapeHtml(r.specialisation)}</p>` : "") +
    `<div class="contact">` +
    (r.email ? `<a href="mailto:${escapeHtml(r.email)}">Email: ${escapeHtml(r.email)}</a>` : "") +
    `<div class="mobile-contact"><a href="tel:${escapeHtml(r.phone)}">Mobile: ${escapeHtml(r.phone)}</a>` +
    `<a class="message-button" href="https://wa.me/${digits}" target="_blank" rel="noopener noreferrer">WhatsApp</a></div>` +
    `</div></article>`
  );
}

async function search(related: boolean) {
  type Batch = { results: Profile[]; cursor: string | null };
  const results: Profile[] = [];
  let cursor: string | null = null;
  do {
    const page: Batch = await convexQuery<Batch>("profiles:searchPage", {
      state, city, pincode, profession, related, cursor,
    });
    results.push(...page.results);
    cursor = page.cursor;
  } while (cursor && results.length < 60);
  return results.slice(0, 60);
}

async function render() {
  if (!state) return;
  const pill = [state, profession, city || (pincode && `PIN ${pincode}`)].filter(Boolean).join(" · ");
  let related = false;
  const head = (count: number) =>
    `<section class="results-head"><div><div class="eyebrow">${related ? "NO EXACT MATCHES" : "MATCHING PROFILES"}</div>` +
    (related
      ? `<h2>Closest matches for “${escapeHtml(profession)}”</h2>` +
        `<p class="results-note">${count} related profile${count === 1 ? "" : "s"} in this area</p>`
      : `<h2>${count} professional${count === 1 ? "" : "s"} found</h2>`) +
    `</div><span class="filter-pill">${escapeHtml(pill)}</span></section>`;

  const loading = document.createElement("p");
  loading.setAttribute("role", "status");
  loading.textContent = "Searching…";
  main.appendChild(loading);
  let results: Profile[];
  try {
    results = await search(false);
    // Nothing matched the typed job: show related jobs in the same place instead.
    if (profession && results.length === 0) {
      results = await search(true);
      related = results.length > 0;
    }
  } catch {
    main.insertAdjacentHTML(
      "beforeend",
      `<div class="empty"><span>⌕</span><h3>Could not load profiles</h3><p>Please check your connection and try again.</p></div>`,
    );
    return;
  } finally {
    loading.remove();
  }
  main.insertAdjacentHTML(
    "beforeend",
    head(results.length) +
      (results.length
        ? `<section class="result-grid">${results.map(card).join("")}</section>`
        : `<div class="empty"><span>⌕</span><h3>No matches yet</h3><p>Try another city or job name, leave the job blank to see everyone in the state, or check back as the community grows.</p></div>`),
  );
}

render();
