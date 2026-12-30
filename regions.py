"""Where each region is: boxes and colour masks as weights per image token."""
import torch

# Region colours, matched by nearest hue: (name, colour, hue)
COLORS = [("A", "#FF3030", 0.0), ("B", "#3060FF", 228.0), ("C", "#30D040", 120.0),
          ("D", "#FFD020", 50.0), ("E", "#20D8E8", 185.0), ("F", "#D040FF", 290.0)]
WHOLE = (0.0, 0.0, 1.0, 1.0)


def masks_from_colors(image, min_saturation=0.25, max_hue_gap=45.0):
    """Picture [H, W, 3] in 0..1 -> {region index: mask [H, W]}. Grey, white and black belong to nobody."""
    rgb = image[..., :3].float().cpu()
    high, low = rgb.amax(-1), rgb.amin(-1)
    saturation = torch.where(high > 0, (high - low) / high.clamp_min(1e-6), torch.zeros_like(high))
    r, g, b = rgb.unbind(-1)
    hue = torch.rad2deg(torch.atan2(3.0 ** 0.5 * (g - b), 2.0 * r - g - b)) % 360.0
    gaps = torch.stack([torch.minimum((hue - h).abs(), 360.0 - (hue - h).abs()) for _, _, h in COLORS])
    gap, nearest = gaps.min(0)
    valid = (saturation >= min_saturation) & (gap <= max_hue_gap)
    masks = {i: (valid & (nearest == i)).float() for i in range(len(COLORS))}
    return {i: m for i, m in masks.items() if m.any()}


def _edge_profile(n, low, high, feather, device):
    c = (torch.arange(n, device=device, dtype=torch.float32) + 0.5) / n
    if feather <= 0:
        return ((c >= low) & (c < high)).float() if high < 1.0 else (c >= low).float()
    left = torch.ones_like(c) if low <= 0.0 else ((c - low) / feather + 0.5).clamp(0, 1)
    right = torch.ones_like(c) if high >= 1.0 else ((high - c) / feather + 0.5).clamp(0, 1)
    return left * right


def _resized(mask, H, W, feather, device, view):
    h, w = mask.shape
    x0, y0, x1, y1 = view
    left, top = min(int(x0 * w), w - 1), min(int(y0 * h), h - 1)
    mask = mask[top:max(top + 1, round(y1 * h)), left:max(left + 1, round(x1 * w))]
    feather = feather / max(x1 - x0, y1 - y0)
    m = mask.to(device=device, dtype=torch.float32)[None, None]
    m = torch.nn.functional.interpolate(m, size=(H, W), mode="area")
    k = int(round(feather * max(H, W)))
    if k >= 1:
        m = torch.nn.functional.pad(m, (k,) * 4, mode="replicate")
        m = torch.nn.functional.avg_pool2d(m, 2 * k + 1, stride=1)
    return m[0, 0].clamp(0, 1)


def _area(region, H, W, feather, device, view):
    if region.get("mask") is not None:
        return _resized(region["mask"], H, W, feather, device, view)
    x0, y0, x1, y1 = region["box"]
    left, top, right, bottom = view
    w, h = right - left, bottom - top
    down = _edge_profile(H, (y0 - top) / h, (y1 - top) / h, feather / h, device)
    across = _edge_profile(W, (x0 - left) / w, (x1 - left) / w, feather / w, device)
    return down[:, None] * across[None, :]


def _front_to_back(shares, zs):
    """Overlaps go to the highest z; the same z shares them."""
    out = [None] * len(shares)
    left = torch.ones_like(shares[0])
    for z in sorted(set(zs), reverse=True):
        layer = [i for i, other in enumerate(zs) if other == z]
        total = torch.stack([shares[i] for i in layer]).sum(0)
        scale = torch.where(total > left, left / total.clamp_min(1e-6), torch.ones_like(total))
        for i in layer:
            out[i] = shares[i] * scale
        left = (left - total * scale).clamp_min(0.0)
    return out


def region_shares(regions, T, H, W, feather, device, view=WHOLE):
    """[region][T*H*W]: how much of each token belongs to each region; the sum is at most 1.

    Only the first frame is the picture; Anima's reference latents stay out of it.
    `view` is the part of the picture that is being made: (left, top, right, bottom) in 0..1.
    """
    shares = _front_to_back([_area(r, H, W, feather, device, view) for r in regions], [float(r["z"]) for r in regions])
    out = []
    for share in shares:
        full = torch.zeros((T, H, W), device=device)
        full[0] = share
        out.append(full.reshape(-1))
    return out
