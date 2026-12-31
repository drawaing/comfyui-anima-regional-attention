"""The auto button of the editor: boxes or a mask for the people in the picture behind them.

Everything heavy (ultralytics, OpenCV) is only imported when the button is pressed.
"""
import asyncio
import importlib.util
import io
import logging
import threading

from aiohttp import web
from PIL import Image
from server import PromptServer

from .loras import PREFIX

log = logging.getLogger(__name__)
MASK_LONG_SIDE = 1024  # as in web/regions.js
_working = threading.Lock()


def find(picture, kind, download):
    """What the editor gets: {"boxes", "order"} or a grey PNG with 0 = nobody, 1 = A, 2 = B, ...

    {"need": what} when something is missing: "ultralytics", "models" or "download" with its size in MB.
    """
    if any(importlib.util.find_spec(name) is None for name in ("ultralytics", "cv2")):
        return {"need": "ultralytics"}
    from . import people
    groups = people.FOR_MASK if kind == "mask" else people.FOR_BOXES
    with _working:
        missing = people.missing_models(groups)
        if missing and not download:
            return {"need": "download", "size": people.megabytes(missing)}
        if missing:
            people.download(missing)
        image = Image.open(io.BytesIO(picture)).convert("RGB")
        try:
            if kind == "box":
                boxes, order = people.box_people(image)
                return {"boxes": boxes, "order": order}
            labels = people.mask_people(image)
        except people.Missing:
            return {"need": "models"}
    out = Image.fromarray(labels)
    out.thumbnail((MASK_LONG_SIDE, MASK_LONG_SIDE), Image.Resampling.NEAREST)
    saved = io.BytesIO()
    out.save(saved, "PNG", compress_level=1)
    return saved.getvalue()


@PromptServer.instance.routes.post("/anima_regional/auto")
async def auto(request):
    kind = "mask" if request.query.get("kind") == "mask" else "box"
    try:
        found = await asyncio.get_running_loop().run_in_executor(None, find, await request.read(), kind, request.query.get("download") == "1")
    except Exception as e:
        log.exception("%s auto %s failed", PREFIX, kind)
        return web.json_response({"error": f"{type(e).__name__}: {e}"}, status=500)
    return web.Response(body=found, content_type="image/png") if isinstance(found, bytes) else web.json_response(found)
