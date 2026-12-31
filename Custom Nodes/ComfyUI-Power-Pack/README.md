# ComfyUI Power Pack 1.21

General-purpose controls for complex ComfyUI graphs. Install the entire package directory into `custom_nodes`, restart ComfyUI and hard-refresh all ComfyUI tabs. Requires an existing ComfyUI installation. No extra pip dependencies.

## Nodes

- **Power Multi LoRA Loader** — connects MODEL and CLIP like a stock loader, but supports multiple enabled models in a compact stack. Use Add multiple LoRAs, set weights, and save named presets. The master button sets all row enable flags; it does not restore an individual previous selection. Presets are part of the workflow.
- **Power Fast Groups Bypasser** — toggles groups and stores named group-state presets in the workflow. A group created after saving a preset is left unchanged when applying it.
- **Power Multi Group Selector** — select alternative groups and cycle between them. Changes occur on explicit user action; no timer continually enforces the selection. Overlapping groups are rejected.
- **Power Output Router** — routes an input value to one of 16 outputs. Current ComfyUI versions use execution blockers on other outputs where available; the fallback returns empty values.
- **Power LLM Reuse Gate** and **Power Prompt Reuse Cache** — reuse a prompt across separately queued jobs. Intended for LLM processors exposing an enable/disable processing input.

### Reuse Gate wiring

Convert the KingManiya LLM Text Processor's `enable_processing` widget to an input. Connect:

- Gate `enable_processing` → Processor `enable_processing`
- Processor `RESPONSE` → Cache `positive_new`
- Gate `refresh_prompt` → Cache `refresh_prompt`
- Cache `positive_prompt` → downstream encoder

An optional second processor supplies `negative_new`. With reuse count 4 the processor runs on jobs 1, 5, 9 and so on. The other jobs use its cheap passthrough while the cache forwards the previous generated string. Keep normal downstream batch sizes. Reset the counter when needed. State is in process memory; this original gate/cache design keys by node ID, so reset after switching between workflows or use the newer input-aware wrapper package.

### Version notes

- 1.0–1.19 developed the loader, preset handling, group controls and router, including compatibility fixes for canvas widgets.
- 1.20 added a lazy prompt reuse controller. It remains available for compatibility but some ComfyUI scheduling paths can still run an upstream node before the lazy controller.
- 1.21 adds the explicit gate/cache pair.
- The previous LoRA loader and group selector internal node types remain executable for existing workflows; use the current visible nodes when creating a new workflow.

The package's startup script removes stale versioned frontend scripts only in its own web directory. Replace the whole package when upgrading. Original workflows should be backed up first. Some frontend widget lifecycle code is adapted from rgthree-comfy, see the third-party license notice.
