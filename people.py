"""Finds the people in a picture, for the auto button: a box or a painted place for each of them.

The same models as in the Forge version of this add-on, with calculations that go on from
there (carried friends, stray patches, people upside down or seen from very near). The models
keep their input between calls, so only one picture may be looked at at a time.
"""
import hashlib
import logging
import os
import urllib.request

import cv2
import numpy as np
import torch

import comfy.model_management
import folder_paths
from server import PromptServer

from .loras import PREFIX

log = logging.getLogger(__name__)
FOLDER = "anima_regional"  # in ComfyUI/models
folder_paths.add_model_folder_path(FOLDER, os.path.join(folder_paths.models_dir, FOLDER))

# Models are tried in order. The anime models are fetched on first use; those for
# ADetailer and Impact Subpack stand in where that failed.
# Anime head detection also finds people seen from behind or with hidden faces.
FACE_MODELS = ("anime_head_detect_v2.0_s_yv11.pt", "face_yolov8s.pt", "face_yolov8n.pt", "face_yolov8m.pt", "face_yolov9c.pt")
# The anime character model cuts overlapping characters apart far better than COCO person models.
PERSON_MODELS = ("anime_yolov8m_seg_akitop_v3.pt", "person_yolov8s-seg.pt", "person_yolov8m-seg.pt", "person_yolov8n-seg.pt")
# Whole-body boxes per person; they show which way someone lying down points.
BODY_MODELS = ("anime_person_detect_v1.1_s.pt",)
# Cuts each person out of a tangled group.
SAM_MODELS = ("sam2.1_t.pt",)
FOR_BOXES, FOR_MASK = (FACE_MODELS, PERSON_MODELS, BODY_MODELS), (FACE_MODELS, PERSON_MODELS, BODY_MODELS, SAM_MODELS)

BODY_FILL = 0.45  # body box less covered than this by the cutout gets an ellipse
LOW_GAP = 0.2  # share of a body box below everything cut out that is taken for missed legs
SAM_FILL = 0.7  # share of the picture that one body can cover, seen from very near
NEARER = 1.5  # heads this many times as big belong to someone much nearer
BOX_ROOM = 0.12  # paint may reach this share of a body box past its edges
SPINE = 1.5  # face sizes from a face toward its body
GROW = 0.07  # room around people, share of the long side
# A character turns into someone else when their head lands outside their region,
# and a new picture never puts it exactly where the old one did.
# Auto mask: head sizes around each head that go to the nearest head, taken from
# empty background and from other people's bodies (more there would mix clothes).
HEAD_ZONE = 1.4
HEAD_ZONE_BODY = 0.8
# Auto box: head sizes of room kept above and beside each head.
HEAD_ROOM = (0.75, 0.3)
# Auto box: bodies overlapping sideways by at most this share of the narrower one
# stand apart, so their boxes meet between them instead of overlapping.
APART = 0.25
HEADS_APART = 0.25  # the same for heads leaning against each other
# Someone carrying a friend on their back, in head sizes: how much lower their
# head is at least, how far it is from the middle of both bodies at most, and how
# wide a torso is kept for them.
CARRY_DROP = 0.25
CARRY_OFF = 0.8
CARRY_TORSO = 1.2
# Someone carrying a friend, in head sizes: how far apart the two heads are at most,
# how wide the legs under them are at most (wider only with the heads close together
# and the friend held in front), how far from under the head, and how long at least.
LEGS_HEADS = (1.5, 1.1)
LEGS_CLOSE = 0.92
LEGS_WIDE = (1.8, 1.3)
LEGS_OFF = 0.5
LEGS_LONG = 0.5
# Patches of someone's paint away from their head go to the neighbours when smaller
# than this share of the rest, or outside their body box.
STRAY = 0.05
SMOOTH = 0.1  # blur size that rounds regions into blobs, share of the long side
IN_BOX = 0.75  # auto box: a body box holding less than this of the person cut out is widened
FAR_FACE = 0.2  # but one alone counts down to this size
MIN_FACE = 0.4  # faces smaller than this share of the biggest are background people
BACK_CONF = 0.5  # faceless person cutout this sure counts as someone seen from behind
OWN_CONF = 0.6  # person cutout this sure, holding one face, is that person's body

# file name -> (address pinned to a revision, sha256, MB). Sources and licenses are in MODELS.md.
DOWNLOADS = {
    'anime_head_detect_v2.0_s_yv11.pt': (
        'https://huggingface.co/deepghs/anime_head_detection/resolve/06604feee81983792a57c21081e539c0ae229833/'
        'head_detect_v2.0_s_yv11/model.pt',
        '36696b547e37aac796f6cd3e473daefe5a314089d34f57dbd62b0629611bdab2', 19),
    'anime_yolov8m_seg_akitop_v3.pt': (
        'https://huggingface.co/AkitoP/Anime-yolov8-seg/resolve/6d60a6527c45570956e4219ae4b6f1419bce7cd5/'
        'ver3%20-%20%E7%AE%80%E5%8D%95%2B%E5%A2%9E%E5%BC%BA%2Bcoco2017.pt',
        '6d5b8d1bf8224dacbf13a75407afa1ed17a65f9c0d9baeefa4d00e733c4ec13c', 55),
    'anime_person_detect_v1.1_s.pt': (
        'https://huggingface.co/deepghs/anime_person_detection/resolve/e39c744c22432ad01f91dd254fe2b02c8d878b8c/'
        'person_detect_v1.1_s/model.pt',
        '6f0608454774dd1c6e245f1045007884da69731395013f73bdaa610dedd3477d', 22),
    'sam2.1_t.pt': (
        'https://github.com/ultralytics/assets/releases/download/v8.3.0/sam2.1_t.pt',
        '3c1e81ca9b037dd39d70a014ddb9a813d6c4c4e12555420db7eaff31689bd4e3', 78),
}


_loaded = {}  # path -> model
# The small detectors are as fast here as on the graphics card, where they would have to wait while
# a picture is being made. Not as text: "cpu" would make ultralytics hide the card from the whole program.
CPU = torch.device("cpu")
SAM_MEMORY = 1 << 30  # bytes


