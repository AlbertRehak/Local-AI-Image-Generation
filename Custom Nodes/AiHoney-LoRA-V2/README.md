# Power Multi LoRA Loader V2 (AiHoney)

V2 adds automatic stack import to the [original Power Multi LoRA Loader](../ComfyUI-Power-Pack/). Give it a screenshot of a resource list and local OCR reads the LoRA names and weights. It matches them to installed files, enables the stack and applies the weights.

You can also import a generated image with embedded ComfyUI metadata or paste text such as `<lora:StudioLight:0.75>`. A plain photo needs readable resource text or metadata to identify the LoRAs.

## Setup

1. [Install](../) `AiHoney-LoRA-V2`. It runs independently of Power Pack. ComfyUI's Python environment needs Pillow.
2. Connect MODEL and CLIP as you would with a standard LoRA loader. Bypass the old loader if it applies the same stack.
3. For screenshots, run **Import → Test OCR**. Windows uses PowerShell and Windows OCR with an installed language pack. On Linux, install Tesseract with English data and add it to PATH.

## Import a stack

- Crop the screenshot to include the names, versions and weights. Choose **Import** and select a PNG, JPEG or WebP up to 16 MB and 24 megapixels.
- Matches apply immediately. Existing rows keep their order and new rows append. Once a match is found, unmatched rows switch off. **Undo import** restores the previous stack.
- For a renamed file, select its local equivalent and tap **Use & remember**. Mappings and defaults stay in that browser. Save the workflow to keep the stack and presets.

Imported weights override saved defaults. If neither exists, the weight is 1.0. Connect the optional `triggers` output to your prompt to include trigger words from active LoRAs. Set them in **Settings** or add `(t keyword)` to a filename.

Screenshots are processed on the ComfyUI host. Anyone with access to that server can use its OCR endpoint.
