// Read-only site checks. All write routes receive deliberately incomplete forms.
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const origin = "https://kamana.in";
const pages = ["/", "/search", "/post", "/post/success", "/delete", "/grievance", "/grievance/track", "/admin", "/privacy", "/safety", "/terms"];
const assets = new Set(["/static/fonts/noto-serif-devanagari.woff2"]);
const titles = new Set();

async function request(url, data) {
  return fetch(url, {
    signal: AbortSignal.timeout(20000),
    ...(data && {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify(data),
    }),
  });
}

const www = await request("https://www.kamana.in/");
assert.equal(www.url, origin + "/");
await www.body.cancel();
await Promise.all(pages.map(async path => {
  const res = await request(origin + path);
  assert.equal(res.status, 200, path);
  const { document } = new JSDOM(await res.text()).window;
  assert.ok(document.title.includes("Kamana"), path);
  titles.add(document.title);
  if (path === "/post") assert.ok(document.querySelector('[name="contact_consent"][required]'));
  if (path === "/admin") assert.ok(document.querySelector("[data-more]"));
  for (const a of document.querySelectorAll("a[href^='/']")) {
    assert.ok(pages.includes(new URL(a.getAttribute("href"), origin).pathname), "Unrecognized link on " + path);
  }
  for (const el of document.querySelectorAll("link[href],script[src],script[data-src]")) {
    const src = el.getAttribute("href") || el.getAttribute("src") || el.getAttribute("data-src");
    if (src.startsWith("/")) assets.add(src);
  }
}));
assert.equal(titles.size, pages.length);
console.log("PASS www redirect, 11 distinct pages, internal links and current form markup");

const js = new Map();
async function checkAsset(src) {
  const res = await request(origin + src);
  assert.equal(res.status, 200, src);
  assert.ok(!res.headers.get("content-type")?.includes("text/html"), src);
  if (src.endsWith(".js")) js.set(src, await res.text());
  else assert.ok((await res.arrayBuffer()).byteLength, src);
}
await Promise.all([...assets].map(checkAsset));
for (const [src, body] of js) {
  if (!src.includes("/otp-")) continue;
  for (const [, name] of body.matchAll(/(?:\.\/|\/assets\/)(firebase-[\w-]+\.js)/g)) {
    if (!js.has("/assets/" + name)) await checkAsset("/assets/" + name);
  }
}
const bundle = [...js.values()].join("\n");
assert.ok(bundle.includes("auth/billing-not-enabled"), "Firebase outage message missing");
const backend = bundle.match(/https:\/\/[a-z0-9-]+\.convex\.cloud/)?.[0];
assert.ok(backend, "Missing production Convex URL");
for (const file of ["india_states_districts", "trades_jobs"]) {
  const data = await (await request(origin + "/static/data/" + file + ".json")).json();
  assert.ok(Object.keys(data).length > 30, file);
}
console.log("PASS linked assets, OTP bundle, locations and professions");

for (const path of ["send-otp", "profile", "delete-profile", "grievance"]) {
  const res = await request(origin + "/api/" + path, { phone: "123" });
  assert.equal(res.status, 422, path);
  const data = await res.json();
  assert.equal(data.ok, false);
  assert.ok(data.message?.includes(path === "profile" || path === "grievance" ? "name" : "mobile"), path);
}
console.log("PASS validation on all four public write routes");
for (const [path, args] of [
  ["profiles:searchPage", { state: "Delhi", cursor: null }],
  ["profiles:searchPage", { state: "Delhi", profession: "stitching", related: true, cursor: null }],
  ["grievances:track", { ticket: "KAM-000000000000" }],
]) {
  const res = await request(backend + "/api/query", { path, args, format: "json" });
  const data = await res.json();
  assert.equal(data.status, "success", path);
  if (path === "grievances:track") assert.equal(data.value, null);
  else assert.ok(Array.isArray(data.value.results) && data.value.results.length <= 60, path);
}
console.log("PASS live Convex search, related search and unrecognized reference lookup");
console.log("Manual checks remain for SMS delivery, email delivery and Google sign-in.");
