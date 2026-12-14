"""Fetches catalog/catalog.json.sig from a run of the Glyx repo's Sign catalog workflow
(glyxapp/glyx, .github/workflows/sign-catalog.yml), which signs with the release key in that
repository's secrets, so the key's password is never typed here. tools/publish.py runs all of
this in one command; by hand:

    python tools/build.py                 # build: it stops at signing without the key
    git commit, git push                  # the workflow signs what is on GitHub
    gh workflow run sign-catalog.yml --repo glyxapp/glyx -f ref=<commit or branch>
    python tools/sign-from-ci.py [run id] # the latest run when left out

Needs the GitHub CLI (gh), signed in. The signature is written only when the run signed this
very catalog.json (the sha256 it printed), and checked against the public key Glyx has, read
from the Glyx repo next to this one (../Glyx/src-tauri/tauri.conf.json) when it is there.
"""

import base64
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG = ROOT / "catalog" / "catalog.json"
REPO = "glyxapp/glyx"


def gh(*args: str) -> str:
    return subprocess.run(["gh", *args], capture_output=True, check=True, encoding="utf-8").stdout


def verify(sig_text: str, data: bytes, pubkey_b64: str):
    """Checks a .sig as Tauri writes it (base64 of a minisign signature, prehashed Ed25519) with
    Glyx's public key (base64 of a minisign public key, as plugins.updater.pubkey has it)."""
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

    pk = base64.b64decode(base64.b64decode(pubkey_b64).decode().splitlines()[1])
    lines = base64.b64decode(sig_text).decode().splitlines()
    s = base64.b64decode(lines[1])
    if s[2:10] != pk[2:10]:
        sys.exit("The signature is not of the key Glyx has.")
    key = Ed25519PublicKey.from_public_bytes(pk[10:])
    key.verify(s[10:], hashlib.blake2b(data).digest() if s[:2] == b"ED" else data)
    trusted = lines[2].split(": ", 1)[1].encode()
    key.verify(base64.b64decode(lines[3]), s[10:] + trusted)


def main():
    run = sys.argv[1] if len(sys.argv) > 1 else None
    if not run:
        runs = json.loads(gh("run", "list", "--repo", REPO, "--workflow", "sign-catalog.yml", "--limit", "1", "--json", "databaseId,conclusion"))
        if not runs:
            sys.exit("No run of Sign catalog yet: gh workflow run sign-catalog.yml --repo glyxapp/glyx -f ref=main")
        if runs[0]["conclusion"] != "success":
            sys.exit(f"The latest Sign catalog run did not succeed ({runs[0]['conclusion'] or 'still running'}).")
        run = str(runs[0]["databaseId"])
    log = gh("run", "view", run, "--repo", REPO, "--log")
    sig = next((l.split("GLYX-CATALOG-SIG ", 1)[1].strip() for l in log.splitlines() if "GLYX-CATALOG-SIG " in l and "echo" not in l), None)
    signed = next((l.split("catalog.json sha256 ", 1)[1].strip() for l in log.splitlines() if "catalog.json sha256 " in l and "echo" not in l), None)
    if not sig or not signed:
        sys.exit(f"Run {run} printed no signature.")
    data = CATALOG.read_bytes()
    if hashlib.sha256(data).hexdigest() != signed:
        sys.exit(f"Run {run} signed another catalog.json (sha256 {signed}): push this one and run the workflow on it.")
    text = base64.b64decode(sig).decode()
    conf = ROOT.parent / "Glyx" / "src-tauri" / "tauri.conf.json"
    if conf.is_file():
        verify(text, data, json.loads(conf.read_text(encoding="utf-8"))["plugins"]["updater"]["pubkey"])
    (CATALOG.parent / "catalog.json.sig").write_text(text, encoding="utf-8", newline="")
    print(f"catalog: catalog.json.sig from run {run}" + (", checked with Glyx's key" if conf.is_file() else ""))


if __name__ == "__main__":
    main()
