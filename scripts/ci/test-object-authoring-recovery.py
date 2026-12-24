"""Exercise private authoring on two throwaway Unix-socket clusters, with generated media only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time

import psycopg
from psycopg import sql

ROOT = Path(__file__).resolve().parents[2]
MEDIA = ROOT / 'apps/web/tests/fixtures'
DB = 'loci_authoring'


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def run(*argv, cwd=None):
    return subprocess.run(argv, cwd=cwd, check=True, text=True, capture_output=True, timeout=120).stdout


def enable_vector(connection):
    connection.execute('CREATE EXTENSION vector')


def check_rows(connection, receipt, root):
    for table, count in receipt['counts'].items():
        rows = connection.execute(sql.SQL('select to_jsonb(x) from {} x').format(
            sql.Identifier(receipt['schema'], table))).fetchall()
        require(count == len(rows), 'Restored row count differs for ' + table)
        for (item,) in rows:
            require(not item.get('is_published'), 'Unexpected publication flag')
            for field in ('storage_path', 'source_path', 'public_poster_path', 'output_mp4_path'):
                if item.get(field):
                    path = Path(item[field]).resolve(strict=True)
                    require(path.is_relative_to(root) and path.is_file(), 'Media outside workspace')


def hashes(root):
    return {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest()
            for folder in ('sources', 'renditions') for p in (root / folder).rglob('*') if p.is_file()}


def snapshot(connection):
    tables = connection.execute("""
        SELECT schemaname, tablename FROM pg_tables
        WHERE schemaname = 'public' OR starts_with(schemaname, 'draft_')
        ORDER BY 1, 2
    """).fetchall()
    result = {}
    for schema, table in tables:
        query = sql.SQL('SELECT to_jsonb(x)::text FROM {} x ORDER BY 1').format(sql.Identifier(schema, table))
        rows = connection.execute(query).fetchall()
        result[schema, table] = hashlib.sha256(json.dumps(rows).encode()).hexdigest()
    return result


def browser_journey(work, phase, reverse):
    web = ROOT / 'apps/web'
    require((web / 'dist-local/index.html').is_file(), 'Build the local editor first')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    origin = f'http://127.0.0.1:{port}'
    log = work / 'browser-server.log'
    with log.open('w') as output:
        server = subprocess.Popen(
            [sys.executable, '-m', 'app.authoring', '--workspace', work, 'serve',
             '--web', web / 'dist-local', '--port', str(port)],
            cwd=ROOT / 'apps/api', stdout=output, stderr=subprocess.STDOUT)
        try:
            for _ in range(200):
                if server.poll() is not None:
                    raise RuntimeError(log.read_text())
                if 'Uvicorn running on ' + origin in log.read_text():
                    break
                time.sleep(.1)
            else:
                raise RuntimeError('Local editor failed to start')
            subprocess.run(['node', web / 'tests/browser/object-authoring-journey.mjs', origin, phase, reverse],
                           check=True, timeout=150)
        finally:
            if server.poll() is None:
                server.terminate()
                server.wait(timeout=15)


def exercise(temp, browser=False):
    key = 'color-study' if browser else 'cube'
    reverse = temp / 'reverse.mp4'
    work, backup = temp / 'work', temp / 'backup'
    backup.mkdir()
    data = work / 'postgres'

    def author(*args):
        return json.loads(run(sys.executable, '-m', 'app.authoring', '--workspace', work, *args,
                              cwd=ROOT / 'apps/api'))

    for phase in ('fresh', 'restored'):
        work.mkdir()
        sock = temp / phase
        sock.mkdir()
        (work / 'socket').write_text(str(sock))
        run('initdb', '-D', data, '--auth-local=peer', '--auth-host=reject', '--no-locale',
            '--encoding=UTF8', '--data-checksums')
        run('pg_ctl', '-D', data, '-l', work / 'database.log', '-o',
            f"-c listen_addresses='' -k {sock} -p 5432", '-w', 'start')
        try:
            address = ['-h', sock, '-p', '5432']
            run('createdb', *address, DB)
            with psycopg.connect(host=str(sock), port=5432, dbname=DB, autocommit=True) as db:
                require(Path(db.execute('show data_directory').fetchone()[0]).resolve() == data
                        and db.execute('show listen_addresses').fetchone()[0] == '', 'Wrong cluster')
                if phase == 'fresh':
                    enable_vector(db)
                    require(author('list') == {'objects': [], 'sources': []}, 'Expected empty workspace')
                    video = MEDIA / 'synthetic-12s.mp4'
                    run('ffmpeg', '-nostdin', '-v', 'error', '-i', video, '-an', '-vf', 'reverse',
                        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', reverse)
                    file = temp / 'draft.json'
                    if browser:
                        browser_journey(work, phase, reverse)
                        doc = author('read', key)
                        file.write_text(json.dumps(doc))
                        require(not author('check', file)['issues'], 'Editor produced an invalid document')
                        require(not author('plan', file, '--expect', '1')['changed'], 'Editor and CLI differ')
                    else:
                        model, poster, a, b = author('register', MEDIA / 'synthetic-cube.glb',
                                                     MEDIA / 'synthetic-poster.png', video, reverse)
                        doc = dict(format='loci.object/v1', id=key, title='Cube', accession='01',
                                   collection='Test', project_id='00000000-0000-4000-8000-000000000001',
                                   model=model['key'], poster=poster['key'], rights_reviewed=True,
                                   summary='', source_url='', recordings=[], annotations=[])
                        pin = dict(id='edge', title='Edge', point=[0.5, 0.5, 0],
                                   camera=dict(position=[2, 1, 2], target=[0, 0, 0]), clips=[])
                        doc['annotations'].append(pin)
                        for name, asset in [('blue', a), ('violet', b)]:
                            end = asset['duration_ms']
                            doc['recordings'].append(dict(id=name, title=name, duration_ms=end,
                                kind='transcript', language='en', reviewed=True, media=asset['key'],
                                credits=[dict(speaker='Example ' + name, start_ms=0, end_ms=end)],
                                cues=[dict(start_ms=0, end_ms=4000, text=name)]))
                            pin['clips'].append(dict(id='clip-' + name, title=name, video_id=name,
                                                     start_ms=500, end_ms=3500))
                        file.write_text(json.dumps(doc))
                        require(not author('check', file)['issues'], 'Invalid fixture')
                        require(author('apply', file, '--expect', '0')['rev'] == 1, 'First save failed')
                    first = author('read', key)
                    receipt = author('prepare', key, '--expect', '1')
                    file.write_text(json.dumps(dict(doc, title='Second revision')))
                    require(author('apply', file, '--expect', '1')['rev'] == 2, 'Edit failed')
                    file.write_text(json.dumps(doc))
                    try:
                        author('apply', file, '--expect', '1')
                    except subprocess.CalledProcessError as error:
                        require(error.returncode == 1 and 'newer revision' in (error.stderr or ''),
                                'Wrong failure during stale edit')
                    else:
                        raise RuntimeError('Stale write accepted')
                    require(author('restore', key, '--revision', '1', '--expect', '2')['rev'] == 3,
                            'History was not preserved')
                    require(author('apply', file, '--expect', '3')['rev'] == 3, 'Retry added a revision')
                    history = author('history', key)
                    require([r['rev'] for r in history] == [3, 2, 1], 'Unexpected revision history')
                    require([r['prepared'] for r in history] == [False, False, True], 'Prior preview lost')
                    latest = author('prepare', key, '--expect', '3')
                    require(latest['clips'] == receipt['clips'], 'Reverting edits changed the outputs')
                    require(latest['schema'] != receipt['schema'], 'Revisions share a snapshot')
                    history = author('history', key)
                    require([r['prepared'] for r in history] == [True, False, True], 'Snapshot history changed')
                    baseline = snapshot(db)
                    require(baseline, 'No snapshot tables found')
                    files = hashes(work)
                    require(len(files) == 12, 'Expected four sources and two sets of four outputs')
                    run('pg_dump', *address, '-Fc', '--no-owner', '--no-acl', '-f', backup / 'db.dump', DB)
                    for name in ('sources', 'renditions'):
                        shutil.copytree(work / name, backup / name)
                else:
                    require(hashes(backup) == files, 'Backup differs from the original')
                    for name in ('sources', 'renditions'):
                        shutil.copytree(backup / name, work / name)
                    run('pg_restore', *address, '--single-transaction', '--no-owner', '--no-acl',
                        '-d', DB, backup / 'db.dump')
                    require(snapshot(db) == baseline, 'Recovered database rows differ')
                    require(author('history', key) == history, 'Revision history changed')
                    require(author('read', key) == first, 'Restored draft changed')
                    require(author('read', key, '--revision', '2')['title'] == 'Second revision',
                            'Intermediate edit missing')
                    require(hashes(work) == files, 'Restored media differs')
                    check_rows(db, receipt, work)
                    # Only damage a disposable restored copy. A bad file must not be silently adopted.
                    clip = next(iter(receipt['clips'].values()))
                    caption = Path('renditions') / clip['folder'] / 'captions.vtt'
                    (work / caption).write_bytes(b'WEBVTT\n\n')
                    try:
                        author('prepare', key, '--expect', '3')
                    except subprocess.CalledProcessError as error:
                        require(error.returncode == 1 and 'does not match its receipt' in (error.stderr or ''),
                                'Unexpected failure on damaged captions')
                    else:
                        raise RuntimeError('Damaged caption accepted')
                    require(snapshot(db) == baseline, 'Failed verification changed the database')
                    require(hashes(backup) == files, 'Backup changed during recovery')
                    shutil.copyfile(backup / caption, work / caption)
                    recovered = author('prepare', key, '--expect', '3')
                    require(latest == recovered, 'Recovered preview receipt changed')
                    check_rows(db, recovered, work)
                    require(hashes(work) == files, 'Unexpected media mutation')
                    if browser:
                        browser_journey(work, phase, reverse)
                    require(snapshot(db) == baseline, 'Reopening the preview changed stored data')
                    require(hashes(temp / 'original') == files, 'Source media changed during restore')
                    print(f'PASS {len(baseline)} table hashes, {len(files)} files, damaged caption rejected and recovered')
        finally:
            run('pg_ctl', '-D', data, '-m', 'fast', '-w', 'stop')
        run('pg_checksums', '--check', '-D', data)
        print('PASS', phase, 'PostgreSQL checksums')
        if phase == 'fresh':
            work.rename(temp / 'original')
    print('PASS clean workspace, two sources, stale edit rejection, three revisions, recovery and media')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--browser', action='store_true', help='Create and reopen the object in Chromium')
    args = parser.parse_args()
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix='loci-recovery-', dir='/tmp') as directory:
        try:
            exercise(Path(directory).resolve(), args.browser)
        except subprocess.CalledProcessError as error:
            if error.stderr:
                print(error.stderr, file=sys.stderr)
            raise
