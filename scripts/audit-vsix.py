"""Fail closed on unexpected first-party files; verify every packaged project file."""
import hashlib
import json
import pathlib
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

expected = json.loads(pathlib.Path("package.json").read_text())
allowed = set(["CHANGELOG.md","README.md","INSTALL.md","FEATURES.md","SECURITY.md","approval.cjs","autonomous-computer.cjs","LICENSE","THIRD_PARTY_NOTICES.md","browser-batch.cjs","browser-control.cjs","browser-target.cjs","change-checkpoint.cjs","chat-history.cjs","chrome-companion/popup.js","chrome-companion/README.md","chrome-companion/worker.js","chrome-companion/popup.html","chrome-companion/popup.css","chrome-link.cjs","context-ignore.cjs","companion-smoke.cjs","chrome-companion/page-ops.js","copy-content.cjs","companion-browser.cjs","chrome-companion/manifest.json","computer-tool-result.cjs","core.cjs","desktop/DesktopBridge.swift","desktop-control.cjs","extension.cjs","extensions-config.cjs","experience-bridge.cjs","media/icon.png","media/activity.svg","media/markdown.js","ide-context.cjs","media/sidebar.css","native-runtime-probe.cjs","native-agent-client.cjs","media/sidebar.js","package-lock.json","orchestration-bridge.cjs","native-runtime-worker.cjs","package.json","response-stream.cjs","native-workspace.cjs","run-activity.cjs","sdk-loader.cjs","parallel-review.cjs","usage-ledger.cjs","workspace-tree.cjs"])
canonical = {p.lower(): p for p in allowed}
canonical['license.txt'] = 'LICENSE'
# Only known redistributable production dependencies may be bundled.
dependency_prefixes = ("node_modules/ignore/", "node_modules/playwright-core/")
with zipfile.ZipFile(sys.argv[1]) as archive:
    names = archive.namelist()
    assert len(names) == len(set(names)), "Duplicate archive entries"
    assert archive.testzip() is None, "Corrupt archive entry"
    project = set()
    for name in names:
        path = pathlib.PurePosixPath(name)
        assert not path.is_absolute() and ".." not in path.parts and "\\" not in name, "Unsafe archive path"
        if name.endswith("/"):
            continue
        if name in ("[Content_Types].xml", "extension.vsixmanifest"):
            continue
        assert name.startswith("extension/"), "Unexpected archive root"
        rel = name.removeprefix("extension/")
        payload = archive.read(name)
        if rel.startswith(dependency_prefixes):
            assert not any(part == ".env" or part.startswith(".env.") or part in (".git", ".github") for part in path.parts), "Unexpected dependency entry"
            assert payload == pathlib.Path(rel).read_bytes(), "Dependency file mismatch: " + rel
            continue
        assert rel.lower() in canonical, "Unexpected first-party archive entry: " + rel
        rel = canonical[rel.lower()]
        assert rel not in project, "Duplicate case-normalized project file: " + rel
        project.add(rel)
        # VSCE may rewrite relative documentation links and normalize package.json.
        if rel == "package.json":
            manifest = json.loads(payload)
            for key in ("publisher", "name", "version", "license", "description", "displayName", "main", "contributes"):
                assert manifest[key] == expected[key], "Manifest changed: " + key
        else:
            assert payload == pathlib.Path(rel).read_bytes(), "Source mismatch: " + rel
        assert not re.search(rb"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{30,}|gh[pousr]_[A-Za-z0-9]{30,}", payload), "Possible credential in first-party file"
    for required in ("README.md", "CHANGELOG.md", "LICENSE", "extension.cjs", "package.json", "media/icon.png"):
        assert required in project, "Missing required file: " + required
    root = ET.fromstring(archive.read("extension.vsixmanifest"))
    assert any(e.attrib.get("Id") == "Microsoft.VisualStudio.Code.PreRelease" and e.attrib.get("Value", "").lower() == "true" for e in root.iter()), "Not a pre-release VSIX"
    print(f"Verified {len(project)} first-party files; {len(names)} total archive entries")
    for name in sorted(names):
        if not name.endswith('/'):
            print(hashlib.sha256(archive.read(name)).hexdigest(), name)
print("SHA-256:", hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest())
