"""Mirror the checked-out Maximus commit into a clean AI Academy game directory."""
import argparse
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GAME = Path("apps/gladiator")
# The host owns vendor/three, deployment settings and match history.
FILES = ("app.py", "requirements.txt", "package.json", "package-lock.json",
         "static", "templates", "scripts/*.mjs")


def git(root, *args):
    return subprocess.check_output(["git", "-C", root, *args])


def tracked(root):
    return set(git(root, "ls-files", "-z", "--", *FILES).decode().split("\0")[:-1])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("website", type=Path)
    parser.add_argument("--check", action="store_true", help="report differences without writing")
    args = parser.parse_args()
    dest = args.website.resolve() / GAME
    if not (dest / "app.py").is_file() or git(dest, "rev-parse", "--show-prefix").strip() != b"apps/gladiator/":
        parser.error("Expected an AI Academy checkout containing apps/gladiator")
    if git(ROOT, "diff", "--name-only", "HEAD", "--", *FILES):
        parser.error("Commit Maximus runtime edits first")
    if not args.check and git(dest, "status", "--porcelain", "--", *FILES):
        parser.error("The website game has local edits. Review them before syncing.")
    version = git(ROOT, "rev-parse", "HEAD").decode().strip()
    source = tracked(ROOT)
    tracked_dest = tracked(dest)
    stale = tracked_dest - source
    changes = {}
    for name in sorted(source):
        path = dest / name
        if path.resolve() != path or (not args.check and path.exists() and name not in tracked_dest):
            parser.error(f"Refusing to overwrite {path}")
        data = git(ROOT, "show", f"{version}:{name}")
        if not path.is_file() or path.read_bytes() != data:
            changes[path] = data
    for name in stale:
        if (dest / name).resolve() != dest / name:
            parser.error(f"Refusing to remove a linked path: {name}")
    for name in sorted(stale):
        path = dest / name
        print("Remove", name)
        if not args.check:
            path.unlink()
    for path, data in changes.items():
        print("Update", path.relative_to(dest))
        if not args.check:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
    print(f"Maximus {version}: {len(changes)} updates, {len(stale)} removals")
    return int(args.check and bool(changes or stale))


if __name__ == "__main__":
    raise SystemExit(main())
