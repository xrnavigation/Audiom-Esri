#!/usr/bin/env python3
"""Package each published Audiom widget folder as a downloadable zip.

Usage: package-widget-zips.py <docs-base-dir>

<docs-base-dir> contains one directory per Experience Builder version, each with
an audiom/ widget folder. The script writes

    <docs-base>/<version>/audiom-exb-<version>.zip

The archive's only top-level directory is audiom/. Extracting it and copying
that folder to client/your-extensions/widgets/ keeps the name Experience
Builder compares to manifest.json.

Zip metadata is fixed so an unchanged widget does not produce a new blob.
"""

from __future__ import annotations

import sys
import zipfile
from pathlib import Path

FIXED_DATE = (1980, 1, 1, 0, 0, 0)


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: package-widget-zips.py <docs-base-dir>", file=sys.stderr)
        return 1

    docs_base = Path(argv[1])
    if not docs_base.is_dir():
        print(f"::error::docs base is not a directory: {docs_base}", file=sys.stderr)
        return 1

    packaged = 0
    for version_dir in sorted(path for path in docs_base.iterdir() if path.is_dir()):
        audiom = version_dir / "audiom"
        if not audiom.exists():
            continue
        if not audiom.is_dir() or not (audiom / "manifest.json").is_file():
            print(f"::error::expected a widget manifest at {audiom / 'manifest.json'}", file=sys.stderr)
            return 1
        destination = version_dir / f"audiom-exb-{version_dir.name}.zip"
        write_widget_zip(audiom, destination)
        print(f"Packaged {destination}")
        packaged += 1

    if packaged == 0:
        print(f"::error::no audiom widgets found under '{docs_base}'", file=sys.stderr)
        return 1
    return 0


def write_widget_zip(audiom: Path, destination: Path) -> None:
    files = sorted(
        path for path in audiom.rglob("*") if path.is_file() and not path.is_symlink()
    )
    with zipfile.ZipFile(destination, "w") as archive:
        archive.writestr(zip_info("audiom/", is_dir=True), b"")
        for path in files:
            relative = path.relative_to(audiom).as_posix()
            archive.writestr(zip_info(f"audiom/{relative}"), path.read_bytes(), compresslevel=9)


def zip_info(arcname: str, is_dir: bool = False) -> zipfile.ZipInfo:
    info = zipfile.ZipInfo(arcname, FIXED_DATE)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 3
    info.flag_bits = 0
    info.external_attr = ((0o755 if is_dir else 0o644) << 16) | (0x10 if is_dir else 0)
    return info


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
