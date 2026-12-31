# LLM Text Processor + Prompt Reuse 1.0

A local vision-language prompt cache to reduce repeated inference during image or video generation.

Install KingManiya's compatible [ComfyUI-LLM-text-processor](https://github.com/KingManiya/ComfyUI-LLM-text-processor) first (the wrapper targeted its 1.3.0 node interface with RESPONSE, REASONING and PERF string outputs). Install this whole directory under `ComfyUI/custom_nodes`, restart and reload the UI. No additional pip installs are required by the wrapper itself.

## Use

In a copy of your workflow, add **AiHoney LLM Text Processor + Prompt Reuse** in place of the ordinary LLM Text Processor. Use the same model, prompt, image, optional vision projector and downstream wiring. Keep enable_processing on. The node exposes the original inputs and outputs, plus:

- `period` — total executions per caption including the first. With 4, runs 1 and 5 generate fresh text; intervening runs reuse it.
- `refresh_id` — increment manually when you want a fresh prompt immediately.
- `cache_status` — monitor FRESH/REUSED and position in the cycle.

Changing the input image pixels, prompt, model, projector, system preset selection or generation options refreshes the cache. Changes to preset file modification time and size are detected when the dependency provides its path helper. Seed changes deliberately do not invalidate the cache; the current seed is used on the next fresh run. The downstream sampler still gets its own seed. Disabling processing passes raw text through and discards the previous cache entry.

## Difference from using a conventional text processor

Ordinary LLM calls can be costly on a GPU shared with a diffusion model. Reusing the actual caption skips the expensive inference on intervening executions while allowing independent image seeds, LoRAs and sampling. Unlike the older gate/cache pair, this wrapper checks the input signature itself, including image pixels.

Up to 64 most recent entries are retained in process RAM, keyed by workflow and node ID. API requests without workflow IDs can share slots with matching node IDs. The cache is cleared on restart; it stores only hashes and text outputs. No image tensor is retained and nothing is saved to disk by the wrapper. PERF on reuse is the original inference's data. Output files or saved workflows may separately include private prompts.

This wrapper was tested with simulated processor calls; verify compatibility with your installed extension before relying on it in large jobs.
