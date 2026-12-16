"""Exact logical filenames and non-destructive restore filesystem admission."""
from __future__ import annotations

import json
import os
from pathlib import Path, PurePosixPath
import re
import tempfile
import unicodedata

MAX_DIAGNOSTICS = 32 * 1024 * 1024


class PathConflictError(ValueError):
    def __init__(self, issues, context):
        self.issues = issues
        first = issues[0] if issues else {}
        super().__init__(f"{context}: {len(issues)} path conflicts. First: " + json.dumps(first, ensure_ascii=True))


def strict_json(raw):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("Backup JSON contains a duplicate key")
            result[key] = value
        return result
    return json.loads(raw, object_pairs_hook=unique)


def logical_name(name, roots, directories):
    if not isinstance(name, str) or not name or '\x00' in name:
        raise ValueError("Invalid logical backup path")
    parts = name.split('/')
    if any(part in {'', '.', '..'} for part in parts) or parts[0] not in roots:
        raise ValueError("Backup path escapes its allowed data roots")
    if len(parts) > 1 and parts[0] not in directories:
        raise ValueError("A file data root cannot have children")
    return PurePosixPath(name)


def namespace(files, directories, roots, directory_roots, limit):
    nodes = {}
    issues = []
    if len(directories) != len(set(directories)):
        raise ValueError("Backup declares duplicate directories")
    def add(name, kind):
        logical_name(name, roots, directory_roots)
        previous = nodes.get(name)
        if previous and previous != kind:
            issues.append({'path': name, 'other': name, 'reason': 'File/directory conflict'})
        else:
            nodes[name] = kind
        if len(nodes) > limit:
            raise ValueError("Backup namespace exceeds its entry limit")
    for name in directories:
        add(name, 'directory')
    for name in files:
        add(name, 'file')
    for name in list(nodes):
        parts = name.split('/')
        for index in range(1, len(parts)):
            add('/'.join(parts[:index]), 'directory')
    for root in roots:
        if root in nodes and nodes[root] != ('directory' if root in directory_roots else 'file'):
            issues.append({'path':root, 'other':root, 'reason':'Incorrect data root type'})
    if issues:
        raise PathConflictError(issues, 'Invalid backup namespace')
    return nodes


def windows_problem(part):
    if any(ord(char) < 32 or char in '<>:"\\|?*' for char in part):
        return 'Filename contains characters unavailable on Windows'
    if part.endswith(('.', ' ')):
        return 'Filename has trailing dots or spaces'
    if re.fullmatch(r'(?i)(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\..*)?', part):
        return 'Filename is reserved on Windows'
    if any(0xD800 <= ord(char) <= 0xDFFF for char in part):
        return 'Filename contains bytes unavailable on Windows'
    return None


def portability_issues(nodes):
    """Advisories only: the actual destination probe is authoritative."""
    issues, folded = [], {}
    size = 0
    for name in sorted(nodes):
        key = unicodedata.normalize('NFC', name).casefold()
        other = folded.setdefault(key, name)
        reasons = []
        if other != name:
            reasons.append(('Case or Unicode normalization differs', other))
        problem = next((windows_problem(part) for part in name.split('/') if windows_problem(part)), None)
        if problem:
            reasons.append((problem, ''))
        for reason, peer in reasons:
            row = {'path':name, 'other':peer, 'reason':reason}
            size += len(json.dumps(row).encode()) + 2
            if size > MAX_DIAGNOSTICS - 1024:
                raise ValueError('Backup path diagnostics exceed their byte limit')
            issues.append(row)
    return issues


def destination_issues(stage, nodes):
    """Probe exact names on the restore volume, without touching live stores.

    Track physical directory/file identities too: differently named directories
    must not silently collapse even when their child filenames never overlap.
    """
    issues, identities, blocked = [], {}, set()
    size = 0
    with tempfile.TemporaryDirectory(prefix='.path-probe-', dir=stage) as temporary:
        probe = Path(temporary)
        for name in sorted(nodes, key=lambda item: (item.count('/'), item)):
            parts = name.split('/')
            problem = next((windows_problem(part) for part in parts if windows_problem(part)), None) if os.name == 'nt' else None
            parent = '/'.join(parts[:-1])
            if parent in blocked:
                problem = 'Parent path cannot be represented on this filesystem'
            path = probe.joinpath(*parts)
            other = ''
            if not problem:
                try:
                    if nodes[name] == 'directory':
                        try: path.mkdir()
                        except FileExistsError: pass
                    else:
                        try:
                            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                            os.close(fd)
                        except FileExistsError:
                            pass
                    info = path.lstat()
                    identity = (info.st_dev, info.st_ino)
                    other = identities.setdefault(identity, name) if info.st_ino else name
                    if other != name:
                        problem = 'Distinct names resolve to the same destination entry'
                except (OSError, UnicodeError) as exc:
                    problem = 'Destination rejected filename: ' + (os.strerror(exc.errno) if getattr(exc,'errno',None) else type(exc).__name__)
            if problem:
                blocked.add(name)
                row = {'path': name, 'other':other if other != name else '', 'reason':problem}
                size += len(json.dumps(row).encode()) + 2
                if size > MAX_DIAGNOSTICS - 1024:
                    raise ValueError('Restore path diagnostics exceed their byte limit')
                issues.append(row)
        # Read each directory once rather than once per child. This also checks
        # normalization/case preservation on filesystems without stable IDs.
        unverified = set(nodes).difference(blocked)
        for parent, directories, files in os.walk(probe,followlinks=False):
            for leaf in directories+files:
                actual=(Path(parent)/leaf).relative_to(probe).as_posix()
                unverified.discard(actual)
        for name in sorted(unverified):
            row={'path':name,'other':'','reason':'Destination cannot preserve the exact original path spelling'}
            size+=len(json.dumps(row).encode())+2
            if size>MAX_DIAGNOSTICS-1024:
                raise ValueError('Restore path diagnostics exceed their byte limit')
            issues.append(row)
    return issues
