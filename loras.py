"""LoRA files as plain matrices, to be applied to one region only."""
import logging
import os

import comfy.lora
import comfy.lora_convert
import comfy.utils
import folder_paths
from comfy.weight_adapter.lora import LoRAAdapter

log = logging.getLogger(__name__)
PREFIX = "[Anima Regional]"
KEPT_FILES = 6
_files = {}  # (path, changed, model layers) -> {layer: (down, up, scale)}, newest last

# Layers that work on image tokens can be masked by position. Keys and values
# of cross-attention come from the prompt, so there the region's own prompt
# decides. AdaLN has one value for the whole picture and cannot be regional.
IMAGE_LAYERS = ("self_attn.q_proj", "self_attn.k_proj", "self_attn.v_proj", "self_attn.output_proj",
                "cross_attn.q_proj", "cross_attn.output_proj", "mlp.layer1", "mlp.layer2")
PROMPT_LAYERS = ("cross_attn.k_proj", "cross_attn.v_proj")


def layer_kind(name):
    if not name.startswith("blocks."):
        return None
    if name.endswith(PROMPT_LAYERS):
        return "prompt"
    return "image" if name.endswith(IMAGE_LAYERS) else None


def find_file(name):
    """Full path for a LoRA given with or without folder and extension, or None."""
    if "/" in name.replace("\\", "/"):  # with its folder there is nothing to search
        for ending in (".safetensors", ""):
            path = folder_paths.get_full_path("loras", name.strip() + ending)
            if path and os.path.splitext(path)[1]:
                return path
    known = folder_paths.get_filename_list("loras")
    wanted = name.replace("\\", "/").strip().lower()
    listed = [(k, k.replace("\\", "/").lower()) for k in known]
    for same in (lambda k: k == wanted, lambda k: os.path.splitext(k)[0] == wanted,
                 lambda k: os.path.basename(k) == wanted, lambda k: os.path.splitext(os.path.basename(k))[0] == wanted):
        for original, k in listed:
            if same(k):
                return folder_paths.get_full_path("loras", original)
    return None


def load_factors(path, model):
    """{layer: (down [rank, in], up [out, rank], scale)} for the layers that can be regional."""
    layers = len(model.diffusion_model.blocks)
    key = (path, os.path.getmtime(path), layers)
    if key in _files:
        _files[key] = _files.pop(key)
        return _files[key]
    file = comfy.lora_convert.convert_lora(comfy.utils.load_torch_file(path, safe_load=True))
    patches = comfy.lora.load_lora(file, comfy.lora.model_lora_keys_unet(model, {}), log_missing=False)
    factors, other = {}, 0
    for target, patch in patches.items():
        name = target if isinstance(target, str) else target[0]
        name = name.removeprefix("diffusion_model.").removesuffix(".weight")
        if layer_kind(name) is None:
            continue
        if not isinstance(target, str) or not isinstance(patch, LoRAAdapter):
            other += 1
            continue
        up, down, alpha, mid, dora, reshape = patch.weights
        if mid is not None or dora is not None or reshape is not None or up.ndim != 2 or down.ndim != 2:
            other += 1
            continue
        factors[name] = (down, up, 1.0 if alpha is None else float(alpha) / down.shape[0])
    if other:
        log.warning("%s %s: %d layers are not plain LoRA and are skipped", PREFIX, os.path.basename(path), other)
    _files[key] = factors
    while len(_files) > KEPT_FILES:
        _files.pop(next(iter(_files)))
    return factors
