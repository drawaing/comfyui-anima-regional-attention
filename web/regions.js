// The editor inside the "Anima Regional Attention" node: one tab per character, with the
// place of every character on one canvas, as boxes or painted in its colour.
import { t } from "./lang.js";
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { readPicture } from "./pictureinfo.js";

const NODE = "AnimaRegionalAttention";
const COLORS = [["A", "#FF3030"], ["B", "#3060FF"], ["C", "#30D040"], ["D", "#FFD020"], ["E", "#20D8E8"], ["F", "#D040FF"]];
// Masks are saved in the colours above; on screen everything is shown in these softer ones.
const SHOWN = ["#C4706C", "#6C88C0", "#74A67C", "#C2AC68", "#68A6AE", "#A07EB2"];
const toRgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const RGB = COLORS.map(([, c]) => toRgb(c));
const SHOWN_RGB = SHOWN.map(toRgb);
const AUTO_LONG_SIDE = 1536;
const MASK_LONG_SIDE = 1024; // 320 at first: its steps were visible when enlarged
const LORA_TAG = /<lora:([^:>]+)(?::([-+\d.]+))?[^>]*>/gi;
let brushSize = 0.06; // kept here: undo builds the node anew
const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const round = (v) => Math.round(v * 1000) / 1000;

const STYLE = `
.anima-rgn { display:flex; flex-direction:column; gap:6px; height:100%; box-sizing:border-box; padding:2px 4px; font:12px sans-serif; color:var(--input-text,#ddd); }
.anima-rgn .row { display:flex; gap:4px; align-items:center; flex-wrap:wrap; flex:none; }
.anima-rgn .gap { flex:1; }
.anima-rgn button:where(:not([class^=lm-])) { background:var(--comfy-input-bg,#222); color:inherit; border:1px solid var(--border-color,#444); border-radius:5px; padding:4px 8px; font:inherit; cursor:pointer; white-space:nowrap; }
.anima-rgn button:where(:not([class^=lm-])):hover { filter:brightness(1.3); }
.anima-rgn button:where(:not([class^=lm-])):disabled { opacity:.35; cursor:default; filter:none; }
.anima-rgn button.on { outline:2px solid var(--input-text,#ddd); outline-offset:-2px; }
.anima-rgn button.auto { display:flex; align-items:center; gap:4px; }
.anima-rgn .tab { min-width:34px; font-weight:bold; border-bottom-width:4px; }
.anima-rgn .tab.off { opacity:.4; text-decoration:line-through; }
.anima-rgn .view { flex:1 1 180px; min-height:120px; position:relative; overflow:hidden; background:#0004; border-radius:5px; }
.anima-rgn .corner { position:absolute; right:4px; top:4px; z-index:1; display:flex; gap:4px; }
.anima-rgn .corner.low { top:auto; bottom:4px; }
.anima-rgn .corner button { opacity:.75; }
.anima-rgn .corner button:hover { opacity:1; }
.anima-rgn .corner button[hidden] { display:none; }
.anima-rgn.anima-rgn-info { position:fixed; z-index:10001; width:480px; max-width:calc(100vw - 16px); height:auto; max-height:min(760px, calc(100vh - 16px)); padding:10px; gap:8px; background:var(--comfy-menu-bg,#2a2a2a); border:1px solid var(--border-color,#555); border-radius:8px; box-shadow:0 8px 30px #000a; outline:none; }
.anima-rgn-info .title { cursor:move; touch-action:none; user-select:none; font-weight:bold; }
.anima-rgn-info .list { display:flex; flex-direction:column; gap:10px; overflow:auto; min-height:0; }
.anima-rgn-info .part { flex:none; }
.anima-rgn-info .part > .row, .anima-rgn-info summary { margin-bottom:4px; }
.anima-rgn-info summary { cursor:pointer; }
.anima-rgn-info .words-of { max-height:110px; overflow:auto; padding:6px; background:var(--comfy-input-bg,#222); border-radius:5px; font:12px monospace; white-space:pre-wrap; overflow-wrap:anywhere; user-select:text; cursor:text; }
.anima-rgn-info .small { font-size:11px; opacity:.7; overflow-wrap:anywhere; }
.anima-rgn.anima-rgn-big { position:fixed; inset:0; z-index:9998; /* ComfyUI's messages are at 9999 */ padding:12px; background:#111e; outline:none; }
.anima-rgn canvas { position:absolute; outline:none; touch-action:none; background:#1b1b1b; }
.anima-rgn .character { --more:0px; flex:0 0 calc(var(--more) + max(430px, 430px + (100% - 740px - var(--more)) * .7)); display:flex; flex-direction:column; gap:6px; }
.anima-rgn textarea { flex:1 1 calc(66px + var(--more, 0px)); min-height:calc(60px + var(--more, 0px)); resize:none; box-sizing:border-box; width:100%; background:var(--comfy-input-bg,#222); color:inherit; border:1px solid var(--border-color,#444); border-radius:5px; padding:6px; font:12px monospace; }
.anima-rgn .grip { flex:none; height:10px; margin:-5px 0 -6px; cursor:ns-resize; touch-action:none; display:flex; align-items:center; justify-content:center; }
.anima-rgn .grip::after { content:""; width:44px; height:3px; border-radius:2px; background:currentColor; opacity:.3; }
.anima-rgn .grip:hover::after, .anima-rgn .grip.held::after { opacity:.9; }
.anima-rgn .loras { flex:0 1 auto; max-height:132px; overflow:auto; display:flex; flex-direction:column; gap:3px; }
.anima-rgn .lm-lora-entry { flex:none; margin:0; cursor:default !important; touch-action:auto; }
.anima-rgn .loras.waiting { flex:4 1 72px; min-height:72px; max-height:none; }
.anima-rgn .head { display:flex; align-items:center; gap:6px; flex:none; min-height:22px; padding:0 4px; border:1px dashed transparent; border-radius:5px; opacity:.8; }
.anima-rgn .head button { padding:2px 8px; }
.anima-rgn .names { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.anima-rgn .folded > .adds ~ * { display:none; }
.anima-rgn .empty { padding:7px; text-align:center; border:1px dashed var(--border-color,#444); border-radius:6px; opacity:.6; }
.anima-rgn .movable, .anima-rgn .movable.lm-lora-entry { cursor:grab !important; touch-action:none; }
.anima-rgn.dragging .head.adds { border-color:#7aa2d6; opacity:1; }
.anima-rgn .drop { outline:2px solid #7aa2d6 !important; outline-offset:-2px; }
.anima-rgn-ghost { position:fixed; z-index:100000; pointer-events:none; padding:5px 10px; border-radius:6px; background:#2b3a4d; color:#e6eef8; font:12px sans-serif; box-shadow:0 4px 14px #0008; }
.anima-rgn .item { flex:none; display:flex; flex-direction:column; gap:3px; }
.anima-rgn .words { display:flex; align-items:center; gap:4px; padding-left:4px; }
.anima-rgn .words button { flex:none; display:flex; align-items:center; justify-content:center; height:22px; min-width:22px; padding:0 3px; }
.anima-rgn .words button[hidden] { display:none; }
.anima-rgn .words button.icon { width:28px; }
.anima-rgn .words button.icon.on { color:#8fd0a0; outline-color:#8fd0a0; }
.anima-rgn .words .text { flex:1; min-width:0; height:20px; line-height:20px; padding:0 6px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; border:1px solid var(--border-color,#444); border-radius:5px; font-size:11px; cursor:text; user-select:none; }
.anima-rgn .words .text.none { opacity:.45; }
.anima-rgn .words textarea { flex:1; min-width:0; min-height:0; height:56px; padding:3px 6px; font-size:11px; }
.anima-rgn .words .count { flex:none; font-size:11px; opacity:.7; min-width:24px; text-align:center; }
.anima-rgn .lora { display:flex; gap:4px; align-items:center; }
.anima-rgn .lora span { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.anima-rgn input[type=number], .anima-rgn input[type=text]:where(:not([class^=lm-])) { background:var(--comfy-input-bg,#222); color:inherit; border:1px solid var(--border-color,#444); border-radius:5px; padding:3px 5px; font:inherit; box-sizing:border-box; }
.anima-rgn input[type=number] { width:58px; }
.anima-rgn input[type=text]:where(:not([class^=lm-])) { flex:1; min-width:80px; }
.anima-rgn input[type=range] { width:80px; }
`;

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

const flip = ([x0, y0, x1, y1]) => [y0, x0, y1, x1]; // side by side <-> one above the other
const newCharacter = (i) => ({ on: true, prompt: "", loras: [], box: i % 2 ? [0.5, 0, 1, 1] : [0, 0, 0.5, 1], z: i + 1 });

function readState(text) {
  let saved = {};
  try { saved = JSON.parse(text || "{}") ?? {}; } catch { /* start empty */ }
  const characters = (saved.characters ?? []).slice(0, COLORS.length).map((c, i) => ({ ...newCharacter(i), ...c }));
  if (!characters.length) characters.push(newCharacter(0), newCharacter(1));
  return { area: saved.area === "mask" ? "mask" : "box", characters, mask: saved.mask ?? "" };
}

let lastPicture = null; // newest saved picture, shown behind the boxes
let ownPicture = null; // a picture dropped on the node is shown instead. Never saved: it would end up in every picture's workflow
let ownPrompts = null; // what readPicture() found in it
let infoWindow = null; // {panel, id}: the one window with those prompts, and the node it was opened from
const editors = new Set();
let lastRemoved = null; // {id, at, active, big}: undo removes the node and builds it anew
let loraFiles = null;
let lm = null; // the parts of LoRA Manager that are used here, when it is installed
const sameLora = (a, b) => a === b || (fileName(a) === fileName(b) && (a === fileName(a) || b === fileName(b)));
const fileName = (name) => name.replace(/^.*[\\/]/, "");

// Trigger words and outfits by LoRA file. `source` is what the files beside it say: Forge's activation
// text, else Civitai's first entry, and Civitai's other entries, which are usually outfits.
const TRIGGERS_FRESH = 60000; // they may be edited in LoRA Manager meanwhile
const triggers = new Map(); // name -> {at, ready, found: {source: {trigger, outfits}, trigger, outfits}}

// Words of a prompt: split at commas that are not inside brackets.
function splitWords(text) {
  const out = [""];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") { out[out.length - 1] += c + (text[++i] ?? ""); continue; }
    if (c === "(") depth++;
    if (c === ")") depth = Math.max(0, depth - 1);
    if (c === "," && !depth) out.push("");
    else out[out.length - 1] += c;
  }
  return out;
}
const wordsOf = (text) => splitWords(text).map((w) => w.trim()).filter(Boolean);
// The same word with or without a weight: "(blue eyes:1.2)" is "blue eyes".
const plainWord = (w) => w.trim().toLowerCase().replace(/^\(+(.*?)(:[\d.]+)?\)+$/s, "$1").replace(/\s+/g, " ").trim();
const plainSet = (words) => new Set(words.map(plainWord));

function withoutWords(text, words) {
  const gone = plainSet(words), kept = splitWords(text).filter((w) => !w.trim() || !gone.has(plainWord(w)));
  return kept.join(",").replace(/^[\s,]+/, "").replace(/[\s,]+$/, "");
}

