# ComfyGallery 2.0

A lightweight LAN photo and video gallery for locally generated ComfyUI outputs. Browse from a browser on the PC, phone or tablet without importing or moving original files.

## Windows quick start

1. Download this repository using **Code → Download ZIP**, then extract it somewhere outside ComfyUI's output directory.
2. Install Python 3.9 or later if needed (Python 3.12 recommended). The standard Windows installer can add Python to PATH and includes pip.
3. Double-click `Start Gallery.bat`. On first use the launcher installs Pillow and optional FFmpeg support in the gallery's own dependency directory if needed. ComfyUI's Python environment is unchanged.
4. Choose the ComfyUI root, Windows portable install directory, or the actual generated-image output directory. The setup checks common `ComfyUI/output` and `output` layouts and asks you to confirm the detected folder. For a custom ComfyUI output path, select it directly. Enable LAN access when asked if you intend to use another device.
5. Keep the console window open. On the same trusted private network, open the printed LAN address on your phone or tablet. On the PC use the printed localhost address. If Windows Firewall prompts, allow access on private networks only.

To change the folder or LAN access, close the server and run `Configure Gallery.bat`. Alternatively use `python gallery_server.py --setup`. On Linux/macOS, install Pillow in a local virtual environment and optionally install FFmpeg or imageio-ffmpeg before running that command.

## Browsing

Scroll continuously through the newest-first grid. Tap an item for its original resolution or video playback. Swipe horizontally in the viewer or use the arrow buttons/keyboard. The first run builds thumbnails in the background. Visible tiles receive priority even while the cache is being built.

## Version notes

- **1.0 (historical, not included)** — basic local browser, full-size image requests in the grid, manual pagination and periodic directory scans.
- **2.0 (current)** — small persistent JPEG thumbnails, virtual scrolling, look-ahead loading, background index, video preview frames, scroll position preservation and original-resolution viewer. This public build adds guided local setup and keeps machine-specific settings outside the repository.

In a local synthetic test at 10,028 files, 28 previews occupied roughly 604 KB versus 64.5 MB for their source files. Cached jumps took roughly 65–91 ms in the test browser. Real mobile/Wi-Fi results depend on the machine, network and photo collection.

## Storage and privacy

- Settings and thumbnail database reside in `%LOCALAPPDATA%/ComfyGallery` on Windows, or `~/.cache/ComfyGallery` on other platforms. No personal folder paths are embedded in the repository.
- The settings file is `settings.json`. Close the gallery before editing it. Default preview edge is 320 pixels. Use 224 for smaller cache size. Changing this setting builds new previews. At 100,000 typical images a 320px cache may occupy a few GB; image complexity affects size.
- Preview files are stored in SQLite and reused across restarts. To clear them, stop the gallery and remove the relevant `.sqlite3` database and its matching `-wal` / `-shm` files if present. The original images are never edited.
- The first-run default is local-only. LAN access has **no login/authentication** and exposes thumbnails and originals to devices that can reach the server. Use trusted Wi-Fi only; never port-forward it to the internet.
- Failed or unsupported video previews still allow opening the original media where the browser supports the codec. If FFmpeg setup fails, deleting the generated `.skip-video-install` marker allows another attempt.
- `refresh_seconds` controls the background scan interval. Increase it on slow drives. The scanner skips symbolic links and Windows junctions. The browser may cache thumbnails for a day.

For updates, download a fresh copy. The external settings and thumbnail database will be reused. Keep only one server running on the configured port.
