"""Immutable local sources and restartable clip preparation."""
from pathlib import Path
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import tempfile

from .document import digest, vtt

ASSET = re.compile(r'[0-9a-f]{64}\.(?:glb|mp4|jpg|png)\Z')


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def run(*args):
    try:
        return subprocess.run(args, capture_output=True, timeout=900, check=True).stdout
    except (subprocess.SubprocessError, OSError) as exc:
        raise ValueError(f'{args[0]} could not process this media. Check the files, codecs and available space.') from exc


def probe(path):
    data = json.loads(run('ffprobe', '-v', 'error', '-protocol_whitelist', 'file',
                          '-show_entries', 'format=duration:stream=codec_name,codec_type,width,height',
                          '-of', 'json', str(path)))
    videos = [r for r in data['streams'] if r['codec_type'] == 'video']
    if not videos or not videos[0].get('width'):
        raise ValueError('No playable video or image.')
    return videos[0], data


def inspect(path, ext):
    if ext == '.glb':
        with path.open('rb') as handle:
            head = handle.read(20)
            if len(head) != 20:
                raise ValueError('Truncated model.')
            magic, version, size, length, kind = struct.unpack('<4sIII4s', head)
            if (magic, version, size, kind) != (b'glTF', 2, path.stat().st_size, b'JSON') or length > min(size, 32000000):
                raise ValueError('Use a complete GLB 2.0 model.')
            doc = json.loads(handle.read(length))
            if not doc.get('meshes') or not doc.get('scenes'):
                raise ValueError('The model needs a scene and geometry.')
            if any('uri' in r for k in ['buffers', 'images'] for r in doc.get(k, [])):
                raise ValueError('Embed the textures and buffers in the GLB.')
        return {}
    video, data = probe(path)
    if video['codec_name'] != {'.mp4': 'h264', '.jpg': 'mjpeg', '.png': 'png'}[ext]:
        raise ValueError('Use H.264 MP4, PNG or JPEG.')
    if ext == '.mp4':
        if any(r['codec_type'] == 'audio' and r['codec_name'] != 'aac' for r in data['streams']):
            raise ValueError('Use AAC audio.')
        return {'duration_ms': round(float(data['format']['duration']) * 1000)}
    return {}


def register(root, stream, name):
    ext = Path(name).suffix.lower().replace('.jpeg', '.jpg')
    if ext not in ('.glb', '.mp4', '.jpg', '.png'):
        raise ValueError('Unsupported media type.')
    base = root / 'sources'
    base.mkdir(mode=0o700, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        path = Path(tmp) / ('upload' + ext)
        with path.open('xb') as out:
            while chunk := stream.read(1024 * 1024):
                if shutil.disk_usage(base).free < 1024 ** 3 or out.tell() + len(chunk) > 4 * 1024 ** 3:
                    raise ValueError('Insufficient space or file larger than 4 GiB.')
                out.write(chunk)
            out.flush()
            os.fsync(out.fileno())
        meta = inspect(path, ext)
        key = sha(path) + ext
        dest = base / key
        path.chmod(0o400)
        try:
            os.link(path, dest)
        except FileExistsError:
            source(root, key, True)
    return dict(key=key, name=Path(name).name[:240], size=dest.stat().st_size, **meta)


def source(root, key, verify=False):
    if not key or not ASSET.fullmatch(key):
        raise ValueError('Invalid asset reference.')
    path = root / 'sources' / key
    if path.is_symlink() or not path.is_file():
        raise ValueError('Registered media missing.')
    if verify and sha(path) != key[:64]:
        raise ValueError('Registered bytes changed. Restore the original media.')
    return path


def verify_sources(root, doc):
    for key in [doc.model, doc.poster]:
        if key:
            source(root, key, True)
    for v in doc.recordings:
        path = source(root, v.media, True)
        if inspect(path, '.mp4')['duration_ms'] != v.duration_ms:
            raise ValueError(f'{v.id} duration disagrees with the recording.')


def prepare_clip(root, video, clip):
    text = vtt(video, clip.start_ms, clip.end_ms)
    key = digest([1, video.media, clip.start_ms, clip.end_ms, text])
    folder = root / 'renditions'
    folder.mkdir(exist_ok=True, mode=0o700)
    dest = folder / key
    if not dest.exists():
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            work = Path(tmp) / 'files'
            work.mkdir()
            duration = clip.end_ms - clip.start_ms
            src = source(root, video.media)
            out = work / 'clip.mp4'
            run('ffmpeg', '-v', 'error', '-nostdin', '-protocol_whitelist', 'file',
                '-ss', str(clip.start_ms / 1000), '-i', str(src), '-t', str(duration / 1000),
                '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1',
                '-c:v', 'libx264', '-threads', '3', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p',
                '-c:a', 'aac', '-movflags', '+faststart', str(out))
            if abs(inspect(out, '.mp4')['duration_ms'] - duration) > 100:
                raise ValueError(f'{clip.id} duration differs by more than 100 ms.')
            run('ffmpeg', '-v', 'error', '-nostdin', '-xerror', '-i', str(out), '-f', 'null', '-')
            run('ffmpeg', '-v', 'error', '-nostdin', '-ss', str(min(.5, duration / 2000)), '-i', str(out),
                '-frames:v', '1', '-vf', 'scale=640:-2', str(work / 'poster.jpg'))
            inspect(work / 'poster.jpg', '.jpg')
            (work / 'captions.vtt').write_text(text, encoding='utf-8')
            hashes = {p.name: sha(p) for p in work.iterdir()}
            (work / 'checksums.json').write_text(json.dumps(hashes, sort_keys=True))
            try:
                work.rename(dest)
            except OSError:
                if not dest.is_dir():
                    raise
    hashes = json.loads((dest / 'checksums.json').read_text())
    if set(hashes) != {'clip.mp4', 'poster.jpg', 'captions.vtt'} or any(
            sha(dest / name) != expected for name, expected in hashes.items()):
        raise ValueError('Prepared media does not match its receipt.')
    return {'folder': key, 'sha256': hashes}
