// The gallery page (/gallery/), as Get more in the app: one tab per kind (Templates, Widgets,
// Mini apps, Companions, Plugins, Skins), with search and tags. It shows catalog/catalog.json
// (built by tools/build.py) with "Open in Glyx" (a glyx:// link the app confirms before changing
// anything) and a download, beside what comes with Glyx itself (gallery/builtin.json, written by
// tools/build-gallery.mjs from the Glyx repo) and the skins.

const $ = (sel) => document.querySelector(sel);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.filter((c) => c != null && c !== false));
  return el;
}

function icon(name, cls = "i") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", cls);
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", name.startsWith("w-") ? `/gallery/icons.svg#${name}` : `#${name}`);
  svg.append(use);
  return svg;
}

let toastTimer;
function toast(...content) {
  const el = $("#toast");
  el.replaceChildren(...content);
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), 9000);
}

/** Without Glyx installed the link does nothing, so say what else to do. */
function openInGlyx(item) {
  location.href = item.link;
  const file = item.file.split("/").pop();
  toast(h("b", {}, "Opening Glyx… "), "Glyx shows what will change before anything is applied. Nothing happened? ",
    h("a", { href: "/#download" }, "Download Glyx"), `, or download ${file} and drop it on the Glyx window.`);
}

const fileButton = (item, label) => h("a", { class: "btn", href: item.file, download: "" }, icon("i-download"), label);
const openButton = (item, label) => h("button", { class: "btn primary", onclick: () => openInGlyx(item) }, icon("i-open"), label);

