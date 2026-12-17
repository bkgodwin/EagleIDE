"""Fingerprint the local scripts and styles used by the IDE document."""

import hashlib
import re
from functools import lru_cache
from pathlib import Path


_DOCUMENT_ASSET = re.compile(
    r'(?P<prefix>(?:src|href)="/static/)'
    r'(?P<path>js/[\w./-]+\.js|vendor/[\w./@-]+\.(?:js|css)|css/main\.css)(?:\?v=[^"]*)?"'
)
_STYLESHEET_IMPORT = re.compile(
    r'(?P<prefix>^@import url\(")(?P<path>[\w./-]+\.css)(?:\?v=[^"]*)?"',
    re.MULTILINE,
)


def fingerprint(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()[:20]


@lru_cache(maxsize=256)
def _cached_file_version(path: Path, mtime_ns: int, size: int) -> str:
    return fingerprint(path.read_bytes())


def _file_version(path: Path) -> str:
    stat = path.stat()
    return _cached_file_version(path, stat.st_mtime_ns, stat.st_size)


@lru_cache(maxsize=16)
def _cached_text(path: Path, mtime_ns: int, size: int) -> str:
    return path.read_text(encoding="utf-8")


def _source(path: Path) -> str:
    stat = path.stat()
    return _cached_text(path, stat.st_mtime_ns, stat.st_size)


@lru_cache(maxsize=16)
def _render(source: str, versions: tuple, stylesheet: bool, release: str = "") -> bytes:
    lookup = dict(versions)
    pattern = _STYLESHEET_IMPORT if stylesheet else _DOCUMENT_ASSET
    content = pattern.sub(lambda match: f'{match["prefix"]}{match["path"]}?v={lookup[match["path"]]}"', source)
    return content.replace('name="eagle-release" content=""',
                           f'name="eagle-release" content="{release}"').encode("utf-8")


@lru_cache(maxsize=4)
def deployment_version(index: Path, static_dir: Path) -> str:
    """One public release identifier per process, including optional features.

    Deploy complete source trees before restarting the server. Do not inspect
    runtime/account stores or rescan the tree on classroom health probes.
    """
    assets = sorted(path for folder in ("js", "css")
                    for path in (static_dir / folder).rglob("*")
                    if path.suffix in {".js", ".css"})
    digest = hashlib.sha256(index.read_bytes())
    for path in assets:
        digest.update(path.relative_to(static_dir).as_posix().encode())
        digest.update(_file_version(path).encode())
    return digest.hexdigest()[:20]


def render_stylesheet(static_dir: Path) -> bytes:
    css_dir = static_dir / "css"
    source = _source(css_dir / "main.css")
    versions = tuple((match["path"], _file_version(css_dir / match["path"]))
                     for match in _STYLESHEET_IMPORT.finditer(source))
    return _render(source, versions, True)


def render_document(index: Path, static_dir: Path) -> bytes:
    source = _source(index)
    versions = []
    for match in _DOCUMENT_ASSET.finditer(source):
        path = match["path"]
        version = (
            fingerprint(render_stylesheet(static_dir))
            if path == "css/main.css"
            else _file_version(static_dir / path)
        )
        versions.append((path, version))
    return _render(source, tuple(versions), False, deployment_version(index, static_dir))
