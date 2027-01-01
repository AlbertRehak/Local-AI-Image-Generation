# AiHoneyGallery 2.1

Browse ComfyUI photos and videos from your phone, tablet or PC. The grid loads visible thumbnails first, then preloads two screens ahead and one behind. Reverse direction and the priority flips.

## Windows

1. Extract the gallery outside your output folder. You need Python 3.9+ with pip.
2. Run `Start Gallery.bat` and select your ComfyUI installation or output folder. The launcher installs missing preview packages in `.gallery-packages` inside the gallery folder.
3. For phone or tablet access, enable LAN sharing and open the printed address on the same Wi-Fi. Leave the console open.

**LAN access has no password.** Use a trusted private network. Run `Configure Gallery.bat` to change folders or disable LAN sharing.

## Updates

Stop the server. If upgrading from ComfyGallery, rename the existing app folder to `AiHoneyGallery`. Copy the new folder’s contents over the old files, restart and reload the browser. This keeps local packages in one place. If prompted, select the same output folder to reuse its previews.

## Viewer

Swipe to bring the next photo into view. Pinch up to 8× or double-tap for 2.5×. Drag to pan, then tap **Fit** or double-tap to resume swiping. The viewer preloads both neighbouring photos and retries incomplete downloads twice. Videos load on selection.

## Temporary internet sharing (beta)

1. Run `Share Gallery.bat` instead of `Start Gallery.bat`. Check the folder and confirm with **Y**. LAN sharing can stay off.
2. Send colleagues the HTTPS link and the four-digit code separately. Everyone uses the same code.
3. Press **Ctrl+C** to stop. Restart sharing for a fresh link and code.

**Anyone with access can save originals**, including embedded prompts and workflows. New files and subfolders are included by default. To share a selection, use a separate folder. Viewers cannot upload, change or delete files through the gallery.

Five wrong guesses pause sign-ins for one minute. After 20 across all visitors, new sign-ins stay locked until restart.

Windows checks the official cloudflared release and downloads the helper only when missing or outdated. It verifies the SHA-256 checksum and replaces the same executable in the user data folder. Sharing runs it as a temporary process. No service, Cloudflare account or router setup is required. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) handle the HTTPS traffic and are intended for temporary testing.

## Storage

**10,000 photos averaging 2 MB each** use about **225 MB of extra thumbnail storage** at 320 px. Detail and thumbnail dimensions determine the actual size.

Settings, thumbnail databases and the optional Windows tunnel helper live in `%LOCALAPPDATA%\AiHoneyGallery`. Existing installations keep using `%LOCALAPPDATA%\ComfyGallery`.

Each output folder has one database across versions. A successful scan removes outdated previews. SQLite reuses freed space. Switching folders keeps the previous cache for later.

Stop the gallery and run `Manage Storage.bat` to see disk usage, compact the current database, clear other folders’ previews or remove the tunnel helper.

## Linux and macOS

Install Pillow in a virtual environment and optionally FFmpeg for video previews. Run `python gallery_server.py --setup`. Data lives under `~/.cache/AiHoneyGallery` or the existing `~/.cache/ComfyGallery`. Use `python storage.py` for storage controls. For sharing, install cloudflared and run `python gallery_server.py --share`.

## Versions

**2.0** introduced continuous scrolling and cached thumbnails. **2.1** adds pinch zoom, animated swipes, download recovery, storage controls and temporary sharing under the new AiHoneyGallery name.