async function readTriggers(name) {
  const get = async (url) => { const r = await api.fetchApi(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); };
  const own = await get(`/anima_regional/triggers?name=${encodeURIComponent(name)}`);
  let listed = [];
  if (lm) { // knows words that were edited in it
    try { listed = (await get(`/lm/loras/get-trigger-words?name=${encodeURIComponent(name)}`)).trigger_words ?? []; } catch (e) { console.warn("Anima regional: no trigger words from LoRA Manager", e); }
  }
  listed = (Array.isArray(listed) ? listed : [listed]).map((w) => wordsOf(String(w)).join(", ")).filter((w) => w && !/^(resized|datasets?)$/i.test(w));
  if (!listed.length) listed = own.civitai;
  const source = { trigger: own.forge || listed[0] || "", outfits: [...new Set(listed.slice(1))] };
  return { source, trigger: own.saved.trigger ?? source.trigger, outfits: own.saved.outfits ?? [...source.outfits] };
}

function triggersOf(name) {
  const known = triggers.get(name);
  if (known && Date.now() - known.at < TRIGGERS_FRESH) return known;
  const entry = { at: Date.now(), found: known?.found ?? null };
  entry.ready = readTriggers(name).then((found) => (entry.found = found), (e) => { console.warn("Anima regional: no trigger words", e); triggers.delete(name); return null; });
  triggers.set(name, entry);
  return entry;
}

async function rememberTriggers(name, found) {
  if (!wordsOf(found.trigger).length) found.trigger = found.source.trigger;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), body = { name };
  if (found.trigger !== found.source.trigger) body.trigger = found.trigger; // else no copy: later edits in Forge or LoRA Manager count
  if (!same(found.outfits, found.source.outfits)) body.outfits = found.outfits;
  for (const [key, entry] of triggers) if (entry.found && fileName(key) === fileName(name)) entry.found = found;
  const r = await api.fetchApi("/anima_regional/triggers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 404 || r.status === 405) throw new Error(t("Please restart ComfyUI", "ComfyUI를 껐다 켜 주세요"));
  if (!r.ok) throw new Error(t(`Saving failed (${r.status})`, `저장 실패 (${r.status})`));
}

const drawing = (paths) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
const TAG_ICON = drawing('<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r=".8" fill="currentColor"/>');
const WAND_ICON = drawing('<path d="M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8 19 13M17.8 6.2 19 5M12.2 6.2 11 5M3 21l9-9"/>');
const SHIRT_ICON = drawing('<path d="M20.4 3.5 16 2a4 4 0 0 1-8 0L3.6 3.5a2 2 0 0 0-1.3 2.2l.6 3.5a1 1 0 0 0 1 .8H6v10a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V10h2.1a1 1 0 0 0 1-.8l.6-3.5a2 2 0 0 0-1.3-2.2z"/>');

function pictureSize() {
  for (const n of app.graph?._nodes ?? []) {
    if (n.mode === 2 || n.mode === 4 || !/Empty.*Latent/i.test(n.comfyClass ?? "")) continue;
    const [w, h] = ["width", "height"].map((name) => Number(n.widgets?.find((x) => x.name === name)?.value));
    if (w > 0 && h > 0) return [w, h];
  }
  return [832, 1216];
}

// ---- finding the people in the picture behind (auto.py)
const toast = (severity, summary, detail, life = 5000) => app.extensionManager?.toast?.add?.({ severity, summary, detail, life });
let finding = false; // one at a time, for all nodes together

async function askAuto(kind, picture) {
  const { naturalWidth: w, naturalHeight: h } = picture, s = Math.min(1, AUTO_LONG_SIDE / Math.max(w, h));
  const canvas = el("canvas", { width: Math.round(w * s), height: Math.round(h * s) }), ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const body = await new Promise((done) => canvas.toBlob(done, "image/webp", 1)); // 1 is lossless, and much faster than PNG
  const ask = async (download) => {
    const r = await api.fetchApi(`/anima_regional/auto?kind=${kind}${download ? "&download=1" : ""}`, { method: "POST", body });
    if (r.headers.get("Content-Type")?.startsWith("image/")) return { mask: await createImageBitmap(await r.blob()) };
    if (r.status === 404 || r.status === 405) throw new Error(t("Please restart ComfyUI", "ComfyUI를 껐다 켜 주세요"));
    const found = await r.json();
    if (!r.ok) throw new Error(found.error ?? r.status);
    return found;
  };
  let found = await ask(false);
  if (found.need === "download") {
    toast("info", t(`First use: downloading ${found.size} MB of models`, `처음 한 번만 인식 모델을 받습니다 (${found.size}MB)`), t("It goes on by itself when they are there", "다 받으면 저절로 이어집니다"), 10000);
    found = await ask(true);
  }
  if (found.need === "ultralytics") throw new Error(t("The Python package ultralytics is missing. Install it with ComfyUI Manager or: pip install ultralytics", "파이썬 패키지 ultralytics가 없습니다. ComfyUI Manager로 설치하거나 pip install ultralytics 를 실행하세요"));
  if (found.need) throw new Error(t("The models could not be downloaded. Check the internet connection", "인식 모델을 받지 못했습니다. 인터넷 연결을 확인하세요"));
  return found;
}

async function autoFill(editor, kind) {
  const picture = ownPicture ?? lastPicture;
  if (finding) return;
  if (!picture?.naturalWidth) { toast("warn", t("There is no picture yet", "아직 그림이 없습니다"), t("Make one first, or drop one on this node", "그림을 먼저 뽑거나, 이 노드에 끌어다 놓으세요")); return; }
  const id = editor.node.id;
  finding = true;
  refreshAll();
  try {
    const found = await askAuto(kind, picture);
    const target = editor.node.graph ? editor : app.graph?.getNodeById(id)?.animaRegions; // undo builds the node anew
    if (!target) return;
    const people = kind === "box" ? target.takeBoxes(found, picture) : target.takeMask(found.mask, picture);
    if (people) toast("success", t(`${people} ${people > 1 ? "people" : "person"} found`, `${people}명 인식`), undefined, 2500);
    else toast("warn", t("Nobody was found in the picture", "그림에서 사람을 찾지 못했습니다"), t("Nothing was changed", "바뀐 것은 없습니다"));
  } catch (e) {
    console.error("Anima regional:", e);
    toast("error", kind === "box" ? t("Auto boxes failed", "자동 박스를 하지 못했습니다") : t("Auto mask failed", "자동 마스크를 하지 못했습니다"), String(e.message ?? e), 10000);
  } finally {
    finding = false;
    refreshAll();
  }
}

// ---- the prompts of the dropped picture
function refreshAll() {
  for (const e of editors) { e.renderTop(); e.draw(); }
}

function forgetPicture() {
  ownPicture = ownPrompts = null;
  closeInfo();
  refreshAll();
}

function closeInfo() {
  infoWindow?.panel.remove();
  infoWindow = null;
}

async function pictureBytes(file, link) {
  if (file) return file.arrayBuffer();
  const url = new URL(link, location.href);
  if (url.origin === location.origin) url.searchParams.delete("preview"); // a shrunk copy has no prompts
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.arrayBuffer();
}

// The widget a prompt is written in, from an input of a node back through its links.
function promptWidget(node, side) {
  let input = side;
  for (let i = 0; node && i < 40; i++) {
    const at = node.inputs?.findIndex((x) => x.name === input && x.link != null) ?? -1;
    if (at < 0) return null;
    node = node.getInputNode(at);
    const linked = (name) => node?.inputs?.some((x) => x.name === name && x.link != null);
    input = ["text", "string", "value", "prompt", side, "basic_pipe", "conditioning", "conditioning_1", "conditioning_to", "cond"].find(linked);
    if (input) continue;
    return node?.widgets?.find((w) => ["text", "string", "value", "prompt"].includes(w.name) && typeof w.value === "string") ?? null;
  }
  return null;
}

function negativeWidget() {
  const samplers = (app.graph?._nodes ?? []).filter((n) => /sampler/i.test(n.comfyClass ?? "") && n.inputs?.some((i) => i.name === "negative" && i.link != null));
  return promptWidget(samplers.find((n) => n.mode === 0) ?? samplers[0], "negative");
}

function write(widget, text) {
  if (!widget) return;
  widget.value = text;
  widget.callback?.(text);
}

