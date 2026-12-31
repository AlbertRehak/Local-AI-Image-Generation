# ComfyUI Power Pack 1.21

[Install](../) `ComfyUI-Power-Pack` to manage LoRA stacks, switch branches and reuse prompts. No extra Python packages are required. When upgrading, replace the package folder and reload your ComfyUI tabs.

## Power Multi LoRA Loader

Connect MODEL and CLIP, choose **Add multiple LoRAs**, adjust the weights and save the stack as a named preset. Presets travel with the workflow. **Enable all LoRAs** turns every row on. Save a preset first if you want to restore a mixed selection.

For automatic stack import from screenshots or image metadata, use the newer [Power Multi LoRA Loader V2 (AiHoney)](../AiHoney-LoRA-V2/).

## Switching branches

| Control | Example |
| --- | --- |
| **Power Fast Groups Bypasser** | Save a preview preset with detailing and upscaling off, then restore both stages with a final render preset. New groups are left alone. |
| **Power Multi Group Selector** | Choose several model branches and cycle through them one at a time. Groups must have no nodes in common. |
| **Power Output Router** | Connect one result to several destinations and choose which receives it. The menu lists connected node names for up to 16 routes. |

## Power LLM Reuse Gate + Power Prompt Reuse Cache

Use this pair to keep a separate LLM processor in your graph. For a single node that also detects changes to text and reference images, use [AiHoney LLM Text Processor + Prompt Reuse](../AiHoney-Prompt-Reuse/).

Convert KingManiya’s LLM Text Processor `enable_processing` widget to an input, then connect the following ports.

| From | To |
| --- | --- |
| Gate · `enable_processing` | Processor · `enable_processing` |
| Processor · `RESPONSE` | Cache · `positive_new` |
| Gate · `refresh_prompt` | Cache · `refresh_prompt` |
| Cache · `positive_prompt` | Text encoder |

With `reuse_count` set to 4, the gate enables inference on jobs 1, 5, 9 and so on. Between those jobs the cache supplies the previous response. Reset the counter when changing prompts or workflows because the pair tracks node IDs alone.

Version 1.21 introduced this pair. The older lazy controller remains for compatibility and can still trigger upstream inference.
