# Custom nodes

| Node | What it does | When to use it |
| --- | --- | --- |
| [Power Multi LoRA Loader](ComfyUI-Power-Pack/) | Adjust multiple LoRAs in one stack and save named presets with the workflow. | Switch between combinations without rebuilding a chain of loaders. |
| [Power Multi LoRA Loader V2 (AiHoney)](AiHoney-LoRA-V2/) | Extends the original loader with local screenshot OCR and metadata import. Automatically matches installed LoRAs, applies weights and outputs trigger words. | Recreate a stack from a shared image or resource list. Teach it renamed files once. |
| [Power Fast Groups Bypasser](ComfyUI-Power-Pack/) | Save which groups are active and restore the whole selection in one step. | Switch between a quick preview and a full render with detailing and upscaling. |
| [Power Multi Group Selector](ComfyUI-Power-Pack/) | Enable one of several groups and bypass the others. | Compare samplers or models without accidentally running both branches. |
| [Power Output Router](ComfyUI-Power-Pack/) | Send one input to any of 16 outputs. The menu shows connected node names. | Switch where a result goes without moving cables. |
| [Power LLM Reuse Gate + Power Prompt Reuse Cache](ComfyUI-Power-Pack/) | Two nodes tell an existing processor when to run and pass its previous prompt through between runs. | Keep an existing processor wired in and run it once every few jobs. |
| [AiHoney LLM Text Processor + Prompt Reuse](AiHoney-Prompt-Reuse/) | Combines the processor, gate and cache in one node. A local vision model can describe an image and write a prompt in your style. | Queue variations with different seeds. Changing the reference image or instructions starts a fresh prompt automatically. |

## Install

1. Extract the repository ZIP. Copy the package folders you want into `ComfyUI/custom_nodes/`. Each package should have its own `__init__.py` directly inside.
2. Restart ComfyUI and reload the browser. Search for the node by name.

The two AiHoney packages work independently of Power Pack. The [LLM node](AiHoney-Prompt-Reuse/) requires KingManiya's processor. For screenshot recognition, see [OCR setup](AiHoney-LoRA-V2/).
