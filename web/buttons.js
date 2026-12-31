// Buttons for the example workflow. Nodes are recognised by node.properties.anima_part:
//   "base"  the SaveImage of the normal picture
//   "hires" nodes that only run for hires, "face" nodes of the face fix inside it
//   "inpaint" nodes of the inpaint part, "inpaint_source" its LoadImage
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { t } from "./lang.js";

const ON = 0, MUTED = 2, BYPASSED = 4;
const nodesOf = (...parts) => (app.graph._nodes ?? []).filter((n) => parts.includes(n.properties?.anima_part));
const partOf = (n) => n?.properties?.anima_part;

function say(severity, summary, detail) {
  app.extensionManager?.toast?.add({ severity, summary, detail, life: 5000 });
}

function setMode(nodes, mode) {
  for (const n of nodes) n.mode = mode;
  app.graph.setDirtyCanvas(true, true);
}

// Newest finished run of this workflow that has a picture from one of the given node ids.
async function lastRun(ids) {
  const response = await api.fetchApi("/history?max_items=200");
  if (!response.ok) throw new Error(`history ${response.status}`);
  const runs = Object.values(await response.json())
    .filter((r) => r.status?.status_str === "success")
    .sort((a, b) => b.prompt[0] - a.prompt[0] || 0);
  const newest = (r) => Math.max(0, ...(r.status.messages ?? []).map((m) => m[1]?.timestamp ?? 0));
  runs.sort((a, b) => newest(b) - newest(a));
  const workflowId = app.graph.id;
  for (const r of runs) {
    const saved = r.prompt[3]?.extra_pnginfo?.workflow;
    if (workflowId && saved?.id !== workflowId) continue;
    for (const id of ids) {
      const picture = r.outputs?.[id]?.images?.[0];
      if (picture) return { run: r, id, picture, prompt: r.prompt[2], workflow: saved };
    }
  }
  return null;
}

// The server unwraps list values ({__value__: [...]}) before it stores a run. Without the wrapping
// it would take such a list, like LoRA Manager's LoRAs, for a link to another node.
function fromHistory(node) {
  const inputs = {};
  for (const [name, value] of Object.entries(node.inputs ?? {})) {
    const link = Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && Number.isInteger(value[1]);
    inputs[name] = Array.isArray(value) && !link ? { __value__: value } : value;
  }
  return { ...node, inputs };
}

async function currentPrompt(turnOn) {
  const before = turnOn.map((n) => [n, n.mode]);
  try {
    for (const n of turnOn) if (n.mode === MUTED) n.mode = ON;
    return await app.graphToPrompt();
  } finally {
    for (const [n, mode] of before) n.mode = mode;
  }
}

// ComfyUI only shows results of runs started by its own button, so show ours ourselves.
const sent = new Map();
api.addEventListener("executed", ({ detail }) => {
  if (!detail?.output || !sent.has(detail.prompt_id) || sent.get(detail.prompt_id) !== app.graph.id) return;
  const node = app.graph.getNodeById(Number(detail.node));
  if (!node) return;
  app.nodeOutputs[detail.node] = detail.output;
  node.onExecuted?.(detail.output);
  app.graph.setDirtyCanvas(true, true);
});

async function send(prompt, targets) {
  const answer = await api.queuePrompt(-1, prompt, { partialExecutionTargets: targets.map(String) });
  if (answer?.prompt_id) sent.set(answer.prompt_id, app.graph.id);
  const problem = problemOf(answer?.node_errors);
  if (problem) throw new Error(problem);
}

// ComfyUI only says "Prompt outputs failed validation": name the node and what is wrong with it.
function problemOf(nodeErrors) {
  for (const [id, node] of Object.entries(nodeErrors ?? {})) {
    const error = node.errors?.[0];
    if (!error) continue;
    const title = (app.graph._nodes ?? []).find((n) => String(n.id) === id)?.title || node.class_type || id;
    const value = error.extra_info?.received_value;
    if (error.type === "value_not_in_list") return t(`${title}: "${value}" is not there. Please choose another one.`, `${title}: "${value}" 항목이 없습니다. 다른 것을 골라 주세요.`);
    return `${title}: ${[error.message, error.details].filter(Boolean).join(" - ")}`;
  }
  return "";
}

