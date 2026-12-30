// ComfyUI's language: Korean, or English for all others.
import { app } from "../../scripts/app.js";

const korean = () => String(app.extensionManager?.setting?.get?.("Comfy.Locale") || navigator.language).toLowerCase().startsWith("ko");
export const t = (en, ko) => (korean() ? ko : en);
