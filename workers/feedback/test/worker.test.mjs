// npm test (in workers/feedback) — the worker with a stand-in R2 bucket and Google Form.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import worker, { sniff, MAX_FILES } from "../src/index.js";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

let stored, posted, env;
beforeEach(() => {
  stored = new Map();
  posted = [];
  env = {
    PUBLIC_URL: "https://feedback.glyx.org",
    ALLOW_ORIGIN: "https://glyx.org,http://localhost:5181",
    FORM_ACTION: "https://docs.google.com/forms/d/e/X/formResponse",
    ENTRY_KIND: "entry.1", ENTRY_MESSAGE: "entry.2", ENTRY_CONTACT: "entry.3", ENTRY_VERSION: "entry.4", ENTRY_ATTACHMENTS: "entry.5",
    SHOTS: {
      put: async (k, v, o) => stored.set(k, { value: v, metadata: o.metadata, ttl: o.expirationTtl }),
      getWithMetadata: async (k) => stored.get(k) || { value: null, metadata: null },
    },
  };
  globalThis.fetch = async (url, init) => {
    posted.push({ url, body: new URLSearchParams(init.body) });
    return new Response("", { status: 200 });
  };
});

function post(fields, files = [], origin = "https://glyx.org") {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  for (const f of files) fd.append("shot", new Blob([f.bytes], { type: f.type || "image/png" }), f.name || "a.png");
  return worker.fetch(new Request("https://feedback.glyx.org/note", { method: "POST", body: fd, headers: { origin } }), env);
}

test("pictures are told by their bytes", () => {
  assert.equal(sniff(PNG.buffer).ext, "png");
  assert.equal(sniff(WEBP.buffer).ext, "webp");
  assert.equal(sniff(new TextEncoder().encode("<svg onload=alert(1)>").buffer), null);
});

test("a note with pictures stores them and passes links on to the form", async () => {
  const r = await post({ kind: "bug", message: "The weather card is stuck", version: "1.0.0" }, [{ bytes: PNG }, { bytes: WEBP }]);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, shots: 2 });
  assert.equal(r.headers.get("access-control-allow-origin"), "https://glyx.org");
  assert.equal(stored.size, 2);
  assert.equal([...stored.values()][0].ttl, 180 * 86400);
  assert.equal(posted.length, 1);
  const b = posted[0].body;
  assert.equal(b.get("entry.1"), "bug");
  assert.equal(b.get("entry.2"), "The weather card is stuck");
  assert.equal(b.get("entry.4"), "1.0.0");
  const links = b.get("entry.5").split("\n");
  assert.equal(links.length, 2);
  assert.match(links[0], /^https:\/\/feedback\.glyx\.org\/shot\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.png$/);

  const got = await worker.fetch(new Request(links[0]), env);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("content-type"), "image/png");
  assert.equal(got.headers.get("x-content-type-options"), "nosniff");
});

test("a note without pictures goes on too", async () => {
  const r = await post({ message: "Love it" });
  assert.equal(r.status, 200);
  assert.equal(posted[0].body.get("entry.1"), "other");
  assert.equal(posted[0].body.get("entry.5"), "");
});

test("what is not a picture, too many or empty notes are refused", async () => {
  assert.equal((await post({ message: "hello" }, [{ bytes: new TextEncoder().encode("<html>") }])).status, 415);
  assert.equal((await post({ message: "hello" }, Array.from({ length: MAX_FILES + 1 }, () => ({ bytes: PNG })))).status, 400);
  assert.equal((await post({ message: " " })).status, 400);
  assert.equal(stored.size, 0);
  assert.equal(posted.length, 0);
});

test("the honeypot is answered but dropped", async () => {
  const r = await post({ message: "buy now", website: "http://spam" });
  assert.equal(r.status, 200);
  assert.equal(posted.length, 0);
});

test("only the page's origins may post", async () => {
  assert.equal((await post({ message: "hello" }, [], "https://evil.example")).status, 403);
  const pre = await worker.fetch(new Request("https://feedback.glyx.org/note", { method: "OPTIONS", headers: { origin: "http://localhost:5181" } }), env);
  assert.equal(pre.status, 204);
});

test("a rate limit says slow down", async () => {
  env.LIMITER = { limit: async () => ({ success: false }) };
  assert.equal((await post({ message: "hello" })).status, 429);
});

test("only names the worker made can be read back", async () => {
  for (const p of ["/shot/../secret", "/shot/2026-01-01/x.png", "/shot/notes.json"]) {
    assert.equal((await worker.fetch(new Request("https://feedback.glyx.org" + p), env)).status, 404);
  }
});
