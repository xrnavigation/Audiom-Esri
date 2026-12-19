#!/usr/bin/env python3
"""Fail unless a release tag matches the widget manifest and is unpublished.

Usage: verify-widget-release.py <manifest.json> <docs/builder-versions> <tag>

The tag may have a single leading "v", as in v1.2.4. It must equal the
manifest version, and that version must be greater than every version already
committed under docs/builder-versions/*/audiom/manifest.json.
"""

import json
import sys
from pathlib import Path


def fail(message: str) -> None:
    print(f'::error::{message}', file=sys.stderr)
    raise SystemExit(1)


def strip_tag(tag: str) -> str:
    text = tag.strip()
    if text.startswith('refs/tags/'):
        text = text[len('refs/tags/'):]
    if text.startswith('v'):
        text = text[1:]
    return text


def version_key(version: str) -> tuple[int, ...]:
    if not version or any(part == '' or not part.isdigit() for part in version.split('.')):
        fail(f'version "{version}" is not a numeric version such as 1.2.4')
    return tuple(int(part) for part in version.split('.'))


def compare(left: str, right: str) -> int:
    a = version_key(left)
    b = version_key(right)
    width = max(len(a), len(b))
    a = a + (0,) * (width - len(a))
    b = b + (0,) * (width - len(b))
    return (a > b) - (a < b)


def manifest_version(path: Path) -> str:
    if not path.is_file():
        fail(f'manifest not found: {path}')
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except json.JSONDecodeError as error:
        fail(f'manifest is not valid JSON: {path} ({error})')
    version = data.get('version')
    if not isinstance(version, str) or not version:
        fail(f'manifest has no version: {path}')
    version_key(version)
    return version


def published_versions(docs_dir: Path) -> list[str]:
    if not docs_dir.exists():
        return []
    if not docs_dir.is_dir():
        fail(f'published docs path is not a directory: {docs_dir}')
    versions = []
    for manifest in sorted(docs_dir.glob('*/audiom/manifest.json')):
        versions.append(manifest_version(manifest))
    return versions


def verify(manifest: Path, docs_dir: Path, tag: str) -> str:
    tagged = strip_tag(tag)
    current = manifest_version(manifest)
    if tagged != current:
        fail(f'tag version ({tagged}) does not match manifest.json version ({current})')
    published = published_versions(docs_dir)
    newer = [version for version in published if compare(version, tagged) >= 0]
    if newer:
        latest = max(newer, key=version_key)
        fail(f'tag version {tagged} is not newer than published version {latest}')
    print(f'Release version {tagged} is unpublished.', file=sys.stderr)
    return tagged


def main() -> None:
    if len(sys.argv) != 4:
        fail('usage: verify-widget-release.py <manifest.json> <docs/builder-versions> <tag>')
    print(verify(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]))


if __name__ == '__main__':
    main()
