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


class PowerPackMultiLoraLoaderV2Compatibility(PowerPackMultiLoraCore):
    DEPRECATED = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL",),
                "clip": ("CLIP",),
                "disable_all_loras": (
                    "BOOLEAN",
                    {
                        "default": False,
                        "label_on": "unused",
                        "label_off": "unused",
                    },
                ),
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
    def IS_CHANGED(
        cls,
        model,
        clip,
        disable_all_loras,
        lora_data,
    ):
        return str(lora_data or "")

    def load_loras(
        self,
        model,
        clip,
        disable_all_loras,
        lora_data,
    ):
        return self._apply_loras(model, clip, lora_data)


class PowerPackFastGroupsBypasser:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "power_group_state": (
                    "STRING",
                    {
                        "default": (
                            '{"version":1,"presets":[],"currentPreset":-1}'
                        ),
                        "multiline": False,
                    },
                ),
            }
        }

    RETURN_TYPES = ()
    FUNCTION = "noop"
    CATEGORY = "Power Pack"
    OUTPUT_NODE = True

    def noop(self, power_group_state):
        return ()


class PowerPackMultiGroupSelectorLegacy:
    DEPRECATED = True

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}}

    RETURN_TYPES = ()
    FUNCTION = "noop"
    CATEGORY = "Power Pack"
    OUTPUT_NODE = True

    def noop(self):
        return ()


class PowerPackMultiGroupSelectorV2:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}}

    RETURN_TYPES = ()
    FUNCTION = "noop"
    CATEGORY = "Power Pack"
    OUTPUT_NODE = True

    def noop(self):
        return ()


try:
    from comfy_execution.graph import ExecutionBlocker
except Exception:
    ExecutionBlocker = None


class PowerPackOutputRouter:
    ROUTE_COUNT = 16

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "value": (ANY_TYPE,),
                "route": (
                    "INT",
                    {
                        "default": 0,
                        "min": 0,
                        "max": cls.ROUTE_COUNT - 1,
                        "step": 1,
                    },
                ),
            }
        }

    RETURN_TYPES = tuple(ANY_TYPE for _ in range(ROUTE_COUNT))
    RETURN_NAMES = tuple(f"route_{index + 1}" for index in range(ROUTE_COUNT))
    FUNCTION = "route_value"
    CATEGORY = "Power Pack"

    def route_value(self, value, route):
        selected = max(0, min(int(route), self.ROUTE_COUNT - 1))

        if ExecutionBlocker is None:
            return tuple(
                value if index == selected else None
                for index in range(self.ROUTE_COUNT)
            )

        return tuple(
            value if index == selected else ExecutionBlocker(None)
            for index in range(self.ROUTE_COUNT)
        )


