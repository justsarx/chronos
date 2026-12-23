#!/usr/bin/env python3
"""Bundle CHRONOS source modules into a single self-contained offline HTML artifact."""

from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
OUT_PATH = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/"
    "7935ef2d-5354-4292-a825-fb20e5803052/chronos.html"
)

REPLACEMENTS = [
    ("/*__INLINE_CSS__*/", SRC / "styles.css", "style"),
    ("/*__INLINE_AUDIO__*/", SRC / "audio-synth.js", "script"),
    ("/*__INLINE_NEBULA__*/", SRC / "mode-nebula.js", "script"),
    ("/*__INLINE_FLOCK__*/", SRC / "mode-flock.js", "script"),
    ("/*__INLINE_OPTICS__*/", SRC / "mode-optics.js", "script"),
    ("/*__INLINE_APP__*/", SRC / "app.js", "script"),
]


def escape_inline(content: str, kind: str) -> str:
    if kind == "script":
        return re.sub(r"</(script)", r"<\/\1", content, flags=re.IGNORECASE)
    if kind == "style":
        return re.sub(r"</(style)", r"<\/\1", content, flags=re.IGNORECASE)
    return content


def main() -> int:
    template_path = SRC / "index.template.html"
    if not template_path.exists():
        print(f"ERROR: Missing template: {template_path}", file=sys.stderr)
        return 1

    missing = [str(path) for _, path, _ in REPLACEMENTS if not path.exists()]
    if missing:
        print("ERROR: Missing source files:", file=sys.stderr)
        for m in missing:
            print(f"  - {m}", file=sys.stderr)
        return 1

    html = template_path.read_text(encoding="utf-8")

    for marker, src_path, kind in REPLACEMENTS:
        if marker not in html:
            print(f"ERROR: Marker {marker} not found in template", file=sys.stderr)
            return 1
        raw = src_path.read_text(encoding="utf-8")
        safe = escape_inline(raw, kind)
        html = html.replace(marker, safe, 1)
        print(f"  inlined {src_path.name:<18} ({len(raw.encode('utf-8')):>7} bytes)")

    leftover = re.findall(r"/\*__INLINE_[A-Z_]+__\*/", html)
    if leftover:
        print(f"ERROR: Unreplaced markers: {leftover}", file=sys.stderr)
        return 1

    external_refs = re.findall(
        r'<(?:script|link|img)[^>]+(?:src|href)\s*=\s*["\']https?://[^"\']+["\']',
        html,
        flags=re.IGNORECASE,
    )
    if external_refs:
        print(f"WARNING: Found external resource tags: {external_refs}", file=sys.stderr)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(html, encoding="utf-8")

    total_bytes = OUT_PATH.stat().st_size
    total_lines = html.count("\n") + 1
    print(f"OK: Bundled {OUT_PATH}")
    print(f"    Size:  {total_bytes:,} bytes ({total_bytes / 1024:.1f} KiB)")
    print(f"    Lines: {total_lines:,}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
