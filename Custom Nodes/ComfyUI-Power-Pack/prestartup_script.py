from pathlib import Path


ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"

KEEP = {
    "power_multi_lora_loader.js",
    "power_tools.js",
    "power_selector.js",
}

PATTERNS = (
    "power_multi_lora_loader*.js",
    "power_tools*.js",
    "power_selector*.js",
)

removed = []

if WEB.exists():
    for pattern in PATTERNS:
        for path in WEB.glob(pattern):
            if path.name in KEEP:
                continue

            try:
                path.unlink()
                removed.append(path.name)
            except OSError as exc:
                print(
                    "[Power Pack] Could not remove stale frontend "
                    f"{path.name}: {exc}"
                )

if removed:
    print(
        "[Power Pack] Removed stale frontend files: "
        + ", ".join(sorted(removed))
    )
