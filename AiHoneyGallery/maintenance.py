"""Local update and removal. Only replace known app files."""
import csv
import os
import re
import shutil
import stat
import sys
import tempfile
import zipfile
from pathlib import Path
from local_setup import DATA_DIR, TOOLS_DIR, guard_windows_session

APP = Path(__file__).resolve().parent
FILES = ("README.md", "START HERE.txt", "Start Gallery.bat", "Share Gallery.bat",
         "Configure Gallery.bat", "Manage Storage.bat", "Update Gallery.bat",
         "Uninstall Gallery.bat", "gallery_server.py", "index.html", "storage.py",
         "sharing.py", "local_setup.py", "maintenance.py")
HELPERS = ("cloudflared-windows-amd64.exe", "cloudflared-windows-386.exe")


def linked(p):
    return p.is_symlink() or bool(p.exists() and getattr(p.lstat(), "st_file_attributes", 0) & 1024)


def version(text):
    match = re.match(r"# AiHoneyGallery (\d+\.\d+(?:\.\d+)?)\s*$", text.split("\n")[0])
    if not match:
        raise ValueError("Choose an AiHoneyGallery release ZIP.")
    return match[1]


def read_release(path):
    with zipfile.ZipFile(path) as archive:
        roots = [i.filename[:-len("gallery_server.py")] for i in archive.infolist()
                 if i.filename.split("/")[-1] == "gallery_server.py"]
        if len(roots) != 1 or any(part in (".","..") or ":" in part or "\\" in part
                                  for part in roots[0].split("/")):
            raise ValueError("Select a ZIP containing one AiHoneyGallery folder.")
        prefix = roots[0]
        files = {}
        for entry in archive.infolist():
            if not entry.filename.startswith(prefix) or entry.is_dir():
                continue
            name = entry.filename[len(prefix):]
            if name not in FILES:
                if "/" not in name and name.lower().endswith((".bat",".py",".exe",".js")):
                    raise ValueError("This release needs a fresh install. No files were changed.")
                continue
            if (name in files or not 0 < entry.file_size <= 2_000_000 or
                    stat.S_ISLNK(entry.external_attr >> 16)):
                raise ValueError("Invalid update file: " + name)
            data = archive.read(entry)
            if name.endswith(".py"):
                compile(data, name, "exec")
            files[name] = data
    if set(files) != set(FILES):
        raise ValueError("Incomplete ZIP. Download the full AiHoneyGallery release.")
    new = version(files["README.md"].decode("utf-8-sig"))
    old = version((APP / "README.md").read_text(encoding="utf-8-sig"))
    if tuple(map(int,new.split("."))) < tuple(map(int,old.split("."))):
        raise ValueError("This ZIP is older than your installed version.")
    return old, new, files


def install(files):
    for name in FILES:
        dest = APP / name
        if linked(dest) or (dest.exists() and not dest.is_file()):
            raise ValueError("Unexpected installation path: " + str(dest))
    work = Path(tempfile.mkdtemp(prefix=".update-", dir=APP))
    backup = work / "previous"
    changed = []
    keep = False
    try:
        backup.mkdir()
        for name in FILES:
            (work / name).write_bytes(files[name])
            if (APP / name).exists():
                shutil.copy2(APP / name, backup / name)
        for name in FILES:
            os.replace(work / name, APP / name)
            changed.append(name)
    except BaseException:
        for name in reversed(changed):
            try:
                if (backup / name).exists():
                    os.replace(backup / name, APP / name)
                else:
                    (APP / name).unlink(missing_ok=True)
            except OSError:
                keep = True
        if keep:
            raise RuntimeError("Restore the previous files from " + str(backup))
        raise
    finally:
        if not keep:
            shutil.rmtree(work, ignore_errors=True)


def remove_files(folder, names):
    if linked(folder):
        return
    for name in names:
        file = folder / name
        if file.is_file() and not linked(file):
            file.unlink()


def empty(folder):
    if folder.is_dir() and not linked(folder) and not any(folder.iterdir()):
        folder.rmdir()


