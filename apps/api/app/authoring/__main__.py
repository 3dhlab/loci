"""Local-only authoring command. All structured results go to stdout."""
import argparse
import json
import os
from pathlib import Path
import sys
from pydantic import ValidationError
from .document import checks, Document, digest, import_cues
from .media import register
from .store import Store, Conflict


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--workspace', type=Path)
    sub = p.add_subparsers(dest='cmd', required=True)
    for name in ('schema', 'cues', 'list', 'register', 'check', 'plan', 'apply', 'read', 'history', 'prepare', 'restore', 'serve'):
        a = sub.add_parser(name)
        if name == 'register':
            a.add_argument('paths', type=Path, nargs='+')
        if name in ('check', 'plan', 'apply', 'cues'):
            a.add_argument('file', type=Path)
        if name in ('prepare', 'read', 'history', 'restore'):
            a.add_argument('key')
        if name in ('read', 'restore'):
            a.add_argument('--revision', type=int, required=name == 'restore')
        if name in ('prepare', 'restore', 'plan', 'apply'):
            a.add_argument('--expect', type=int, required=True)
        if name == 'serve':
            a.add_argument('--web', type=Path, required=True)
            a.add_argument('--port', default=18875, type=int)
    args = p.parse_args()
    cmd = args.cmd
    if cmd == 'schema':
        return Document.model_json_schema()
    if cmd == 'cues':
        with args.file.open('rb') as stream:
            return import_cues(args.file.name, stream.read(8000001))
    if cmd == 'check':
        doc = Document.model_validate_json(args.file.read_bytes())
        return dict(fingerprint=digest(doc.model_dump()), issues=checks(doc))
    if not args.workspace:
        p.error('--workspace required')
    if getattr(args, 'revision', None) is not None and args.revision < 1:
        p.error('Revision must be positive.')
    store = Store(args.workspace)
    if cmd == 'serve':
        import uvicorn
        from .server import build
        uvicorn.run(build(store, args.web, args.port), host='127.0.0.1', port=args.port,
                    proxy_headers=False, access_log=False)
    elif cmd == 'register':
        entries = []
        for path in args.paths:
            with path.open('rb') as stream:
                entries.append(store.register(register(store.root, stream, path.name)))
        return entries
    elif cmd == 'list':
        return store.index()
    elif cmd in ('plan', 'apply'):
        return store.save(Document.model_validate_json(args.file.read_bytes()), args.expect, cmd == 'apply')
    elif cmd in ('read', 'restore'):
        body = store.read(args.key, args.revision)['body']
        return body if cmd == 'read' else store.save(Document.model_validate(body), args.expect, True)
    elif cmd == 'history':
        return store.history(args.key)
    elif cmd == 'prepare':
        return store.prepare(args.key, args.expect)


if __name__ == '__main__':
    try:
        result = main()
        if result is not None:
            print(json.dumps(result, indent=2, default=str, ensure_ascii=False))
        if isinstance(result, dict) and set(result) == {'fingerprint','issues'} and result.get('issues'):
            sys.exit(2)
    except (ValidationError, KeyError, ValueError, OSError, Conflict) as exc:
        msg = exc.errors(include_input=False, include_url=False) if isinstance(exc, ValidationError) else str(exc)
        print(json.dumps({'error': msg}, default=str), file=sys.stderr)
        sys.exit(1)