function messageOf(error) {
  const { error: main, node_errors } = error?.response ?? {};
  if (main?.type === "missing_node_type") {
    const title = main.extra_info?.node_title || main.extra_info?.class_type;
    if (title) return t(`${title}: this node is not installed.`, `${title}: 이 노드가 설치되어 있지 않습니다.`);
  }
  return problemOf(node_errors) || String(main?.message ?? error?.message ?? error);
}

function goTo(node) {
  if (node) app.canvas.centerOnNode(node);
}

const savesOf = (part) => nodesOf(part).filter((n) => n.constructor.nodeData?.output_node);

function sizeOf(picture) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve([image.naturalWidth, image.naturalHeight]);
    image.onerror = () => reject(new Error(t(`${picture.filename} could not be opened.`, `${picture.filename} 을(를) 열지 못했습니다.`)));
    image.src = api.apiURL(`/view?${new URLSearchParams({ filename: picture.filename, subfolder: picture.subfolder, type: picture.type })}`);
  });
}

// Hires of exactly the last picture: its own seed, prompt and LoRAs, even if they were changed since.
// With fromInpaint it is the last inpainted picture, with the settings of that run.
async function hiresLast(fromInpaint = false) {
  const base = nodesOf("base")[0];
  const save = nodesOf("hires").find((n) => n.constructor.nodeData?.output_node);
  if (!base || !save) return say("error", "hires", t("The hires part was not found.", "hires 부분을 찾지 못했습니다."));
  const last = await lastRun(fromInpaint ? savesOf("inpaint").map((n) => n.id) : [base.id]);
  if (!last) return say("warn", "hires", fromInpaint ? t("Inpaint something first.", "먼저 인페인트를 해 주세요.") : t("Make a picture with Run first.", "먼저 실행을 눌러 그림을 뽑아 주세요."));
  if (fromInpaint) {
    const [width, height] = await sizeOf(last.picture);
    const empty = Object.values(last.prompt).find((n) => n.class_type === "EmptyLatentImage")?.inputs;
    if (empty && width * height > empty.width * empty.height * 1.2) {
      const go = await app.extensionManager.dialog.confirm({
        title: t("Already enlarged", "이미 키운 그림입니다"),
        message: t(`Enlarge this ${width}×${height} picture once more? It takes long and may run out of memory.`, `${width}×${height} 그림을 한 번 더 키울까요? 오래 걸리고 메모리가 부족할 수 있습니다.`),
      });
      if (!go) return;
    }
  }
  const parts = nodesOf("hires", "face");
  const mine = new Set(parts.map((n) => String(n.id)));
  const now = await currentPrompt(parts);
  const output = { ...now.output };
  for (const [id, node] of Object.entries(last.prompt)) if (!mine.has(id)) output[id] = fromHistory(node);
  if (fromInpaint) {
    // Hires starts from the picture that the base part saves: give it the inpainted file instead.
    const from = JSON.stringify(now.output[base.id].inputs.images);
    const { subfolder, filename, type } = last.picture;
    const key = "anima_inpainted";
    output[key] = { class_type: "LoadImage", inputs: { image: `${subfolder ? subfolder + "/" : ""}${filename} [${type}]` }, _meta: { title: "inpaint" } };
    let used = 0;
    for (const id of mine) for (const [name, value] of Object.entries(output[id]?.inputs ?? {})) {
      if (JSON.stringify(value) !== from) continue;
      output[id] = { ...output[id], inputs: { ...output[id].inputs, [name]: [key, 0] } };
      used++;
    }
    if (!used) throw new Error(t("No place for the picture was found in the hires part.", "hires에 그림을 넣을 곳을 찾지 못했습니다."));
  }
  // The saved workflow must describe that picture too, with hires switched on.
  let workflow = now.workflow;
  if (last.workflow?.nodes) {
    workflow = structuredClone(last.workflow);
    const current = new Map(now.workflow.nodes.map((n) => [n.id, n]));
    workflow.nodes = workflow.nodes.map((n) => (mine.has(String(n.id)) && current.get(n.id)) || n);
    // An inpaint run is saved with its nodes switched on: opened again, every run would inpaint too.
    if (fromInpaint) for (const n of workflow.nodes) if (["inpaint", "inpaint_source"].includes(partOf(n))) n.mode = MUTED;
  }
  await send({ output, workflow }, [save.id]);
  say("info", "hires", t(`Enlarging ${last.picture.filename}.`, `${last.picture.filename} 을(를) 키우는 중입니다.`));
  if (fromInpaint) goTo(save);
}

