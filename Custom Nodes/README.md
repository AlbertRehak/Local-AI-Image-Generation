# Custom Nodes

## Installation

Download the repository as a ZIP and extract it. Shut down ComfyUI. Copy each desired package directory (not the whole Custom Nodes folder) into your ComfyUI installation's `custom_nodes` directory. For example, `ComfyUI/custom_nodes/ComfyUI-Power-Pack/__init__.py` should exist directly at that level.

Restart ComfyUI and reload the browser. Node packages can be used independently, with the prerequisites in each README. If upgrading a package, back up workflows and replace the old package directory instead of combining multiple releases. Never install two copies of the same internal node type.

## What the nodes add

| Package or node | Typical workflow | Improvement over ordinary controls |
| --- | --- | --- |
| Power Multi LoRA Loader | Maintain a bank of LoRAs | Compact rows, searchable multiple selection, saved workflow presets, batch enable/disable |
| Fast Groups Bypasser | Switch workflow stages on/off | Group presets saved in the workflow, stable IDs |
| Multi Group Selector | Choose alternative model or processing branches | Mutually exclusive group selection, explicit switching, overlap protection |
| Output Router | Direct a value into one of up to 16 output branches | Single selection, uses ComfyUI execution blocking on inactive outputs when available |
| LLM Reuse Gate + Cache | Generate multiple images or videos from one caption | Skips expensive LLM inference between refresh runs for supported processors |
| LoRA Loader V2 | Reproduce an existing LoRA stack | Reads available metadata or screenshot text, matches names against installed LoRAs, saves mappings and trigger defaults |
| LLM Text Processor + Prompt Reuse | Generate several independent jobs with one local vision-language caption | Combines processing and caching in one node, with input-change detection |

These are workflow conveniences. The LoRA loaders use ComfyUI's normal model loading operations. They do not change the mathematical LoRA method, automatically identify weights from visual style, or guarantee a quality improvement. Prompt caching saves repeat text inference, while each image/video generation still runs normally. Group controls depend on ComfyUI's frontend behavior.

## Dependencies and testing

- Power Pack uses ComfyUI's Python and browser APIs.
- LoRA V2 uses Pillow, Windows OCR or local Tesseract for screenshot text. Embedded image metadata and pasted text can be read separately.
- The prompt reuse wrapper requires the compatible KingManiya LLM Text Processor extension.
- Reviewed and smoke-tested with simulated ComfyUI node classes; compatibility with every recent frontend and Windows/mobile OCR configuration is not guaranteed.
- User settings, workflow snapshots and prompt text can themselves contain personal information. Review a workflow or output metadata before sharing it.
