import base64
import io
import json
import logging
import re

import numpy as np
import torch
from PIL import Image

from . import loras
from .attention import RegionalAttention
from .detailer import AnimaRegionalDetailer
from .regions import COLORS, masks_from_colors

log = logging.getLogger(__name__)
PREFIX = loras.PREFIX
LORA_TAG = re.compile(r"<lora:([^:>]+)(?::([-+\d.]+))?[^>]*>", re.IGNORECASE)
TEXT_INPUTS = ("text", "string", "value", "prompt")
PASSED_ON = ("positive", "conditioning", "conditioning_1", "conditioning_to", "cond")


def connected_text(prompt, link):
    """The prompt written in the node a CONDITIONING comes from, following links; None if there is none."""
    seen = set()
    while isinstance(link, list) and len(link) == 2 and link[0] not in seen:
        seen.add(link[0])
        inputs = prompt.get(link[0], {}).get("inputs", {})
        text = next((inputs[n] for n in TEXT_INPUTS if n in inputs), None)
        if isinstance(text, str):
            return text
        link = text if text is not None else next((inputs[n] for n in PASSED_ON if n in inputs), None)
    return None


def clean(text):
    return LORA_TAG.sub("", text).strip().strip(",").strip()


def painted_picture(data_url):
    """What was painted in the node (a PNG data URL) as [H, W, 3] in 0..1, unpainted places white."""
    picture = Image.open(io.BytesIO(base64.b64decode(data_url.split(",", 1)[1]))).convert("RGBA")
    white = Image.new("RGBA", picture.size, "white")
    return torch.from_numpy(np.asarray(Image.alpha_composite(white, picture).convert("RGB")).astype(np.float32) / 255.0)


def parse_characters(saved):
    """Characters of the editor's JSON that are switched on."""
    out = []
    for i, c in enumerate(saved.get("characters", [])[:len(COLORS)]):
        if not c.get("on", True):
            continue
        text = str(c.get("prompt", ""))
        wanted = [(entry["name"], float(entry.get("strength", 1.0))) for entry in c.get("loras", []) if entry.get("on", True)]
        wanted += [(name, float(weight or 1.0)) for name, weight in LORA_TAG.findall(text)]
        x0, y0, x1, y1 = (min(1.0, max(0.0, float(v))) for v in c.get("box", (0, 0, 1, 1)))
        out.append({"index": i, "text": clean(text), "loras": wanted, "z": float(c.get("z", 0)),
                    "box": (min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1))})
    return out


class AnimaRegionalAttention:
    CATEGORY = "Anima Regional"
    RETURN_TYPES = ("MODEL",)
    FUNCTION = "apply"
    DESCRIPTION = "A prompt, LoRAs and a place of its own for every character. What they share goes into the connected positive prompt."

    @classmethod
    def INPUT_TYPES(cls):
        share = {"min": 0.0, "max": 1.0, "step": 0.01}
        return {
            "required": {
                "model": ("MODEL",),
                "clip": ("CLIP",),
                "positive": ("CONDITIONING", {"tooltip": "The common prompt: connect the same one as to the KSampler."}),
                "data": ("ANIMA_REGIONS", {}),
                "base": ("FLOAT", {"default": 0.15, **share, "tooltip": "Share of the common prompt inside the characters' places"}),
                "feather": ("FLOAT", {"default": 0.02, "min": 0.0, "max": 0.3, "step": 0.01, "tooltip": "How wide the edges between the places are blurred"}),
                "prepend": ("BOOLEAN", {"default": True, "tooltip": "Put the common prompt in front of every character's prompt"}),
            },
            "optional": {"mask_image": ("IMAGE", {"tooltip": "A coloured picture to use instead of a mask painted in the node. A red, B blue, C green, D yellow, E cyan, F purple"})},
            "hidden": {"prompt": "PROMPT", "unique_id": "UNIQUE_ID"},
        }

    def apply(self, model, clip, positive, data, base, feather, prepend, mask_image=None, prompt=None, unique_id=None):
        diffusion_model = model.model.diffusion_model
        if type(diffusion_model).__name__ != "Anima":
            raise ValueError("This node only works with Anima models. / 이 노드는 Anima 모델에서만 쓸 수 있습니다.")
        saved = json.loads(data) if data else {}
        characters = parse_characters(saved)
        area = saved.get("area", "box")
        masks = {}
        if area == "mask":
            if mask_image is None and not saved.get("mask"):
                raise ValueError("The mask is empty. Paint it in the node or connect a coloured picture to mask_image. / 마스크가 비어 있습니다. 노드에서 칠하거나 색칠한 그림을 mask_image에 연결하세요.")
            masks = masks_from_colors(painted_picture(saved["mask"]) if mask_image is None else mask_image[0])
        common = ""
        if prepend:
            link = (prompt or {}).get(str(unique_id), {}).get("inputs", {}).get("positive")
            found = connected_text(prompt or {}, link)
            if found is None:
                raise ValueError("No text found in the connected positive prompt. Connect the prompt node directly or turn prepend off. / 연결한 긍정 프롬프트에서 글을 찾지 못했습니다. 프롬프트 노드를 바로 연결하거나 prepend를 꺼 주세요.")
            common = clean(found)
        regions = []
        for c in characters:
            name = COLORS[c["index"]][0]
            region = {"box": c["box"], "z": c["z"], "loras": []}
            if area == "mask":
                region["mask"] = masks.get(c["index"])
                if region["mask"] is None:
                    log.warning("%s %s: skipped, the mask has nothing in this colour", PREFIX, name)
                    continue
            elif c["box"][2] <= c["box"][0] or c["box"][3] <= c["box"][1]:
                continue
            text = ", ".join(t for t in (common, c["text"]) if t)
            if not text and not c["loras"]:
                continue
            embeds, extra = clip.encode_from_tokens_scheduled(clip.tokenize(text))[0]
            region["cond"] = (embeds, extra.get("t5xxl_ids"), extra.get("t5xxl_weights"))
            for lora, strength in c["loras"]:
                path = loras.find_file(lora)
                if path is None:
                    raise ValueError(f"{name}: LoRA not found / 로라를 찾지 못했습니다: {lora}")
                factors = loras.load_factors(path, model.model)
                if not factors:
                    raise ValueError(f"{name}: not a LoRA for Anima, or an unsupported format / Anima용 로라가 아니거나 지원하지 않는 형식입니다: {lora}")
                if strength:
                    region["loras"].append((factors, strength))
            log.info("%s %s: %s, z %g, LoRA %s", PREFIX, name, "mask" if "mask" in region else region["box"], c["z"], c["loras"])
            regions.append(region)
        if not regions:
            return (model,)
        model = model.clone()
        RegionalAttention(regions, base, feather).attach(model)
        return (model,)


NODE_CLASS_MAPPINGS = {"AnimaRegionalAttention": AnimaRegionalAttention, "AnimaRegionalDetailer": AnimaRegionalDetailer}
NODE_DISPLAY_NAME_MAPPINGS = {"AnimaRegionalAttention": "Anima Regional Attention", "AnimaRegionalDetailer": "Anima Regional Detailer Link"}