class Missing(Exception):
    """No head model, and none could be fetched."""


def find_model(names):
    for name in names:
        for folder in (FOLDER, "ultralytics", "ultralytics_bbox", "ultralytics_segm"):
            for base in folder_paths.folder_names_and_paths.get(folder, ([],))[0]:
                for path in (os.path.join(base, name), os.path.join(base, "bbox", name), os.path.join(base, "segm", name)):
                    if os.path.isfile(path):
                        return path
    return None


def missing_models(groups):
    """Those of the anime models that are not there yet."""
    return [g[0] for g in groups if find_model(g[:1]) is None]


def megabytes(names):
    return sum(DOWNLOADS[n][2] for n in names)


def download(names):
    """Fetches the files, checking the sha256 of each. Returns the names that failed."""
    folder = folder_paths.get_folder_paths(FOLDER)[0]
    os.makedirs(folder, exist_ok=True)
    failed = []
    for name in names:
        url, digest, _ = DOWNLOADS[name]
        path = os.path.join(folder, name)
        part = path + ".part"
        try:
            sha = hashlib.sha256()
            request = urllib.request.Request(url, headers={"User-Agent": "anima-regional-attention"})
            with urllib.request.urlopen(request, timeout=60) as answer, open(part, "wb") as out:
                while chunk := answer.read(1 << 20):
                    sha.update(chunk)
                    out.write(chunk)
            if sha.hexdigest() != digest:
                raise ValueError("sha256 mismatch")
            os.replace(part, path)
            log.info("%s downloaded %s", PREFIX, name)
        except Exception as e:
            log.warning("%s could not download %s: %s: %s", PREFIX, name, type(e).__name__, e)
            failed.append(name)
            if os.path.exists(part):
                os.remove(part)
    return failed


def _ultralytics():
    # Never let ultralytics install packages from inside ComfyUI.
    os.environ.setdefault("YOLO_AUTOINSTALL", "False")
    import ultralytics
    import ultralytics.utils.checks
    ultralytics.utils.AUTOINSTALL = False
    ultralytics.utils.checks.AUTOINSTALL = False
    return ultralytics


def _detect(names, bgr, **settings):
    path = find_model(names)
    if path is None:
        if names is FACE_MODELS:
            raise Missing()
        return None
    if path not in _loaded:
        _loaded[path] = _ultralytics().YOLO(path)
    return _loaded[path](bgr, verbose=False, device=CPU, **settings)[0]


def _sam_device():
    """The graphics card if it has nothing to do: SAM takes seconds without it, but far longer beside a running picture."""
    device = comfy.model_management.get_torch_device()
    idle = device.type == "cuda" and not PromptServer.instance.prompt_queue.currently_running
    return device if idle and comfy.model_management.get_free_memory(device) > SAM_MEMORY else CPU


def _put_away(model):
    """Leaves nothing on the graphics card: there would be less for making pictures. The model stays in ordinary memory."""
    predictor, model.predictor = model.predictor, None
    model.model.cpu()
    for part in model.model.modules():
        if isinstance(getattr(part, "cache", None), dict):  # position encodings, which cpu() misses
            part.cache.clear()
    if predictor is not None:  # it refers to itself, so it would stay until Python's next clean-up
        vars(predictor).clear()


def _read_once(predictor):
    """The same picture is asked about for every person: SAM needs to look at it only the first time."""
    if "get_im_features" in vars(predictor):
        return
    read = predictor.get_im_features

    def keep(im):
        predictor.features = read(im)
        return predictor.features
    predictor.get_im_features = keep


def _sam_masks(path, bgr, boxes, points, labels):
    """One bool mask per box."""
    H, W = bgr.shape[:2]
    model = _loaded.get(path)
    if model is None:
        model = _loaded[path] = _ultralytics().SAM(path)
        model.add_callback("on_predict_start", _read_once)
    masks, device = [], _sam_device()
    # One person per call: prompting everyone at once returns mostly hair.
    try:
        for box, pts, lab in zip(boxes, points, labels):
            predictor = getattr(model, "predictor", None)
            if predictor is not None:
                # Left on when a run dies halfway; every later call would fail.
                predictor.segment_all = False
                predictor.prompts = {}
            res = model(bgr, bboxes=[box], points=[pts], labels=[lab], verbose=False, device=device)[0]
            masks.append(res.masks.data.cpu().numpy().any(0) if res.masks is not None else np.zeros((H, W), bool))
    finally:
        _put_away(model)
        if device is not CPU:
            comfy.model_management.soft_empty_cache()
    return masks


