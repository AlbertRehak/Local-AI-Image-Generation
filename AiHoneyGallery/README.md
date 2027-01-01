# AiHoneyGallery 2.2.2

**Test build — not the official release.**

Browse any photo or video folder on your PC from a phone, tablet or another computer. Share over Wi-Fi or the internet. ComfyUI is optional.

## Start

1. Install Python 3.9+ with pip if needed. Extract the gallery outside your photo folder.
2. Run `Start Gallery.bat`, choose your folder and enable LAN access for other devices on trusted Wi-Fi.
3. Open the displayed address on your device. Keep the host running.

For internet access, run `Share Gallery.bat` instead, enable visitor sharing if desired, and send the link and four-digit code separately. No Cloudflare account or router changes are needed.

## Gallery

- Switch galleries with the selector at the top. New photos appear automatically.
- Tap to preview, swipe to navigate and pinch to zoom.
- Open the three-line menu to share photos, stop sharing, or download.
- **Share:** select photos from your device and give the gallery a name. Participants can view it immediately as photos arrive.
- **Stop sharing:** remove a gallery you created from every participant's gallery list.
- **Download gallery:** save a temporary gallery as a ZIP.
- **Download selected:** tap the photos or videos you want, then download them as a ZIP. Works in the main gallery too.

Shared photos are temporary and are removed from the host when you stop sharing or end the host session with Ctrl+C. If the host is forcibly terminated, leftovers are removed at the next launch. Saved downloads remain on the receiving device. Main gallery files are never deleted.

Uploads support JPEG, PNG, WebP, GIF, BMP and AVIF (up to 50 MB each). HEIC and video uploads are not supported. Visitors can download originals and their embedded metadata. LAN access has no password; use trusted Wi-Fi.

## Update or uninstall

- **Update:** stop the gallery, run `Update Gallery.bat` and choose the new ZIP.
- **Uninstall:** use `Uninstall Gallery.bat`. Your main photos and saved downloads stay intact.
- **Storage:** use `Manage Storage.bat` to manage thumbnail caches and abandoned temporary sessions.

Settings and main-gallery thumbnails stay in LocalAppData between updates. Dependencies stay in the application folder on Windows.

## Linux and macOS

Install Pillow and run `python gallery_server.py --setup`. FFmpeg enables video previews, and cloudflared enables internet sharing with `python gallery_server.py --share`.
