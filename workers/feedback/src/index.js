// glyx.org/feedback/'s quick note with screenshots, anonymously: the page posts the note and up
// to MAX_FILES pictures here; the pictures go to Workers KV under a random name, kept KEEP_DAYS, and the note goes on to
// the Google Form the page uses without pictures, with a link to each picture in Attachments. So
// every note ends up in one Sheet. Nothing here keeps the sender's IP address or anything else
// about them. Setup: README.md beside this folder.

/** Pictures in one note, and the size of each. */
export const MAX_FILES = 3;
export const MAX_BYTES = 5 * 1024 * 1024;
/** Days a picture is kept: KV deletes it by itself after that. */
export const KEEP_DAYS = 180;
/** Characters kept of each text field. */
const MAX_TEXT = { kind: 20, message: 4000, contact: 200, version: 40 };

/** The picture formats taken, told by their first bytes, not by what the browser says. */
const KINDS = [
  { ext: "png", type: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  { ext: "jpg", type: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  { ext: "gif", type: "image/gif", magic: [0x47, 0x49, 0x46, 0x38] },
  { ext: "webp", type: "image/webp", magic: [0x52, 0x49, 0x46, 0x46], at8: [0x57, 0x45, 0x42, 0x50] },
];

export function sniff(bytes) {
  const b = new Uint8Array(bytes.slice(0, 12));
  const starts = (m, at = 0) => m.every((x, i) => b[at + i] === x);
  return KINDS.find((k) => starts(k.magic) && (!k.at8 || starts(k.at8, 8))) || null;
}

const json = (body, status, headers) => new Response(JSON.stringify(body), { status, headers: { ...headers, "content-type": "application/json" } });

/** CORS for the origins in ALLOW_ORIGIN (comma-separated), so only the page can post. */
function cors(req, env) {
  const origin = req.headers.get("origin") || "";
  const allowed = String(env.ALLOW_ORIGIN || "https://glyx.org").split(",").map((s) => s.trim());
  return allowed.includes(origin)
    ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", vary: "origin" }
    : null;
}

async function turnstileOk(env, token) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token) return false;
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
  return Boolean((await r.json().catch(() => ({}))).success);
}

const clip = (v, n) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);

async function note(req, env, headers) {
  const type = req.headers.get("content-type") || "";
  if (!type.startsWith("multipart/form-data")) return json({ error: "bad-request" }, 400, headers);
  // The body is read whole: refuse it before that when it says it is too big.
  const length = Number(req.headers.get("content-length") || 0);
  if (length > MAX_FILES * MAX_BYTES + 64 * 1024) return json({ error: "too-big" }, 413, headers);

  let data;
  try {
    data = await req.formData();
  } catch {
    return json({ error: "bad-request" }, 400, headers);
  }
  if (data.get("website")) return json({ ok: true }, 200, headers); // the honeypot: a bot, say yes and drop it
  if (env.LIMITER) {
    // Cloudflare's rate limiting binding, keyed by the connection only for this check; not stored.
    const { success } = await env.LIMITER.limit({ key: req.headers.get("cf-connecting-ip") || "anon" });
    if (!success) return json({ error: "slow-down" }, 429, headers);
  }
  if (!(await turnstileOk(env, data.get("cf-turnstile-response")))) return json({ error: "challenge" }, 403, headers);

  const fields = Object.fromEntries(Object.entries(MAX_TEXT).map(([k, n]) => [k, clip(data.get(k), n)]));
  if (fields.message.length < 3) return json({ error: "empty" }, 400, headers);

  const files = data.getAll("shot").filter((f) => f && typeof f === "object" && f.size > 0);
  if (files.length > MAX_FILES) return json({ error: "too-many" }, 400, headers);
  const shots = [];
  for (const f of files) {
    if (f.size > MAX_BYTES) return json({ error: "too-big" }, 413, headers);
    const bytes = await f.arrayBuffer();
    const kind = sniff(bytes);
    if (!kind) return json({ error: "not-a-picture" }, 415, headers);
    shots.push({ bytes, kind });
  }

  const day = new Date().toISOString().slice(0, 10);
  const links = [];
  for (const { bytes, kind } of shots) {
    const key = `${day}/${crypto.randomUUID()}.${kind.ext}`;
    await env.SHOTS.put(key, bytes, { metadata: { type: kind.type }, expirationTtl: KEEP_DAYS * 86400 });
    links.push(`${env.PUBLIC_URL.replace(/\/$/, "")}/shot/${key}`);
  }

  const form = new URLSearchParams();
  const put = (entry, value) => entry && form.set(entry, value);
  put(env.ENTRY_KIND, fields.kind || "other");
  put(env.ENTRY_MESSAGE, fields.message);
  put(env.ENTRY_CONTACT, fields.contact);
  put(env.ENTRY_VERSION, fields.version);
  put(env.ENTRY_ATTACHMENTS, links.join("\n"));
  const sent = await fetch(env.FORM_ACTION, { method: "POST", body: form, redirect: "manual" }).catch(() => null);
  // Google answers 200, or a redirect to its thank-you page.
  if (!sent || sent.status >= 400) return json({ error: "form" }, 502, headers);
  return json({ ok: true, shots: links.length }, 200, headers);
}

/** A picture by the name in the link: random, so only the reader of the Sheet has it. */
async function shot(path, env) {
  const key = decodeURIComponent(path.slice("/shot/".length));
  if (!/^\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.(png|jpg|gif|webp)$/.test(key)) return new Response("Not found", { status: 404 });
  const { value, metadata } = await env.SHOTS.getWithMetadata(key, { type: "arrayBuffer" });
  if (!value) return new Response("Not found", { status: 404 });
  return new Response(value, {
    headers: {
      "content-type": metadata?.type || "application/octet-stream",
      "cache-control": "private, max-age=86400",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
      "x-robots-tag": "noindex",
    },
  });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname.startsWith("/shot/")) return shot(url.pathname, env);
    if (url.pathname !== "/note") return new Response("Not found", { status: 404 });
    const headers = cors(req, env);
    if (!headers) return new Response("Forbidden", { status: 403 });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") return json({ error: "method" }, 405, headers);
    return note(req, env, headers);
  },
};