def split_by_faces(faces, H, W, person=None, size_power=0.5, reach=3.5, owned=None, spine=SPINE, bodies=None):
    """Label map [H, W] uint8: 0 = no region, i + 1 = nearest face i.

    `faces` are (x1, y1, x2, y2) boxes. Distance to a face is divided by
    face_size ** size_power, so a bigger (nearer) face claims a bigger body.
    `person` (bool [H, W]) limits labels to people; without it, pixels farther
    than `reach` face sizes from every face stay empty.
    `owned` maps face index -> (core, zone) bool [H, W] masks for a body that
    is surely that person's: the core all goes to that face, and that face
    claims nothing outside the zone (the core plus some room).
    `bodies` maps face index -> (x1, y1, x2, y2) box of that person's whole
    body: the spine then runs from the face across that box (a person lying
    down points sideways), and the face reaches less far outside it.
    """
    labels = np.zeros((H, W), np.uint8)
    if not faces:
        return labels
    ys = np.arange(H, dtype=np.float32)[:, None]
    xs = np.arange(W, dtype=np.float32)[None, :]
    best = np.full((H, W), np.inf, np.float32)
    near = np.zeros((H, W), bool)
    # Bodies hang off faces the same way for everyone in a group shot (down
    # when standing, down and back in a side-view row), so measure distance to
    # a short "spine" from each face along the group's face -> body direction.
    centers = [((x1 + x2) / 2.0, (y1 + y2) / 2.0) for x1, y1, x2, y2 in faces]
    ux, uy = 0.0, 1.0
    if person is not None and person.any():
        py, px = np.nonzero(person)
        vx = float(px.mean()) - sum(c[0] for c in centers) / len(centers)
        vy = float(py.mean()) - sum(c[1] for c in centers) / len(centers)
        norm = (vx * vx + vy * vy) ** 0.5
        if norm > 1e-3:
            ux, uy = vx / norm, vy / norm
    for i, (x1, y1, x2, y2) in enumerate(faces):
        cx, cy = centers[i]
        size = max(float(x2 - x1), float(y2 - y1), 1.0)
        length = spine * size
        fx, fy = ux, uy
        box = (bodies or {}).get(i)
        if box is not None:
            bx, by = (box[0] + box[2]) / 2.0 - cx, (box[1] + box[3]) / 2.0 - cy
            norm = (bx * bx + by * by) ** 0.5
            if norm > 0.25 * size:
                fx, fy = bx / norm, by / norm
            # Run the spine most of the way to the far end of the body box.
            far = max((px_ - cx) * fx + (py_ - cy) * fy for px_ in (box[0], box[2]) for py_ in (box[1], box[3]))
            length = max(length, 0.8 * far)
        elif person is not None and abs(uy) > 0.8:
            # Standing people (or lying upside down): the body runs all the way, so follow the
            # spine to where the person region ends (a tall woman beside a
            # child keeps her whole skirt). Blend in as the shot gets upright.
            steps = np.arange(0.0, float(H + W), max(size / 4.0, 1.0))
            px = (cx + steps * ux).astype(int)
            py = (cy + steps * uy).astype(int)
            ok = (px >= 0) & (px < W) & (py >= 0) & (py < H)
            on = np.zeros_like(ok)
            on[ok] = person[py[ok], px[ok]]
            if on.any():
                reach_len = float(steps[np.nonzero(on)[0][-1]])
                w = min(1.0, (abs(uy) - 0.8) / 0.15)
                length = max(length, length + (reach_len - length) * w)
        t = np.clip((xs - cx) * fx + (ys - cy) * fy, 0.0, length)
        raw = np.sqrt((xs - cx - t * fx) ** 2 + (ys - cy - t * fy) ** 2)
        d = raw / size ** size_power
        if box is not None:
            # Outside its own body box a person reaches less far.
            mx, my = 0.1 * (box[2] - box[0]), 0.1 * (box[3] - box[1])
            outside = (xs < box[0] - mx) | (xs > box[2] + mx) | (ys < box[1] - my) | (ys > box[3] + my)
            d = np.where(outside, d * 1.6, d)
        if owned and i in owned:
            d[~owned[i][1]] = np.inf  # this face's body is known: stay near it
        closer = d < best
        best[closer] = d[closer]
        labels[closer] = i + 1
        near |= raw <= reach * size
    # Bigger bodies first, so a smaller (usually nearer) one wins where they overlap.
    for i, (core, _) in sorted((owned or {}).items(), key=lambda kv: -int(kv[1][0].sum())):
        labels[core] = i + 1
    # A head always keeps its own colour: in a side-view row the spine of the
    # person in front runs straight through the next face otherwise. Smaller
    # heads first, so a bigger (nearer) head wins where two overlap.
    for i in sorted(range(len(faces)), key=lambda k: max(faces[k][2] - faces[k][0], faces[k][3] - faces[k][1])):
        x1, y1, x2, y2 = faces[i]
        cx, cy = (x1 + x2) / 2.0, (y1 + y2) / 2.0
        rx, ry = max((x2 - x1) * 0.45, 1.0), max((y2 - y1) * 0.45, 1.0)
        labels[((xs - cx) / rx) ** 2 + ((ys - cy) / ry) ** 2 <= 1.0] = i + 1
    labels[~(person if person is not None else near)] = 0
    return labels


def _grow(mask, size):
    """`mask` widened by a disc `size` pixels across; far faster than cv2.dilate for a big disc."""
    if not mask.any():
        return mask
    return cv2.distanceTransform((~mask).astype(np.uint8), cv2.DIST_L2, 5) <= size / 2.0


def _claim_heads(labels, faces, empty_zone, body_zone):
    """Give the room around each head to the nearest head, in place.

    Reaches `empty_zone` head sizes over background, `body_zone` over bodies, where
    a long head (hair down a back) reaches less far sideways.
    """
    H, W = labels.shape
    ys = np.arange(H, dtype=np.float32)[:, None]
    xs = np.arange(W, dtype=np.float32)[None, :]
    empty = labels == 0
    best = np.where(empty, np.float32(empty_zone), np.float32(body_zone))
    for i, (x1, y1, x2, y2) in enumerate(faces):
        w, h = max(x2 - x1, 1.0), max(y2 - y1, 1.0)
        dx, dy = (xs - (x1 + x2) / 2.0) ** 2, (ys - (y1 + y2) / 2.0) ** 2
        d = np.sqrt(np.where(empty, (dx + dy) / max(w, h) ** 2, dx / w ** 2 + dy / h ** 2))
        closer = d < best
        best[closer] = d[closer]
        labels[closer] = i + 1


def _match_bodies(faces, boxes):
    """Map face index -> body box, for boxes that hold exactly one head.

    A box holding a neighbour's head too is left out: whoever took it would
    run their body across the neighbour. Most confident box first.
    """
    bodies = {}
    for box, _ in sorted(boxes, key=lambda bc: -bc[1]):
        heads = [k for k, g in enumerate(faces) if _overlap_head(g, box) >= 0.6]
        if len(heads) == 1 and heads[0] not in bodies:
            bodies[heads[0]] = box
    return bodies


