"""Create and check the Codic API deployment without copying a working directory."""
import argparse
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from zipfile import ZipFile, ZipInfo


BACKEND = Path(__file__).resolve().parents[1]
ROOT = BACKEND.parent
DIST = BACKEND / "dist"
PACKAGE = json.loads((BACKEND / "package.json").read_text(encoding="utf-8"))
ZIP = DIST / f"{PACKAGE['name']}-{PACKAGE['version']}.zip"
CHECKSUM = ZIP.with_suffix(".zip.sha256")

# The API uses explicit ESM paths, including literal lazy imports and worker URLs.
IMPORT = re.compile(r"""(?:\bfrom\s+|\bimport\s*(?:\(\s*)?|\bnew URL\(\s*)['"](\.{1,2}/[^'"]+\.m?js)['"]""")
EXCLUDED = re.compile(r"(^|/)(?:\.|tests?/|test[_A-Z]|check_|hunt/)|\.test\.|fixture|hunt\.routes|HuntSession", re.I)
SECRET = re.compile(
    r"-----BEGIN (?:\w+ )?PRIVATE KEY-----\s+[A-Za-z0-9+/]{24,}|(?:mongodb(?:\+srv)?|https?)://[^/\s:@]+:[^/\s@]+@"
    r"|(?:sk-(?:proj-)?|AIza)[A-Za-z0-9_-]{32,}|eyJ[A-Za-z0-9_-]{16,}\.eyJ[A-Za-z0-9_-]{16,}\."
)


def read(path):
    if path.is_symlink() or not path.resolve(strict=True).is_relative_to(ROOT):
        raise ValueError(f"Unexpected input path {path.name}")
    text = path.read_text(encoding="utf-8")  # normalize CRLF in text inputs
    if "\0" in text:
        raise ValueError(f"Unexpected binary in {path.name}")
    return text


def runtime_source(name, text):
    # The separate hunt engine is outside this release. Remove both entry points
    # from the archive only, and fail if the source boundaries no longer match.
    if name == "backend/src/server.js":
        for line in ("import huntRoutes from './routes/hunt.routes.js'", "app.use('/api/v1/hunt', huntRoutes)"):
            if text.count(line) != 1:
                raise ValueError("Review the optional server routes before packaging")
            text = text.replace(line, "")
    if name == "backend/src/routes/chat.routes.js":
        begin = text.index("    // 7.5 Slash command detection")
        end = text.index("    // 8. Call LLM Gateway", begin)
        text = text[:begin] + text[end:]
    if name == "backend/src/routes/org.routes.js":
        begin = text.index("// DEV BYPASS:")
        end = text.index("export default router", begin)
        text = text[:begin] + text[end:]
    return text


def release_files():
    scripts = {key: PACKAGE["scripts"][key] for key in ("start", "build", "dossier:worker")}
    manifest = {**PACKAGE, "scripts": scripts}
    files = {
        "README.md": read(BACKEND / "docs/install-backend.md"),
        "backend/package.json": json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        "backend/package-lock.json": read(BACKEND / "package-lock.json"),
        "backend/Dockerfile": read(BACKEND / "Dockerfile"),
    }
    sandbox = "backend/src/services/dossier/sandbox/"
    for filename in ("Dockerfile", "runtime.py", "data_runtime.py", "export_dossier.py"):
        files[sandbox + filename] = read(ROOT / sandbox / filename)
    pending = [BACKEND / "src/server.js", BACKEND / "scripts/verify-server.mjs"]
    while pending:
        path = pending.pop()
        name = path.relative_to(ROOT).as_posix()
        if name in files:
            continue
        if EXCLUDED.search(name) or not (name.startswith("backend/src/") or name in {
            "backend/scripts/verify-server.mjs", "shared/editor-release.mjs",
        }):
            raise ValueError(f"Unexpected runtime dependency {name}")
        text = runtime_source(name, read(path))
        files[name] = text
        pending.extend((path.parent / ref).resolve(strict=True) for ref in IMPORT.findall(text))
    for required in ("shared/editor-release.mjs", "backend/src/services/dossier/worker.js",
                     "backend/src/services/dossier/pdfWorker.js", "backend/src/services/coder/chatTurn.js"):
        if required not in files:
            raise ValueError(f"Missing runtime dependency {required}")
    for name, text in files.items():
        if SECRET.search(text):
            raise ValueError(f"Credential pattern in {name}")
    payload = {name: text.encode("utf-8") for name, text in files.items()}
    payload["SHA256SUMS"] = "".join(
        f"{sha256(payload[name]).hexdigest()}  {name}\n" for name in sorted(payload)
    ).encode("utf-8")
    return payload


def archive(files):
    output = BytesIO()
    with ZipFile(output, "w") as target:
        for name in sorted(files):
            entry = ZipInfo(name, date_time=(2000, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            # Stored entries avoid dependence on the host zlib implementation.
            target.writestr(entry, files[name])
    return output.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--smoke", action="store_true", help="Install production dependencies in a temporary copy and check startup")
    options = parser.parse_args()
    files = release_files()
    data = archive(files)
    digest = f"{sha256(data).hexdigest()}  {ZIP.name}\n".encode("ascii")
    if not options.verify:
        DIST.mkdir(exist_ok=True)
        ZIP.write_bytes(data)
        CHECKSUM.write_bytes(digest)
    if ZIP.read_bytes() != data or CHECKSUM.read_bytes() != digest:
        raise ValueError("The ZIP or its checksum differs from the current release inputs")
    with ZipFile(ZIP) as result:
        if result.namelist() != sorted(files) or any(result.read(n) != value for n, value in files.items()):
            raise ValueError("Unexpected archive contents")
    print(f"Verified {len(files)} files, {len(data)} bytes")
    print(digest.decode("ascii").strip())
    if options.smoke:
        npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
        if not npm:
            raise RuntimeError("npm is required for the deployment check")
        # Keep developer credentials and database/provider settings out of the child API.
        allowed = {"PATH", "HOME", "WINDIR", "SYSTEMROOT", "USERPROFILE", "TEMP", "TMP",
                   "APPDATA", "LOCALAPPDATA", "COMSPEC", "PATHEXT", "NPM_CONFIG_OFFLINE", "NPM_CONFIG_CACHE"}
        env = {k: v for k, v in os.environ.items() if k.upper() in allowed}
        with tempfile.TemporaryDirectory(prefix="codeva-verify-") as tmp:
            with ZipFile(BytesIO(data)) as release:
                release.extractall(tmp)
            root = Path(tmp)
            for name, payload in files.items():
                if (root / name).read_bytes() != payload:
                    raise ValueError(f"Extraction mismatch: {name}")
            for command in (["ci", "--omit=dev", "--no-fund", "--no-audit"],
                            ["ls", "--omit=dev", "--depth=0"], ["run", "build"]):
                subprocess.run([npm, *command], cwd=root / "backend", check=True, timeout=300, env=env)


if __name__ == "__main__":
    main()
