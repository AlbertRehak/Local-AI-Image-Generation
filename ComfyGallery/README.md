# ComfyGallery 2.0

Browse your ComfyUI output folder from a phone, tablet or PC over local Wi-Fi. New images and videos appear automatically without losing your place in the grid.

**How scrolling stays fast.** The gallery loads visible thumbnails first, then preloads roughly two screens ahead and one behind. Reverse direction and the priority flips. Only nearby tiles stay on the page. Opening a tile loads the original file.

## Windows setup

1. Download the repository via **Code → Download ZIP** and extract it outside your output folder.
2. Run `Start Gallery.bat`. You need Python 3.9+ with pip. The launcher installs missing preview dependencies locally on first use.
3. Choose your ComfyUI folder, portable installation or custom output directory. Confirm the detected folder.
4. For phone or tablet access, enable LAN sharing and open the printed address on the same Wi-Fi. Keep the console open.

**LAN sharing has no password.** Anyone who can reach the server can download originals. Use a trusted private network and allow only the private firewall profile.

To change the folder or sharing mode, stop the server and run `Configure Gallery.bat`.

## Thumbnail cache

The first run builds previews in the background. You can browse immediately after indexing. Previews survive restarts.

**10,000 photos at 2 MB each** take up 20 GB of originals and an estimated **225 MB of extra cache** at the default 320 px. Preview dimensions and image detail determine cache size, so doubling the original file size needn't double the cache.

Windows stores the cache and `settings.json` in `%LOCALAPPDATA%\ComfyGallery`. Stop the server before editing settings. Set `thumbnail_px` to `224` for smaller previews or increase `refresh_seconds` to scan less often.

## Linux and macOS

Install Pillow in a virtual environment and optionally FFmpeg for video previews. Run `python gallery_server.py --setup` from this folder. Settings and previews default to `~/.cache/ComfyGallery`.

## Versions

**V1** loaded full images in pages. **V2** adds continuous scrolling, directional preloading, cached image and video previews, and background indexing. Only V2 is included.
