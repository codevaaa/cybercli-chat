"""Reproducible MV3 ZIP with an explicit shipping allowlist. No test or profile data."""
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parent
manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
files = {
    "manifest.json",
    "dist/field-engine.js",
    "src/background/service-worker.js",
    "dist/content.js",
    "src/content/local-engine.js",
    "src/capture/capture.html",
    "src/capture/capture.css",
    "src/capture/capture.js",
    "src/options/options.js",
    "src/options/options.html",
    "src/sidepanel/sidepanel.html",
    "src/sidepanel/sidepanel.js",
    "src/sidepanel/page-actions.js",
    "assets/icons/codic-mark.svg",
    *(f"assets/icons/icon-{size}.png" for size in (16, 32, 48, 128, 256, 512)),
    *(f"src/styles/{name}.css" for name in ("content", "options", "sidepanel", "theme")),
    *(f"src/lib/{name}.js" for name in (
        "background-api", "browser-actions", "brand", "config", "icons", "insights", "markdown", "review",
        "session", "theme", "workspace", "writing",
    )),
}
archive = root / "release" / f"codic-extension-{manifest['version']}.zip"
archive.parent.mkdir(exist_ok=True)
with ZipFile(archive, "w") as output:
    for name in sorted(files):
        data = (root / name).read_bytes()
        if not data:
            raise ValueError(f"Missing release file {name}")
        output.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED, compresslevel=9)
with ZipFile(archive) as check:
    if check.testzip() or set(check.namelist()) != files:
        raise ValueError("Extension package verification failed")
digest = hashlib.sha256(archive.read_bytes()).hexdigest()
archive.with_suffix(".zip.sha256").write_text(f"{digest}  {archive.name}\n", encoding="ascii")
print(f"{archive} · {len(files)} files · SHA-256 {digest}")
