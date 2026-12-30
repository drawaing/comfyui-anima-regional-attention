// Reads the prompts a picture was made with: from ComfyUI's own data, or the text Forge and A1111 write.
// readPicture(bytes) -> null or {common, negative, characters: [{index, prompt, loras}], place, styles, inpaint, seed, size}

const LORA = /<(?:lora|lyco):([^:>]+)(?::([-+\d.]+))?[^>]*>/gi;
const BLOCK = /<rgn(\s[^<>]*)?>([\s\S]*?)<\/rgn\s*>/gi;
const LETTERS = "ABCDEF";
const NAMES = ["text", "string", "value", "prompt"];
const PASSED_ON = ["basic_pipe", "conditioning", "conditioning_1", "conditioning_to", "cond"];

async function inflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
}

async function pngTexts(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = {};
  const latin = new TextDecoder("latin1"), utf8 = new TextDecoder();
  for (let at = 8; at + 12 <= bytes.length;) {
    const size = view.getUint32(at), type = latin.decode(bytes.subarray(at + 4, at + 8)), data = bytes.subarray(at + 8, at + 8 + size);
    at += size + 12;
    if (type === "IEND") break;
    if (!["tEXt", "zTXt", "iTXt"].includes(type)) continue;
    const end = data.indexOf(0), key = latin.decode(data.subarray(0, end));
    if (type === "tEXt") out[key] = latin.decode(data.subarray(end + 1));
    else if (type === "zTXt") out[key] = latin.decode(await inflate(data.subarray(end + 2)));
    else {
      const language = data.indexOf(0, end + 3), translated = data.indexOf(0, language + 1), text = data.subarray(translated + 1);
      out[key] = utf8.decode(data[end + 1] ? await inflate(text) : text);
    }
  }
  return out;
}

// JPEG and WebP: Forge puts the same text into the Exif user comment, as UTF-16.
function exifText(bytes) {
  const mark = [85, 78, 73, 67, 79, 68, 69, 0]; // "UNICODE\0"
  for (let at = bytes.indexOf(85); at >= 0; at = bytes.indexOf(85, at + 1)) {
    if (!mark.every((b, i) => bytes[at + i] === b)) continue;
    const data = bytes.subarray(at + 8, at + 8 + 200000);
    for (const kind of ["utf-16be", "utf-16le"]) {
      const text = new TextDecoder(kind).decode(data), end = text.indexOf("\nSteps: ");
      if (end >= 0) return text.split("\0")[0];
    }
  }
  return "";
}

const tidy = (text) => text.replace(/<\/?rgn\b[^<>]*>/gi, " ").replace(/[ \t]+/g, " ").replace(/ ?,(\s*,)+/g, ",").replace(/^[\s,]+|[\s,]+$/g, "");
const lorasIn = (text) => [...text.matchAll(LORA)].map(([, name, strength]) => ({ name: name.trim(), strength: Number.isFinite(parseFloat(strength)) ? parseFloat(strength) : 1 }));
const withoutLoras = (text) => tidy(text.replace(LORA, " "));

function range(text) {
  const m = /^\s*(-?[\d.]+)\s*@\s*(-?[\d.]+)\s*$/.exec(text ?? "");
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2])].map((v) => Math.min(1, Math.max(0, v))).sort((x, y) => x - y);
  return b > a ? [a, b] : null;
}

async function fromForge(text) {
  const steps = text.lastIndexOf("\nSteps: "), settings = steps >= 0 ? text.slice(steps + 1) : "";
  const [positive, ...rest] = (steps >= 0 ? text.slice(0, steps) : text).split(/\n?Negative prompt: /);
  const characters = [], places = [], wanted = [];
  const outside = positive.replace(BLOCK, (_, args, inner) => {
    const options = Object.fromEntries([...(args ?? "").replace(/:/g, " ").matchAll(/(\w+)=(\S+)/g)].map(([, k, v]) => [k.toUpperCase(), v]));
    const slot = String(options.M ?? "").toUpperCase();
    wanted.push({ slot: /^[A-F]$/.test(slot) ? LETTERS.indexOf(slot) : /^[1-6]$/.test(slot) ? slot - 1 : -1, options, inner });
    return " , ";
  });
  const taken = new Set();
  for (const w of [...wanted.filter((x) => x.slot >= 0), ...wanted.filter((x) => x.slot < 0)]) {
    const index = w.slot >= 0 && !taken.has(w.slot) ? w.slot : [0, 1, 2, 3, 4, 5].find((i) => !taken.has(i));
    if (index === undefined) break;
    taken.add(index);
    characters.push({ index, prompt: withoutLoras(w.inner), loras: lorasIn(w.inner) });
    const x = range(w.options.RW), y = range(w.options.RH);
    if (x || y) places.push({ index, box: [(x ?? [0, 1])[0], (y ?? [0, 1])[0], (x ?? [0, 1])[1], (y ?? [0, 1])[1]], z: Number(w.options.Z) || 0 });
  }
  characters.sort((a, b) => a.index - b.index);
  let place = places.length ? { area: "box", boxes: places } : null;
  const boxes = /Regional Attn boxes: "?([^,"\n]+)/.exec(settings)?.[1], mask = /Regional Attn mask: "?(\d+x\d+)\|(\d+)x(\d+)\|([\w+/=]+)/.exec(settings);
  if (mask) {
    const w = Number(mask[2]), h = Number(mask[3]);
    const labels = await inflate(Uint8Array.from(atob(mask[4]), (c) => c.charCodeAt(0))).catch(() => null);
    if (labels?.length === w * h) place = { area: "mask", labels: { w, h, data: labels } };
  } else if (boxes) {
    const found = boxes.trim().split(/\s+/).map((part, z) => {
      const [name, ranges = ""] = part.split("="), [x, y] = ranges.split("/").map(range);
      return { index: LETTERS.indexOf(name), box: x && y && [x[0], y[0], x[1], y[1]], z: z + 1 };
    }).filter((b) => b.index >= 0 && b.box); // from back to front
    if (found.length) place = { area: "box", boxes: found };
  }
  return {
    common: withoutLoras(outside), negative: withoutLoras(rest.join("\n")), characters, place, styles: lorasIn(outside), inpaint: "",
    seed: /(?:^|, )Seed: (\d+)/.exec(settings)?.[1] ?? "", size: /(?:^|, )Size: (\d+x\d+)/.exec(settings)?.[1] ?? "",
  };
}

