# Power Multi LoRA Loader V2 (2.0 beta 2, public build)

A standalone multi-LoRA loader optimised for local libraries and touch-screen workflows.

## Installation

Copy the whole directory into `ComfyUI/custom_nodes`. Restart ComfyUI and refresh all browser tabs. Search for **Power Multi LoRA Loader V2 (AiHoney)**. Connect MODEL and CLIP like an ordinary LoRA loader. The extra STRING output `triggers` is optional and can feed your existing prompt concatenation path. Bypass or remove any loader that would apply the same stack twice.

Pillow is required in the Python environment running ComfyUI. For OCR, Windows uses the installed Windows OCR language resources and PowerShell. On Linux, install Tesseract (including suitable language data) and put it on PATH. Use **Import → Test OCR** to check recognition. No external OCR service or online model download is involved.

## Import and match

Open Import, choose a screenshot/file, paste text or use an image containing supported workflow metadata. Screenshot OCR reads visible text in a resource list, preferably cropped to names and weights. Accepts JPEG, PNG and WebP up to 16 MB and 24 megapixels. Some embedded ComfyUI PNG metadata, simple JSON resources, tags such as `<lora:filename:0.75>`, and plain resource names are supported.

The loader never infers exact LoRAs from pixels alone. It matches extracted names to local files. Confident matches enable existing rows in their current order, new matches append, unmatched rows switch off when at least one match exists. If nothing matches, the stack remains untouched until a match is confirmed. Review the import and choose actual filenames when necessary. Saved mappings and per-file weight/trigger defaults can be edited in Settings. Explicit imported weights take precedence. Without a weight, a saved default is used, otherwise 1.0. Filename triggers such as `(t keyword)` or `(Trigger=words)` can be detected; saved defaults can override them.

Mappings and defaults reside in localStorage in the browser, separately for each browser and ComfyUI origin. Workflow rows and named presets travel with the saved workflow. The public package intentionally ships with no private preset catalogue.

## Difference from a standard LoRA loader

- Multi-select, compact rows and workflow presets reduce repeated manual setup.
- Resource imports reduce typing when recreating an existing stack.
- Explicit name mappings handle renamed local files and uncertain OCR matches.
- Optional trigger output combines active nonzero rows.
- Does not resolve web IDs, download LoRAs, or guarantee exact reconstruction of branching workflows.

## Security and limitations

OCR runs locally, with a loopback worker protected by a random process token. The frontend calls a route on the existing ComfyUI server, so anyone with appropriate access to that instance can use the endpoint. ComfyUI should be reachable only from trusted networks. OCR inputs are temporarily written as a PNG and then removed. The public release contains no personal model names, weights, defaults, screenshots or metadata samples. Workflow files may contain user-entered names and prompts.

This is a beta. Browser interaction and OCR were tested using mocked controls and local Tesseract during development. A complete Windows OCR/Safari/ComfyUI combination still needs live testing. The widget lifecycle incorporates code adapted from rgthree-comfy; see the bundled notice.