def remove_packages():
    # pip records identify package files, so extra user files are left alone.
    base = APP / ".gallery-packages"
    if not base.is_dir() or linked(base):
        return
    owned = set()
    for record in base.glob("*.dist-info/RECORD"):
        if (not re.fullmatch(r"(pillow|imageio_ffmpeg)-[\w.+-]+\.dist-info",record.parent.name,re.I)
                or linked(record.parent) or linked(record)):
            continue
        with record.open(encoding="utf-8",newline="") as stream:
            for row in csv.reader(stream):
                if not row:
                    continue
                parts = row[0].replace("\\","/").split("/")
                if any(part in ("",".","..") or ":" in part for part in parts):
                    continue
                if parts[0] not in ("PIL","pillow.libs","imageio_ffmpeg",record.parent.name):
                    continue
                item = base.joinpath(*parts)
                if item.suffix.lower() in {".jpg",".jpeg",".png",".webp",".gif",".bmp",".avif",
                                            ".mp4",".mov",".m4v",".webm",".avi",".mkv"}:
                    continue
                if item.resolve().is_relative_to(base.resolve()) and not linked(item):
                    owned.add(item)
    dirs = set()
    for item in owned:
        if item.is_file():
            item.unlink()
        for parent in item.parents:
            if parent == base:
                break
            dirs.add(parent)
    for folder in sorted(dirs,key=lambda p: len(p.parts),reverse=True):
        empty(folder)
    empty(base)


def uninstall():
    if linked(DATA_DIR) or DATA_DIR == APP or APP.is_relative_to(DATA_DIR):
        raise ValueError("Unexpected data folder. Nothing was removed.")
    if DATA_DIR.is_dir():
        from local_setup import clean_old_sessions, SESSION_BASE
        clean_old_sessions()
        empty(SESSION_BASE)
        names = [p.name for p in DATA_DIR.iterdir()
                 if re.fullmatch(r"[a-f0-9]{16}\.sqlite3(?:-wal|-shm|-journal)?", p.name)]
        remove_files(DATA_DIR, names + list(HELPERS))
        remove_files(DATA_DIR, ["settings.json","settings.tmp"])
        empty(DATA_DIR)
    remove_files(TOOLS_DIR, HELPERS)
    empty(TOOLS_DIR)
    remove_packages()
    cache = APP / "__pycache__"
    if not linked(cache):
        for name in FILES:
            if name.endswith(".py"):
                remove_files(cache, [p.name for p in cache.glob(name[:-3]+".*.pyc")])
        empty(cache)
    remove_files(APP, [".skip-video-install", *FILES])
    empty(APP)


def main(action):
    guard_windows_session()
    window = None
    try:
        from tkinter import Tk, filedialog, messagebox
        window = Tk()
        window.withdraw()
        window.attributes("-topmost", True)
    except Exception:
        window = None

    def confirm(text):
        if window:
            return messagebox.askyesno("AiHoneyGallery", text, parent=window, default="no")
        return input(text + " [y/N] ").strip().lower() in ("y","yes")

    try:
        if action == "Update":
            path = (filedialog.askopenfilename(parent=window, title="Choose the new AiHoneyGallery ZIP",
                    filetypes=[("ZIP files","*.zip")]) if window else input("New ZIP path: ").strip().strip('"'))
            if not path:
                return
            old, new, files = read_release(path)
            if not confirm(f"Install AiHoneyGallery {new} over {old}?\n\n{path}\n\nOnly use a ZIP from a trusted source."):
                return
            install(files)
            result = f"AiHoneyGallery {new} is ready. Open Start Gallery.bat."
        elif action == "Uninstall":
            if not confirm(f"Remove shared settings and thumbnails from\n{DATA_DIR}\n\nThen remove the gallery from\n{APP}\n\nPhotos and videos will stay. Continue?"):
                return
            uninstall()
            result = "AiHoneyGallery removed."
            if APP.exists() or DATA_DIR.exists():
                result += " Folders with remaining files were kept."
        else:
            return
    except Exception as exc:
        result = f"{action} could not finish.\n\n{exc}"
        if window:
            messagebox.showerror("AiHoneyGallery",result,parent=window)
            return
        raise SystemExit(result)
    if window:
        messagebox.showinfo("AiHoneyGallery",result,parent=window)
    else:
        input(result+" Press Enter to close.")


if __name__ == "__main__":
    main(sys.argv[1])
