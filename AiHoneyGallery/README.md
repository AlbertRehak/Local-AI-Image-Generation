# AiHoneyGallery 2.1.2

Turn any photo or video folder on your PC into a gallery you can browse from your phone or tablet. Share it over Wi-Fi or send a temporary link and four-digit code. ComfyUI is optional.

The gallery loads visible thumbnails first, then preloads two screens ahead and one behind as you scroll.

**On Windows, everything the gallery downloads stays in its own folder.** That includes Pillow, imageio-ffmpeg and the optional Cloudflare helper. Nothing runs in the background after you stop the gallery. Settings and thumbnails stay in LocalAppData so updates can reuse them.

## Start on Windows

1. Install Python 3.9+ with pip if needed. Extract the gallery outside your photo folder.
2. Run `Start Gallery.bat` and choose the folder you want to share. For ComfyUI, select the installation folder to find its output automatically.
3. For mobile access, enable LAN sharing and open the printed address on the same Wi-Fi. Leave the window open.

LAN access has no password. Use trusted Wi-Fi. Run `Configure Gallery.bat` to change folders or turn LAN access off.

Tap a photo to see its preview while the original loads. Neighbouring photos load next. Swipe between photos. Pinch to zoom up to 8× and drag to pan. Double-tap to zoom in or back out.

## Share online (beta)

Run `Share Gallery.bat` instead of `Start Gallery.bat`, check the folder and press **Y**. Send the link and four-digit code separately. Everyone uses the same code. Press **Ctrl+C** to end the session.

Sharing uses Cloudflare. No account or router changes are needed. **Visitors can save originals**, including embedded prompts and workflows. New files and subfolders are included by default. To share a selection, use a separate folder.

## Update or uninstall

- **Update** — Stop the gallery. Run `Update Gallery.bat`, select the new ZIP and confirm. Your settings, thumbnails and downloads stay in place. If your old version has no updater, copy the new gallery files over the old ones once.
- **Uninstall** — Close all gallery windows. Run `Uninstall Gallery.bat` and confirm. It removes shared settings and thumbnails first, then this copy of the app. Your photos and videos stay where they are.
- **Storage** — Run `Manage Storage.bat` to see disk usage and clear unused caches. Allow about **225 MB** for 10,000 photos averaging 2 MB each.

## Linux and macOS

Install Pillow in a virtual environment and run `python gallery_server.py --setup`. Install FFmpeg for video previews and cloudflared for `python gallery_server.py --share`. Run `python storage.py` to see the data folder and disk usage.
