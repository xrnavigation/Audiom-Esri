#!/usr/bin/env python3
"""Point the widget's @xrnavigation packages at local checkouts, or back at GitHub Packages.

Looks for sibling checkouts of this repo (then the parent folder):

  Audiom-Embedder
  Audiom-Front-End/packages/audiom-runtime

Usage, from the Audiom-Esri repo root:

  python utils/xrn_packages.py status
  python utils/xrn_packages.py local
  python utils/xrn_packages.py remote

local and remote edit the widget package.json and run npm install.
Pass --no-install to skip that. Do not commit those edits.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PKG_REL = "ArcGIS/client/your-extensions/widgets/audiom/package.json"
WIDGET_PKG = ROOT / PKG_REL
WIDGET_DIR = WIDGET_PKG.parent

LOCAL = {
    "@xrnavigation/audiom-embedder": "Audiom-Embedder",
    "@xrnavigation/audiom-runtime": "Audiom-Front-End/packages/audiom-runtime",
}


def find_checkout(relative):
    for base in (ROOT.parent, ROOT.parent.parent):
        candidate = base.joinpath(*relative.split("/"))
        if (candidate / "package.json").is_file():
            return candidate
    return None


def file_spec(target):
    relative = Path(os.path.relpath(target, WIDGET_DIR)).as_posix()
    if not relative.startswith("."):
        relative = "./" + relative
    return "file:" + relative


def set_spec(text, name, spec):
    marker = f'"{name}": "'
    start = text.find(marker)
    if start < 0:
        sys.exit(f"{name} is not in {WIDGET_PKG}")
    value_at = start + len(marker)
    end = text.find('"', value_at)
    return text[:value_at] + spec + text[end:]


def published():
    raw = subprocess.check_output(
        ["git", "show", f"HEAD:{PKG_REL}"], cwd=ROOT, text=True
    )
    return json.loads(raw)["dependencies"]


def npm_install():
    env = os.environ.copy()
    if not env.get("NODE_AUTH_TOKEN"):
        env["NODE_AUTH_TOKEN"] = env.get("NPM_TOKEN", "")
    if not env["NODE_AUTH_TOKEN"]:
        gh = "gh.cmd" if os.name == "nt" else "gh"
        token = subprocess.run(
            [gh, "auth", "token"], capture_output=True, text=True
        )
        if token.returncode != 0 or not token.stdout.strip():
            sys.exit("Set NODE_AUTH_TOKEN before npm install.")
        env["NODE_AUTH_TOKEN"] = token.stdout.strip()
    npm = "npm.cmd" if os.name == "nt" else "npm"
    subprocess.check_call([npm, "install"], cwd=WIDGET_DIR, env=env)


def main():
    args = sys.argv[1:]
    command = next((arg for arg in args if not arg.startswith("--")), "status")
    install = "--no-install" not in args
    text = WIDGET_PKG.read_text(encoding="utf-8")
    deps = json.loads(text).get("dependencies", {})

    if command == "status":
        for name in LOCAL:
            spec = deps.get(name, "(missing)")
            checkout = find_checkout(LOCAL[name])
            where = checkout or "no local checkout"
            print(f"{name}  {spec}  {where}")
        return

    if command == "local":
        for name, relative in LOCAL.items():
            checkout = find_checkout(relative)
            if not checkout:
                sys.exit(f"No checkout for {name} ({relative})")
            text = set_spec(text, name, file_spec(checkout))
            print(f"{name} -> {checkout}")
            if not (checkout / "dist").is_dir():
                print(f"  no dist/ in {checkout}; build it before starting the client")
    elif command == "remote":
        for name, spec in published().items():
            if name not in LOCAL:
                continue
            text = set_spec(text, name, spec)
            print(f"{name} -> {spec}")
    else:
        sys.exit("usage: python utils/xrn_packages.py status|local|remote [--no-install]")

    WIDGET_PKG.write_text(text, encoding="utf-8")
    if install:
        npm_install()
    else:
        print(f"Run npm install in {WIDGET_DIR}")
    print("Do not commit the widget package.json or package-lock.json.")
    print("Restart the Experience Builder client after it installs.")


if __name__ == "__main__":
    main()
