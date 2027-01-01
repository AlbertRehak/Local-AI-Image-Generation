"""Local storage controls. Run with both gallery launchers stopped."""
import os
import re
import sqlite3
from contextlib import closing
from pathlib import Path
from local_setup import DATA_DIR, TOOLS_DIR, cache_path, load_settings


def size(paths):
    return sum(p.stat().st_size for p in paths if p.is_file()) / 1_000_000


def database_files(db):
    return [db, Path(str(db) + "-wal"), Path(str(db) + "-shm")]


def maintain(db, clear):
    # Only touch the known gallery schema. Keep the file in place for SQLite locking.
    with closing(sqlite3.connect(db.as_uri() + "?mode=rw", uri=True, timeout=1)) as conn:
        conn.execute("PRAGMA locking_mode=EXCLUSIVE")
        conn.execute("BEGIN EXCLUSIVE")
        tables = conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        cols = [row[1:3] for row in conn.execute("PRAGMA table_info(tiles)")]
        if tables != [('tiles',)] or cols != [('id', 'TEXT'), ('jpeg', 'BLOB')]:
            raise ValueError("Unrecognised database")
        if clear:
            conn.execute("DELETE FROM tiles")
        conn.commit()
        conn.execute("VACUUM")
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")


def main():
    folder = load_settings().get("folder")
    active = cache_path(Path(os.path.expandvars(folder)).expanduser().resolve()) if folder else None
    databases = [p for p in DATA_DIR.glob("*.sqlite3")
                 if re.fullmatch(r"[a-f0-9]{16}\.sqlite3", p.name) and not p.is_symlink() and p.is_file()]
    others = [p for p in databases if p != active]
    helpers = [base / f"cloudflared-windows-{arch}.exe"
               for base in (TOOLS_DIR, DATA_DIR) for arch in ("amd64", "386")]
    packages = Path(__file__).parent / ".gallery-packages"
    print("AiHoneyGallery 2.2.2-test   |  ", DATA_DIR)
    print("Output folder:", folder or "Not configured")
    print(f"Current thumbnails: {size(database_files(active)) if active else 0:.1f} MB")
    print(f"Other caches ({len(others)}): {sum(size(database_files(p)) for p in others):.1f} MB")
    print(f"Cloudflare helper: {size(helpers):.1f} MB")
    print(f"Local Python packages in this installation: {size(packages.rglob('*')):.1f} MB")
    print(f"Legacy received photos (preserved): {size((DATA_DIR / 'received').rglob('*')):.1f} MB")
    print(f"Temporary session leftovers: {size((DATA_DIR / 'temporary-galleries').rglob('*')):.1f} MB")
    print("Temporary session folder:", DATA_DIR / "temporary-galleries")
    print("Stop all gallery windows before changing storage.")
    print("1  Compact current database and keep thumbnails")
    print("2  Clear thumbnails for all other folders")
    print("3  Remove local and legacy Cloudflare helpers until next share")
    print("4  Remove abandoned temporary sessions")
    choice = input("Choose an option or press Enter to exit: ").strip()
    if choice not in ("1","2","3","4"):
        return
    if choice == "2" and active not in databases:
        print("Open your current gallery first so its cache can be identified.")
        return
    if input("Continue? [y/N] ").strip().lower() not in ("y","yes"):
        return
    if choice == "4":
        from local_setup import clean_old_sessions
        clean_old_sessions()
    elif choice == "3":
        for path in helpers:
            path.unlink(missing_ok=True)
    else:
        for path in (others if choice == "2" else [active]):
            if path in databases:
                before = size(database_files(path))
                maintain(path, choice == "2")
                print(f"{path.name}: {before:.1f} MB -> {size(database_files(path)):.1f} MB")
    print("Done.")


if __name__ == "__main__":
    from local_setup import guard_windows_session
    guard_windows_session()
    try:
        main()
    except (OSError, sqlite3.Error, ValueError) as error:
        print("Storage operation stopped:", error)