class PowerPackPromptReuseController:
    DEPRECATED = True
    _STATE = {}

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "positive_new": (
                    "STRING",
                    {
                        "default": "",
                        "multiline": True,
                        "forceInput": True,
                        "lazy": True,
                    },
                ),
                "reuse_count": (
                    "INT",
                    {
                        "default": 2,
                        "min": 1,
                        "max": 1000000,
                        "step": 1,
                    },
                ),
                "reset_cache": (
                    "BOOLEAN",
                    {
                        "default": False,
                        "label_on": "reset",
                        "label_off": "keep",
                    },
                ),
            },
            "optional": {
                "negative_new": (
                    "STRING",
                    {
                        "default": "",
                        "multiline": True,
                        "forceInput": True,
                        "lazy": True,
                    },
                ),
            },
            "hidden": {
                "unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ("STRING", "STRING", "INT", "INT", "BOOLEAN")
    RETURN_NAMES = (
        "positive_prompt",
        "negative_prompt",
        "cycle_position",
        "execution_count",
        "llm_ran",
    )
    FUNCTION = "process"
    CATEGORY = "Power Pack"

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        return float("nan")

    @classmethod
    def _get_state(cls, unique_id):
        key = str(unique_id)
        if key not in cls._STATE:
            cls._STATE[key] = {
                "run_index": 0,
                "positive": "",
                "negative": "",
                "has_positive": False,
                "has_negative": False,
            }
        return cls._STATE[key]

    @staticmethod
    def _normalize_reuse_count(reuse_count):
        try:
            value = int(reuse_count)
        except Exception:
            value = 1
        return max(1, value)

    def _should_refresh(self, state, reuse_count, reset_cache):
        reuse_count = self._normalize_reuse_count(reuse_count)
        if bool(reset_cache):
            return True
        if not state.get("has_positive", False):
            return True
        return (int(state.get("run_index", 0)) % reuse_count) == 0

    def check_lazy_status(
        self,
        positive_new=None,
        reuse_count=2,
        reset_cache=False,
        negative_new=None,
        unique_id=None,
        **kwargs,
    ):
        state = self._get_state(unique_id)
        if not self._should_refresh(state, reuse_count, reset_cache):
            return []

        needs = ["positive_new"]

        if ("negative_new" in kwargs) or (negative_new is not None):
            needs.append("negative_new")

        return needs

    def process(
        self,
        positive_new,
        reuse_count,
        reset_cache,
        negative_new=None,
        unique_id=None,
    ):
        state = self._get_state(unique_id)
        reuse_count = self._normalize_reuse_count(reuse_count)

        if bool(reset_cache):
            state["run_index"] = 0
            state["positive"] = ""
            state["negative"] = ""
            state["has_positive"] = False
            state["has_negative"] = False

        should_refresh = self._should_refresh(state, reuse_count, False)
        llm_ran = False

        if should_refresh:
            if positive_new is None:
                if not state.get("has_positive", False):
                    raise ValueError(
                        "Power Prompt Reuse Controller expected a fresh "
                        "positive prompt but none was provided."
                    )
            else:
                state["positive"] = str(positive_new)
                state["has_positive"] = True
                llm_ran = True

            if negative_new is not None:
                state["negative"] = str(negative_new)
                state["has_negative"] = True

        positive_out = state["positive"] if state.get("has_positive", False) else ""
        negative_out = state["negative"] if state.get("has_negative", False) else ""
        cycle_position = (int(state.get("run_index", 0)) % reuse_count) + 1
        execution_count = int(state.get("run_index", 0)) + 1
        state["run_index"] = execution_count

        return (
            positive_out,
            negative_out,
            cycle_position,
            execution_count,
            llm_ran,
        )


class PowerPackLLMReuseGate:
    """
    Stateful execution gate for LLM Text Processor nodes.

    Connect enable_processing to the LLM Text Processor's converted BOOLEAN
    input. On refresh runs it outputs True; on reuse runs it outputs False.
    The KingManiya LLM Text Processor then skips llama.cpp execution and
    returns its raw prompt immediately, avoiding the expensive model call.
    """

    _STATE = {}

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "reuse_count": (
                    "INT",
                    {
                        "default": 2,
                        "min": 1,
                        "max": 1000000,
                        "step": 1,
                    },
                ),
                "reset_counter": (
                    "BOOLEAN",
                    {
                        "default": False,
                        "label_on": "reset this run",
                        "label_off": "keep counting",
                    },
                ),
            },
            "hidden": {
                "unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ("BOOLEAN", "BOOLEAN", "INT", "INT")
    RETURN_NAMES = (
        "enable_processing",
        "refresh_prompt",
        "cycle_position",
        "execution_count",
    )
    FUNCTION = "gate"
    CATEGORY = "Power Pack"

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # Force this controller to execute once for every queued workflow run.
        return float("nan")

    @classmethod
    def _state(cls, unique_id):
        key = str(unique_id)
        if key not in cls._STATE:
            cls._STATE[key] = {"run_index": 0}
        return cls._STATE[key]

    def gate(self, reuse_count, reset_counter=False, unique_id=None):
        try:
            reuse_count = max(1, int(reuse_count))
        except Exception:
            reuse_count = 1

        state = self._state(unique_id)
        if bool(reset_counter):
            state["run_index"] = 0

        run_index = int(state.get("run_index", 0))
        refresh = (run_index % reuse_count) == 0
        cycle_position = (run_index % reuse_count) + 1
        execution_count = run_index + 1
        state["run_index"] = execution_count

        print(
            f"[Power Pack] LLM Reuse Gate run={execution_count} "
            f"cycle={cycle_position}/{reuse_count} refresh={refresh}"
        )

        return (refresh, refresh, cycle_position, execution_count)


class PowerPackPromptReuseCacheV2:
    """
    Cache the expensive LLM response and ignore the LLM node's cheap raw-prompt
    passthrough on reuse runs. Pair with Power LLM Reuse Gate.
    """

    _STATE = {}

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "positive_new": (
                    "STRING",
                    {
                        "default": "",
                        "multiline": True,
                        "forceInput": True,
                    },
                ),
                "refresh_prompt": (
                    "BOOLEAN",
                    {
                        "default": True,
                        "forceInput": True,
                    },
                ),
                "reset_cache": (
                    "BOOLEAN",
                    {
                        "default": False,
                        "label_on": "reset",
                        "label_off": "keep",
                    },
                ),
            },
            "optional": {
                "negative_new": (
                    "STRING",
                    {
                        "default": "",
                        "multiline": True,
                        "forceInput": True,
                    },
                ),
            },
            "hidden": {
                "unique_id": "UNIQUE_ID",
            },
        }

    RETURN_TYPES = ("STRING", "STRING", "BOOLEAN")
    RETURN_NAMES = ("positive_prompt", "negative_prompt", "used_new_prompt")
    FUNCTION = "cache"
    CATEGORY = "Power Pack"

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # Must execute each run so it can choose new vs cached text.
        return float("nan")

    @classmethod
    def _state(cls, unique_id):
        key = str(unique_id)
        if key not in cls._STATE:
            cls._STATE[key] = {
                "positive": "",
                "negative": "",
                "has_positive": False,
                "has_negative": False,
            }
        return cls._STATE[key]

    def cache(
        self,
        positive_new,
        refresh_prompt,
        reset_cache=False,
        negative_new=None,
        unique_id=None,
    ):
        state = self._state(unique_id)

        if bool(reset_cache):
            state.update({
                "positive": "",
                "negative": "",
                "has_positive": False,
                "has_negative": False,
            })

        use_new = bool(refresh_prompt) or not state.get("has_positive", False)

        if use_new:
            state["positive"] = str(positive_new or "")
            state["has_positive"] = True

            if negative_new is not None:
                state["negative"] = str(negative_new or "")
                state["has_negative"] = True
            elif bool(reset_cache):
                state["negative"] = ""
                state["has_negative"] = False

        positive_out = state["positive"]
        negative_out = state["negative"] if state.get("has_negative", False) else ""

        print(
            f"[Power Pack] Prompt Reuse Cache refresh={bool(refresh_prompt)} "
            f"used_new={use_new}"
        )

        return (positive_out, negative_out, use_new)