// The text at the other end of a link; `side` is the input to follow through nodes that have both prompts.
function textAt(nodes, link, side) {
  for (let i = 0; Array.isArray(link) && i < 40; i++) {
    const inputs = nodes[link[0]]?.inputs ?? {};
    const name = NAMES.find((n) => typeof inputs[n] === "string" || Array.isArray(inputs[n])) ?? [side, ...PASSED_ON].find((n) => Array.isArray(inputs[n]));
    link = name && inputs[name];
  }
  return typeof link === "string" ? link : "";
}

function numberAt(nodes, value, names) {
  for (let i = 0; Array.isArray(value) && i < 20; i++) {
    const inputs = nodes[value[0]]?.inputs ?? {};
    value = names.map((n) => inputs[n]).find((v) => v !== undefined);
  }
  return typeof value === "number" || typeof value === "string" ? value : "";
}

function fromComfy(nodes) {
  const all = Object.values(nodes).filter((n) => n?.inputs), of = (type) => all.filter((n) => n.class_type === type);
  const samplers = all.filter((n) => Array.isArray(n.inputs.positive) && Array.isArray(n.inputs.negative) && /sampler/i.test(n.class_type));
  // The first picture is the one from an empty latent; hires and others start from a picture.
  const sampler = samplers.find((n) => /Empty/i.test(nodes[n.inputs.latent_image?.[0]]?.class_type ?? "")) ?? samplers[0];
  const regional = of("AnimaRegionalAttention")[0];
  let saved = {};
  try { saved = JSON.parse(regional?.inputs.data ?? "{}") ?? {}; } catch { /* no characters */ }
  const characters = [], boxes = [];
  (saved.characters ?? []).slice(0, LETTERS.length).forEach((c, index) => {
    if (c.on === false) return;
    const text = String(c.prompt ?? ""), loras = [...(c.loras ?? []).filter((l) => l.on !== false).map(({ on, ...l }) => l), ...lorasIn(text)];
    const extra = loras.map((l) => l.trigger).filter(Boolean); // an early version kept them with the LoRA
    for (const l of loras) delete l.trigger;
    characters.push({ index, prompt: [withoutLoras(text), ...extra].filter(Boolean).join(", "), loras });
    if (Array.isArray(c.box)) boxes.push({ index, box: c.box, z: Number(c.z) || 0 });
  });
  const common = textAt(nodes, regional?.inputs.positive ?? sampler?.inputs.positive, "positive");
  const styles = all.flatMap((n) => /lora/i.test(n.class_type) ? [
    ...(typeof n.inputs.text === "string" ? lorasIn(n.inputs.text) : []),
    ...(typeof n.inputs.lora_name === "string" ? [{ name: n.inputs.lora_name, strength: Number(n.inputs.strength_model ?? 1) }] : []),
  ] : []);
  const written = of("AnimaRegionalDetailer").find((n) => n.inputs.use_prompts === false) ?? of("DetailerForEach")[0];
  const inpaint = textAt(nodes, written?.inputs.positive, "positive");
  const empty = all.find((n) => /Empty.*Latent/i.test(n.class_type) && n.inputs.width && n.inputs.height)?.inputs;
  const size = ["width", "height"].map((n) => numberAt(nodes, empty?.[n], [n, "value", "int"]));
  return {
    common: withoutLoras(common), negative: withoutLoras(textAt(nodes, sampler?.inputs.negative, "negative")), characters,
    place: !boxes.length ? null : saved.area === "mask" && saved.mask ? { area: "mask", mask: saved.mask, boxes } : { area: "box", boxes },
    styles, inpaint: inpaint.trim() === common.trim() ? "" : tidy(inpaint),
    seed: String(numberAt(nodes, sampler?.inputs.seed ?? sampler?.inputs.noise_seed, ["seed", "noise_seed", "value", "int"])), size: size.every(Boolean) ? size.join("x") : "",
  };
}

export async function readPicture(buffer) {
  const bytes = new Uint8Array(buffer), png = bytes[0] === 0x89 && bytes[1] === 0x50;
  const texts = png ? await pngTexts(bytes) : { parameters: exifText(bytes) };
  let found = null;
  if (texts.prompt) {
    try { found = fromComfy(JSON.parse(texts.prompt.replace(/\bNaN\b/g, "null"))); } catch (e) { console.warn("Anima regional: unreadable workflow in the picture", e); }
  }
  if (!found?.common && !found?.characters.length && texts.parameters) found = await fromForge(texts.parameters.replace(/\r\n/g, "\n"));
  if (!found) return null;
  found.characters = found.characters.filter((c) => c.prompt || c.loras.length);
  return found.common || found.characters.length || found.negative ? found : null;
}