def _is_headless_body(cut, heads, boxes):
    """Whether the cutout box `cut` is the body of someone whose head was found.

    The cutout model sometimes leaves a head out (fox ears, the back of a head),
    and the body alone would then count as one more person. The body box that
    fits the cutout best tells: it holds that head.
    """
    def fit(box):
        w = min(cut[2], box[2]) - max(cut[0], box[0])
        h = min(cut[3], box[3]) - max(cut[1], box[1])
        both = max(w, 0) * max(h, 0)
        areas = (cut[2] - cut[0]) * (cut[3] - cut[1]) + (box[2] - box[0]) * (box[3] - box[1])
        return both / max(areas - both, 1e-6)

    best = max((box for box, _ in boxes), key=fit, default=None)
    return best is not None and fit(best) >= 0.5 and any(_overlap_head(g, best) >= 0.6 for g in heads)


def _takes_neck(cut, own, faces):
    """Whether the cutout `cut` (bool [H, W]) of the person with head `own` runs on under somebody else's chin.

    Someone carried in a friend's arms comes out in one piece with that friend's
    whole body. Under a chin that rests on `own` there is no body to go by.
    """
    H, W = cut.shape
    for g in faces:
        if g is own:
            continue
        cx, w, t = (g[0] + g[2]) / 2.0, g[2] - g[0], g[3] - g[1]
        neck = (cx - 0.25 * w, g[3], cx + 0.25 * w, g[3] + 0.5 * t)
        x1, y1, x2, y2 = max(int(neck[0]), 0), int(neck[1]), min(int(neck[2]) + 1, W), min(int(neck[3]) + 1, H)
        if x2 > x1 and y2 > y1 and _overlap_head(neck, own) < 0.5 and cut[y1:y2, x1:x2].mean() > 0.8:
            return True
    return False


def _overlap_head(head, box):
    """Share of `head`'s area inside `box`."""
    w = min(head[2], box[2]) - max(head[0], box[0])
    h = min(head[3], box[3]) - max(head[1], box[1])
    if w <= 0 or h <= 0:
        return 0.0
    return w * h / max((head[2] - head[0]) * (head[3] - head[1]), 1e-6)


def _overlap(a, b):
    """Intersection over the smaller box's area."""
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    small = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
    return w * h / max(small, 1e-6)


def _claim_torsos(labels, faces, boxes):
    """Give the torso under two stacked heads to the lower one, in place.

    Someone carrying a friend on their back stands under both heads, where the
    nearest head is often the friend's. Only for pictures of two: in a group,
    people behind a sofa or in a back row look the same but own their bodies.
    `boxes` are the detected body boxes. Returns the face index of the lower one,
    or None when nobody is carried like that.
    """
    if len(faces) != 2:
        return None
    paired = _pair_bodies(faces, boxes)
    front = max((0, 1), key=lambda i: faces[i][1] + faces[i][3])
    h, g, body = faces[front], faces[1 - front], paired.get(front)
    if body is None:  # one box found around both of them
        body = paired.get(1 - front)
        if body is None or _overlap_head(h, body) < 0.6:
            return None
    s = max(h[2] - h[0], h[3] - h[1])
    other = paired.get(1 - front, body)
    cx = (min(body[0], other[0]) + max(body[2], other[2])) / 2.0
    if not CARRY_DROP * s < (h[1] + h[3] - g[1] - g[3]) / 2.0 < 1.5 * s \
            or not body[0] < (g[0] + g[2]) / 2.0 < body[2] \
            or abs(cx - (h[0] + h[2]) / 2.0) > CARRY_OFF * s:
        return None  # side by side, or dancing: the bodies stand apart
    half = CARRY_TORSO * s / 2.0
    part = labels[int(h[3]):int(body[3]) + 1, max(int(cx - half), 0):int(cx + half) + 1]
    part[part == 2 - front] = front + 1
    return front


