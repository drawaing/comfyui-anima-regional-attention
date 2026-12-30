"""Nodes of the example workflow: noise like Forge, the size for hires, and its buttons."""
import torch

CATEGORY = "Anima Regional"
FORGE_NOISE_SAMPLERS = ("sample_er_sde",)


def forge_noise_sampler(x, seed):
    generator = torch.Generator(device="cpu").manual_seed(seed)
    torch.randn(x.shape, generator=generator)  # Forge's first draw is the starting noise
    return lambda sigma, sigma_next: torch.randn(x.shape, generator=generator).to(x)


def _sampler_wrapper(executor, model_wrap, sigmas, extra_args, callback, noise, *args, **kwargs):
    sampler = executor.class_obj
    name = getattr(getattr(sampler, "sampler_function", None), "__name__", "")
    seed = extra_args.get("seed")
    if name not in FORGE_NOISE_SAMPLERS or seed is None or "noise_sampler" in sampler.extra_options:
        return executor(model_wrap, sigmas, extra_args, callback, noise, *args, **kwargs)
    original = sampler.extra_options
    sampler.extra_options = {**original, "noise_sampler": forge_noise_sampler(noise, seed)}
    try:
        return executor(model_wrap, sigmas, extra_args, callback, noise, *args, **kwargs)
    finally:
        sampler.extra_options = original


class AnimaForgeNoise:
    CATEGORY = CATEGORY
    RETURN_TYPES = ("MODEL",)
    FUNCTION = "patch"
    DESCRIPTION = "er_sde gets the same noise as in Forge, so the same seed and settings give nearly the same picture. Goes right after the model; other samplers are not affected."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"model": ("MODEL",)}}

    def patch(self, model):
        from comfy.patcher_extension import WrappersMP

        model = model.clone()
        model.add_wrapper_with_key(WrappersMP.SAMPLER_SAMPLE, "anima_forge_noise", _sampler_wrapper)
        return (model,)


class AnimaHiresSize:
    """Upscales like Forge's hires fix: model upscale, then Lanczos to a size rounded to 64.

    Hands the pictures on one by one: Anima's VAE is a video VAE, and ComfyUI would
    encode a batch as the frames of one video and lose all but the first picture.
    """

    CATEGORY = CATEGORY
    RETURN_TYPES = ("IMAGE",)
    OUTPUT_IS_LIST = (True,)
    FUNCTION = "upscale"
    DESCRIPTION = "Enlarges with an upscale model to the size that Forge's hires fix would use (a multiple of 64). Goes between VAE Decode and the VAE Encode for hires."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "upscale_model": ("UPSCALE_MODEL",),
            "image": ("IMAGE",),
            "scale": ("FLOAT", {"default": 1.5, "min": 1.0, "max": 4.0, "step": 0.05, "tooltip": "How many times larger"}),
        }}

    def upscale(self, upscale_model, image, scale):
        import comfy.utils
        from comfy_extras.nodes_upscale_model import ImageUpscaleWithModel

        h, w = (int(size * scale / 64 + 0.5) * 64 for size in image.shape[1:3])
        big = ImageUpscaleWithModel.execute(upscale_model, image).result[0]
        big = comfy.utils.common_upscale(big.movedim(-1, 1), w, h, "lanczos", "disabled").movedim(1, -1)
        return (list(big.to(image).clamp(0, 1).split(1)),)


class AnimaButtons:
    """Never executed; the buttons are made in web/buttons.js."""

    CATEGORY = CATEGORY
    RETURN_TYPES = ()
    FUNCTION = "nothing"
    DESCRIPTION = "Buttons for the example workflow: hires of the last picture, face fix, hires every time. They look for the nodes of that workflow and do not work in others."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}}

    def nothing(self):
        return ()


NODE_CLASS_MAPPINGS = {"AnimaForgeNoise": AnimaForgeNoise, "AnimaHiresSize": AnimaHiresSize, "AnimaButtons": AnimaButtons}
NODE_DISPLAY_NAME_MAPPINGS = {"AnimaForgeNoise": "Forge Noise (er_sde)", "AnimaHiresSize": "Anima Hires Size", "AnimaButtons": "Anima Buttons"}
