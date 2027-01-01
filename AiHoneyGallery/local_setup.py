"""First-run configuration. Machine-specific settings stay outside the checkout."""
import hashlib
import json
import os
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent / ".gallery-tools"
BASE = Path(os.getenv("LOCALAPPDATA") or Path.home() / ".cache")
DATA_DIR = BASE / "AiHoneyGallery"
# Keep the original data directory on upgrades, including its SQLite sidecars.
if not DATA_DIR.exists() and (BASE / "ComfyGallery").is_dir():
    DATA_DIR = BASE / "ComfyGallery"

def cache_path(root):
    key = hashlib.sha256(str(root).encode()).hexdigest()[:16]
    return DATA_DIR / (key + ".sqlite3")

SETTINGS = DATA_DIR / "settings.json"
DEFAULTS = {
    "folder": "",
    "port": 8765,
    "bind": "127.0.0.1",
    "refresh_seconds": 5,
    "recursive": True,
    "show_filenames": False,
    "thumbnail_px": 320,
}

def output_candidate(path):
    """Recognize common ComfyUI installation layouts, or accept a custom output folder."""
    path = Path(path).expanduser().resolve()
    for candidate in (path / "ComfyUI" / "output", path / "output"):
        if candidate.is_dir():
            return candidate
    if not path.is_dir():
        raise ValueError("The selected directory does not exist.")
    if (path / "main.py").is_file() or (path / "custom_nodes").is_dir():
        raise ValueError("No default output found. Select the configured output directory directly.")
    return path

def load_settings():
    settings = DEFAULTS.copy()
    if SETTINGS.exists():
        settings.update(json.loads(SETTINGS.read_text(encoding="utf-8-sig")))
    return settings

def configure():
    settings = load_settings()
    print("\nChoose the ComfyUI root, portable install directory, or output directory.")
    print("For a custom --output-directory, select that directory directly.")
    selected = ""
    if os.name == "nt":
        try:
            from tkinter import Tk, filedialog
            window = Tk()
            window.withdraw()
            try:
                selected = filedialog.askdirectory(title="Choose ComfyUI or its output directory")
            finally:
                window.destroy()
        except Exception:
            pass
    if not selected:
        selected = input("Folder path (leave empty to cancel): ").strip().strip('"')
    if not selected:
        raise SystemExit("Setup cancelled. Run Start Gallery.bat again to retry.")
    try:
        path = output_candidate(selected)
    except ValueError as exc:
        raise SystemExit(str(exc))
    print("Media folder:", path)
    if input("Use this directory? [Y/n] ").strip().lower() not in ("", "y", "yes"):
        raise SystemExit("Setup cancelled.")
    print("LAN access allows anyone on the reachable network to view/download your gallery and upload photos to received galleries.")
    lan = input("Enable access from other devices on trusted private Wi-Fi? [y/N] ").strip().lower()
    settings.update(folder=str(path), bind="0.0.0.0" if lan in ("y", "yes") else "127.0.0.1")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    temporary = SETTINGS.with_suffix(".tmp")
    temporary.write_text(json.dumps(settings, indent=2), encoding="utf-8")
    temporary.replace(SETTINGS)
    print("Settings saved locally:", SETTINGS)
    return settings

if __name__ == "__main__":
    configure()


_session_lock = None

def guard_windows_session():
    """Keep the server and maintenance tools from running together."""
    global _session_lock
    if os.name != "nt":
        import fcntl
        DATA_DIR.mkdir(parents=True,exist_ok=True)
        _session_lock = (DATA_DIR / ".session.lock").open("a+b")
        try:
            fcntl.flock(_session_lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit("Close the other gallery window first, then try again.")
        return
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    create = kernel.CreateMutexW
    create.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR]
    create.restype = wintypes.HANDLE
    # Windows releases the handle when this process exits, including after a crash.
    handle = create(None, False, r"Local\AiHoneyGallery.Session")
    if not handle:
        raise ctypes.WinError(ctypes.get_last_error())
    if ctypes.get_last_error() == 183:
        raise SystemExit("Close the other gallery window first, then try again.")

# Only these dedicated directories contain ephemeral media from 2.2.1 onward.
SESSION_BASE = DATA_DIR / "temporary-galleries"
def clean_old_sessions():
    import re, shutil
    def linked(p):
        return p.is_symlink() or bool(getattr(p.lstat(),"st_file_attributes",0)&1024)
    if not SESSION_BASE.exists() and not SESSION_BASE.is_symlink():
        return
    if linked(SESSION_BASE) or not SESSION_BASE.is_dir():
        raise OSError("Unsafe temporary gallery directory")
    for folder in SESSION_BASE.iterdir():
        if re.fullmatch(r"session-[0-9a-f]{32}",folder.name) and not linked(folder) and folder.is_dir():
            shutil.rmtree(folder)