def _claim_legs(labels, faces, person, carrier):
    """Give the legs under a carried friend to the one standing on them, in place.

    Below the friend only one narrow body is left, and the friend's head is often
    nearer to it. `carrier` is the face index `_claim_torsos` found for a friend
    on the back; with a friend held in front in both arms it is the one whose
    head is right above the legs. Only for pictures of two.
    `person` is the cut out people, bool [H, W].
    """
    if len(faces) != 2:
        return
    s = max(max(b[2] - b[0], b[3] - b[1]) for b in faces)
    (ax, ay), (bx, by) = (((b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0) for b in faces)
    rows = np.nonzero(person.any(1))[0]
    if abs(ax - bx) > LEGS_HEADS[0] * s or abs(ay - by) > LEGS_HEADS[1] * s or not len(rows):
        return
    left, right = person.argmax(1), person.shape[1] - person[:, ::-1].argmax(1)
    chin, wide = max(b[3] for b in faces), LEGS_WIDE[carrier is not None or abs(ax - bx) > LEGS_CLOSE * s] * s
    start = end = rows[-1] + 1
    # Up from the feet for as long as there is just that one body.
    while start > chin and person[start - 1].any() and right[start - 1] - left[start - 1] < wide:
        start -= 1
    if end - start < LEGS_LONG * s:
        return
    x1, x2 = left[start:end].min(), right[start:end].max()
    off = [abs((x1 + x2) / 2.0 - x) for x in (ax, bx)]
    if carrier is None:
        carrier = int(off[1] < off[0])
        friend, edge = (bx, ax)[carrier], 0.15 * (x2 - x1)
        if off[carrier] > LEGS_OFF * s or x1 + edge < friend < x2 - edge:
            return  # two people hugging stand under both heads
    elif off[1 - carrier] < min(off[carrier], LEGS_OFF * s):
        return  # the higher one stands there: nobody is on a back after all
    part = labels[start:]
    part[part == 2 - carrier] = carrier + 1


def _tidy(labels, faces, bodies):
    """Hand stray patches to whoever is around them, in place.

    A patch is stray when it is away from its owner's head and small, or
    outside the owner's body box (`bodies` maps face index -> box).
    """
    for i, (x1, y1, x2, y2) in enumerate(faces):
        n, parts, stats, _ = cv2.connectedComponentsWithStats((labels == i + 1).astype(np.uint8))
        if n < 3:
            continue
        inside = parts[max(int(y1), 0):int(y2) + 1, max(int(x1), 0):int(x2) + 1]
        home = np.bincount(inside[inside > 0], minlength=n).argmax()
        for k in range(1, n):
            x, y, w, h, area = stats[k]
            part = area / stats[home][cv2.CC_STAT_AREA]
            away = i in bodies and _overlap_head((x, y, x + w, y + h), bodies[i]) < 0.5
            if k == home or (part > STRAY and not away):
                continue
            box = np.s_[max(y - 2, 0):y + h + 2, max(x - 2, 0):x + w + 2]
            patch = parts[box] == k
            ring = labels[box][(cv2.dilate(patch.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) & ~patch]
            labels[box][patch] = np.bincount(ring).argmax() if len(ring) else 0


def _heads(res):
    """Detected heads, most confident first, without doubles."""
    found = []
    # The head model sometimes boxes a head twice, once with its horns or hat.
    for b, _ in sorted(zip(res.boxes.xyxy.cpu().numpy().tolist(), res.boxes.conf.cpu().numpy().tolist()),
                       key=lambda bc: -bc[1]):
        if all(_overlap(b, k) < 0.6 for k in found):
            found.append(tuple(b))
    return found


def _main_heads(found):
    """`found` without background extras (other customers, passers-by), who have much smaller faces."""
    sizes = [max(b[2] - b[0], b[3] - b[1]) for b in found]
    big = max(sizes, default=0)
    small = [z for z in sizes if z < MIN_FACE * big]
    # A single small one is no crowd: somebody waiting further back.
    least = FAR_FACE if len(small) == 1 else MIN_FACE
    return [b for b, z in zip(found, sizes) if z >= least * big]


def _pair_bodies(heads, bodies):
    """Map head index -> body box, also when boxes hold several heads.

    Someone hugging a friend from behind has both heads in their box: each
    head goes to the box it sits at the top middle of. In a group as many as
    possible get a box; of two people the one left without is often carried,
    and any other box would be the friend's.
    """
    fits = [{} for _ in heads]  # head index -> {box index: how far off}
    for i, h in enumerate(heads):
        for j, b in enumerate(bodies):
            if _overlap_head(h, b) >= 0.6:
                w, t = max(b[2] - b[0], 1.0), max(b[3] - b[1], 1.0)
                off = max(h[1] - b[1], 0.0) / t + 0.3 * abs((h[0] + h[2] - b[0] - b[2]) / 2.0) / w
                fits[i][j] = off

    if len(heads) == 2:
        out = {}
        for _, i, j in sorted((off, i, j) for i in (0, 1) for j, off in fits[i].items()):
            if i not in out and j not in out.values():
                out[i] = j
        return {i: bodies[j] for i, j in out.items()}

    def pair(i, used):
        """(heads left out, offsets added up, pairs) for the heads from `i` on, at their best."""
        if i == len(heads):
            return 0, 0.0, {}
        n, off, rest = pair(i + 1, used)
        best = (n + 1, off, rest)
        for j, more in sorted(fits[i].items(), key=lambda f: f[1])[:len(heads)]:
            if j not in used:
                n, off, rest = pair(i + 1, used | {j})
                if (n, off + more) < best[:2]:
                    best = (n, off + more, {i: j, **rest})
        return best
    return {i: bodies[j] for i, j in pair(0, frozenset())[2].items()}


def _clear_head(box, own, other):
    """Shrink the front `box` so it leaves `other`, the head of someone behind, visible.

    Cuts the side that costs the least area while keeping its `own` head; heads
    pressed together are split halfway.
    """
    if _overlap_head(other, box) <= 0.05:
        return box
    x1, y1, x2, y2 = box
    cuts = [(max(x1, other[2]), y1, x2, y2), (x1, y1, min(x2, other[0]), y2), (x1, max(y1, other[3]), x2, y2)]
    cuts = [c for c in cuts if c[2] > c[0] and c[3] > c[1] and _overlap_head(own, c) >= 0.85]
    if cuts:
        return max(cuts, key=lambda c: (c[2] - c[0]) * (c[3] - c[1]))
    a, b = (own[0] + own[2]) / 2.0, (other[0] + other[2]) / 2.0
    c, d = (own[1] + own[3]) / 2.0, (other[1] + other[3]) / 2.0
    if abs(a - b) >= abs(c - d):
        mid = (a + b) / 2.0
        return (x1, y1, min(x2, mid), y2) if a < b else (max(x1, mid), y1, x2, y2)
    mid = (c + d) / 2.0
    return (x1, max(y1, mid), x2, y2) if c > d else box


def _split_apart(heads, bodies, boxes):
    """End the boxes of people standing side by side between them, in place.

    `bodies` and `boxes` map head index -> (x1, y1, x2, y2) before and after room
    was added. Entangled people, whose bodies overlap more, keep their overlap.
    """
    for i in bodies:
        for j in bodies:
            (a, b), (p, q) = (heads[i], heads[j]), (bodies[i], bodies[j])
            if a[0] + a[2] >= b[0] + b[2] or i == j:
                continue  # i is the one on the left
            if p[2] - q[0] > APART * min(p[2] - p[0], q[2] - q[0]) \
                    or a[2] - b[0] > HEADS_APART * min(a[2] - a[0], b[2] - b[0]):
                continue
            u, v = boxes[i], boxes[j]
            if u[2] <= v[0] or min(u[3], v[3]) <= max(u[1], v[1]):
                continue
            cut = min(max((p[2] + q[0]) / 2.0, min(a[2], b[0])), max(a[2], b[0]))
            boxes[i] = (u[0], u[1], min(u[2], cut), u[3])
            boxes[j] = (max(v[0], cut), v[1], v[2], v[3])


def sam_bodies(bgr, faces, bodies):
    """Two maps, face index -> bool [H, W] mask cut by SAM: whole bodies, and people who show little below the head.

    Each person is prompted with their head (positive), the other heads
    (negative) and their body box, or a box hanging down from the head.
    SAM separates tangled people far better than distance from heads, but
    on anime art it also bleeds into the background or swallows a
    neighbour, so a mask is kept only when it looks like one body.
    """
    path = find_model(SAM_MODELS)
    if path is None or not faces:
        return {}, {}
    H, W = bgr.shape[:2]
    centers = [[(b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0] for b in faces]
    prompts, points, labels = [], [], []
    for i, b in enumerate(faces):
        s = max(b[2] - b[0], b[3] - b[1])
        box = bodies.get(i) or [b[0] - 1.2 * s, b[1] - 0.3 * s, b[2] + 1.2 * s, b[3] + 3.5 * s]
        box = [max(0.0, box[0]), max(0.0, box[1]), min(float(W), box[2]), min(float(H), box[3])]
        prompts.append(box)
        points.append([centers[i]] + [c for k, c in enumerate(centers) if k != i])
        labels.append([1] + [0] * (len(faces) - 1))
    try:
        masks = _sam_masks(path, bgr, prompts, points, labels)
    except Exception:
        # SAM only refines the split: go on without it, with a fresh one next time.
        log.warning("%s auto mask: SAM failed, going on without it", PREFIX, exc_info=True)
        _loaded.pop(path, None)
        return {}, {}
    out, little = {}, {}
    k = max(3, int(max(H, W) * 0.006)) | 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    for i, b in enumerate(faces):
        m = cv2.resize(masks[i].astype(np.uint8), (W, H), interpolation=cv2.INTER_NEAREST)
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, kernel)  # drop speckles
        m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, kernel)
        x1, y1, x2, y2 = (int(v) for v in b)
        x1, y1, x2, y2 = max(x1, 0), max(y1, 0), min(x2, W), min(y2, H)
        # Keep only the pieces that touch this head.
        n, comp = cv2.connectedComponents(m)
        ids = set(np.unique(comp[y1:y2, x1:x2]).tolist()) - {0}
        if not ids:
            continue
        m = np.isin(comp, list(ids))
        head_area = max((x2 - x1) * (y2 - y1), 1)
        area = int(m.sum())
        bx = prompts[i]
        inside = m[int(bx[1]):int(bx[3]) + 1, int(bx[0]):int(bx[2]) + 1].sum()
        if m[y1:y2, x1:x2].mean() < 0.3:  # not really this head
            continue
        if area > SAM_FILL * H * W:  # the whole picture
            continue
        if inside < 0.85 * area:  # bled out of its body
            continue
        others = [g for k2, g in enumerate(faces) if k2 != i]
        if any(m[max(int(g[1]), 0):int(g[3]), max(int(g[0]), 0):int(g[2])].mean() > 0.25 for g in others):
            continue  # swallowed a neighbour's head
        if area >= 1.5 * head_area:
            out[i] = m
        elif m[y2:].sum() > 0.3 * head_area:  # else just hair
            little[i] = m
    # Two masks claiming the same body: trust neither.
    for i in list(out):
        for j in list(out):
            if i < j and i in out and j in out:
                inter = (out[i] & out[j]).sum()
                if inter > 0.2 * min(out[i].sum(), out[j].sum()):
                    del out[i], out[j]
    return out, little


def _holds(m, b):
    """Whether the cutout `m` (bool [H, W]) has the middle of the head `b` in it."""
    H, W = m.shape
    return bool(m[min(int((b[1] + b[3]) / 2.0), H - 1), min(int((b[0] + b[2]) / 2.0), W - 1)])


def _cutouts(bgr, found, faces):
    """(bool [H, W], how sure) for each person cut out, without the bodies of background extras.

    `found` are all heads, `faces` those of the people who count.
    """
    H, W = bgr.shape[:2]
    insts = []
    res = _detect(PERSON_MODELS, bgr, conf=0.25, retina_masks=True)
    if res is None or res.masks is None:
        return insts
    for m, conf in zip(res.masks.data.cpu().numpy(), res.boxes.conf.cpu().numpy().tolist()):
        if m.shape != (H, W):
            m = cv2.resize(m, (W, H), interpolation=cv2.INTER_LINEAR)
        m = m > 0.5
        if any(_holds(m, b) for b in found) and not any(_holds(m, b) for b in faces):
            continue  # a background extra's body
        insts.append((m, conf))
    return insts


def _without_head(insts, found, faces, boxes):
    """What to do with confident cutouts that hold no head: (stand-ins, headless), lists of (box, cutout).

    Someone seen from behind may show no head: if the cutout is not part of
    someone else, that person gets a stand-in "head" at its middle. Others are
    bodies whose head was found but left out: those come with that head.
    """
    big = max((max(b[2] - b[0], b[3] - b[1]) for b in found), default=0)
    standins, headless = [], []
    if not insts:
        return standins, headless
    with_face = np.zeros(insts[0][0].shape, bool)
    for m, _ in insts:
        if any(_holds(m, b) for b in found):
            with_face |= m
    for m, conf in insts:
        area = int(m.sum())
        if conf < BACK_CONF or any(_holds(m, b) for b in found) or area < max(big, 1) ** 2 \
                or (m & with_face).sum() > 0.3 * area:
            continue
        ys, xs = np.nonzero(m)
        around = (xs.min(), ys.min(), xs.max(), ys.max())
        # A head inside its outline that no cutout holds was left out of this one.
        own = next((b for b in faces if _overlap_head(b, around) >= 0.6 and not any(_holds(o, b) for o, _ in insts)), None)
        if own is not None:
            headless.append((own, m))
            continue
        # A head inside its outline that went to a neighbour's cutout, next to the neighbour's own.
        if any(_overlap_head(b, around) >= 0.6 and _holds(o, b) and sum(_holds(o, g) for g in faces) > 1
               for b in faces for o, _ in insts):
            continue
        if _is_headless_body(around, found, boxes):
            continue
        cx, cy, half = float(xs.mean()), float(ys.mean()), area ** 0.5 / 6.0
        standins.append(((cx - half, cy - half, cx + half, cy + half), m))
    return standins, headless


def mask_people(image, max_people=6):
    """PIL image -> label map [H, W] uint8: 0 = nobody, 1, 2, ... = the people from left to right.

    Heads are found first and people are cut out, then each pixel goes to its
    nearest head. Overlaps are only roughly split; details are for the brush.
    """
    rgb = np.array(image.convert('RGB'))
    H, W = rgb.shape[:2]
    bgr = np.ascontiguousarray(rgb[..., ::-1])  # ultralytics reads numpy arrays as BGR
    res = _detect(FACE_MODELS, bgr, conf=0.3)
    found = _heads(res)

    def center(b):
        return (b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0

    def size(b):
        return max(b[2] - b[0], b[3] - b[1])

    faces = _main_heads(found)
    insts = _cutouts(bgr, found, faces)

    # Body boxes tell which way each person lies (anime person detector).
    boxes = []
    bres = _detect(BODY_MODELS, bgr, conf=0.3)
    if bres is not None:
        boxes = list(zip(bres.boxes.xyxy.cpu().numpy().tolist(), bres.boxes.conf.cpu().numpy().tolist()))

    standins, headless = _without_head(insts, found, faces, boxes)
    faces += [b for b, _ in standins]
    if not faces:
        return np.zeros((H, W), np.uint8)
    faces = sorted(faces, key=size, reverse=True)[:max_people]
    faces.sort(key=lambda b: center(b)[0])  # A, B, C ... from the left

    bodies = _match_bodies(faces, boxes)

    person = None
    owned = {}
    if insts:
        k = max(3, int(max(H, W) * 0.012)) | 1  # grow a little so hair tips and fingers fit
        kernel = np.ones((k, k), np.uint8)
        person = np.zeros((H, W), bool)
        for m, conf in insts:
            person |= m
            # A confident cutout holding exactly one face is that person's
            # whole body (e.g. the nearest girl in a side-view row).
            hits = [i for i, b in enumerate(faces) if _holds(m, b)]
            if conf >= OWN_CONF and len(hits) == 1 and hits[0] not in owned \
                    and not _takes_neck(m, faces[hits[0]], faces):
                owned[hits[0]] = cv2.dilate(m.astype(np.uint8), kernel) > 0
        for b, m in standins + headless:
            if b in faces and faces.index(b) not in owned:
                owned[faces.index(b)] = cv2.dilate(m.astype(np.uint8), kernel) > 0
        person = cv2.dilate(person.astype(np.uint8), kernel) > 0
        # Drop blobs with no face in them (shelves, lamps taken for people).
        _, blobs = cv2.connectedComponents(person.astype(np.uint8))
        keep = set()
        for x1, y1, x2, y2 in faces:
            keep.update(np.unique(blobs[int(y1):int(y2) + 1, int(x1):int(x2) + 1]).tolist())
        person = np.isin(blobs, list(keep - {0}))
        # SAM cutouts that look like one body are surely that person's, but
        # may be only part of them (hair and an arm): they don't fence the
        # person in the way a whole-body cutout does.
        sam_only = set()
        paired = _pair_bodies(faces, [box for box, _ in boxes])
        # Someone much nearer than the others has them inside their body box.
        near = {i: box for i, box in paired.items()
                if all(size(faces[i]) > NEARER * size(b) for b in faces if b is not faces[i])}
        whole, little = sam_bodies(bgr, faces, {**near, **bodies})
        for i, m in whole.items():
            person |= m
            if i not in owned:
                owned[i] = cv2.dilate(m.astype(np.uint8), kernel) > 0
                sam_only.add(i)
        # Someone clinging to a friend, with no body box of their own: what shows is all there is.
        if len(faces) == 2 and len(paired) == 1:
            for i, m in little.items():
                if i not in owned and i not in paired:
                    owned[i] = cv2.dilate(m.astype(np.uint8), kernel) > 0
        cut = person.copy()
        # A face the person model missed (small, sketchy, cut off) still gets
        # a blob around it instead of a sliver of a neighbour's region.
        for b in faces:
            x1, y1, x2, y2 = (int(v) for v in b)
            if not person[max(y1, 0):y2 + 1, max(x1, 0):x2 + 1].any():
                cx, cy = center(b)
                cv2.circle(person.view(np.uint8), (int(cx), int(cy + 0.5 * size(b))), int(1.3 * size(b)), 1, -1)
        # A body the cutout model mostly missed (a sketch, someone half
        # hidden behind a friend) still gets a rough blob from its body box.
        for i, box in bodies.items():
            x1, y1, x2, y2 = (int(v) for v in box)
            x1, y1, x2, y2 = max(x1, 0), max(y1, 0), min(x2, W), min(y2, H)
            if x2 <= x1 or y2 <= y1 or person[y1:y2, x1:x2].mean() >= BODY_FILL:
                continue
            cv2.ellipse(person.view(np.uint8), ((x1 + x2) // 2, (y1 + y2) // 2),
                        (int((x2 - x1) * 0.42), int((y2 - y1) * 0.45)), 0, 0, 360, 1, -1)
        # Legs the cutout model left out (someone standing with a friend in their
        # arms): the body box reaches much further down than anything cut out.
        for box, conf in boxes:
            x1, y1, x2, y2 = (int(v) for v in box)
            x1, y1, x2, y2 = max(x1, 0), max(y1, 0), min(x2, W), min(y2, H)
            if conf < 0.5 or x2 <= x1 or y2 <= y1 or not any(_overlap_head(b, box) >= 0.6 for b in faces):
                continue
            rows = np.nonzero(cut[y1:y2, x1:x2].any(1))[0]
            low = y1 + int(rows[-1]) if len(rows) else y2
            if y2 - low > LOW_GAP * (y2 - y1):
                half = min((x2 - x1) * 0.3, (y2 - low) * 0.5)
                cx = (x1 + x2) / 2.0
                cv2.rectangle(person.view(np.uint8), (int(cx - half), low), (int(cx + half), y2 - 1), 1, -1)
        # Leave generous room around people: generation never lands exactly
        # on the old outline, and a loose region is easier to trim than to grow.
        g = max(3, int(max(H, W) * GROW)) | 1
        person = _grow(person, g)
        owned = {i: (m, np.ones((H, W), bool) if i in sam_only else _grow(m, g))
                 for i, m in owned.items()}
        if boxes:
            # The cutout model sometimes takes flat background (a mirror, a
            # tree, big colour panels) for people, and the room above spreads
            # it further: keep paint near some body box, or near a head no
            # box holds.
            near = np.zeros((H, W), np.uint8)
            for box, _ in boxes:
                mx, my = BOX_ROOM * (box[2] - box[0]), BOX_ROOM * (box[3] - box[1])
                cv2.rectangle(near, (int(box[0] - mx), int(box[1] - my)), (int(box[2] + mx), int(box[3] + my)), 1, -1)
            for b in faces:
                if not any(_overlap_head(b, box) >= 0.6 for box, _ in boxes):
                    cx, cy = center(b)
                    cv2.circle(near, (int(cx), int(cy + size(b))), int(3 * size(b)), 1, -1)
            person &= near > 0

    labels = split_by_faces(faces, H, W, person, owned=owned, bodies=bodies)
    carrier = _claim_torsos(labels, faces, [box for box, _ in boxes])
    if person is not None:
        _claim_legs(labels, faces, cut, carrier)
    if SMOOTH > 0:
        # Round everything into soft blobs, like a quick hand-painted mask:
        # each pixel takes whichever label (or empty) dominates around it.
        ks = max(3, int(max(H, W) * SMOOTH)) | 1
        votes = [cv2.GaussianBlur((labels == i).astype(np.float32), (ks, ks), 0) for i in range(len(faces) + 1)]
        labels = np.argmax(np.stack(votes), 0).astype(np.uint8)
    _claim_heads(labels, faces, HEAD_ZONE, HEAD_ZONE_BODY)
    _tidy(labels, faces, _pair_bodies(faces, [box for box, _ in boxes]))
    return labels


def box_people(image, max_people=6, room=0.02, edge=0.04):
    """PIL image -> one (x0, y0, x1, y1) in 0..1 per person from left to right, and their order from back to front.

    Finds the same people as the mask, but does not refine their outlines, so
    it is much faster. Boxes may overlap: the last one in the order is in front.
    """
    W, H = image.size
    bgr = np.ascontiguousarray(np.array(image.convert('RGB'))[..., ::-1])
    res = _detect(FACE_MODELS, bgr, conf=0.3)
    found = _heads(res)
    heads = _main_heads(found)
    res = _detect(BODY_MODELS, bgr, conf=0.25)
    sure = list(zip(res.boxes.xyxy.cpu().numpy().tolist(), res.boxes.conf.cpu().numpy().tolist())) if res is not None else []
    bodies = [b for b, _ in sure]
    backs = {}  # stand-in head at the top of someone who shows none -> their body box
    insts = _cutouts(bgr, found, heads)
    for _, m in _without_head(insts, found, heads, [bc for bc in sure if bc[1] >= 0.3])[0]:
        ys, xs = np.nonzero(m)
        x1, y1, x2, y2 = (float(v) for v in (xs.min(), ys.min(), xs.max(), ys.max()))
        half, cx = int(m.sum()) ** 0.5 / 6.0, float(xs[ys < y1 + 0.2 * (y2 - y1)].mean())
        backs[(cx - half, y1, cx + half, y1 + 2.0 * half)] = (x1, y1, x2, y2)
    heads += backs
    heads = sorted(heads, key=lambda b: (b[0] - b[2]) * (b[3] - b[1]))[:max_people]
    heads.sort(key=lambda b: b[0] + b[2])  # A, B, C ... from the left
    paired = _pair_bodies([h for h in heads if h not in backs], bodies)
    paired = {heads.index(h): paired[k] for k, h in enumerate(h for h in heads if h not in backs) if k in paired}
    paired.update((i, backs[h]) for i, h in enumerate(heads) if h in backs)
    upside = {}  # head index of someone upside down -> top of the cutout around that head
    for i, h in enumerate(heads):
        for m, conf in insts:
            if h in backs or conf < OWN_CONF or not _holds(m, h):
                continue
            ys, xs = np.nonzero(m)
            around = tuple(float(v) for v in (xs.min(), ys.min(), xs.max(), ys.max()))
            held = [b for b in heads if _holds(m, b)]
            if i not in paired:
                if min(b[1] for b in held) - around[1] > around[3] - max(b[3] for b in held):
                    upside[i] = around[1]
            elif len(held) == 1 and not _takes_neck(m, h, heads):
                x1, y1, x2, y2 = (int(max(v, 0)) for v in paired[i])
                if m[y1:y2, x1:x2].sum() < IN_BOX * m.sum():  # a leg or an arm sticks out far
                    b = paired[i]
                    paired[i] = (min(b[0], around[0]), min(b[1], around[1]), max(b[2], around[2]), max(b[3], around[3]))
            break
    # With heads close together, the lower one belongs to the person in front.
    order = sorted(range(len(heads)), key=lambda i: heads[i][1] + heads[i][3])
    placed = {}
    for rank, i in enumerate(order):
        h = heads[i]
        s = max(h[2] - h[0], h[3] - h[1])
        cx = (h[0] + h[2]) / 2.0
        b = paired.get(i)
        if b is None:
            b = (cx - s, h[1], cx + s, h[1] + 6.0 * s)
            if i in upside:
                b = (cx - s, max(h[3] - 6.0 * s, upside[i]), cx + s, h[3])
        top, side = (k * s for k in HEAD_ROOM)
        b = (min(b[0] - room * W, h[0] - side), min(b[1] - room * H, h[1] - top),
             max(b[2] + room * W, h[2] + side), max(b[3], h[3]) + room * H)
        for k in order[:rank]:
            b = _clear_head(b, h, heads[k])
        placed[i] = b
    _split_apart(heads, paired, placed)
    boxes = []
    for i in range(len(heads)):
        b = placed[i]
        x0, y0, x1, y1 = b[0] / W, b[1] / H, b[2] / W, b[3] / H
        boxes.append((0.0 if x0 < edge else round(x0, 3), 0.0 if y0 < edge else round(y0, 3),
                      1.0 if x1 > 1.0 - edge else round(x1, 3), 1.0 if y1 > 1.0 - edge else round(y1, 3)))
    return boxes, order
