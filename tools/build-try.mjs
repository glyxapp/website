// Builds try/: Glyx's own widgets for the page glyx.org/try/, which runs them in the browser.
// Copies, unchanged but for the SDK's address, the widgets that need no network and nothing of
// the desktop (no system, keys, AI usage or pills), the SDK they load, and the dev host of the
// Glyx repo (tools/plugin-dev/host-core.mjs) that answers their calls in the page.
//
//   node tools/build-try.mjs [path to the Glyx repo]      (default: ../Glyx)
//
// Run it again when those widgets or the SDK change in Glyx, and commit try/.

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const GLYX = path.resolve(process.argv[2] || path.join(ROOT, "../Glyx"));
const OUT = path.join(ROOT, "try");
// The order is the page's: try/index.html lays them out.
const WIDGETS = ["glyx.clock", "glyx.countdown", "glyx.calendar", "glyx.vocab", "glyx.todo", "glyx.timer", "glyx.habits", "glyx.spending"];
const SDK = ["glyx-sdk.js", "glyx-sdk.css", "lunar.js"];
// Where a page finds the SDK: /_sdk/ in Glyx, /try/sdk/ here (GitHub Pages leaves out folders
// that start with "_").
const SDK_URL = "/try/sdk/";

if (!fs.existsSync(path.join(GLYX, "sdk/glyx-sdk.js"))) {
  console.error(`not the Glyx repo: ${GLYX}`);
  process.exit(1);
}

/** Copies a widget's folder; its pages and scripts load the SDK from SDK_URL. */
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name);
    const b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b);
    else if (/\.(html|js|css)$/.test(e.name)) fs.writeFileSync(b, fs.readFileSync(a, "utf8").replaceAll("/_sdk/", SDK_URL));
    else fs.copyFileSync(a, b);
  }
}

for (const sub of ["p", "sdk"]) fs.rmSync(path.join(OUT, sub), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "sdk"), { recursive: true });
for (const f of SDK) fs.copyFileSync(path.join(GLYX, "sdk", f), path.join(OUT, "sdk", f));
// A module as .js: every static host serves that as JavaScript, not every one .mjs.
fs.copyFileSync(path.join(GLYX, "tools/plugin-dev/host-core.mjs"), path.join(OUT, "host-core.js"));

const manifests = {};
for (const id of WIDGETS) {
  const dir = path.join(GLYX, "plugins", id);
  const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const perms = Object.keys(m.permissions || {});
  const desktop = perms.filter((p) => ["net", "net.lan", "system", "keys", "ai.usage", "media", "video", "commands"].includes(p));
  if (desktop.length) throw new Error(`${id} needs ${desktop.join(", ")}, which a browser page does not have`);
  copyDir(dir, path.join(OUT, "p", id));
  manifests[id] = m;
}
const version = JSON.parse(fs.readFileSync(path.join(GLYX, "package.json"), "utf8")).version;
fs.writeFileSync(path.join(OUT, "widgets.json"), JSON.stringify({ glyx: version, widgets: manifests }) + "\n");

const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((t, e) => t + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log(`try/: ${WIDGETS.length} widgets from Glyx ${version}, ${(size(OUT) / 1024).toFixed(0)} KB`);
