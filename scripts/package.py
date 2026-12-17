"""Build the two STA Roll20 editions from src without editing the working sheet."""
import argparse
import datetime
from html.parser import HTMLParser
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
COMPANION = ROOT / "scripts" / "companion"
MOD_ONLY = {
    "sheet-mode-label", "sheet-enhanced-only", "sheet-ship-aboard-only",
    "sheet-station-aboard-only", "sheet-scene-traits-mirror-panel", "sheet-bridge-section",
    "sheet-bridge-picker-overlay", "sheet-fire-modal-overlay", "sheet-extask-empty",
    "sheet-extask-slot", "sheet-extask-gm-bar-preview", "sheet-extask-gm-bt-mode-label",
    "sheet-extask-gm-actions", "sheet-rolltemplate-sta",
}


class StandardMarkup(HTMLParser):
    """Remove Mod controls, preserving the source of other tags and the native template."""

    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.parts = []
        self.skip = []
        self.mode_flags = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = set(attrs.get("class", "").split())
        drop = (classes & MOD_ONLY or attrs.get("name", "").startswith("attr_bridge_")
                or (tag == "button" and attrs.get("value", "").startswith("!")))
        if not self.skip and "sheet-enhanced-flag" in classes:
            # Existing Standard CSS uses .sheet-enhanced-flag:not(:checked) ~ ...
            self.parts.append('<span class="sheet-enhanced-flag" hidden></span>')
            self.mode_flags += 1
        elif self.skip or drop:
            if tag not in {"br", "hr", "input", "img", "wbr"}:
                self.skip.append(tag)
        else:
            self.parts.append(self.get_starttag_text())

    handle_startendtag = handle_starttag

    def handle_endtag(self, tag):
        if self.skip:
            if self.skip.pop() != tag:
                raise ValueError(f"Mismatched removed tag near line {self.getpos()[0]}")
        else:
            self.parts.append(f"</{tag}>")

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)

    def handle_entityref(self, name):
        self.handle_data(f"&{name};")

    def handle_charref(self, name):
        self.handle_data(f"&#{name};")


def standard_sheet(source):
    markup, worker = source.split('<script type="text/worker">')
    worker, tail = worker.split("</script>")
    parser = StandardMarkup()
    parser.feed(markup)
    parser.close()
    if parser.skip or parser.mode_flags != 1 or tail.strip():
        raise ValueError("Check sheet markup, mode switch and worker boundaries.")
    body, template = "".join(parser.parts).split("<rolltemplate")
    # A saved Pro setting must never disable native actions on an imported sheet.
    guard = "if (isCheckedAttr(v.sta_enhanced)) return;"
    if worker.count(guard) != 1:
        raise ValueError("Review the Standard worker mode guard.")
    worker = worker.replace(guard, "")
    if '!sta' in body or 'name="attr_sta_enhanced"' in body or 'sheet-rolltemplate-stanative' not in template:
        raise ValueError("Unexpected Standard dependencies or missing roll template.")
    standard = body + "<rolltemplate" + template + '<script type="text/worker">' + worker + '</script>\n'
    return standard, body, worker


def build_editions(version):
    html = (ROOT / "src/sheet.html").read_bytes()
    css = (ROOT / "src/sheet.css").read_bytes()
    label = f"\nRelease {version}\n".encode()
    standard, body, worker = standard_sheet(html.decode())
    page = (COMPANION / "page.html").read_text(encoding="utf-8")
    for key, source in {
        "VERSION": version, "CSS": css.decode(), "SHEET": body, "WORKER": worker,
        "HOST": (COMPANION / "host.js").read_text(encoding="utf-8"),
        "APP": (COMPANION / "app.js").read_text(encoding="utf-8"),
    }.items():
        marker = f"<!--{key}-->"
        if page.count(marker) != 1:
            raise ValueError(f"Missing or duplicated {marker} in companion template")
        page = page.replace(marker, source)
    shared = {f"docs/{name}.md": (ROOT / f"docs/{name}.md").read_bytes()
              for name in ("roll20-setup", "api-commands", "character-types", "gm-guide")}
    shared["LICENSE"] = (ROOT / "LICENSE").read_bytes()
    return {
        "Free-Plus": {
            **shared,
            "START-HERE.txt": (COMPANION / "start.txt").read_bytes() + label,
            "STA2e-Companion.html": page.encode(),
            "Roll20-Macros.txt": (COMPANION / "macros.txt").read_bytes(),
            "standard-source/sheet.html": standard.encode(),
            "standard-source/sheet.css": css,
        },
        "Pro-Elite": {
            **shared,
            "START-HERE.txt": (ROOT / "scripts/pro-start.txt").read_bytes() + label,
            "src/sheet.html": html, "src/sheet.css": css,
            "src/api-script.js": (ROOT / "src/api-script.js").read_bytes(),
        },
    }


def save_files(paths, out):
    """Check the whole set before writing anything. Unchanged files are a no-op."""
    for path in paths:
        target = out / path.name
        if target.exists() and target.read_bytes() != path.read_bytes():
            raise ValueError(f"{target.name} already exists with different contents. Choose a new --version.")
    for path in paths:
        target = out / path.name
        if not target.exists():
            path.rename(target)


def package(out, version):
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}", version):
        raise ValueError("Use a release label containing letters, numbers, dots, dashes or underscores.")
    editions = build_editions(version)
    out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out) as temp:
        staged = {}
        for edition, files in editions.items():
            name = f"STA2e-Roll20-{edition}-{version}.zip"
            path = Path(temp) / name
            with ZipFile(path, "w") as archive:
                for filename, contents in files.items():
                    # Stable timestamps make identical inputs reproducible.
                    entry = ZipInfo(filename)
                    entry.external_attr = 0o100644 << 16
                    archive.writestr(entry, contents, compress_type=ZIP_DEFLATED)
            with ZipFile(path) as archive:
                if archive.namelist() != list(files) or any(archive.read(f) != data for f, data in files.items()):
                    raise ValueError(f"Archive verification failed for {edition}")
            staged[edition] = path
        save_files(staged.values(), out)
        return {edition: out / path.name for edition, path in staged.items()}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--version", default=datetime.date.today().isoformat(), help="Default is today's date")
    cli.add_argument("--out", type=Path, default=Path.home() / "Downloads", help="Default is ~/Downloads")
    args = cli.parse_args()
    try:
        paths = package(args.out.expanduser(), args.version)
        for path in paths.values():
            print(path)
    except (ValueError, OSError) as exc:
        cli.error(str(exc))