NODE_CLASS_MAPPINGS = {
    "PowerPack_MultiLoraLoader_v1": PowerPackMultiLoraLoaderV1,
    "PowerPack_MultiLoraLoader_v2": PowerPackMultiLoraLoaderV2Compatibility,
    "PowerPack_FastGroupsBypasser_v1": PowerPackFastGroupsBypasser,
    "PowerPack_MultiGroupSelector_v1": PowerPackMultiGroupSelectorLegacy,
    "PowerPack_MultiGroupSelector_v2": PowerPackMultiGroupSelectorV2,
    "PowerPack_OutputRouter_v1": PowerPackOutputRouter,
    "PowerPack_PromptReuseController_v1": PowerPackPromptReuseController,
    "PowerPack_LLMReuseGate_v1": PowerPackLLMReuseGate,
    "PowerPack_PromptReuseCache_v2": PowerPackPromptReuseCacheV2,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "PowerPack_MultiLoraLoader_v1": "Power Multi LoRA Loader",
    "PowerPack_MultiLoraLoader_v2": (
        "Power Multi LoRA Loader (Legacy V2)"
    ),
    "PowerPack_FastGroupsBypasser_v1": "Power Fast Groups Bypasser",
    "PowerPack_MultiGroupSelector_v1": "Power Multi Group Selector (Legacy)",
    "PowerPack_MultiGroupSelector_v2": "Power Multi Group Selector",
    "PowerPack_OutputRouter_v1": "Power Output Router",
    "PowerPack_PromptReuseController_v1": "Power Prompt Reuse Controller (Legacy Lazy)",
    "PowerPack_LLMReuseGate_v1": "Power LLM Reuse Gate",
    "PowerPack_PromptReuseCache_v2": "Power Prompt Reuse Cache",
}

WEB_DIRECTORY = "./web"

__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "WEB_DIRECTORY",
]