// Copy the last result (hires if there is one newer), or the last one of the given node, into the inpaint part.
async function toInpaint(only) {
  const target = nodesOf("inpaint_source")[0];
  const ids = only ? [only.id] : ["base", "hires", "inpaint"].flatMap(savesOf).map((n) => n.id);
  const last = await lastRun(ids);
  if (!target || !last) return say("warn", t("Inpaint", "인페인트"), only ? (partOf(only) === "inpaint" ? t("Inpaint something first.", "먼저 인페인트를 해 주세요.") : t("Do a hires first.", "먼저 hires를 해 주세요.")) : t("Make a picture with Run first.", "먼저 실행을 눌러 그림을 뽑아 주세요."));
  const { subfolder, filename, type } = last.picture;
  const query = new URLSearchParams({ filename, subfolder, type });
  const blob = await (await api.fetchApi(`/view?${query}`)).blob();
  const form = new FormData();
  form.append("image", new File([blob], `inpaint_${filename}`, { type: blob.type }));
  form.append("overwrite", "true");
  const upload = await api.fetchApi("/upload/image", { method: "POST", body: form });
  if (!upload.ok) throw new Error(`upload ${upload.status}`);
  const name = (await upload.json()).name;
  const widget = target.widgets.find((w) => w.name === "image");
  const values = widget.options?.values;
  if (Array.isArray(values) && !values.includes(name)) values.push(name);
  widget.value = name;
  widget.callback?.(name);
  app.graph.setDirtyCanvas(true, true);
  if (only) goTo(target);
  say("info", t("Inpaint", "인페인트"), t("The picture is here. Right-click it and paint what to change in the mask editor.", "가져왔습니다. 그림을 오른쪽 클릭해서 마스크 편집기로 고칠 곳을 칠하세요."));
}

// The prompt box of the inpaint part, and the nodes that hand over the common prompt.
const inpaintPrompt = () => nodesOf("inpaint").find((n) => n.comfyClass === "CLIPTextEncode");
const textOf = (node) => node?.widgets?.find((w) => w.name === "text");

// An empty prompt box: the common prompt, and in every character's place their own prompt, like the face fix does.
function reuse(output) {
  const box = inpaintPrompt(), pipe = nodesOf("inpaint").find((n) => n.comfyClass === "FromBasicPipe");
  const positive = pipe?.outputs.findIndex((o) => o.name === "positive") ?? -1;
  if (!box || positive < 0) throw new Error(t("The common prompt was not found. Please write an inpaint prompt.", "공통 프롬프트를 찾지 못했습니다. 인페인트 프롬프트를 적어 주세요."));
  for (const n of nodesOf("inpaint")) {
    const inputs = output[n.id]?.inputs;
    if (!inputs) continue;
    for (const [name, value] of Object.entries(inputs)) if (Array.isArray(value) && value[0] === String(box.id)) inputs[name] = [String(pipe.id), positive];
    if (n.comfyClass === "AnimaRegionalDetailer") inputs.use_prompts = true;
  }
}