function openInfo(editor) {
  closeInfo();
  const found = ownPrompts;
  if (!found) return;
  const panel = el("div", { className: "anima-rgn anima-rgn-info", tabIndex: -1 });
  infoWindow = { panel, id: editor.node.id };
  // Undo builds the node anew, so the editor is looked up when a button is pressed.
  const now = () => app.graph?.getNodeById(infoWindow?.id)?.animaRegions;
  const insert = (textContent, title, change) => {
    const b = el("button", { textContent, title });
    b.onclick = () => {
      const target = now();
      if (!target) { closeInfo(); return; }
      target.asUndoStep(() => change(target));
      app.graph.setDirtyCanvas(true, true);
      b.textContent = `${textContent} ✓`;
      setTimeout(() => { b.textContent = textContent; }, 1200);
    };
    return b;
  };
  const words = (text) => el("div", { className: "words-of", textContent: text });
  const loraNames = (loras) => loras.map((l) => `${fileName(l.name)} ${l.strength ?? 1}`).join(", ");
  const parts = [];
  // Looked up again when a button is pressed: undo builds those nodes anew too.
  const commonOf = (e) => promptWidget(e.node, "positive"), common = commonOf(editor), negative = negativeWidget();
  if (found.common) {
    const b = insert(t("Insert", "넣기"), t("Replace the common prompt with this", "공통 프롬프트를 이것으로 바꾸기"), (target) => write(commonOf(target), found.common));
    if (!common) { b.disabled = true; b.title = t("The node with the common prompt was not found. Select the text and copy it", "공통 프롬프트를 적는 노드를 찾지 못했습니다. 글을 끌어서 복사하세요"); }
    parts.push(el("div", { className: "part" }, el("div", { className: "row" }, el("b", { textContent: t("Common", "공통") }), el("div", { className: "gap" }), b), words(found.common)));
  }
  const tabs = Math.max(editor.state.characters.length, ...found.characters.map((c) => c.index + 1));
  for (const c of found.characters) {
    const name = el("b", { textContent: COLORS[c.index][0] });
    name.style.color = SHOWN[c.index];
    const targets = COLORS.slice(0, tabs).map(([letter], i) => insert(letter, t(`Insert into tab ${letter} (prompt and LoRAs)`, `${letter} 탭에 넣기 (프롬프트와 로라)`), (target) => target.takeCharacter(i, c)));
    const part = el("div", { className: "part" }, el("div", { className: "row" }, name, el("div", { className: "gap" }), el("span", { className: "small", textContent: t("Into tab", "넣을 탭") }), ...targets));
    if (c.prompt) part.append(words(c.prompt));
    if (c.loras.length) part.append(el("div", { className: "small", textContent: t(`LoRA: ${loraNames(c.loras)}`, `로라: ${loraNames(c.loras)}`) }));
    parts.push(part);
  }
  const folded = (title, text, ...buttons) => parts.push(el("details", { className: "part" }, el("summary", { textContent: title }), el("div", { className: "row" }, el("div", { className: "gap" }), ...buttons), words(text)));
  if (found.negative) folded(t("Negative", "네거티브"), found.negative, ...(negative ? [insert(t("Insert", "넣기"), t("Replace the negative prompt with this", "네거티브를 이것으로 바꾸기"), () => write(negativeWidget(), found.negative))] : []));
  if (found.inpaint) folded(t("Inpaint prompt", "인페인트에 적은 글"), found.inpaint);
  const small = [found.seed && t(`Seed ${found.seed}`, `시드 ${found.seed}`), found.size.replace("x", "×")].filter(Boolean).join(" · ");
  const foot = el("div", { className: "row" }, el("span", { className: "small", textContent: small }), el("div", { className: "gap" }));
  if (found.characters.length) {
    const letters = found.characters.map((c) => COLORS[c.index][0]).join("·"), withCommon = found.common && common;
    foot.append(insert(t(`Insert all: ${withCommon ? "Common·" : ""}${letters}`, `${withCommon ? "공통·" : ""}${letters} 모두 넣기`), t(`Prompts, character LoRAs${found.place ? " and places" : ""}. The negative prompt stays as it is`, `프롬프트와 캐릭터 로라${found.place ? ", 자리" : ""}까지 넣습니다. 네거티브는 바꾸지 않습니다`), (target) => {
      if (withCommon) write(commonOf(target), found.common);
      target.takeAll(found);
    }));
  }
  const close = el("button", { textContent: "✕", title: t("Esc closes it too", "Esc로도 닫힙니다"), onclick: closeInfo });
  const title = el("div", { className: "row title" }, el("span", { textContent: t("Prompts of this picture", "이 그림의 프롬프트") }), el("div", { className: "gap" }), close);
  panel.append(title, el("div", { className: "list" }, ...parts));
  if (found.styles.length) panel.append(el("div", { className: "small", textContent: t(`Style LoRAs: ${loraNames(found.styles)}`, `그림체 로라: ${loraNames(found.styles)}`) }));
  panel.append(foot);
  document.body.append(panel);

  const place = (x, y) => {
    panel.style.left = `${clamp(x, 0, Math.max(0, innerWidth - panel.offsetWidth))}px`;
    panel.style.top = `${clamp(y, 0, Math.max(0, innerHeight - 40))}px`;
  };
  const node = editor.view.getBoundingClientRect();
  const beside = node.right + 12 + panel.offsetWidth <= innerWidth || node.left < panel.offsetWidth + 12 ? node.right + 12 : node.left - panel.offsetWidth - 12;
  place(beside, Math.min(Math.max(8, node.top), Math.max(8, innerHeight - panel.offsetHeight - 8)));
  panel.addEventListener("toggle", () => { // an opened part must not push the buttons off the page
    const box = panel.getBoundingClientRect();
    if (box.bottom > innerHeight - 8) place(box.left, Math.max(8, innerHeight - box.height - 8));
  }, true);
  title.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || close.contains(e.target)) return;
    const box = panel.getBoundingClientRect(), dx = e.clientX - box.left, dy = e.clientY - box.top;
    title.setPointerCapture(e.pointerId);
    title.onpointermove = (ev) => place(ev.clientX - dx, ev.clientY - dy);
    title.onpointerup = title.onpointercancel = () => { title.onpointermove = null; };
  });
  for (const type of ["pointerdown", "wheel", "contextmenu", "dblclick"]) panel.addEventListener(type, (e) => e.stopPropagation());
  panel.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeInfo(); }
    else if (e.key === "Delete" || e.key === "Backspace" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c")) e.stopPropagation(); // not for the graph
  });
  panel.focus({ preventScroll: true });
}

class Editor {
  constructor(node) {
    this.node = node;
    this.state = readState("");
    this.active = 0;
    this.labels = null; // {w, h, data}: painted colours, 0 = nobody
    this.erase = false;
    this.buildLists();
    this.build();
    this.render();
    editors.add(this);
  }

  // ---- value kept in the workflow
  get value() { return JSON.stringify(this.state); }
  set value(text) {
    const maskBefore = this.state.mask;
    this.state = readState(text);
    this.active = clamp(this.active, 0, this.state.characters.length - 1);
    if (this.state.mask !== maskBefore) this.loadMask();
    this.render();
  }
  changed() {
    this.node.graph?.setDirtyCanvas?.(true, true);
    this.draw();
  }
  // ComfyUI notices changes by mouse by itself; anything else must be told to become an undo step.
  asUndoStep(change) {
    app.canvas?.emitBeforeChange?.();
    try { change(); } finally { app.canvas?.emitAfterChange?.(); }
  }
  get current() { return this.state.characters[this.active]; }
  get brush() { return brushSize; }
  set brush(v) { brushSize = v; }

  build() {
    this.root = el("div", { className: "anima-rgn" });
    this.top = el("div", { className: "row" });
    this.view = el("div", { className: "view" });
    this.canvas = el("canvas", { tabIndex: -1 });
    this.sizeButton = el("button", { onclick: () => this.enlarge(!this.big) });
    this.promptsButton = el("button", { textContent: "📋", title: t("Show the prompts of the dropped picture and insert what you need", "프롬프트 보기: 끌어다 놓은 그림의 프롬프트를 보고 골라 넣기"), onclick: () => (infoWindow?.id === this.node.id ? closeInfo() : openInfo(this)) });
    this.forgetButton = el("button", { textContent: t("Remove", "그림 빼기"), title: t("Remove the dropped picture and go back to the last one made", "끌어다 놓은 그림을 빼고 마지막에 만든 그림으로 돌아가기"), onclick: forgetPicture });
    this.view.append(this.canvas, el("div", { className: "corner" }, this.promptsButton, this.sizeButton), el("div", { className: "corner low" }, this.forgetButton));
    this.turnButton = el("button", { onclick: () => this.asUndoStep(() => this.turn()) });
    this.tabs = el("div", { className: "row" });
    this.tools = el("div", { className: "row" });
    this.text = el("textarea", { placeholder: t("This character's prompt (trigger words, looks, clothes, pose)", "이 캐릭터의 프롬프트 (트리거 워드, 생김새, 옷, 자세)"), spellcheck: false });
    this.text.addEventListener("input", () => { this.current.prompt = this.text.value; this.changed(); this.showAdded(); });
    this.grip = el("div", { className: "grip", title: t("Drag down to enlarge the prompt box. Double-click for the usual size", "아래로 끌면 프롬프트 칸이 커집니다. 더블클릭하면 원래 크기로 돌아갑니다"), ondblclick: () => this.asUndoStep(() => this.growText(0)) });
    this.grip.addEventListener("pointerdown", (e) => this.dragGrip(e));
    this.lorasHead = el("div", { className: "head adds" });
    this.loras = el("div", { className: "loras" });
    this.waitingRows = el("div", { className: "loras waiting" });
    // Its height depends on the node alone, so that the canvas and the tabs stay put when LoRAs are
    // added. A taller node gives most of the extra space to the waiting list.
    this.root.append(this.top, this.view, this.character = el("div", { className: "character" }, this.tabs, this.tools, this.text, this.grip, this.lorasHead, this.loras, this.buildAdd(), this.waitingRows));
    this.big = null; // covers the page while the boxes or the mask are enlarged
    this.enlarge(false);
    this.guard(this.root);
    this.passWheelButton(this.root);
    this.passWheel(this.root);
    this.leave = (e) => { if (!this.root.contains(e.target) && this.root.contains(document.activeElement)) document.activeElement.blur(); };
    window.addEventListener("pointerdown", this.leave, true);
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    this.canvas.addEventListener("pointerdown", (e) => this.press(e));
    this.canvas.addEventListener("pointermove", (e) => this.hover(e));
    this.canvas.addEventListener("pointerleave", () => { this.cursor = null; this.draw(); });
    this.canvas.addEventListener("wheel", (e) => this.resizeBrush(e), { passive: false });
    this.view.addEventListener("pointerenter", () => this.draw());
    this.resized = new ResizeObserver(() => { this.fitText(); this.draw(); });
    this.resized.observe(this.root);
    this.resized.observe(this.view);
  }

  guard(part) {
    // Nothing of this reaches the graph by itself; passWheel() and passWheelButton() hand over what it should get.
    for (const type of ["pointerdown", "wheel", "contextmenu", "dblclick"]) part.addEventListener(type, (e) => e.stopPropagation());
    // While the editor has the keyboard, Delete is about the chosen box and never reaches
    // ComfyUI, which would delete the whole node. Rebuilt buttons lose the focus: keep it here.
    part.addEventListener("click", () => { if (!part.contains(document.activeElement)) this.focus(); });
    part.addEventListener("keydown", (e) => this.key(e));
    this.acceptPictures(part);
  }

