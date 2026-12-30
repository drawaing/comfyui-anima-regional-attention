"""Regions for Impact Pack's detailers, which remake a cut-out part of the picture.

A detailer cuts masks that belong to a prompt exactly like the picture. So the
prompt carries a mask with the number of every pixel in it, and the hook reads
from the cut-out where it came from.
"""
import logging

import torch

from .attention import LORAS_ONLY, VIEW
from .loras import PREFIX

log = logging.getLogger(__name__)


def pixel_numbers(height, width):
    return torch.arange(height * width, dtype=torch.int64).reshape(1, height, width)


def view_of(cut, height, width):
    """(left, top, right, bottom) in 0..1 of a cut-out of pixel_numbers()."""
    first, last = int(cut[0, 0, 0]), int(cut[0, -1, -1])
    return (first % width / width, first // width / height, (last % width + 1) / width, (last // width + 1) / height)


class RegionalDetailerHook:
    """Has the methods Impact Pack expects from a DETAILER_HOOK."""

    def __init__(self, height, width, loras_only):
        self.height, self.width, self.loras_only = height, width, loras_only

    def pre_ksample(self, model, seed, steps, cfg, sampler_name, scheduler, positive, negative, latent, denoise):
        cut = next((extra["mask"] for _, extra in positive if "mask" in extra), None)
        if cut is None or not cut.numel():
            log.warning("%s the position of the cut-out is unknown, so the characters' settings may be off", PREFIX)
        else:
            positive = [[cond, {k: v for k, v in extra.items() if k != "mask"}] for cond, extra in positive]
            model = model.clone()
            options = model.model_options["transformer_options"]
            options[VIEW] = view_of(cut, self.height, self.width)
            options[LORAS_ONLY] = self.loras_only
        return model, seed, steps, cfg, sampler_name, scheduler, positive, negative, latent, denoise

    def set_steps(self, info):
        pass

    def post_crop_region(self, w, h, item_bbox, crop_region):
        return crop_region

    def touch_scaled_size(self, w, h):
        return w, h

    def post_upscale(self, pixels, mask=None):
        return pixels

    def get_custom_noise(self, seed, noise, is_touched):
        return noise, is_touched

    def get_custom_sampler(self):
        return None

    def get_skip_sampling(self):
        return False

    def should_retry_patch(self, patch):
        return False

    def _same(self, value):
        return value

    post_encode = pre_decode = post_decode = cycle_latent = post_detection = post_paste = _same


class AnimaRegionalDetailer:
    CATEGORY = "Anima Regional"
    RETURN_TYPES = ("CONDITIONING", "DETAILER_HOOK")
    RETURN_NAMES = ("positive", "detailer_hook")
    FUNCTION = "connect"
    DESCRIPTION = "Applies each character's settings in Impact Pack's FaceDetailer or Detailer. Connect the MODEL of Anima Regional Attention to the detailer's model."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "positive": ("CONDITIONING", {"tooltip": "The positive prompt for the detailer"}),
            "image": ("IMAGE", {"tooltip": "The same picture that goes into the detailer"}),
            "use_prompts": ("BOOLEAN", {"default": True, "tooltip": "On: the characters' prompts and LoRAs. Off: only their LoRAs, for an inpaint with a prompt of its own."}),
        }}

    def connect(self, positive, image, use_prompts):
        height, width = image.shape[1:3]
        numbers = pixel_numbers(height, width)
        positive = [[cond, {**extra, "mask": numbers}] for cond, extra in positive]
        return positive, RegionalDetailerHook(height, width, not use_prompts)
