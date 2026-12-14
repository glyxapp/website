"""Takes dev to main, which GitHub Pages serves at glyx.org:

    python tools/golive.py

Work is committed and pushed to dev (tools/publish.py builds and signs the catalog there). To see
it before it goes live, serve the repository from dev on this computer:

    python -m http.server 8000      # then http://localhost:8000/ and /gallery/

golive checks first, and changes nothing when one fails: this is dev, with nothing uncommitted
and nothing GitHub's dev does not have; the catalog is built from what is there and signed
(tools/build.py --check); main is behind dev, so it moves as a fast-forward and nothing on main
is lost. Then it pushes dev to main.
"""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def git(*args: str) -> str:
    r = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, encoding="utf-8")
    if r.returncode:
        sys.exit(f"git {' '.join(args)} failed:\n{(r.stderr or r.stdout).strip()}")
    return r.stdout.strip()


def main():
    if git("branch", "--show-current") != "dev":
        sys.exit("Go live from dev: git switch dev")
    if git("status", "--porcelain"):
        sys.exit("Commit or set aside what is not committed first:\n" + git("status", "--short"))
    git("fetch", "-q", "origin")
    if git("rev-parse", "HEAD") != git("rev-parse", "origin/dev"):
        sys.exit("dev here and on GitHub differ: push or pull it first")
    r = subprocess.run([sys.executable, "tools/build.py", "--check"], cwd=ROOT)
    if r.returncode:
        sys.exit("The catalog is not ready: python tools/publish.py")
    if subprocess.run(["git", "merge-base", "--is-ancestor", "origin/main", "HEAD"], cwd=ROOT).returncode:
        sys.exit("main has commits dev does not: merge main into dev first")
    ahead = git("rev-list", "--count", "origin/main..HEAD")
    if ahead == "0":
        print("golive: glyx.org already has dev")
        return
    print(git("log", "--oneline", "origin/main..HEAD"))
    git("push", "-q", "origin", "HEAD:refs/heads/main")
    print(f"golive: main has dev's {ahead} new commit(s); GitHub Pages publishes glyx.org in a minute or two")


if __name__ == "__main__":
    main()
