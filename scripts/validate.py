"""Build and test both STA editions, optionally saving or verifying a release."""
import argparse
import datetime
import hashlib
from io import BytesIO
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZipFile

from package import ROOT, package, save_files


def extract_pair(archives, work, verify_dir):
    hashes = {}
    for edition, path in archives.items():
        data = path.read_bytes()
        if verify_dir:
            # Never run code from an unknown archive. Compare the entire ZIP,
            # including unexpected files, before extracting the checked bytes.
            existing = verify_dir / path.name
            if not existing.is_file():
                raise ValueError(f"Missing release file {existing}")
            candidate = existing.read_bytes()
            if candidate != data:
                raise ValueError(f"{path.name} differs from a fresh build of this version")
            data = candidate
        hashes[path.name] = hashlib.sha256(data).hexdigest()
        with ZipFile(BytesIO(data)) as archive:
            archive.extractall(work / edition)
    return hashes


def check_play(work):
    free = work / "Free-Plus"
    pro = work / "Pro-Elite" / "src"
    env = dict(os.environ, STA_SHEET_DIR=str(pro), STA_COMPANION_DIR=str(free),
               STA_STANDARD_DIR=str(free / "standard-source"))

    def node(*args):
        subprocess.run(["node", *args], cwd=ROOT, env=env, check=True)

    for script in (pro / "api-script.js", "scripts/companion/host.js", "scripts/companion/app.js"):
        node("--check", script)
    tests = sorted((ROOT / "tests").glob("*.test.js"))
    if not tests:
        raise ValueError("No Node tests found")
    node("--test", "--test-reporter=spec", *tests)
    for script in ("tests/layout.js", "tests/companion.js"):
        node(script, "--firefox", "--webkit")


def report(version, hashes):
    lines = [
        f"# STA 2e Roll20 validation · {version}", "",
        "**Local checks passed. Live Roll20 checks are pending.**", "",
        "## Files tested", "", "File | SHA-256", "--- | ---",
        *(f"`{name}` | `{digest}`" for name, digest in hashes.items()),
        "", "## Passed locally", "",
        "- Rebuilt both packages and checked their contents.",
        "- Simulated the sheet worker and Mod with fixed dice, including shared scoring, "
        "permissions, station costs, crew updates and GM decisions.",
        "- Ran Chromium, Firefox and WebKit on the extracted files. Checked both in-game "
        "layouts and the offline companion's rolls, record isolation, reload and JSON backup.",
        "", "## Before public release", "",
        "- Check Free-Plus commands and macros in real Roll20 chat, including GM whispers.",
        "- Run the live sandbox checklist in the Pro-Elite setup guide with a GM and two players.",
        "- Record the results against these hashes. A local pass cannot confirm chat delivery, "
        "Roll20 rendering or persistence in a campaign.", "",
    ]
    return "\n".join(lines)


def validate(version, out=None, verify_dir=None):
    if out:
        out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out, prefix="sta-validation-") as directory:
        work = Path(directory).resolve()
        archives = package(work, version)
        hashes = extract_pair(archives, work, verify_dir)
        print(f"Checking both packages for {version} from {verify_dir or 'a temporary build'}", flush=True)
        check_play(work)
        result = report(version, hashes)
        if out:
            summary = work / f"STA2e-Roll20-Validation-{version}.md"
            summary.write_text(result, encoding="utf-8")
            files = [*archives.values(), summary]
            save_files(files, out)
            for path in files:
                print(out / path.name)
        print(result)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--version", default=datetime.date.today().isoformat(), help="Default is today's date")
    modes = cli.add_mutually_exclusive_group()
    modes.add_argument("--verify-dir", type=Path, help="Check an existing pair without writing to it")
    modes.add_argument("--release", action="store_true", help="Save tested ZIPs and a report on success")
    cli.add_argument("--out", type=Path, help="Output directory for --release (default ~/Downloads)")
    args = cli.parse_args()
    if args.out and not args.release:
        cli.error("--out requires --release")
    try:
        subprocess.run([sys.executable, "-B", "tests/test_validation.py", "-v"], cwd=ROOT, check=True)
        output = (args.out or Path.home() / "Downloads").expanduser() if args.release else None
        validate(args.version, output, args.verify_dir and args.verify_dir.expanduser())
    except (OSError, ValueError, BadZipFile, subprocess.CalledProcessError) as error:
        cli.exit(1, f"Validation failed. {error}\n")
