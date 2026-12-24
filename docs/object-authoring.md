# Private object authoring

The editor and command line use the same versioned Loci document, source library, checks and revision store. A single object can have multiple recordings. Each annotation has an ordered list of clips and a point on the GLB. Each clip uses the timebase of its own recording. The reader uses the familiar evidence interface.

[Watch the 84-second tour](media/object-authoring/README.md) · [Verify backup and recovery](object-authoring-recovery.md)

## Local setup

Use an isolated, owner-only workspace. Install the API and web dependencies specified in this repository, PostgreSQL 16 with pgvector, FFmpeg with x264 and ffprobe. The operator creates a fresh private cluster with the same OS account that runs the local tools. The store checks the data directory and refuses TCP-enabled clusters.

Run from the repository root using an activated Python environment and Node.js 22. The example creates a new workspace under your home directory. Choose a private, durable location and retain its path. The socket directory can be recreated when the database is stopped.

~~~sh
umask 077
python -m pip install -r apps/api/requirements.txt -c apps/api/constraints.txt
python -m pip check
(cd apps/web && npm ci)
W="$(mktemp -d "$HOME/loci-private.XXXXXXXX")"
printf 'Workspace %s\n' "$W"
S="$(mktemp -d /tmp/loci-socket.XXXXXXXX)"
printf '%s\n' "$S" > "$W/socket"
initdb --auth-local=peer --auth-host=reject --encoding=UTF8 --no-locale --data-checksums -D "$W/postgres"
pg_ctl -D "$W/postgres" -l "$W/database.log" -o "-c listen_addresses='' -k $S -p 5432" -w start
createdb -h "$S" -p 5432 loci_authoring
psql -h "$S" -p 5432 -X -v ON_ERROR_STOP=1 -d loci_authoring -c 'CREATE EXTENSION vector'
(cd apps/web && VITE_LOCAL_AUTHORING=1 VITE_API_BASE_URL=/ npm run build -- --outDir dist-local)
cd apps/api
author() { python -m app.authoring --workspace "$W" "$@"; }
author serve --web ../web/dist-local --port 18875
~~~

Open http://127.0.0.1:18875/author in the same account. Use a trusted single-user computer. The server checks the exact loopback host, browser origin and a custom write header. Local processes on this computer can still request the API. The standalone server exposes private drafts and has no public deployment, sync or production authentication routes. Keep the workspace outside version control. To stop, interrupt the server and run `pg_ctl -D "$W/postgres" -m smart -w stop`.

## Work in the editor

1. Choose **New object**. Select an existing project or enter a collection name and UUID. Choose a stable ID, title, accession, description, source record, embedded GLB and cover. Assigned project identity stays fixed after the first save.
2. Add an H.264 MP4 per recording. Set the speaker, session date, language and transcript or translation. Split credits at a speaker change. Import VTT or SRT, edit the timed lines or add one in a gap. Confirm each recording after review.
3. In **Annotations**, drag to rotate the model, set its opening view, choose **Place annotation** and click the surface. Edit the name under **Annotation details**. Annotation titles accept up to 255 Unicode code points. Add clips, choose the recording, trim with **Set in** and **Set out** or enter integer milliseconds. Play the range, split at the playhead and change the order. Check each speaker separately.
4. Recheck rights and placement in **Object & files**. Choose **Review** and **Check files and edits**. You can save an incomplete draft. A preview requires valid assets, speakers, bounds, timed text and review flags.
5. Choose **Save draft**. Open **Review** and choose **Prepare preview**. Each clip gets a decoded MP4, JPEG poster and time-adjusted WebVTT track. **Open reader** shows the prepared version. A later save leaves the last completed preview available.
6. **Load v…** brings an earlier revision into the editor. Review its differences and save to append another revision. Export local changes before reopening a stale tab. Unsaved edits live in the browser tab.

### Citing a private preview

**Copy link** and **Cite** refer to the prepared revision you are viewing. Reopening a clip link after a later edit returns to the earlier version, including its original timing and speaker. Keep these links private. They work only while the same workspace is served at the same local address and port, with that revision and its media intact. Use a published record for a public citation.

## Camera controls

**Reset view** returns the canvas to the last saved object opening. It leaves the draft unchanged. **Fit object** frames all the geometry, including when the saved opening was a close-up. **Set object opening** changes the starting pose in the draft. **Undo opening change** cancels that edit.

**Annotation details** opens by default. Select a pin, rotate or pan the model, and choose **Set pin angle**. Use **Preview pin** to revisit it. **Clear angle** restores automatic framing. A pin angle preserves the reader’s current zoom, and the camera moves just enough to keep the pin on screen when zoomed in. Use **Save draft** and **Prepare preview** to check it in the reader.

Each annotation may include a camera with three-number position and target arrays. The top-level camera controls the object opening. Omitting the annotation camera retains the existing draft fingerprint and automatic behavior.

## Work with an agent

Use the same workspace and API environment. In a second terminal, activate the same Python environment, set `W` to the printed workspace path, change to `apps/api` and define the same `author` shell function. The example assumes a shell with the author function above. Read the generated JSON Schema before constructing a new object. For an existing object, edit a copy of the read result. Reference registered files by their full digest and extension, never by a local path in the document.

~~~sh
author schema
author list
author register model.glb cover.png recording.mp4
author cues translation.vtt > cues.json
author read vessel > working.json
author history vessel
author check working.json
author plan working.json --expect 3
author apply working.json --expect 3
author prepare vessel --expect 4
author read vessel --revision 3
author restore vessel --revision 3 --expect 4
~~~

Use revision zero to create a new object. Check validates document content offline and exits with code 2 for readiness issues. Plan also verifies the actual files and compares field paths. Apply stores a draft and returns its revision. Read that result before preparing. A repeat with identical data returns the current revision. A conflicting change fails. Restore appends an earlier document, then preparation can be repeated. Both interfaces use millisecond start-inclusive, end-exclusive ranges. A clip that crosses a speaker boundary requires a split or trim.

## Recovery and scope

Use the [recovery drill](object-authoring-recovery.md) before relying on the workspace. Back up the database, sources and renditions together while the workspace is idle. Verify the manifest and restore the dump in a separate empty database. Keep the workspace location stable because native snapshot rows reference absolute media paths. The portable JSON uses file hashes and a new workspace can register the same files and prepare again.

Each prepared revision has separate unpublished Loci rows in the private cluster. The preview maps its stored document and verified renditions to the evidence API response. Existing installations need a separate authenticated project integration and migration review before adopting this workspace. Protect private JSON, recordings and consent details separately from code and synthetic test data.
