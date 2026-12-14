"""Builds and signs the gallery catalog on dev in one go, with no signing key on this computer:

    python tools/publish.py     # on dev
    python tools/golive.py      # then, once it looks right: dev goes to main, which glyx.org serves

1. builds catalog/ (tools/build.py --unsigned);
2. nothing changed: says so and stops;
3. commits catalog/ and pushes dev;
4. runs the Glyx repo's Sign catalog workflow on that commit (it signs with the release key in
   that repository's secrets) and waits for it;
5. writes its signature into catalog/catalog.json.sig (tools/sign-from-ci.py: only for this very
   catalog.json, checked against the key Glyx has), commits it and pushes dev.

Nothing of this reaches glyx.org: GitHub Pages serves main, and only tools/golive.py moves it.

What the catalog is built from (sources/, catalog/templates/, catalog/widgets/, tools/) must be
committed first, so what is pushed is what was built. Needs the GitHub CLI (gh), signed in with
the right to run the Glyx repo's workflows, and git with the right to push here.
"""

import datetime
import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GLYX = "glyxapp/glyx"
WORKFLOW = "sign-catalog.yml"
BRANCH = "dev"
# What build.py reads: these have to be committed before publishing.
INPUTS = ["sources", "catalog/templates", "catalog/widgets", "tools/catalog.src.json", "tools/build.py"]


def run(*args: str, capture=True) -> str:
    r = subprocess.run(args, cwd=ROOT, capture_output=capture, encoding="utf-8")
    if r.returncode:
        sys.exit(f"{' '.join(args)} failed:\n{(r.stderr or r.stdout or '').strip()}")
    return r.stdout or ""


def git(*args: str) -> str:
    return run("git", *args)


def main():
    # Its lines in order with those of the scripts it runs.
    sys.stdout.reconfigure(line_buffering=True)
    if git("branch", "--show-current").strip() != BRANCH:
        sys.exit(f"Publish from {BRANCH}: git switch {BRANCH}")
    dirty = git("status", "--porcelain", "--", *INPUTS).strip()
    if dirty:
        sys.exit("Commit what the catalog is built from first:\n" + dirty)
    run(sys.executable, "tools/build.py", "--unsigned", capture=False)
    changed = git("status", "--porcelain", "--", "catalog").strip()
    if not changed:
        print("publish: the catalog is as published, nothing to do")
        return
    git("add", "--", "catalog")
    git("commit", "-q", "-m", "catalog: rebuilt by tools/publish.py, to be signed")
    git("push", "-q", "origin", f"HEAD:refs/heads/{BRANCH}")
    commit = git("rev-parse", "HEAD").strip()
    print(f"publish: pushed {commit[:7]}, signing it on GitHub")

    started = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=5)
    run("gh", "workflow", "run", WORKFLOW, "--repo", GLYX, "-f", f"ref={commit}")
    run_id = None
    for _ in range(30):
        time.sleep(3)
        runs = json.loads(run("gh", "run", "list", "--repo", GLYX, "--workflow", WORKFLOW, "--event", "workflow_dispatch",
                              "--limit", "5", "--json", "databaseId,createdAt"))
        mine = [r for r in runs if datetime.datetime.fromisoformat(r["createdAt"].replace("Z", "+00:00")) >= started]
        if mine:
            run_id = str(mine[-1]["databaseId"])
            break
    if not run_id:
        sys.exit("The Sign catalog run did not start: see https://github.com/glyxapp/glyx/actions")
    print(f"publish: waiting for https://github.com/{GLYX}/actions/runs/{run_id}")
    r = subprocess.run(["gh", "run", "watch", run_id, "--repo", GLYX, "--exit-status", "--interval", "5"], cwd=ROOT,
                       stdout=subprocess.DEVNULL)
    if r.returncode:
        sys.exit(f"The Sign catalog run failed: https://github.com/{GLYX}/actions/runs/{run_id}")

    run(sys.executable, "tools/sign-from-ci.py", run_id, capture=False)
    run(sys.executable, "tools/build.py", "--check", capture=False)
    git("add", "--", "catalog/catalog.json.sig")
    git("commit", "-q", "-m", f"catalog: signed (Glyx's Sign catalog run {run_id})")
    git("push", "-q", "origin", f"HEAD:refs/heads/{BRANCH}")
    print(f"publish: the catalog and its signature are on {BRANCH}; python tools/golive.py takes them to glyx.org")


if __name__ == "__main__":
    main()