// The common prompt as text: from the pipe back to the node it is written in.
function commonText(output) {
  const pipe = nodesOf("inpaint").find((n) => n.comfyClass === "FromBasicPipe");
  let link = output[output[pipe?.id]?.inputs.basic_pipe?.[0]]?.inputs.positive;
  for (let i = 0; Array.isArray(link) && i < 20; i++) {
    const inputs = output[link[0]]?.inputs ?? {};
    link = inputs.text ?? inputs.string ?? inputs.value ?? inputs.positive ?? inputs.conditioning;
  }
  return typeof link === "string" ? link : "";
}

// Points ([x, y] in 0..1) that are painted in the picture to fix.
async function paintedPoints() {
  const [, path, type] = String(nodesOf("inpaint_source")[0]?.widgets.find((w) => w.name === "image")?.value ?? "").match(/^(.*?)(?: \[(\w+)\])?$/);
  const cut = path.lastIndexOf("/");
  const image = new Image();
  image.src = api.apiURL(`/view?${new URLSearchParams({ filename: path.slice(cut + 1), subfolder: path.slice(0, Math.max(0, cut)), type: type ?? "input", rand: Math.random() })}`);
  await image.decode().catch(() => { throw new Error(t("The picture to fix could not be opened. Please get it again.", "고칠 그림을 열지 못했습니다. 그림을 다시 가져와 주세요.")); });
  const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height), points = [];
  for (let i = 0; i < width * height; i++) if (data[i * 4 + 3] < 128) points.push([((i % width) + 0.5) / width, (Math.floor(i / width) + 0.5) / height]);
  return points;
}

const tidy = (text) => text.replace(/<lora:[^>]*>/gi, "").trim().replace(/^[\s,]+|[\s,]+$/g, "");

// Write the common prompt and that of the painted character into the box, to change something in it.
async function fillPrompt() {
  const widget = textOf(inpaintPrompt());
  const points = await paintedPoints();
  if (!points.length) return say("warn", t("Get prompt", "프롬프트 가져오기"), t("Paint what to change and save it first.", "먼저 고칠 곳을 칠하고 저장해 주세요."));
  const editor = app.graph._nodes.find((n) => n.animaRegions && n.mode === ON)?.animaRegions;
  const owners = (editor?.ownersOf?.(points) ?? []).filter((o) => o.share >= 0.05);
  const { output } = await currentPrompt(nodesOf("inpaint", "inpaint_source"));
  const text = [commonText(output), owners[0]?.prompt ?? ""].map(tidy).filter(Boolean).join(",\n\n");
  app.canvas.emitBeforeChange?.();
  try { widget.value = text; widget.callback?.(text); } finally { app.canvas.emitAfterChange?.(); }
  app.graph.setDirtyCanvas(true, true);
  if (owners.length > 1 && owners[1].share >= 0.2) say("warn", t(`Prompt of ${owners[0].name} inserted`, `${owners[0].name} 프롬프트를 넣었습니다`), t(`The place of ${owners[1].name} is painted too. Paint one at a time, or leave the box empty and everyone gets their own prompt.`, `${owners[1].name} 자리도 칠해져 있습니다. 한 명씩 칠하거나, 칸을 비워 두면 각자 자기 프롬프트로 그립니다.`));
  else say("info", t("Get prompt", "프롬프트 가져오기"), owners.length ? t(`Common prompt + ${owners[0].name} inserted. Change only what you need.`, `공통 + ${owners[0].name} 프롬프트를 넣었습니다. 바꿀 곳만 고치세요.`) : t("Nobody's place is painted, so only the common prompt was inserted.", "칠한 곳이 누구 자리도 아니어서 공통 프롬프트만 넣었습니다."));
}

async function runInpaint() {
  const parts = nodesOf("inpaint", "inpaint_source");
  const save = parts.find((n) => n.constructor.nodeData?.output_node);
  if (!save) return say("error", t("Inpaint", "인페인트"), t("The inpaint part was not found.", "인페인트 부분을 찾지 못했습니다."));
  const prompt = await currentPrompt(parts);
  const box = prompt.output[inpaintPrompt()?.id]?.inputs;
  const empty = typeof box?.text === "string" && !box.text.trim();
  if (empty) reuse(prompt.output);
  await send(prompt, [save.id]);
  say("info", t("Inpaint", "인페인트"), t(`Redrawing the painted part (${empty ? "common + character prompts" : "your prompt"}).`, `칠한 곳만 다시 그리는 중입니다. (${empty ? "공통 + 캐릭터 프롬프트" : "적은 프롬프트"})`));
}

