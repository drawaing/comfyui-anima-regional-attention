"""Runs Anima with a prompt and LoRAs of its own in every region.

Everything is put in place for one model call and taken out again, and no
tensor of the model or of a LoRA is ever written to.
"""
import torch
from comfy.patcher_extension import WrappersMP

from . import loras, regions as areas

KEY = "anima_regional_attention"
# Set in transformer_options by the detailer hook
VIEW = "anima_regional_view"  # the part of the picture that is being made
LORAS_ONLY = "anima_regional_loras_only"  # keep the prompt of the sampler inside the regions
linear = torch.nn.functional.linear


class RegionalAttention:
    def __init__(self, regions, base, feather):
        # region: {box | mask, z, cond: (embeds, t5 ids, t5 weights), loras: [(factors, strength)]}
        self.regions = regions
        self.base = base
        self.feather = feather
        self._cache = {}
        self._view = areas.WHOLE
        self._size = None  # frames, height, width of the picture in tokens
        self._region = None  # whose prompt goes through the prompt layers now

    def attach(self, model):
        model.add_wrapper_with_key(WrappersMP.OUTER_SAMPLE, KEY, self._sample)
        model.add_wrapper_with_key(WrappersMP.DIFFUSION_MODEL, KEY, self._run)

    def _sample(self, executor, *args, **kwargs):
        self._cache.clear()
        try:
            return executor(*args, **kwargs)
        finally:
            self._cache.clear()

    def _cached(self, key, make):
        if key not in self._cache:
            self._cache[key] = make()
        return self._cache[key]

    def _run(self, executor, x, timesteps, context, *args, **kwargs):
        model = executor.class_obj
        options = kwargs.get("transformer_options") or {}
        kinds = options.get("cond_or_uncond") or [0]
        per_kind = x.shape[0] // len(kinds)
        rows = [i * per_kind + j for i, kind in enumerate(kinds) if kind == 0 for j in range(per_kind)]
        self._view = options.get(VIEW, areas.WHOLE)
        if options.get(LORAS_ONLY):
            prompts = [None] * len(self.regions)
        else:
            prompts = [self._cached(("prompt", i, context.device, context.dtype), lambda r=r: self._prompt(model, r, context))
                       for i, r in enumerate(self.regions)]

        def measure(block, inputs):
            self._size = tuple(inputs[0].shape[1:4])

        handles = [model.blocks[0].register_forward_pre_hook(measure)]
        changed = []
        try:
            with_lora = {name for r in self.regions for factors, _ in r["loras"] for name in factors}
            if with_lora:
                for name, module in model.named_modules():
                    if name in with_lora:
                        handles.append(module.register_forward_hook(self._lora_hook(name)))
            if rows:
                for block in model.blocks:
                    attention = block.cross_attn
                    changed.append((attention, attention.__dict__.get("forward")))
                    attention.forward = self._cross_attention(attention, attention.forward, rows, prompts)
            return executor(x, timesteps, context, *args, **kwargs)
        finally:
            for attention, before in changed:
                if before is None:
                    del attention.forward
                else:
                    attention.forward = before
            for handle in handles:
                handle.remove()
            self._size = self._region = None

    @staticmethod
    def _prompt(model, region, context):
        embeds, ids, weights = region["cond"]
        embeds = embeds.to(device=context.device, dtype=context.dtype)
        if ids is None:
            return embeds
        if weights is not None:
            weights = weights.to(embeds)[None, :, None]
        return model.preprocess_text_embeds(embeds, ids.to(context.device)[None], t5xxl_weights=weights)

    def _shares(self, device):
        size, view = self._size, self._view
        return self._cached(("shares", size, view, device),
                            lambda: areas.region_shares(self.regions, *size, self.feather, device, view))

    def _tokens(self, i, device):
        """The tokens region i has a say in, and how much."""
        def make():
            share = self._shares(device)[i] * (1.0 - self.base)
            index = (share > 1e-4).nonzero().squeeze(1)
            return index, share[index]
        return self._cached(("tokens", i, self._size, self._view, device), make)

    def _cross_attention(self, attention, original, rows, prompts):
        def forward(x, context=None, rope_emb=None, transformer_options={}):
            size = self._size
            if context is None or size is None or x.shape[1] != size[0] * size[1] * size[2]:
                return original(x, context, rope_emb=rope_emb, transformer_options=transformer_options)

            def attend(q, k, v):
                return attention.attn_op(q, k, v, transformer_options=transformer_options,
                                         preferred_attention=attention.comfy_attention)

            q, k, v = attention.compute_qkv(x, context, rope_emb=rope_emb, transformer_options=transformer_options)
            out = attend(q, k, v)
            row = self._cached(("rows", tuple(rows), x.device), lambda: torch.tensor(rows, device=x.device))
            mine = q[row]
            common = 1.0 - (1.0 - self.base) * torch.stack(self._shares(x.device)).sum(0)
            mixed = out[row] * common.to(out.dtype)[None, :, None]
            for i, prompt in enumerate(prompts):
                index, share = self._tokens(i, x.device)
                if not index.numel():
                    continue
                self._region = i
                try:
                    # Only the keys and values are needed, so one token stands in for the picture.
                    own = context[row] if prompt is None else prompt.expand(len(rows), -1, -1)
                    _, k, v = attention.compute_qkv(x[row][:, :1], own, rope_emb=rope_emb)
                finally:
                    self._region = None
                mixed = mixed.index_add(1, index, attend(mine[:, index], k, v) * share.to(out.dtype)[None, :, None])
            out = out.index_copy(0, row, mixed)
            return attention.output_dropout(attention.output_proj(out))
        return forward

    def _matrices(self, name, wanted, like):
        """All LoRAs of the wanted regions for one layer, side by side as one: down, up, and the region of every rank."""
        def make():
            downs, ups, owners = [], [], []
            for i in wanted:
                for factors, strength in self.regions[i]["loras"]:
                    if name in factors:
                        down, up, scale = factors[name]
                        downs.append(down.to(like))
                        ups.append(up.to(like).t() * (scale * strength))
                        owners += [i] * down.shape[0]
            return (torch.cat(downs), torch.cat(ups), tuple(owners)) if downs else None
        return self._cached(("lora", name, wanted, like.device, like.dtype), make)

    def _shares_of(self, owners, like):
        """[token, rank]"""
        return self._cached(("rank shares", owners, self._size, self._view, like.device, like.dtype),
                            lambda: torch.stack(self._shares(like.device))[list(owners)].t().to(like.dtype))

    def _lora_hook(self, name):
        prompt_layer = loras.layer_kind(name) == "prompt"
        everyone = tuple(range(len(self.regions)))

        def hook(module, inputs, output):
            size = self._size
            x = inputs[0]
            if prompt_layer:
                if self._region is None:
                    return output
                found = self._matrices(name, (self._region,), output)
            elif size is None or x.shape[1:-1].numel() != size[0] * size[1] * size[2]:
                return output
            else:
                found = self._matrices(name, everyone, output)
            if found is None:
                return output
            down, up, owners = found
            inner = linear(x.to(output.dtype), down)
            if not prompt_layer:
                inner = inner.reshape(x.shape[0], -1, len(owners)) * self._shares_of(owners, output)
            # One step for all characters: moving big tensors around is what costs time here, not the maths
            return torch.addmm(output.reshape(-1, output.shape[-1]), inner.reshape(-1, len(owners)), up).reshape(output.shape)
        return hook
