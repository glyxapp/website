// Writes gallery/builtin.json and gallery/icons.svg from the Glyx repo: the widgets and mini apps
// that come with Glyx (plugins/*/manifest.json) and the icons they name
// (the <symbol>s of src/index.html). The gallery page lists them beside the catalog.
//
//   node tools/build-gallery.mjs [path to the Glyx repo, default ../Glyx]

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const GLYX = path.resolve(process.argv[2] || path.join(ROOT, "../Glyx"));
const en = (v) => (v && typeof v === "object" ? v.en ?? Object.values(v)[0] : v) ?? "";

const plugins = [];
for (const dir of fs.readdirSync(path.join(GLYX, "plugins")).sort()) {
  const file = path.join(GLYX, "plugins", dir, "manifest.json");
  if (!fs.existsSync(file)) continue;
  const m = JSON.parse(fs.readFileSync(file, "utf8"));
  const apps = (m.contributes?.apps || []).map((a) => ({ id: a.id, name: en(a.name) || en(m.name), widget: !!a.widget }));
  plugins.push({
    id: m.id,
    name: en(m.name),
    description: en(m.description),
    icon: m.icon || null,
    category: m.category || "other",
    app: apps.length ? apps[0].name : null,
    // A mini app with no card of its own (Claude mode) is not listed among the widgets.
    widget: !apps.length || apps.some((a) => a.widget),
  });
}

// The icons named, as a sprite of the app's own symbols.
const html = fs.readFileSync(path.join(GLYX, "src/index.html"), "utf8");
// A widget's icon is the shell's symbol "w-<icon>".
const want = new Set(plugins.map((p) => p.icon && `w-${p.icon}`).filter(Boolean));
const symbols = [...html.matchAll(/<symbol\b[^>]*\bid="([^"]+)"[^>]*>[\s\S]*?<\/symbol>/g)].filter(([, id]) => want.has(id)).map(([s]) => s);
const found = new Set(symbols.map((s) => s.match(/id="([^"]+)"/)[1]));
for (const p of plugins) p.icon = p.icon && found.has(`w-${p.icon}`) ? `w-${p.icon}` : null;

fs.mkdirSync(path.join(ROOT, "gallery"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "gallery/builtin.json"), JSON.stringify({ plugins }, null, 1) + "\n");
fs.writeFileSync(path.join(ROOT, "gallery/icons.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg">\n${symbols.join("\n")}\n</svg>\n`);
console.log(`${plugins.length} built-in plugins (${plugins.filter((p) => p.app).length} mini apps), ${symbols.length} icons`);