function yamlView(text) {
  const pre = h("pre", { class: "yaml" });
  for (const line of text.split("\n")) {
    const m = line.match(/^(\s*(?:- )?)([\w.-]+)(:)(.*)$/);
    if (/^\s*#/.test(line)) pre.append(h("span", { class: "c" }, line), "\n");
    else if (m) pre.append(m[1], h("span", { class: "k" }, m[2]), m[3] + m[4], "\n");
    else pre.append(line, "\n");
  }
  return pre;
}

/** A screenshot; click to see it full size. */
function shot(src, alt, cls = "") {
  if (!src) return null;
  if (/^https?:/.test(src)) src = new URL(src).pathname;
  const img = h("img", { src, alt, loading: "lazy", decoding: "async" });
  const box = h("button", { class: `shot ${cls}`, title: "Enlarge", onclick: () => zoom(src, alt) }, img);
  img.onerror = () => box.remove();
  return box;
}

function zoom(src, alt) {
  const close = () => {
    box.remove();
    removeEventListener("keydown", onKey);
  };
  const onKey = (e) => e.key === "Escape" && close();
  const box = h("div", { class: "zoom", role: "dialog", "aria-label": alt, onclick: close }, h("img", { src, alt }));
  addEventListener("keydown", onKey);
  document.body.append(box);
}

// ---- Cards ----

function templateCard(t) {
  const preview = h("button", { class: "btn quiet", "aria-expanded": "false" }, "Preview");
  const card = h("article", { class: "card" },
    shot(t.preview, `Preview of ${t.name}`),
    h("h3", {}, t.name),
    h("p", {}, t.description),
    h("div", { class: "meta" }, `${t.pages.length} page${t.pages.length > 1 ? "s" : ""} · ${t.count} widgets`),
    h("div", { class: "tags" }, ...t.widgets.map((w) => h("span", { class: "tag" }, w))),
    h("div", { class: "actions" }, openButton(t, "Open in Glyx"), fileButton(t, "Download .yml"), preview));
  let view = null;
  preview.onclick = async () => {
    if (view) {
      view.remove();
      view = null;
      preview.setAttribute("aria-expanded", "false");
      return;
    }
    preview.setAttribute("aria-expanded", "true");
    view = yamlView(await (await fetch(t.file)).text());
    card.insertBefore(view, card.lastElementChild);
  };
  return card;
}

function widgetCard(w) {
  return h("article", { class: "card" },
    shot(w.preview, `Preview of ${w.name}`, "tl"),
    h("h3", {}, w.name, h("small", {}, w.pluginName)),
    h("p", {}, w.description),
    h("div", { class: "tags" }, w.builtin ? h("span", { class: "tag" }, "Built in") : h("span", { class: "tag src" }, `Needs ${w.pluginName}`),
      ...w.tags.map((t) => h("span", { class: "tag" }, t))),
    h("div", { class: "actions" }, openButton(w, "Add to Glyx"), fileButton(w, "Download .json")));
}

function sourceCard(s) {
  const kb = Math.max(1, Math.round(s.size / 1024));
  return h("article", { class: "card" },
    shot(s.preview, `Preview of ${s.name}`, "tl"),
    h("h3", {}, s.name, h("small", {}, `${s.version} · ${s.id}`)),
    h("p", {}, s.description),
    h("div", { class: "meta" }, `By ${s.author} · ${kb} KB`),
    s.permissions?.length
      ? h("ul", { class: "perms" }, ...s.permissions.map((p) => h("li", {}, p)))
      : h("ul", { class: "perms none" }, h("li", {}, "Needs no network, files or system access")),
    h("div", { class: "actions" }, openButton(s, "Install in Glyx"), fileButton(s, "Download .zip"),
      s.code ? h("a", { class: "btn quiet", href: s.code }, icon("github"), "Code") : null));
}

/** A widget that comes with Glyx: nothing to install. */
function builtinTile(p) {
  return h("article", { class: "tile" },
    h("div", { class: "ic" }, p.icon ? icon(p.icon) : icon("i-widget")),
    h("div", {}, h("h4", {}, p.name), h("p", {}, p.description), h("code", {}, p.id)));
}

const APP_SHOTS = {
  "glyx.notes": "/assets/shots/app-notes.webp",
  "cleon.portfolio": "/assets/shots/app-portfolio.webp",
  "cleon.vocab": "/assets/shots/app-vocabulary.webp",
  "glyx.calendar": "/assets/shots/app-lunar-calendar.webp",
};

function appCard(p) {
  const ic = `/gallery/apps/${p.id}.webp`;
  return h("article", { class: "card app" },
    shot(APP_SHOTS[p.id], `${p.app} in Glyx`) || h("div", { class: "shot banner", "aria-hidden": "true" }, h("img", { src: ic, alt: "", width: 96, height: 96, loading: "lazy" })),
    h("div", { class: "app-head" }, h("img", { class: "app-ic", src: ic, alt: "", width: 44, height: 44, loading: "lazy" }),
      h("h3", {}, p.app, h("small", {}, p.id))),
    h("p", {}, p.description),
    h("div", { class: "tags" }, h("span", { class: "tag" }, "Built in")));
}

function skinCard(s) {
  return h("article", { class: "card" },
    shot(`/gallery/skins/${s.file}.webp`, `The ${s.name} skin`),
    h("h3", {}, s.name, s.schemes ? h("small", {}, s.schemes) : null),
    h("p", {}, s.description));
}

// The skins that come with Glyx (src/themes/index.js), each on the same dashboard.
const SKINS = [
  { file: "glyx-dark", name: "Glyx", schemes: "dark · light", description: "The default: calm blue on slate, dark or light." },
  { file: "glyx-light", name: "Glyx, light", description: "The default skin in its light scheme." },
  { file: "aurora-dark", name: "Aurora", description: "Polar night: green and violet light waving over snowy peaks under the stars." },
  { file: "neon-dark", name: "Neon 84", description: "Eighties synthwave: a striped sun, a running grid floor, glowing pink and cyan." },
  { file: "lofi-dark", name: "Lo-fi Café", description: "A rainy night at the café window: warm light, a spinning record, a cup of coffee." },
  { file: "nasa-dark", name: "Mission Control", description: "Spacecraft HUD: amber and cyan readouts, corner brackets, a coordinate grid." },
  { file: "mochi-light", name: "Mochi", schemes: "light · dark", description: "Cute and pastel: big round corners, sticker shadows, a kitten and sparkles. A starry night in dark mode." },
  { file: "nature-light", name: "Grove", schemes: "light · dark", description: "Young leaves and morning sun, serif type, falling leaves. A forest with fireflies in dark mode." },
  { file: "tet-light", name: "Tết", description: "Lunar New Year: vermilion and gold, swinging lanterns, falling apricot and peach blossoms." },
  { file: "ocean-dark", name: "Ocean", description: "Deep water: blue that darkens to the seabed, teal light on glassy cards." },
  { file: "paper-light", name: "Paper", schemes: "light · dark", description: "Modern and minimal: paper white, thin lines, black accent. Graphite in dark mode." },
  { file: "liquid-dark", name: "Liquid Glass", schemes: "dark · light", description: "Clear glass with smooth glossy edges. See-through: the desktop shows behind it." },
  { file: "mecha-dark", name: "Forge", description: "Heavy machinery: steel grey, warning orange, cut corners, rivets and hazard stripes." },
  { file: "project-dark", name: "PROJECT", description: "Cyberpunk: black metal, crimson and hologram cyan, cut corners and glowing circuit edges." },
  { file: "hextech-dark", name: "Hextech", description: "Brass and glowing crystals in Art Nouveau frames." },
  { file: "phosphor-dark", name: "Phosphor", description: "A green CRT terminal: monospace type, phosphor glow, flickering scan lines." },
];

const CATEGORIES = [["time", "Time and calendar"], ["productivity", "Productivity"], ["system", "PC, AI and services"], ["data", "Data and money"],
  ["news", "News"], ["fun", "Fun"], ["other", "Other"]];

// ---- Tabs ----

/** What a package of the catalog brings: listed without `kinds`, a widget, as every package once was. */
const kindsOf = (s) => (Array.isArray(s.kinds) ? s.kinds : ["widget"]);

function tabs(catalog, builtin) {
  const of = (kind) => catalog.sources.filter((s) => kindsOf(s).includes(kind));
  const widgets = builtin.plugins.filter((p) => p.widget);
  // The mini apps with a screenshot first.
  const apps = builtin.plugins.filter((p) => p.app).sort((a, b) => !APP_SHOTS[a.id] - !APP_SHOTS[b.id]);
  return [
    { id: "templates", label: "Templates", lead: "Finished dashboards: pages, widgets and a skin. Open one in Glyx, see what changes, keep it or roll back.",
      count: catalog.templates.length, groups: [{ items: catalog.templates, card: templateCard, grid: "grid" }] },
    { id: "widgets", label: "Widgets", lead: "Every widget that comes with Glyx, widgets set up for a job, and new kinds of widgets to install.",
      count: widgets.length + catalog.widgets.length + of("widget").length,
      groups: [
        { title: "Ready-made", sub: "Built-in widgets with useful settings filled in. Add one to the page you are on.", items: catalog.widgets, card: widgetCard, grid: "grid", hideEmpty: true },
        { title: "To install", sub: "New kinds of widgets, each a small sandboxed plugin you can read first. Glyx lists what it may access before you agree.", items: of("widget"), card: sourceCard, grid: "grid", hideEmpty: true },
        ...CATEGORIES.map(([cat, title], i) => ({ title: i ? title : `Built in · ${title}`, items: widgets.filter((p) => p.category === cat), card: builtinTile, grid: "tiles", hideEmpty: true })),
      ] },
    { id: "apps", label: "Mini apps", lead: "Widgets that open into a full app, in a tab of the dashboard or a window of their own.",
      count: apps.length + of("app").length,
      groups: [{ items: apps, card: appCard, grid: "grid" }, { title: "To install", items: of("app"), card: sourceCard, grid: "grid", hideEmpty: true }] },
    { id: "companions", label: "Companions", lead: "A pet that lives on your dashboard: pet it, lift it, throw it a ball.",
      count: of("companion").length,
      groups: [{ items: of("companion"), card: sourceCard, grid: "grid",
        empty: () => h("div", { class: "empty" }, "None in the catalog yet. ", h("a", { href: "/#pet" }, "Meet Beagle on the home page"), ".") }] },
    { id: "plugins", label: "Plugins", lead: "Services and commands that run in the background without a card: a pill, a notification, a command in the palette.",
      count: of("plugin").length,
      groups: [{ items: of("plugin"), card: sourceCard, grid: "grid", empty: () => h("div", { class: "empty" }, "No plugins in the catalog yet.") }] },
    { id: "skins", label: "Skins", lead: "Change the whole look at once: colours, cards and the scene behind them. The same dashboard in each; in Glyx, Settings › Appearance.",
      count: SKINS.length, groups: [{ items: SKINS, card: skinCard, grid: "grid" }] },
  ];
}

const text = (i) => [i.name, i.app, i.description, i.pluginName, i.id, ...(i.widgets || []), ...(i.tags || [])].join(" ").toLowerCase();

function render(catalog, builtin) {
  const all = tabs(catalog, builtin);
  const nav = $("#tabs"), main = $("#tab"), search = $("#search"), chips = $("#chips");
  let tag = new URLSearchParams(location.search).get("tag");
  const current = () => all.find((t) => `#${t.id}` === location.hash) || all[0];

  const draw = () => {
    const tab = current();
    const q = search.value.trim().toLowerCase();
    nav.replaceChildren(...all.map((t) => h("a", { href: `#${t.id}`, class: "tab-link", "aria-current": t === tab ? "page" : null },
      t.label, h("span", { class: "count" }, String(t.count)))));
    const tags = [...new Set(tab.groups.flatMap((g) => g.items.flatMap((i) => i.tags || [])))].sort();
    if (!tags.includes(tag)) tag = null;
    chips.replaceChildren(...(tags.length ? [null, ...tags] : []).map((t) => h("button", {
      class: "chip", "aria-pressed": String(t === tag), onclick: () => {
        tag = t;
        const url = new URL(location.href);
        if (t) url.searchParams.set("tag", t);
        else url.searchParams.delete("tag");
        history.replaceState(null, "", url);
        draw();
      },
    }, t ?? "All")));
    const filtering = !!(q || tag);
    const groups = tab.groups.map((g) => {
      const shown = g.items.filter((i) => (!tag || i.tags?.includes(tag)) && (!q || text(i).includes(q)));
      if (!shown.length && (filtering || g.hideEmpty)) return null;
      return h("div", { class: "group" },
        g.title ? h("h2", {}, g.title) : null, g.sub ? h("p", { class: "sub" }, g.sub) : null,
        shown.length ? h("div", { class: g.grid }, ...shown.map(g.card)) : g.empty?.() ?? h("div", { class: "empty" }, "Nothing here yet."));
    }).filter(Boolean);
    $("#tabHead").replaceChildren(h("h1", {}, tab.label), h("p", { class: "lead" }, tab.lead));
    main.replaceChildren(...(groups.length ? groups : [h("div", { class: "empty" }, "Nothing matches.")]));
    document.title = `${tab.label} — Glyx gallery`;
  };
  search.oninput = draw;
  addEventListener("hashchange", () => { draw(); scrollTo({ top: 0 }); });
  draw();
}

Promise.all([
  fetch("/catalog/catalog.json").then((r) => r.json()).catch(() => ({ templates: [], widgets: [], sources: [], failed: true })),
  fetch("/gallery/builtin.json").then((r) => r.json()).catch(() => ({ plugins: [] })),
]).then(([catalog, builtin]) => {
  render(catalog, builtin);
  if (catalog.failed) toast(h("b", {}, "The catalog could not be loaded. "), "What comes with Glyx is still listed; try again later for the rest.");
});
