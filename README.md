# Local AI Image Generation

A collection of small local tools for ComfyUI. The goal is to make large personal image libraries easier to browse, and complex generation workflows easier to configure and reuse.

| Project | Version | Purpose |
| --- | --- | --- |
| [ComfyGallery](ComfyGallery/) | 2.0 | Fast local photo/video streaming with a persistent preview cache |
| [ComfyUI Power Pack](Custom%20Nodes/ComfyUI-Power-Pack/) | 1.21 | Multi-LoRA controls, group presets, routing and prompt reuse |
| [Power Multi LoRA Loader V2](Custom%20Nodes/AiHoney-LoRA-V2/) | 2.0 beta 2 public build | Screenshot/metadata import, saved LoRA mappings, defaults and trigger output |
| [LLM Text Processor + Prompt Reuse](Custom%20Nodes/AiHoney-Prompt-Reuse/) | 1.0 | Reuse expensive local language model captions for multiple generation jobs |

Start with each project's README. The [Custom Nodes overview](Custom%20Nodes/) explains installation, use cases, comparisons and limitations. The gallery runs independently of ComfyUI. The nodes run inside an existing ComfyUI installation.

This repository contains source code and instructions only. Personal settings, model libraries, model weights, generation workflows with private content, prompts, screenshots, cached media and generated output files are deliberately excluded.

The node names and internal identifiers are preserved so public copies remain compatible with workflows using earlier builds. The LoRA V2 public build begins without a preloaded private profile catalogue. For gallery LAN use and the ComfyUI OCR endpoint, read the network access notes before enabling remote access.

These are independently developed utilities and are not official ComfyUI extensions. See [Third-party notices](THIRD_PARTY_NOTICES.md) for attribution.
