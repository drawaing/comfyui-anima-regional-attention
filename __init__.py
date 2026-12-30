"""Regional prompts and LoRAs for Anima in ComfyUI."""
from . import nodes, triggers, workflow  # triggers adds its web routes

NODE_CLASS_MAPPINGS = {**nodes.NODE_CLASS_MAPPINGS, **workflow.NODE_CLASS_MAPPINGS}
NODE_DISPLAY_NAME_MAPPINGS = {**nodes.NODE_DISPLAY_NAME_MAPPINGS, **workflow.NODE_DISPLAY_NAME_MAPPINGS}
WEB_DIRECTORY = "./web"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
