# AiHoney LLM Text Processor + Prompt Reuse

Write a short brief, supply a reference image or use both. A local LLM turns the input into a generation prompt following your system prompt. With a vision model and its matching projector, it can also describe the image.

For example, ask it to keep the pose and outfit from a photo while writing the lighting and framing in your preferred style. Queue several seeds to compare the results with the wording held fixed.

## One node instead of three

This node wraps [KingManiya’s LLM Text Processor](https://github.com/KingManiya/ComfyUI-LLM-text-processor) and incorporates the functions of Power Pack’s [Reuse Gate and Prompt Reuse Cache](../ComfyUI-Power-Pack/). It keeps the last response in RAM and checks whether the inputs have changed before reusing it.

## Setup

1. Install KingManiya’s processor and [install](../) `AiHoney-Prompt-Reuse`. The wrapper targets the processor’s 1.3.0 interface. Power Pack is optional.
2. Add **AiHoney LLM Text Processor + Prompt Reuse**. Select the local model and system prompt. For image input, also select the matching `mmproj` and connect the image.
3. Leave `enable_processing` on and connect `RESPONSE` to your text encoder. Preview `cache_status` to see which jobs ran the LLM.

## Reusing a prompt

Set `period` to **4** and queue eight separate jobs. With unchanged inputs, the LLM runs on jobs **1 and 5**. The other six reuse the cached prompt. Each job can still use a different sampler seed.

The counter advances once per node execution. Four images in a single latent batch count as one execution.

- Change the image pixels, brief, system preset, model, projector or generation settings to refresh automatically. Seed changes alone keep the cached text.
- Increment `refresh_id` for fresh wording or after replacing a model or preset file in place. Set `period` to 1 to run the LLM every time.
- Restarting ComfyUI clears the cache. It holds up to 64 entries keyed by workflow and node ID. API clients without workflow IDs can share a cache entry if they reuse a node ID.
