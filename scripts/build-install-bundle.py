#!/usr/bin/env python3
"""Build sideload release assets from an existing VSIX. No network access needed."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]


def checksum(data):
    return hashlib.sha256(data).hexdigest()


def write_zip(path, contents):
    if path.exists():
        raise FileExistsError(f"Refusing to overwrite {path}")
    with ZipFile(path, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name, data in sorted(contents.items()):
            archive.writestr(name, data)
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        assert set(archive.namelist()) == set(contents)
        for name, data in contents.items():
            assert archive.read(name) == data
    print(f"{path.name}: {path.stat().st_size:,} bytes, SHA-256 {checksum(path.read_bytes())}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("vsix", type=Path, help="Previously built and verified release VSIX")
    parser.add_argument("output", type=Path, help="Directory for new release ZIP files")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    project = json.loads((ROOT / "package.json").read_text())
    version = project["version"]
    vsix_name = f"cursor-for-vscode-{version}.vsix"
    vsix_data = args.vsix.read_bytes()
    companion = {}
    with ZipFile(args.vsix) as archive:
        if archive.testzip() is not None:
            raise ValueError("Invalid VSIX")
        packaged = json.loads(archive.read("extension/package.json"))
        for key in ("name", "publisher", "version"):
            if packaged[key] != project[key]:
                raise ValueError(f"VSIX {key} does not match source")
        prefix = "extension/chrome-companion/"
        for entry in archive.infolist():
            if entry.is_dir() or not entry.filename.startswith(prefix):
                continue
            relative = entry.filename[len(prefix):]
            local = ROOT / "chrome-companion" / relative
            if not relative or "/" in relative or "\\" in relative or relative in (".", ".."):
                raise ValueError("Unexpected Chrome companion path")
            data = archive.read(entry)
            if not local.is_file() or local.read_bytes() != data:
                raise ValueError(f"Companion differs from packaged release: {relative}")
            companion[f"chrome-companion/{relative}"] = data
    expected = {f"chrome-companion/{p.name}" for p in (ROOT / "chrome-companion").iterdir() if p.is_file()}
    if set(companion) != expected:
        raise ValueError("Companion release files do not match source")
    companion_version = json.loads(companion["chrome-companion/manifest.json"])["version"]
    license_data = (ROOT / "LICENSE").read_bytes()
    companion["chrome-companion/LICENSE"] = license_data
    guide = (ROOT / "INSTALL.md").read_bytes()

    standalone = dict(companion)
    standalone["INSTALL.md"] = guide
    write_zip(args.output / f"cursor-browser-companion-{companion_version}.zip", standalone)

    complete = dict(companion)
    complete.update({vsix_name: vsix_data, "INSTALL.md": guide, "LICENSE": license_data})
    sums = "".join(f"{checksum(data)}  {name}\n" for name, data in sorted(complete.items()))
    complete["SHA256SUMS.txt"] = sums.encode()
    write_zip(args.output / f"cursor-for-vscode-{version}-install.zip", complete)


if __name__ == "__main__":
    main()
