import json
import os

import folder_paths
from nodes import LoraLoader


class AnyType(str):
    def __ne__(self, other):
        return False


ANY_TYPE = AnyType("*")


class PowerPackMultiLoraCore:
    @staticmethod
    def _resolve_lora_name(name):
        available = folder_paths.get_filename_list("loras")

        if name in available:
            return name

        normalized = str(name).replace("\\", "/")
        exact = [
            item for item in available
            if item.replace("\\", "/") == normalized
        ]

        if len(exact) == 1:
            return exact[0]

        basename = os.path.basename(normalized)
        matches = [
            item for item in available
            if os.path.basename(item.replace("\\", "/")) == basename
        ]

        return matches[0] if len(matches) == 1 else None

    def _apply_loras(self, model, clip, lora_data):
        try:
            decoded = json.loads(lora_data or "{}")
        except Exception as exc:
            print(f"[Power Pack] Invalid Multi LoRA data: {exc}")
            decoded = {}

        if isinstance(decoded, list):
            entries = decoded
        elif isinstance(decoded, dict):
            entries = decoded.get("loras", [])
        else:
            entries = []

        if not isinstance(entries, list):
            entries = []

        for entry in entries:
            if (
                not isinstance(entry, dict)
                or not entry.get("enabled", True)
            ):
                continue

            name = entry.get("name")
            if not name:
                continue

            resolved_name = self._resolve_lora_name(name)
            if resolved_name is None:
                print(f"[Power Pack] LoRA not found: {name}")
                continue

            strength_model = float(
                entry.get(
                    "strength",
                    entry.get("strength_model", 1.0),
                )
            )
            strength_clip = float(
                entry.get("strength_clip", strength_model)
            )

            if strength_model == 0.0 and strength_clip == 0.0:
                continue

            model, clip = LoraLoader().load_lora(
                model,
                clip,
                resolved_name,
                strength_model,
                strength_clip,
            )

        return model, clip


class PowerPackMultiLoraLoaderV1(PowerPackMultiLoraCore):
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL",),
                "clip": ("CLIP",),
                "lora_data": (
                    "STRING",
                    {
                        "default": (
                            '{"version":1,"loras":[],"presets":[],'
                            '"currentPreset":-1,"dirty":false}'
                        ),
                        "multiline": False,
                    },
                ),
            }
        }

    RETURN_TYPES = ("MODEL", "CLIP")
    RETURN_NAMES = ("MODEL", "CLIP")
    FUNCTION = "load_loras"
    CATEGORY = "Power Pack"

    @classmethod
    def IS_CHANGED(cls, model, clip, lora_data):
        return str(lora_data or "")

    def load_loras(self, model, clip, lora_data):
        return self._apply_loras(model, clip, lora_data)


import re
from . import service

class AiLoader(PowerPackMultiLoraLoaderV1):
    RETURN_TYPES = ("MODEL", "CLIP", "STRING")
    RETURN_NAMES = ("MODEL", "CLIP", "triggers")

    def load_loras(self, model, clip, lora_data):
        model, clip = self._apply_loras(model, clip, lora_data)
        words = []
        for row in json.loads(lora_data)["loras"]:
            if not row.get("enabled", True) or not float(row.get("strength", 1)):
                continue
            if not self._resolve_lora_name(row["name"]):
                continue
            trigger = row.get("trigger")
            if trigger is None:
                m = re.search(r"\(\s*(?:t\s+|trigger\s*=\s*)([^)]*)\)", re.split(r"[/\\]",row["name"])[-1], re.I)
                trigger = m[1] if m else ""
            for word in trigger.split(","):
                if word.strip() and word.strip() not in words:
                    words.append(word.strip())
        return model, clip, ", ".join(words)

WEB_DIRECTORY = "./web"
NODE_CLASS_MAPPINGS = {"AiHoney_PowerMultiLoRA_2": AiLoader}
NODE_DISPLAY_NAME_MAPPINGS = {"AiHoney_PowerMultiLoRA_2": "Power Multi LoRA Loader V2 (AiHoney)"}