  // Dragging with the wheel button moves the graph, also from here, like on ComfyUI's own prompt boxes.
  // Before anything inside sees it, so nothing is painted, dragged or scrolled by it.
  passWheelButton(part) {
    const pass = (type, mine, to) => part.addEventListener(type, (e) => {
      if (!mine(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (to) app.canvas[to](e);
    }, true);
    pass("pointerdown", (e) => e.button === 1, "processMouseDown");
    pass("pointermove", (e) => (e.buttons & 4) === 4, "processMouseMove");
    pass("pointerup", (e) => e.button === 1, "processMouseUp");
    pass("mousedown", (e) => e.button === 1); // the browser's own scrolling
  }

  // The wheel zooms the graph, unless it sizes the brush or there is something to scroll under it.
  passWheel(part) {
    part.addEventListener("wheel", (e) => {
      if (e.defaultPrevented) return;
      for (let x = e.target; x && x !== part && !(e.ctrlKey || e.metaKey); x = x.parentElement) {
        if (x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(x).overflowY)) return;
      }
      e.preventDefault();
      app.canvas.processMouseWheel(e);
    }, { passive: false });
  }

  // ComfyUI opens the workflow of a picture that is dropped on the page. On this node it becomes the background.
  acceptPictures(part) {
    const has = (data) => [...data.items].some((i) => i.kind === "file" && i.type.startsWith("image/")) || (!data.types.includes("Files") && data.types.includes("text/uri-list"));
    const mark = (on) => this.view.classList.toggle("drop", on);
    for (const type of ["dragenter", "dragover"]) part.addEventListener(type, (e) => {
      if (!has(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "copy";
      mark(true);
    });
    part.addEventListener("dragleave", (e) => { if (!part.contains(e.relatedTarget)) mark(false); });
    part.addEventListener("drop", (e) => {
      mark(false);
      if (!has(e.dataTransfer)) return;
      e.preventDefault();
      e.stopPropagation();
      const file = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
      const link = e.dataTransfer.getData("text/uri-list").split(/\r?\n/).find((l) => l && !l.startsWith("#"));
      const image = new Image(), bytes = pictureBytes(file, link).then(readPicture);
      bytes.catch(() => {}); // handled below, once the picture itself is known to open
      image.onload = async () => {
        if (file) URL.revokeObjectURL(image.src);
        ownPicture = image;
        ownPrompts = null;
        closeInfo();
        (this.node.properties ??= {}).anima_show_picture = true;
        refreshAll();
        let found = null;
        try { found = await bytes; } catch (err) { console.warn("Anima regional: no prompts read from the picture", err); }
        if (ownPicture !== image) return; // another one was dropped meanwhile
        ownPrompts = found;
        refreshAll();
      };
      image.onerror = () => app.extensionManager?.toast?.add?.({ severity: "warn", summary: t("The picture could not be opened", "그림을 열지 못했습니다"), life: 4000 });
      image.src = file ? URL.createObjectURL(file) : link;
    });
  }

  // Moves the boxes or the mask, with their buttons and the tabs, over the whole page and back.
  enlarge(on) {
    if (on && !this.big) {
      this.big = el("div", { className: "anima-rgn anima-rgn-big" });
      this.guard(this.big);
      this.big.append(this.top, this.tabs, this.view);
      document.body.append(this.big);
      this.focus();
    } else if (!on && this.big) {
      this.root.prepend(this.top, this.view);
      this.character.prepend(this.tabs);
      this.big.remove();
      this.big = null;
      this.focus();
    }
    this.sizeButton.textContent = on ? t("✕ Close", "✕ 닫기") : "⛶";
    this.sizeButton.title = on ? t("Esc closes it too", "Esc로도 닫힙니다") : t("Enlarge", "화면 가득 크게 보기");
  }

  removed() {
    const id = this.node.id;
    if (infoWindow?.id === id) setTimeout(() => { if (infoWindow?.id === id && !app.graph?.getNodeById(id)?.animaRegions) closeInfo(); }, 500); // not when undo brings it back
    lastRemoved = { id: this.node.id, at: Date.now(), active: this.active, big: !!this.big };
    this.enlarge(false);
    editors.delete(this);
    clearTimeout(this.settling);
    this.resized.disconnect();
    window.removeEventListener("pointerdown", this.leave, true);
  }

  // How much taller than usual the prompt box is. The node grows with it, so nothing else shrinks.
  get more() { return Math.max(0, Number(this.node.properties?.anima_prompt_more) || 0); }
  growText(px) {
    const before = this.more;
    this.others ??= this.root.offsetHeight - before;
    clearTimeout(this.settling);
    this.settling = setTimeout(() => { this.others = null; this.fitText(); this.draw(); }, 200);
    (this.node.properties ??= {}).anima_prompt_more = Math.round(clamp(px, 0, 1200));
    if (this.more !== before) this.node.setSize([this.node.size[0], this.node.size[1] + this.more - before]);
    app.canvas?.setDirty(true, true); // stretches the editor in the next frame
    this.changed();
  }

  // ComfyUI stretches this editor a moment after the node was resized. Until then the prompt box takes
  // only the height that is really there (`others` is what the rest needs), or the boxes would jump.
  fitText() {
    const more = this.others == null ? this.more : Math.max(0, this.root.offsetHeight - this.others);
    this.character.style.setProperty("--more", `${more}px`);
  }

  dragGrip(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    const from = e.clientY, more = this.more, zoom = this.root.getBoundingClientRect().height / this.root.offsetHeight || 1;
    this.grip.classList.add("held");
    this.grip.setPointerCapture(e.pointerId);
    const move = (ev) => this.growText(more + (ev.clientY - from) / zoom);
    const end = () => {
      this.grip.classList.remove("held");
      this.grip.removeEventListener("pointermove", move);
      for (const type of ["pointerup", "pointercancel"]) this.grip.removeEventListener(type, end);
      this.asUndoStep(() => {});
    };
    this.grip.addEventListener("pointermove", move);
    for (const type of ["pointerup", "pointercancel"]) this.grip.addEventListener(type, end);
  }

  // LoRAs that are not in use, for all characters together. They are kept beside the value that is
  // sent to the server, so changing them does not make the picture anew.
  get waiting() { return ((this.node.properties ??= {}).anima_waiting ??= []); }
  set waiting(list) { (this.node.properties ??= {}).anima_waiting = list; }

  // LoRA Manager's windows read and write a list as if it were that of one of its own nodes.
  asWidget(read, write) {
    const editor = this;
    return {
      get value() { return read().map((l) => ({ name: l.name, strength: l.strength, clipStrength: l.strength, active: true })); },
      set value(list) {
        const change = () => {
          const before = read(), now = list.map((l) => ({ ...before.find((b) => b.name === l.name), name: l.name, strength: Number.isFinite(parseFloat(l.strength)) ? parseFloat(l.strength) : 1 }));
          editor.takeWords(...before.filter((b) => !now.some((l) => l.name === b.name)));
          write(now);
        };
        if (this.__dragActive) change(); // the info card's slider is still moving
        else editor.asUndoStep(change);
        editor.renderCharacter();
        editor.changed();
      },
    };
  }

  buildLists() {
    this.node.lorasWidget = this.asWidget(() => this.waiting, (list) => { this.waiting = list; }); // the picker adds here
    this.tabWidget = this.asWidget(() => this.current.loras, (list) => { this.current.loras = list; });
  }

  buildAdd() {
    this.adding = el("div", { className: "head" });
    this.renderAdd();
    return this.adding;
  }

  renderAdd() {
    this.adding.replaceChildren(el("span", { textContent: t("Waiting", "대기열") }), el("div", { className: "gap" }), ...(lm
      ? [el("button", { textContent: t("+ LoRA", "+ 로라"), title: t("Choose in LoRA Manager; goes to the waiting list", "LoRA Manager에서 골라 대기열에 넣기"), onclick: () => { this.picker = lm.openLoraQuickPanel({ node: this.node }); } })]
      : this.typedAdd()));
  }

  typedAdd() {
    const list = el("datalist", { id: `anima-rgn-loras-${Math.random().toString(36).slice(2)}` });
    const input = el("input", { type: "text", placeholder: t("LoRA name, then Enter", "로라 이름을 적고 Enter") });
    input.setAttribute("list", list.id);
    // Thousands of LoRAs would make the list slow, so only matches of what is typed are offered.
    input.addEventListener("input", async () => {
      loraFiles ??= api.fetchApi("/models/loras").then((r) => r.json()).catch(() => []);
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      const names = (await loraFiles).map((f) => f.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, ""));
      const found = words.length ? names.filter((n) => words.every((w) => n.toLowerCase().includes(w))).slice(0, 40) : [];
      list.replaceChildren(...found.map((value) => el("option", { value })));
    });
    const add = () => {
      const name = input.value.trim();
      if (!name) return;
      this.addLoras(/<lora:/i.test(name) ? name : `<lora:${name}:1>`);
      input.value = "";
    };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); add(); } });
    return [input, list, el("button", { textContent: t("+ LoRA", "+ 로라"), onclick: add })];
  }

  // "replace" puts the LoRAs into the open tab at once, anything else into the waiting list.
  addLoras(code, mode) {
    const found = [...code.matchAll(LORA_TAG)].map(([, name, strength]) => ({ name, strength: Number.isFinite(parseFloat(strength)) ? parseFloat(strength) : 1 }));
    if (!found.length) return;
    this.asUndoStep(() => {
      if (mode === "replace") { this.takeWords(...this.current.loras); this.wait(...this.current.loras); this.current.loras = found; }
      else this.wait(...found);
    });
    this.renderCharacter();
    this.changed();
  }

  // A character of a dropped picture into a tab: prompt and LoRAs. The LoRAs that were there wait.
  putCharacter(i, { prompt, loras }) {
    const list = this.state.characters;
    while (list.length <= i) list.push({ ...newCharacter(list.length), on: false, box: this.freeBox(), z: this.topZ() + 1 });
    this.wait(...list[i].loras.filter((old) => !loras.some((l) => sameLora(l.name, old.name))).map(({ name, strength }) => ({ name, strength })));
    this.waiting = this.waiting.filter((w) => !loras.some((l) => sameLora(l.name, w.name)));
    Object.assign(list[i], { on: true, prompt, loras: structuredClone(loras) });
  }

  takeCharacter(i, character) {
    this.putCharacter(i, character);
    this.open(i);
    this.changed();
  }

  // All characters of a dropped picture, with their places if it has them. Others keep their text but are switched off.
  takeAll({ characters, place }) {
    const list = this.state.characters;
    for (const c of characters) this.putCharacter(c.index, c);
    list.forEach((c, i) => { c.on = characters.some((x) => x.index === i); });
    for (const b of place?.boxes ?? []) if (list[b.index]) Object.assign(list[b.index], { box: [...b.box], z: b.z });
    if (place) this.state.area = place.area;
    if (place?.area === "mask") {
      if (place.labels) {
        this.labels = this.finer({ ...place.labels, data: new Uint8Array(place.labels.data) });
        this.saveMask();
      } else {
        this.state.mask = place.mask;
        this.loadMask();
      }
    }
    this.open(characters[0].index);
    this.renderTop();
    this.changed();
  }

  wait(...loras) {
    for (const l of loras) {
      const same = this.waiting.find((w) => sameLora(w.name, l.name));
      if (same) Object.assign(same, l);
      else { this.waiting.push(l); this.showLast = true; }
    }
  }

  // Older workflows have LoRAs that are switched off in the tabs: those are the waiting ones now.
  configured() {
    this.others = null;
    this.fitText();
    if (lastRemoved?.id === this.node.id && Date.now() - lastRemoved.at < 5000) {
      this.active = clamp(lastRemoved.active, 0, this.state.characters.length - 1);
      this.enlarge(lastRemoved.big);
    }
    lastRemoved = null;
    for (const c of this.state.characters) {
      const off = c.loras.filter((l) => l.on === false);
      c.loras = c.loras.filter((l) => l.on !== false);
      for (const l of c.loras) {
        if (l.trigger) this.addWords(c, l, "trigger", l.trigger); // was joined to the prompt when the picture was made
        delete l.trigger;
        delete l.on;
      }
      this.wait(...off.map(({ name, strength }) => ({ name, strength })));
    }
    this.render();
  }

  // ---- trigger words and outfits in the prompt
  // l.added = {trigger: [words], outfit: [words], at: which outfit}: the words that belong to a
  // pressed button, also those that were in the prompt before it was pressed.
  addWords(c, l, kind, text) {
    const have = plainSet(wordsOf(c.prompt)), words = wordsOf(text);
    const before = c.prompt.replace(/[\s,]+$/, "");
    c.prompt = [before, ...words.filter((w) => !have.has(plainWord(w)))].filter(Boolean).join(", ");
    (l.added ??= {})[kind] = words;
    if (kind === "outfit") l.added.at = l.at ?? 0;
  }

  // Takes a button's words out of the prompt, but not those that another pressed button needs too.
  dropWords(c, l, kind) {
    const words = l.added?.[kind];
    if (!words) return;
    delete l.added[kind];
    const others = plainSet(c.loras.flatMap((x) => [...(x.added?.trigger ?? []), ...(x.added?.outfit ?? [])]));
    c.prompt = withoutWords(c.prompt, words.filter((w) => !others.has(plainWord(w))));
  }

  takeWords(...loras) {
    for (const l of loras) {
      const c = this.state.characters.find((x) => x.loras.includes(l));
      if (c) for (const kind of ["trigger", "outfit"]) this.dropWords(c, l, kind);
      delete l.added;
    }
  }

  // Was this button pressed? Some of its words may have been deleted for this picture, but not all.
  isAdded(c, l, kind) {
    const have = plainSet(wordsOf(c.prompt));
    return !!l.added?.[kind]?.some((w) => have.has(plainWord(w))) && (kind === "trigger" || l.added.at === (l.at ?? 0));
  }

  toggleWords(c, l, kind, text) {
    const on = this.isAdded(c, l, kind);
    this.asUndoStep(() => {
      this.dropWords(c, l, kind);
      if (!on) this.addWords(c, l, kind, text);
    });
    this.text.value = c.prompt;
    this.text.scrollTop = this.text.scrollHeight;
    this.changed();
    this.showAdded();
  }

  showAdded() { for (const show of this.wordButtons ?? []) show(); }

  // ---- moving LoRAs with the mouse
  dragLora(e, from, l, row) {
    if (e.button !== 0 || e.target.closest("button, input, .lm-lora-strength-control")) return;
    e.preventDefault();
    this.focus();
    const start = [e.clientX, e.clientY];
    let ghost = null, target = null;
    const mark = (to) => { target?.element?.classList.remove("drop"); target = to; target?.element?.classList.add("drop"); this.dropTab = to?.box ? to.tab : null; this.draw(); };
    const move = (ev) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) < 5) return;
        lm?.tooltip.hide();
        ghost = el("div", { className: "anima-rgn-ghost", textContent: fileName(l.name) });
        document.body.append(ghost);
        this.root.classList.add("dragging");
        this.renderHead(from !== this.current.loras);
      }
      Object.assign(ghost.style, { left: `${ev.clientX + 12}px`, top: `${ev.clientY + 8}px` });
      mark(this.dropTarget(ev, from, l));
    };
    const end = (ev) => {
      for (const [type, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end], ["keydown", escape]]) window.removeEventListener(type, f, true);
      const to = ev.type === "pointerup" ? target : null;
      mark(null);
      ghost?.remove();
      this.root.classList.remove("dragging");
      this.renderHead();
      if (ghost && to) this.dropLora(from, l, to);
    };
    const escape = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); end(ev); } };
    for (const [type, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end], ["keydown", escape]]) window.addEventListener(type, f, true);
  }

  // {tab, swap?: LoRA, add?: true} or {waiting: true}; null where a LoRA cannot be put
  dropTarget(e, from, l) {
    const at = document.elementFromPoint(e.clientX, e.clientY);
    if (!at || !this.root.contains(at)) return null;
    const own = from === this.current.loras, inWaiting = from === this.waiting;
    if (at === this.canvas) {
      const p = this.at(e), mask = this.state.area === "mask" && this.labels;
      const tab = mask ? mask.data[Math.min(mask.h - 1, Math.floor(p[1] * mask.h)) * mask.w + Math.min(mask.w - 1, Math.floor(p[0] * mask.w))] - 1
        : this.state.area === "mask" ? -1 : this.under(p)[0] ?? -1;
      const c = this.state.characters[tab];
      return c && c.loras !== from ? { tab, box: true, element: this.tabs.children[tab] } : null;
    }
    const button = at.closest(".tab");
    if (button) {
      const tab = [...this.tabs.children].indexOf(button);
      return this.state.characters[tab].loras !== from ? { tab, element: button } : null;
    }
    if (at.closest(".waiting") || this.adding.contains(at)) return inWaiting ? null : { waiting: true, element: this.waitingRows };
    if (own) return null;
    if (this.lorasHead.contains(at)) return { tab: this.active, add: true, element: this.lorasHead };
    if (!this.loras.contains(at)) return null;
    const row = [...this.loras.children].find((r) => r.contains(at));
    const swap = row && this.current.loras[[...this.loras.children].indexOf(row)];
    return swap ? { tab: this.active, swap, element: row } : { tab: this.active, element: this.loras };
  }

  dropLora(from, l, to) {
    this.asUndoStep(() => {
      this.takeWords(l);
      from.splice(from.indexOf(l), 1);
      if (to.waiting) { this.wait(l); return; }
      const c = this.state.characters[to.tab];
      const same = c.loras.find((x) => sameLora(x.name, l.name));
      const out = to.add ? [] : to.swap ? [to.swap] : [...c.loras];
      const place = to.swap ? c.loras.indexOf(to.swap) : c.loras.length;
      if (same && !out.includes(same)) out.push(same); // never the same LoRA twice in one tab
      this.takeWords(...out);
      c.loras.splice(place, 0, l);
      c.loras = c.loras.filter((x) => !out.includes(x));
      this.wait(...out.filter((x) => x !== same));
    });
    if (to.tab !== undefined && to.tab !== this.active) this.open(to.tab);
    else this.renderCharacter();
    this.changed();
  }

  // ---- buttons and lists
  render() {
    this.renderTop();
    this.renderTabs();
    this.renderCharacter();
    this.draw();
  }

  renderTop() {
    const mask = this.state.area === "mask";
    const mode = (area, label) => el("button", {
      textContent: label, className: this.state.area === area ? "on" : "",
      onclick: () => { if (this.state.area !== area) this.asUndoStep(() => { this.state.area = area; }); this.renderTop(); this.changed(); },
    });
    const showPicture = this.node.properties?.anima_show_picture !== false;
    const items = [mode("box", t("▭ Boxes", "▭ 박스")), mode("mask", t("🖌 Mask", "🖌 마스크"))];
    const auto = el("button", {
      className: "auto", disabled: finding, innerHTML: `${WAND_ICON}<span>${finding ? "…" : t("Auto", "자동")}</span>`,
      title: mask ? t("Auto mask: finds the people in the picture behind and paints them, A, B, C from left to right", "자동 마스크: 뒤에 깔린 그림에서 사람을 찾아 왼쪽부터 A, B, C로 칠합니다") : t("Auto boxes: finds the people in the picture behind and puts a box on each, A, B, C from left to right", "자동 박스: 뒤에 깔린 그림에서 사람을 찾아 왼쪽부터 A, B, C로 박스를 놓습니다"),
      onclick: () => autoFill(this, mask ? "mask" : "box"),
    });
    items.push(auto);
    if (mask) {
      items.push(
        el("button", { textContent: t("Eraser", "지우개"), className: this.erase ? "on" : "", title: t("Painting with Shift or the right button erases too", "Shift를 누른 채로, 또는 오른쪽 버튼으로 칠해도 지워집니다"), onclick: () => { this.erase = !this.erase; this.renderTop(); } }),
        this.brushSlider = el("input", { type: "range", min: 0.01, max: 0.25, step: 0.005, value: this.brush, title: t("Brush size. The wheel over the picture changes it too", "붓 크기. 그림 위에서 휠을 굴려도 바뀝니다"), oninput: (e) => { this.brush = Number(e.target.value); } }),
        el("button", { textContent: t("Fill from boxes", "박스대로 칠하기"), onclick: () => this.asUndoStep(() => this.paintBoxes()) }),
        el("button", { textContent: t("Clear", "모두 지우기"), onclick: () => this.asUndoStep(() => { this.labels = null; this.state.mask = ""; this.changed(); }) }),
      );
    } else {
      items.push(...[2, 3].map((n) => el("button", { textContent: t(`Split ${n}`, `${n}명`), title: t(`${n} equal boxes. Characters left over keep their text but are switched off`, `박스를 똑같이 ${n}칸으로 나눕니다. 남는 캐릭터는 내용을 둔 채 꺼집니다`), onclick: () => this.asUndoStep(() => this.split(n)) })), this.turnButton);
    }
    items.push(el("div", { className: "gap" }));
    items.push(el("button", {
      textContent: t("BG", "배경 그림"), title: t("Show the last picture behind (on/off). To use another one, drop it on this node", "마지막에 만든 그림을 뒤에 깔고 보기 (켜기/끄기). 다른 그림을 깔려면 이 노드에 끌어다 놓으세요"), className: showPicture ? "on" : "",
      onclick: () => { (this.node.properties ??= {}).anima_show_picture = !showPicture; this.renderTop(); this.draw(); },
    }));
    this.top.replaceChildren(...items);
    this.promptsButton.hidden = !ownPrompts;
    this.forgetButton.hidden = !ownPicture;
  }

  renderTabs() {
    const list = this.state.characters;
    this.tabs.replaceChildren(
      ...list.map((c, i) => {
        const b = el("button", { textContent: COLORS[i][0], className: `tab${i === this.active ? " on" : ""}${c.on ? "" : " off"}`, onclick: () => { this.open(i); this.chosen = true; } });
        b.style.borderBottomColor = SHOWN[i];
        return b;
      }),
      el("button", {
        textContent: t("+ Character", "+ 캐릭터"), disabled: list.length >= COLORS.length,
        onclick: () => this.asUndoStep(() => { list.push({ ...newCharacter(list.length), box: this.freeBox(), z: this.topZ() + 1 }); this.open(list.length - 1); this.changed(); }),
      }),
    );
  }

  renderCharacter() {
    const c = this.current, list = this.state.characters;
    this.tools.replaceChildren(
      el("button", { textContent: c.on ? t("On", "켜짐") : t("Off", "꺼짐"), className: c.on ? "on" : "", onclick: () => this.asUndoStep(() => { c.on = !c.on; this.renderTabs(); this.renderCharacter(); this.changed(); }) }),
      el("button", { textContent: t("To front", "맨 앞으로"), title: t("This character gets the overlaps (boxes)", "겹치는 곳을 이 캐릭터가 차지합니다 (박스)"), onclick: () => this.asUndoStep(() => { c.z = this.topZ() + 1; this.changed(); }) }),
      el("button", {
        textContent: t("Copy", "복사"), disabled: list.length >= COLORS.length,
        onclick: () => this.asUndoStep(() => { list.push({ ...structuredClone(c), z: this.topZ() + 1 }); this.open(list.length - 1); this.changed(); }),
      }),
      el("button", { textContent: t("Delete", "삭제"), disabled: list.length <= 1, onclick: () => this.asUndoStep(() => this.remove()) }),
    );
    if (this.text.value !== c.prompt) this.text.value = c.prompt;
    this.renderLoras();
  }

  renderHead(adds = false) {
    const folded = !!this.node.properties?.anima_loras_folded, names = this.current.loras.map((l) => fileName(l.name)).join(", ");
    let title = t(`${COLORS[this.active][0]} LoRA`, `${COLORS[this.active][0]} 로라`);
    if (folded && names) title += ` · ${names}`;
    if (adds && this.current.loras.length) title = t("Drop here to add", "여기에 놓아 로라 추가");
    this.character.classList.toggle("folded", folded);
    this.lorasHead.replaceChildren(el("span", { className: "names", textContent: title, title: folded ? names : "" }), el("button", {
      textContent: folded ? t("▸ Unfold", "▸ 펼치기") : t("▾ Fold", "▾ 접기"), title: folded ? t("Show the LoRAs and the waiting list", "로라와 대기열 보이기") : t("Hide the LoRAs and the waiting list for a larger prompt box", "로라와 대기열을 숨기고 프롬프트 칸을 크게 쓰기"),
      onclick: () => { this.asUndoStep(() => { (this.node.properties ??= {}).anima_loras_folded = !folded; }); lm?.tooltip.hide(); this.renderHead(); },
    }));
  }

  renderLoras() {
    lm?.tooltip.hide();
    this.renderHead();
    this.wordButtons = [];
    this.fill(this.loras, this.current.loras, t("Drag one here from the waiting list", "대기열에서 끌어다 놓으세요"), t("Back to the waiting list", "대기열로 내리기"), (l) => this.wait(l));
    this.fill(this.waitingRows, this.waiting, t("Add with + LoRA, then drag onto A or B to replace", "+ 로라로 넣고, A나 B로 끌면 교체됩니다"), t("Remove from the waiting list", "대기열에서 빼기"), () => {});
    if (this.showLast) this.waitingRows.scrollTop = this.waitingRows.scrollHeight;
    this.showLast = false;
  }

  fill(box, list, hint, outLabel, afterOut) {
    const takeOut = (l) => {
      this.asUndoStep(() => { this.takeWords(l); list.splice(list.indexOf(l), 1); afterOut(l); });
      this.renderCharacter();
      this.changed();
    };
    if (lm) (box.thumbnails ??= new lm.LoraThumbnailLoader(box)).reset();
    const rows = list.map((l) => {
      const row = lm ? this.managerRow(list, l, box.thumbnails, outLabel, takeOut) : this.plainRow(l, outLabel, takeOut);
      row.classList.add("movable");
      row.addEventListener("pointerdown", (e) => this.dragLora(e, list, l, row));
      if (list === this.waiting) { triggersOf(l.name); return row; } // read ahead, so that dropping it does not wait
      return el("div", { className: "item" }, row, ...this.wordLines(l));
    });
    box.replaceChildren(...(rows.length ? rows : [el("div", { className: "empty", textContent: hint })]));
  }

  // Two lines under a LoRA: its trigger words, and its outfits one at a time. The button puts the
  // words into the prompt or takes them out; only a double click on the text changes what is kept.
  wordLines(l) {
    const c = this.current, known = triggersOf(l.name);
    const line = (kind, icon, what) => {
      const found = () => triggersOf(l.name).found;
      const at = () => clamp(l.at ?? 0, 0, found()?.outfits.length ?? 0);
      const kept = () => (kind === "trigger" ? found()?.trigger : found()?.outfits[at()]) ?? "";
      const box = el("div", { className: "words" });
      const button = el("button", { innerHTML: icon, onclick: () => { if (kept()) this.toggleWords(c, l, kind, kept()); } });
      const text = el("div", { className: "text", ondblclick: () => edit() });
      const count = el("span", { className: "count" });
      const turn = (by) => { l.at = clamp(at() + by, 0, found()?.outfits.length ?? 0); show(); this.changed(); };
      const back = el("button", { textContent: "‹", title: t("Previous outfit", "앞의 옷"), onclick: () => turn(-1) }), on = el("button", { textContent: "›", title: t("Next outfit", "다음 옷"), onclick: () => turn(1) });
      const show = () => {
        const now = kept(), inside = this.isAdded(c, l, kind), n = found()?.outfits.length ?? 0;
        button.className = `icon${inside ? " on" : ""}`;
        button.disabled = !now;
        button.title = inside ? t(`Take the ${what} out of the prompt`, `누르면 프롬프트에서 ${what} 빼기`) : t(`Add the ${what} to the prompt`, `누르면 프롬프트 뒤에 ${what} 추가`);
        text.className = `text${now ? "" : " none"}`;
        text.textContent = now || (kind === "trigger" ? t("Double-click to write trigger words", "더블클릭해서 트리거 적기") : n ? t("Double-click to write a new outfit", "더블클릭해서 새 옷 적기") : t("Double-click to write an outfit", "더블클릭해서 옷 적기"));
        text.title = now ? t(`${now}\n\nDouble-click to edit the saved text`, `${now}\n\n더블클릭하면 저장된 내용을 고칩니다`) : "";
        if (kind === "trigger") return;
        back.hidden = on.hidden = count.hidden = !n;
        count.textContent = at() < n ? `${at() + 1}/${n}` : t("New", "새 옷");
        back.disabled = at() <= 0;
        on.disabled = at() >= n;
      };
      const edit = () => {
        const words = found();
        if (!words) return;
        const area = el("textarea", { value: kept(), spellcheck: false });
        let done = false;
        const finish = (keep) => {
          if (done) return;
          done = true;
          const value = wordsOf(area.value.replace(/\n/g, ", ")).join(", "), i = at();
          if (area.isConnected) area.replaceWith(text);
          if (keep && value !== kept()) {
            if (kind === "trigger") words.trigger = value;
            else if (value) words.outfits[i] = value;
            else if (i < words.outfits.length) {
              words.outfits.splice(i, 1);
              if (l.added?.at === i) l.added.at = -1;
              else if (l.added?.at > i) l.added.at--;
            }
            rememberTriggers(l.name, words).catch((e) => {
              console.error("Anima regional:", e);
              app.extensionManager?.toast?.add?.({ severity: "error", summary: t("The trigger words could not be saved", "트리거를 저장하지 못했습니다"), detail: String(e.message ?? e), life: 6000 });
            });
          }
          this.showAdded();
        };
        area.addEventListener("blur", () => finish(true));
        area.addEventListener("keydown", (e) => {
          if (e.key !== "Enter" && e.key !== "Escape" || e.isComposing) return;
          e.preventDefault();
          e.stopPropagation();
          finish(e.key === "Enter");
          this.focus();
        });
        text.replaceWith(area);
        area.focus();
      };
      box.append(button, text, ...(kind === "trigger" ? [] : [back, count, on]));
      this.wordButtons.push(show);
      show();
      return box;
    };
    const lines = [line("trigger", TAG_ICON, t("trigger words", "트리거")), line("outfit", SHIRT_ICON, t("outfit", "옷"))];
    if (!known.found) known.ready.then(() => this.showAdded());
    return lines;
  }

  plainRow(l, outLabel, takeOut) {
    return el("div", { className: "lora" },
      el("span", { textContent: fileName(l.name), title: l.name }),
      el("input", { type: "number", step: 0.05, value: l.strength, onchange: (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) l.strength = v; e.target.value = l.strength; this.changed(); } }),
      el("button", { textContent: "✕", title: outLabel, onclick: () => takeOut(l) }),
    );
  }

  // The same row as in LoRA Manager's nodes, made of its own parts.
  managerRow(list, l, thumbnails, outLabel, takeOut) {
    const shown = fileName(l.name);
    const setStrength = (v) => {
      if (Number.isFinite(v)) this.asUndoStep(() => { l.strength = Math.round(v * 100) / 100; });
      strength.value = Number(l.strength).toFixed(2);
      this.changed();
    };
    const strength = el("input", { type: "text", className: "lm-lora-strength-input", value: Number(l.strength).toFixed(2), title: t("Strength", "강도") });
    strength.addEventListener("focus", () => strength.select());
    strength.addEventListener("change", () => setStrength(parseFloat(strength.value)));
    strength.addEventListener("keydown", (e) => {
      if (e.key === "Enter") strength.blur();
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      setStrength(l.strength + (e.key === "ArrowUp" ? 1 : -1) * lm.getStrengthStepPreference());
    });
    const arrow = (direction, sign) => lm.createArrowButton(direction, () => setStrength(l.strength + sign * lm.getStrengthStepPreference()));

    const thumbnail = el("div"), name = el("div", { className: "lm-lora-name-area" }, el("div", { className: "lm-lora-name", textContent: shown }));
    thumbnails.attach(thumbnail, l.name);
    for (const part of [thumbnail, name]) {
      let timer;
      part.addEventListener("mouseenter", () => {
        timer = setTimeout(() => { if (this.root.classList.contains("dragging")) return; const at = part.getBoundingClientRect(); lm.tooltip.show(l.name, at.right, at.top); }, 400);
      });
      part.addEventListener("mouseleave", () => { clearTimeout(timer); lm.tooltip.hide(); });
    }
    const info = el("button", { type: "button", className: "lm-lora-info-button", title: t(`About this LoRA: ${shown}`, `로라 정보: ${shown}`) });
    info.innerHTML = '<svg width="9" height="9" viewBox="0 0 10 10" fill="currentColor"><circle cx="5" cy="1.7" r="1.3"/><rect x="3.8" y="4" width="2.4" height="4.7" rx="1.2"/></svg>';
    info.addEventListener("click", () => {
      lm.tooltip.hide();
      lm.openLoraInfoCard({ node: this.node, widget: list === this.waiting ? this.node.lorasWidget : this.tabWidget, loraName: l.name, anchorElement: info });
    });
    const row = el("div", { className: "lm-lora-entry" },
      el("div", { className: "lm-lora-entry-left" }, thumbnail, name, info),
      el("div", { className: "lm-lora-strength-control" }, arrow("left", -1), strength, arrow("right", 1), lm.createRemoveLoraButton(() => takeOut(l), { label: outLabel })),
    );
    lm.getAvailableLoras().then((known) => {
      if (!known || lm.isLoraNameAvailable(l.name, known)) return;
      row.dataset.missing = "true";
      name.title = t("This file is not in the LoRA folder", "로라 폴더에 이 파일이 없습니다");
    });
    return row;
  }

  focus() { this.canvas.focus({ preventScroll: true }); }

  key(e) {
    if (e.key === "Escape" && this.big) { e.preventDefault(); e.stopPropagation(); this.enlarge(false); return; }
    if (e.key !== "Delete" && e.key !== "Backspace") return;
    if (e.target.matches("textarea, input:not([type=range])")) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat || !this.chosen || this.dragging || this.state.area !== "box") return;
    this.asUndoStep(() => this.remove());
  }

  topZ() { return Math.max(0, ...this.state.characters.map((c) => c.z)); }
  open(i) {
    if (i !== this.active) lm?.closeLoraInfoCardFor(this.tabWidget); // it belongs to the other tab
    this.active = i;
    this.renderTabs();
    this.renderCharacter();
    this.draw();
    // The picker marks the LoRAs that are already there: show those of the new tab.
    if (this.picker?.panel?.isOpen?.() && this.picker.targetNode === this.node) this.picker.setTargetNode?.(this.node);
  }

  remove() {
    this.chosen = false; // the next Delete needs a box to be chosen again
    if (this.state.characters.length <= 1) return;
    const gone = this.active + 1;
    this.state.characters.splice(this.active, 1);
    if (this.labels) { // later characters move up one colour
      const d = this.labels.data;
      for (let i = 0; i < d.length; i++) d[i] = d[i] === gone ? 0 : d[i] > gone ? d[i] - 1 : d[i];
      this.saveMask();
    }
    this.open(Math.min(this.active, this.state.characters.length - 1));
    this.changed();
  }

  // ---- laying out the boxes
  split(n) {
    this.fitTo(n);
    this.state.characters.slice(0, n).forEach((c, i) => {
      const box = [round(i / n), 0, round((i + 1) / n), 1];
      c.box = this.stacked ? flip(box) : box;
      c.z = i + 1;
    });
    this.open(Math.min(this.active, n - 1));
    this.changed();
  }

  // The first `n` characters are switched on. Others keep their text and are switched off.
  fitTo(n) {
    const list = this.state.characters;
    while (list.length < n) list.push(newCharacter(list.length));
    while (list.length > n && !list.at(-1).prompt.trim() && !list.at(-1).loras.length) { // nothing is lost with an empty one
      if (this.labels) { this.labels.data.forEach((v, i, d) => { if (v === list.length) d[i] = 0; }); this.saveMask(); }
      list.pop();
    }
    list.forEach((c, i) => { c.on = i < n; });
  }

  // Where a picture lies on the canvas: [x, y, width, height] in 0..1. A few pixels of
  // difference in shape, as after hires, are no reason for a gap.
  placeOf(picture) {
    const [pw, ph] = pictureSize(), wider = (picture.naturalWidth / picture.naturalHeight) / (pw / ph);
    if (Math.abs(wider - 1) < 0.03) return [0, 0, 1, 1];
    return wider > 1 ? [0, (1 - 1 / wider) / 2, 1, 1 / wider] : [(1 - wider) / 2, 0, wider, 1];
  }

  // What auto.py found; both return the number of people. Nothing changes when there are none.
  takeBoxes({ boxes, order }, picture) {
    if (!boxes.length) return 0;
    const [x, y, w, h] = this.placeOf(picture);
    this.asUndoStep(() => {
      this.fitTo(boxes.length);
      boxes.forEach(([x0, y0, x1, y1], i) => Object.assign(this.state.characters[i], { box: [round(x + x0 * w), round(y + y0 * h), round(x + x1 * w), round(y + y1 * h)], z: order.indexOf(i) + 1 }));
      this.takenFrom(boxes.length, "box");
    });
    return boxes.length;
  }

  takeMask(mask, picture) {
    const labels = this.newLabels(), { w, h, data } = labels, [x, y, pw, ph] = this.placeOf(picture);
    const ctx = el("canvas", { width: w, height: h }).getContext("2d");
    ctx.imageSmoothingEnabled = false; // the values are numbers of people, not shades
    ctx.drawImage(mask, Math.round(x * w), Math.round(y * h), Math.round(pw * w), Math.round(ph * h));
    const p = ctx.getImageData(0, 0, w, h).data;
    let people = 0;
    for (let i = 0; i < data.length; i++) people = Math.max(people, data[i] = p[i * 4]);
    if (!people) return 0;
    this.asUndoStep(() => {
      this.fitTo(people);
      this.labels = labels;
      this.saveMask();
      this.takenFrom(people, "mask");
    });
    return people;
  }

  takenFrom(people, area) {
    this.state.area = area;
    (this.node.properties ??= {}).anima_show_picture = true;
    this.open(Math.min(this.active, people - 1));
    this.changed();
  }

  turn() {
    this.stacked = !this.stacked;
    for (const c of this.state.characters) c.box = flip(c.box);
    this.changed();
  }

  // The direction follows the boxes, which are also changed by hand, by undo and by loading.
  showDirection() {
    const boxes = this.state.characters.filter((c) => c.on).map((c) => c.box);
    const spread = (lo) => { const middle = boxes.map((b) => b[lo] + b[lo + 2]); return Math.max(...middle) - Math.min(...middle); };
    const d = boxes.length > 1 ? spread(1) - spread(0) : boxes.length ? boxes[0][2] - boxes[0][0] - (boxes[0][3] - boxes[0][1]) : 0;
    if (Math.abs(d) > 0.005) this.stacked = d > 0;
    this.turnButton.textContent = this.stacked ? t("↕ Column", "↕ 세로") : t("↔ Row", "↔ 가로");
    this.turnButton.title = this.stacked ? t("Now one above the other. Click for side by side", "지금은 위아래로 놓여 있습니다. 누르면 좌우로 바꿉니다") : t("Now side by side. Click for one above the other", "지금은 좌우로 놓여 있습니다. 누르면 위아래로 바꿉니다");
  }

  // Widest free column (row when stacked), or the middle when all is taken.
  freeBox() {
    const taken = this.state.characters.filter((c) => c.on).map((c) => (this.stacked ? flip(c.box) : c.box)).sort((a, b) => a[0] - b[0]);
    let from = 0, gap = [0, 0];
    for (const [x0, , x1] of [...taken, [1, 0, 1, 1]]) {
      if (x0 - from > gap[1] - gap[0]) gap = [from, x0];
      from = Math.max(from, x1);
    }
    if (gap[1] - gap[0] < 0.15) return [0.3, 0.2, 0.7, 0.8];
    const box = [gap[0], 0, round(Math.min(gap[1], gap[0] + 0.5)), 1];
    return this.stacked ? flip(box) : box;
  }

  // ---- painted mask
  newLabels() {
    const [w, h] = pictureSize(), s = MASK_LONG_SIDE / Math.max(w, h);
    const size = { w: Math.round(w * s), h: Math.round(h * s) };
    return { ...size, data: new Uint8Array(size.w * size.h) };
  }

  maskCanvas(colors = RGB) {
    const { w, h, data } = this.labels;
    const canvas = el("canvas", { width: w, height: h }), ctx = canvas.getContext("2d"), picture = ctx.createImageData(w, h);
    const pixels = new Uint32Array(picture.data.buffer), palette = [0, ...colors.map(([r, g, b]) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0)];
    for (let i = 0; i < data.length; i++) pixels[i] = palette[data[i]];
    ctx.putImageData(picture, 0, 0);
    return canvas;
  }

  saveMask() { this.state.mask = this.labels?.data.some(Boolean) ? this.maskCanvas().toDataURL("image/png") : ""; }

  loadMask() {
    const source = this.state.mask;
    this.labels = null;
    if (!source) return;
    const picture = new Image();
    picture.onload = () => {
      if (this.state.mask !== source) return;
      const w = picture.width, h = picture.height, canvas = el("canvas", { width: w, height: h }), ctx = canvas.getContext("2d");
      ctx.drawImage(picture, 0, 0);
      const p = ctx.getImageData(0, 0, w, h).data, data = new Uint8Array(w * h);
      const distance = (c, i) => Math.abs(c[0] - p[i]) + Math.abs(c[1] - p[i + 1]) + Math.abs(c[2] - p[i + 2]);
      const known = new Map(); // colour -> label
      for (let i = 0; i < data.length; i++) {
        const at = i * 4;
        if (p[at + 3] < 128) continue;
        const colour = (p[at] << 16) | (p[at + 1] << 8) | p[at + 2];
        let label = known.get(colour);
        if (!label) {
          let best = 0;
          RGB.forEach((c, k) => { if (distance(c, at) < distance(RGB[best], at)) best = k; });
          known.set(colour, (label = best + 1));
        }
        data[i] = label;
      }
      this.labels = this.finer({ w, h, data });
      this.draw();
    };
    picture.src = source;
  }

  // A coarse mask of an earlier version, with its steps smoothed.
  finer(labels) {
    const scale = Math.round(MASK_LONG_SIDE / Math.max(labels.w, labels.h));
    if (scale < 2) return labels;
    const w = labels.w * scale, h = labels.h * scale, data = new Uint8Array(w * h), most = new Uint8Array(w * h), sum = new Uint16Array(w * h);
    const pw = labels.w + 2, ph = labels.h + 2; // the outermost pixels again, or the blur would eat the edges
    for (const label of new Set(labels.data)) {
      if (!label) continue;
      const one = el("canvas", { width: pw, height: ph }), picture = one.getContext("2d").createImageData(pw, ph);
      for (let y = 0; y < ph; y++) {
        const row = clamp(y - 1, 0, labels.h - 1) * labels.w;
        for (let x = 0; x < pw; x++) if (labels.data[row + clamp(x - 1, 0, labels.w - 1)] === label) picture.data[(y * pw + x) * 4 + 3] = 255;
      }
      one.getContext("2d").putImageData(picture, 0, 0);
      const ctx = el("canvas", { width: w, height: h }).getContext("2d");
      ctx.filter = `blur(${scale / 2}px)`;
      ctx.drawImage(one, -scale, -scale, pw * scale, ph * scale);
      const p = ctx.getImageData(0, 0, w, h).data;
      for (let i = 0; i < data.length; i++) {
        const share = p[i * 4 + 3];
        sum[i] += share;
        if (share > most[i]) { most[i] = share; data[i] = label; }
      }
    }
    for (let i = 0; i < data.length; i++) if (most[i] <= 255 - sum[i]) data[i] = 0; // nobody has the largest share
    return { w, h, data };
  }

  paintBoxes() {
    this.labels = this.newLabels();
    const { w, h, data } = this.labels;
    for (const c of [...this.state.characters].filter((c) => c.on).sort((a, b) => a.z - b.z)) {
      const label = this.state.characters.indexOf(c) + 1, [x0, y0, x1, y1] = c.box;
      for (let y = Math.round(y0 * h); y < Math.round(y1 * h); y++) data.fill(label, y * w + Math.round(x0 * w), y * w + Math.round(x1 * w));
    }
    this.saveMask();
    this.changed();
  }

  stroke(from, to, label) {
    const { w, h, data } = (this.labels ??= this.newLabels());
    const r = Math.max(1, (this.brush / 2) * Math.max(w, h));
    const [x0, y0, x1, y1] = [from[0] * w, from[1] * h, to[0] * w, to[1] * h];
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / Math.max(1, r / 8)));
    for (let s = 0; s <= steps; s++) {
      const cx = x0 + ((x1 - x0) * s) / steps, cy = y0 + ((y1 - y0) * s) / steps;
      for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, cy + r); y++) {
        for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(w, cx + r); x++) {
          if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) data[y * w + x] = label;
        }
      }
    }
  }

  // ---- mouse
  at(e) {
    const r = this.canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  }

  // Which edges of box `b` are under the point: [left, top, right, bottom]
  edges(b, [x, y]) {
    const r = this.canvas.getBoundingClientRect(), dx = 9 / r.width, dy = 9 / r.height;
    if (x < b[0] - dx || x > b[2] + dx || y < b[1] - dy || y > b[3] + dy) return null;
    const hit = [Math.abs(x - b[0]) < dx, Math.abs(y - b[1]) < dy, Math.abs(x - b[2]) < dx, Math.abs(y - b[3]) < dy];
    return hit.some(Boolean) ? hit : null;
  }

  under([x, y]) {
    return this.state.characters.map((c, i) => [c, i])
      .filter(([c]) => x >= c.box[0] && x <= c.box[2] && y >= c.box[1] && y <= c.box[3])
      .sort(([a], [b]) => b.z - a.z).map(([, i]) => i);
  }

  // For other add-ons: whose places these points ([x, y] in 0..1) are, as [{name, prompt, share}], the largest share first.
  ownersOf(points) {
    const counts = this.state.characters.map(() => 0);
    const mask = this.state.area === "mask", labels = this.labels;
    for (const [x, y] of points) {
      const owner = mask ? (labels ? labels.data[Math.min(labels.h - 1, Math.floor(y * labels.h)) * labels.w + Math.min(labels.w - 1, Math.floor(x * labels.w))] - 1 : -1)
        : this.under([x, y]).find((i) => this.state.characters[i].on) ?? -1;
      if (this.state.characters[owner]?.on) counts[owner]++;
    }
    return counts.map((n, i) => ({ name: "ABCDEF"[i], prompt: this.state.characters[i].prompt, share: n / points.length }))
      .filter((o) => o.share > 0).sort((a, b) => b.share - a.share);
  }

  hover(e) {
    if (this.dragging) return;
    this.cursor = this.at(e);
    this.shift = e.shiftKey;
    if (this.state.area === "mask") { this.canvas.style.cursor = "crosshair"; this.draw(); return; }
    const hit = this.edges(this.current.box, this.cursor);
    this.canvas.style.cursor = !hit ? (this.under(this.cursor).length ? "move" : "crosshair")
      : (hit[0] || hit[2]) && (hit[1] || hit[3]) ? (hit[0] === hit[1] ? "nwse-resize" : "nesw-resize")
        : hit[0] || hit[2] ? "ew-resize" : "ns-resize";
  }

  resizeBrush(e) {
    const turn = e.deltaY || e.deltaX; // with Shift the wheel counts as sideways
    if (this.state.area !== "mask" || !turn) return;
    e.preventDefault();
    this.brush = clamp(this.brush * (turn < 0 ? 1.12 : 1 / 1.12), 0.01, 0.25);
    this.brushSlider.value = this.brush;
    this.cursor = this.at(e);
    this.draw();
  }

  press(e) {
    if (e.button !== 0 && !(e.button === 2 && this.state.area === "mask")) return;
    e.preventDefault();
    this.focus();
    this.chosen = true;
    this.shift = e.shiftKey;
    const start = this.at(e);
    const move = this.state.area === "mask" ? this.pressMask(e, start) : this.pressBox(start);
    this.dragging = true;
    this.canvas.setPointerCapture(e.pointerId);
    const onMove = (ev) => { this.cursor = this.at(ev); this.shift = ev.shiftKey; move.move(this.cursor); this.draw(); };
    const onEnd = () => {
      this.canvas.removeEventListener("pointermove", onMove);
      this.canvas.removeEventListener("pointerup", onEnd);
      this.canvas.removeEventListener("pointercancel", onEnd);
      this.dragging = false;
      this.asUndoStep(() => move.end()); // preventDefault() above hides the mouse from ComfyUI
      this.changed();
    };
    this.canvas.addEventListener("pointermove", onMove);
    this.canvas.addEventListener("pointerup", onEnd);
    this.canvas.addEventListener("pointercancel", onEnd);
  }

  pressMask(e, start) {
    const label = () => (this.erase || this.shift || e.button === 2 ? 0 : this.active + 1);
    let last = start;
    this.stroke(start, start, label());
    this.draw();
    return { move: (p) => { this.stroke(last, p, label()); last = p; }, end: () => this.saveMask() };
  }

  pressBox(start) {
    let edges = this.edges(this.current.box, start);
    const below = this.under(start), wasActive = below.includes(this.active);
    if (!edges && below.length && !wasActive) this.open(below[0]);
    const c = this.current, before = [...c.box];
    const draw = !edges && !below.length; // empty place: draw this character's box anew
    let moved = false;
    return {
      move: (p) => {
        const r = this.canvas.getBoundingClientRect();
        if (!moved && Math.hypot((p[0] - start[0]) * r.width, (p[1] - start[1]) * r.height) < 4) return;
        moved = true;
        let b;
        if (draw) {
          b = [Math.min(start[0], p[0]), Math.min(start[1], p[1]), Math.max(start[0], p[0]), Math.max(start[1], p[1])];
        } else if (edges) {
          b = before.map((v, i) => (edges[i] ? p[i % 2] : v));
          if (b[0] > b[2]) [b[0], b[2]] = [b[2], b[0]];
          if (b[1] > b[3]) [b[1], b[3]] = [b[3], b[1]];
        } else {
          const dx = clamp(p[0] - start[0], -before[0], 1 - before[2]), dy = clamp(p[1] - start[1], -before[1], 1 - before[3]);
          b = [before[0] + dx, before[1] + dy, before[2] + dx, before[3] + dy];
        }
        c.box = b.map((v) => { const x = clamp(v); return round(x < 0.015 ? 0 : x > 0.985 ? 1 : x); });
      },
      end: () => {
        if (draw && !moved) this.chosen = false; // clicked beside all boxes
        if (c.box[2] - c.box[0] < 0.03 || c.box[3] - c.box[1] < 0.03) c.box = before;
        // A click without moving goes through a stack of boxes.
        if (!moved && !edges && wasActive && below.length > 1) this.open(below[(below.indexOf(this.active) + 1) % below.length]);
      },
    };
  }

  // ---- drawing
  draw() {
    this.showDirection();
    const [pw, ph] = pictureSize(), vw = this.view.clientWidth, vh = this.view.clientHeight;
    if (!vw || !vh) return;
    const s = Math.min(vw / pw, vh / ph), w = Math.floor(pw * s), h = Math.floor(ph * s), sharp = 2;
    const canvas = this.canvas;
    if (canvas.width !== w * sharp || canvas.height !== h * sharp) Object.assign(canvas, { width: w * sharp, height: h * sharp });
    Object.assign(canvas.style, { width: `${w}px`, height: `${h}px`, left: `${(vw - w) / 2}px`, top: `${(vh - h) / 2}px` });
    const ctx = canvas.getContext("2d");
    ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const picture = ownPicture ?? lastPicture;
    if (picture?.naturalWidth && this.node.properties?.anima_show_picture !== false) {
      const fit = Math.min(w / picture.naturalWidth, h / picture.naturalHeight), iw = picture.naturalWidth * fit, ih = picture.naturalHeight * fit;
      ctx.globalAlpha = 0.55;
      ctx.drawImage(picture, (w - iw) / 2, (h - ih) / 2, iw, ih);
      ctx.globalAlpha = 1;
    }
    if (this.state.area === "mask") this.drawMask(ctx, w, h);
    else this.drawBoxes(ctx, w, h);
  }

  drawMask(ctx, w, h) {
    if (this.labels) {
      ctx.globalAlpha = 0.5;
      ctx.drawImage(this.maskCanvas(SHOWN_RGB), 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    if (!this.cursor) return;
    ctx.beginPath();
    ctx.arc(this.cursor[0] * w, this.cursor[1] * h, (this.brush / 2) * Math.max(w, h), 0, 7);
    ctx.lineWidth = 2;
    ctx.strokeStyle = this.erase || this.shift ? "#fff" : SHOWN[this.active];
    ctx.stroke();
  }

  drawBoxes(ctx, w, h) {
    const order = this.state.characters.map((c, i) => [c, i]).sort(([a], [b]) => a.z - b.z);
    for (const [c, i] of order) {
      const [x, y] = [c.box[0] * w, c.box[1] * h], [bw, bh] = [c.box[2] * w - x, c.box[3] * h - y], active = i === this.active || i === this.dropTab;
      ctx.globalAlpha = c.on ? (active ? 0.28 : 0.13) : 0.05;
      ctx.fillStyle = SHOWN[i];
      ctx.fillRect(x, y, bw, bh);
      ctx.globalAlpha = c.on ? 1 : 0.4;
      ctx.lineWidth = i === this.dropTab ? 6 : active ? 3 : 1.5;
      ctx.strokeStyle = SHOWN[i];
      ctx.strokeRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
      ctx.font = "bold 13px sans-serif";
      ctx.fillRect(x, y, 20, 18);
      ctx.fillStyle = "#000";
      ctx.fillText(COLORS[i][0], x + 5, y + 14);
      ctx.globalAlpha = 1;
    }
  }
}

async function connectLoraManager() {
  const files = await api.getExtensions();
  const file = files.find((f) => f.endsWith("/lora_node_adapter_registry.js"));
  if (!file) return;
  const { registerLoraNodeAdapter } = await import(api.fileURL(file));
  registerLoraNodeAdapter({
    id: "comfyui-anima-regional-attention",
    nodeClasses: [NODE],
    apiVersion: 1,
    applyLoraCode: ({ node, loraCode, mode }) => node.animaRegions?.addLoras(loraCode ?? "", mode),
    getActiveLoraNames: (node) => new Set((node.animaRegions?.current.loras ?? []).map((l) => l.name)),
  });
  const parts = await Promise.all(["quick_panel", "info_card"].map((n) => `lora_${n}`)
    .concat("loras_widget_components", "loras_widget_preview", "loras_widget_utils", "preview_tooltip", "settings", "lm_styles_loader")
    .map((name) => import(new URL(`${name}.js`, new URL(api.fileURL(file), location.href)))));
  const all = Object.assign({}, ...parts);
  const needed = ["openLoraQuickPanel", "openLoraInfoCard", "closeLoraInfoCardFor", "createArrowButton", "createRemoveLoraButton",
    "LoraThumbnailLoader", "getAvailableLoras", "isLoraNameAvailable", "PreviewTooltip", "getStrengthStepPreference", "ensureLmStyles"];
  const missing = needed.filter((name) => typeof all[name] !== "function");
  if (missing.length) throw new Error(`this version has no ${missing.join(", ")}`);
  await all.ensureLmStyles();
  lm = { ...all, tooltip: new all.PreviewTooltip() };
  for (const e of editors) { e.renderAdd(); e.renderLoras(); }
}

app.registerExtension({
  name: "anima.regional_attention",
  setup() {
    document.head.append(el("style", { textContent: STYLE }));
    connectLoraManager().catch((e) => console.warn("Anima regional: LoRA Manager is not connected", e));
    api.addEventListener("executed", ({ detail }) => {
      const picture = detail?.output?.images?.findLast?.((i) => i.type === "output");
      if (!picture) return;
      const image = new Image();
      image.onload = () => { lastPicture = image; for (const e of editors) e.draw(); };
      image.src = api.apiURL(`/view?${new URLSearchParams({ filename: picture.filename, subfolder: picture.subfolder ?? "", type: picture.type })}`);
    });
  },
  getCustomWidgets() {
    return {
      ANIMA_REGIONS(node, name) {
        const editor = new Editor(node);
        node.animaRegions = editor;
        const widget = node.addDOMWidget(name, "ANIMA_REGIONS", editor.root, {
          getValue: () => editor.value,
          setValue: (v) => { editor.value = v; },
          getMinHeight: () => 640 + editor.more,
        });
        const removed = widget.onRemove;
        widget.onRemove = function () { editor.removed(); removed?.apply(this, arguments); };
        return { widget };
      },
    };
  },
  nodeCreated(node) {
    if (node.comfyClass !== NODE) return;
    const configured = node.onConfigure;
    node.onConfigure = function () { configured?.apply(this, arguments); this.animaRegions?.configured(); };
    node.setSize([Math.max(node.size[0], 440), Math.max(node.size[1], 960)]);
  },
});
