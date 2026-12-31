"""AiHoney Prompt Reuse 1.0. No monkey patches, weights or persistent prompt storage."""
import copy
import hashlib
import json
import os
import sys
import threading
from collections import OrderedDict

import nodes


def _processor():
    cls = nodes.NODE_CLASS_MAPPINGS.get("LLMTextProcessor")
    if cls is None:
        raise RuntimeError("AiHoney requires the installed KingManiya ComfyUI-LLM-text-processor. Check its startup log.")
    return cls


def _signature(cls, values, period, refresh_id):
    # The caption seed is deliberately ignored. The latest seed is still passed on a miss.
    parts = {k: v for k, v in values.items() if k not in ("seed", "image")}
    parts.update(period=period, refresh_id=refresh_id)
    preset = values.get("system_prompt")
    resolver = getattr(sys.modules.get(cls.__module__), "full_system_prompt_path", None)
    if preset and callable(resolver):
        try:
            path = resolver(preset)
            if path:
                stamp = os.stat(path)
                parts["_preset_stamp"] = (stamp.st_mtime_ns, stamp.st_size)
        except (OSError, ValueError, TypeError):
            pass
    h = hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode("utf-8"))
    image = values.get("image")
    if image is not None:
        # Hash all pixels including batch order. Do not retain a CPU/GPU tensor.
        arr = image.detach().cpu().contiguous().numpy()
        h.update(str((arr.shape, arr.dtype)).encode())
        h.update(memoryview(arr).cast("B"))
    return h.digest()


class CachedVisionPrompt:
    _entries = OrderedDict()
    _lock = threading.RLock()
    CATEGORY = "AiHoney"
    FUNCTION = "run"
    RETURN_TYPES = ("STRING", "STRING", "STRING", "STRING")
    RETURN_NAMES = ("RESPONSE", "REASONING", "PERF", "cache_status")
    DESCRIPTION = "Calls LLM Text Processor once per period. Increment refresh_id for a new prompt now."

    @classmethod
    def INPUT_TYPES(cls):
        spec = copy.deepcopy(_processor().INPUT_TYPES())
        optional = spec.setdefault("optional", {})
        optional["period"] = ("INT", {"default": 4, "min": 1, "max": 1000000,
            "tooltip": "Total executions per caption including the first. 1 runs the LLM every time."})
        optional["refresh_id"] = ("INT", {"default": 0, "min": 0, "max": 2147483647,
            "tooltip": "Change once to start a new cycle. Leave unchanged for normal reuse."})
        spec.setdefault("hidden", {}).update(unique_id="UNIQUE_ID", extra_pnginfo="EXTRA_PNGINFO")
        return spec

    @classmethod
    def VALIDATE_INPUTS(cls, model, mmproj, system_prompt):
        validate = getattr(_processor(), "VALIDATE_INPUTS", None)
        return validate(model=model, mmproj=mmproj, system_prompt=system_prompt) if validate else True

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # Count each executed job even when the LLM seed is fixed.
        return float("nan")

    def run(self, period=4, refresh_id=0, unique_id=None, extra_pnginfo=None, **values):
        period = max(1, int(period))
        workflow = (extra_pnginfo or {}).get("workflow") or {}
        slot = (str(workflow.get("id") or "api"), str(unique_id))
        cls = _processor()
        with self._lock:
            if not values.get("enable_processing", True):
                self._entries.pop(slot, None)
                return (values.get("prompt", ""), "", "", "BYPASS · processing disabled")
            key = _signature(cls, values, period, refresh_id)
            last = self._entries.get(slot)
            if last and last[0] == key and last[1] < period:
                _, position, result = last
                position += 1
                mode = "REUSED"
            else:
                instance = cls()
                result = getattr(instance, cls.FUNCTION)(**values)
                if (not isinstance(result, (tuple, list)) or len(result) != 3 or
                        not all(isinstance(v, str) for v in result) or not result[0].strip()):
                    raise RuntimeError("LLM Text Processor returned no usable caption. This run was not cached.")
                result = tuple(result)
                mode, position = "FRESH", 1
            self._entries[slot] = (key, position, result)
            self._entries.move_to_end(slot)
            while len(self._entries) > 64:
                self._entries.popitem(last=False)
            status = f"{mode}  {position}/{period}"
            print(f"[AiHoney Prompt Reuse #{unique_id}] {status}", flush=True)
            return (*result, status)


NODE_CLASS_MAPPINGS = {"AiHoneyCachedLLM_v1": CachedVisionPrompt}
NODE_DISPLAY_NAME_MAPPINGS = {"AiHoneyCachedLLM_v1": "AiHoney LLM Text Processor + Prompt Reuse"}
