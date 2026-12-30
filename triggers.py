"""Trigger words that belong to a LoRA: those written in the node, by Forge or from Civitai.

Files beside the LoRAs are only read. What is written in the node is kept in one
file in ComfyUI's user folder: {LoRA file name: {"trigger": text, "outfits": [text]}},
each only where it differs from what those files say.
"""
import asyncio
import json
import logging
import os

from aiohttp import web
from server import PromptServer

from . import loras

log = logging.getLogger(__name__)
SAVED = "anima_triggers.json"
ENDINGS = (".safetensors", ".sft", ".pt", ".ckpt")
NOT_WORDS = {"resized", "dataset", "datasets"}  # names of training folders that some files have instead


def file_key(name):
    base = name.replace("\\", "/").rsplit("/", 1)[-1]
    return base[:base.rindex(".")] if base.lower().endswith(ENDINGS) else base


def read_json(path):
    try:
        with open(path, encoding="utf-8-sig") as f:
            found = json.load(f)
        return found if isinstance(found, dict) else {}
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as e:
        log.warning("%s %s: %s", loras.PREFIX, path, e)
        return {}


def word_groups(words):
    """Civitai's list: usually the character first, then one entry for every outfit."""
    words = [words] if isinstance(words, str) else words if isinstance(words, list) else []
    words = [" ".join(w.split()).strip(" ,") for w in words if isinstance(w, str)]
    return [w for w in dict.fromkeys(words) if w and w.lower() not in NOT_WORDS]


def written_beside(name):
    """(Forge's activation text, Civitai's words) from the files beside one LoRA."""
    path = loras.find_file(name)
    if path is None:
        return "", []
    stem = os.path.splitext(path)[0]
    forge = read_json(stem + ".json").get("activation text")
    return (" ".join(forge.split()).strip(" ,") if isinstance(forge, str) else "",
            word_groups(read_json(stem + ".civitai.info").get("trainedWords")))


def saved_words(entry):
    """What was written in the node: {} or some of {"trigger": text, "outfits": [text]}."""
    if isinstance(entry, str):  # first version of the file
        entry = {"trigger": entry}
    if not isinstance(entry, dict):
        return {}
    out = {}
    if isinstance(entry.get("trigger"), str) and entry["trigger"].strip():
        out["trigger"] = entry["trigger"].strip()
    if isinstance(entry.get("outfits"), list):
        out["outfits"] = [o.strip() for o in entry["outfits"] if isinstance(o, str) and o.strip()]
    return out


def saved_path(request):
    return PromptServer.instance.user_manager.get_request_user_filepath(request, SAVED, create_dir=True)


@PromptServer.instance.routes.get("/anima_regional/triggers")
async def get_triggers(request):
    name = request.query.get("name", "")
    forge, civitai = await asyncio.get_running_loop().run_in_executor(None, written_beside, name)
    return web.json_response({"saved": saved_words(read_json(saved_path(request)).get(file_key(name))), "forge": forge, "civitai": civitai})


@PromptServer.instance.routes.post("/anima_regional/triggers")
async def save_triggers(request):
    body = await request.json()
    name, words = file_key(str(body.get("name", ""))), saved_words(body)
    if not name:
        return web.Response(status=400)
    path = saved_path(request)
    if os.path.exists(path):
        try:
            with open(path, encoding="utf-8-sig") as f:
                saved = json.load(f)
        except ValueError:  # never write over a file that cannot be read
            log.error("%s %s is damaged, the trigger words of %s are not saved", loras.PREFIX, path, name)
            return web.Response(status=500)
    else:
        saved = {}
    if words:
        saved[name] = words
    else:
        saved.pop(name, None)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(saved, f, ensure_ascii=False, indent=2, sort_keys=True)
    os.replace(path + ".tmp", path)
    return web.json_response({"ok": True})