function button(node, label, action) {
  let busy = false;
  const widget = node.addWidget("button", label, null, async () => {
    if (busy) return;
    busy = true;
    try {
      await action();
    } catch (error) {
      console.error("[Anima buttons]", error);
      say("error", label, messageOf(error));
    } finally {
      busy = false;
    }
  });
  widget.serialize = false;
  return widget;
}

// The inpaint nodes are muted, which would also draw their buttons as if they were switched off.
function alwaysBright(widget) {
  const draw = widget.drawWidget;
  if (typeof draw !== "function") return;
  widget.drawWidget = function (ctx, ...rest) {
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = 1;
    try {
      return draw.call(this, ctx, ...rest);
    } finally {
      ctx.globalAlpha = alpha;
    }
  };
}

function toggle(node, label, parts, off) {
  const on = () => nodesOf(...parts).some((n) => n.mode === ON);
  // The value handed to the callback is read back from the getter below, so it is still the old one:
  // switch by what the nodes are set to now.
  const widget = node.addWidget("toggle", label, false, () => setMode(nodesOf(...parts), on() ? off : ON), {
    on: t("On", "켜짐"),
    off: t("Off", "꺼짐"),
  });
  widget.serialize = false;
  // Always show what the nodes are really set to, also when they were changed by hand.
  Object.defineProperty(widget, "value", { get: on, set() {}, configurable: true });
}

app.registerExtension({
  name: "Anima.Buttons",
  nodeCreated(node) {
    if (node.comfyClass !== "AnimaButtons") return;
    button(node, t("✨ Hires of the last picture", "✨ 마지막 그림 hires"), () => hiresLast());
    toggle(node, t("Face fix", "얼굴 보정"), ["face"], BYPASSED);
    toggle(node, t("Hires every time", "매번 hires까지"), ["hires"], MUTED);
  },
  // The inpaint buttons sit on the picture that is being fixed, those to go on on the results.
  loadedGraphNode(node) {
    if (node.constructor.nodeData?.output_node && !node.animaButtons) {
      if (partOf(node) === "hires") alwaysBright(button(node, t("🖌️ Inpaint this picture", "🖌️ 이 그림 인페인트하기"), () => toInpaint(node)));
      if (partOf(node) === "inpaint") {
        alwaysBright(button(node, t("🖌️ Inpaint again", "🖌️ 다시 인페인트하기"), () => toInpaint(node)));
        alwaysBright(button(node, t("✨ Hires of this picture", "✨ 이 그림 hires"), () => hiresLast(true)));
      }
      node.animaButtons = true;
    }
    if (partOf(node) === "inpaint" && node.comfyClass === "CLIPTextEncode" && !node.animaButtons) {
      node.animaButtons = true;
      const size = [...node.size], area = textOf(node)?.element ?? textOf(node)?.inputEl;
      if (area) area.placeholder = t("Empty: the common prompt + that of the character painted over.\nOtherwise only what you write here.", "비워 두면 공통 + 칠한 자리의 캐릭터 프롬프트로 그립니다.\n적으면 적은 것만 씁니다.");
      alwaysBright(button(node, t("📋 Get prompt", "📋 프롬프트 가져오기"), fillPrompt));
      node.setSize([size[0], Math.max(size[1], node.computeSize()[1])]);
    }
    if (partOf(node) !== "inpaint_source" || node.animaButtons) return;
    node.animaButtons = true;
    const size = [...node.size];
    alwaysBright(button(node, t("🖌️ Get the last picture", "🖌️ 마지막 그림 가져오기"), () => toInpaint()));
    alwaysBright(button(node, t("▶ Redraw the painted part", "▶ 칠한 곳 다시 그리기"), runInpaint));
    node.setSize([size[0], Math.max(size[1], node.computeSize()[1])]);
  },
});
