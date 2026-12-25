# Private authoring recovery drill

Use this drill before adopting the [object workspace](object-authoring.md). It is a local test of the editor’s versioned storage format, native private rows and media files. The hosted publication process is separate.

## Run the automated drill

From a clean checkout, activate the API Python environment. Use a non-root account on macOS or Linux. Put the PostgreSQL 16 server and client programs, including pg_checksums, on PATH. Install the matching pgvector extension for that server and FFmpeg with libx264 and ffprobe.

~~~sh
python scripts/ci/test-object-authoring-recovery.py
~~~

The [script](../scripts/ci/test-object-authoring-recovery.py) creates its own owner-only temporary directory, two clusters with separate Unix sockets and generated input. It accepts no database URL or workspace argument. The clusters have TCP disabled and data checksums enabled. The test directory is temporary. A pass checks the following sequence.

1. Start with an empty database. Register a generated GLB and poster, then forward and reverse versions of the test recording.
2. Save a two-recording annotation with an explicit camera angle and prepare revision 1.
3. Change the title in revision 2. Reject a stale write. Restore revision 1 as revision 3, keeping the intermediate revision accessible. Retry the save and verify that it leaves the revision unchanged. Prepare a separate preview for revision 3.
4. Dump the database, copy sources and renditions, stop PostgreSQL and verify its checksums. Preserve the first workspace during the test.
5. Restore into a fresh cluster under the same workspace path. Compare the contents of every application and snapshot table, including intermediate revisions. Check native counts, private flags, media paths and all file hashes before preparing again. Damage one caption file in the disposable restore and confirm that verification rejects it without changing the database. Recover that file from the verified backup and recheck both preview snapshots.

## Repeat the full walkthrough in Chromium

With the same prerequisites, install Node.js 22 and use the locked web dependencies. The following commands run from the repository root. The Playwright install step is only needed if the matching Chromium build is missing.

~~~sh
(cd apps/web && npm ci && npx playwright install chromium)
(cd apps/web && VITE_LOCAL_AUTHORING=1 VITE_API_BASE_URL=/ npm run build -- --outDir dist-local)
python scripts/ci/test-object-authoring-recovery.py --browser
~~~

The [browser test](../apps/web/tests/browser/object-authoring-journey.mjs) uses a temporary loopback port and the [walkthrough’s generated sources and timed tracks](media/object-authoring/README.md). It creates the first revision through the real editor, checks the title boundary, places the pin and saves its angle. It plays both trimmed clips, prepares a preview and checks the reader’s recording, speaker and passage changes. The CLI reads, checks and plans against the same saved object before exercising stale writes and history. After recovery the test opens the restored object in the editor and repeats both reader selections. Each server stops before the corresponding database shuts down.

The two modes exercise separate disposable workspaces. Neither mode reads your collection. Full recovery here assumes the original absolute workspace path on the same machine.

## Back up a maintained workspace

The generated drill does not back up your collection. Keep a separate protected backup of the actual workspace. Export unsaved edits and stop the editor and CLI writers first. Keep the database running for the logical dump. Record the original absolute workspace path, PostgreSQL and extension versions, source revision and application version. Use a fresh private backup directory outside the workspace and outside Git.

~~~sh
# W points to the private workspace. BACKUP points to a new directory on protected storage.
(
  set -eu
  umask 077
  : "${W:?}" "${BACKUP:?}"
  mkdir "$BACKUP"
  S=$(cat "$W/socket")
  case "$S" in /*) ;; *) exit 1 ;; esac
  actual=$(psql -X -At -h "$S" -p 5432 -d loci_authoring -c 'SHOW data_directory')
  test "$(cd "$actual" && pwd -P)" = "$(cd "$W/postgres" && pwd -P)"
  pg_dump -h "$S" -p 5432 -d loci_authoring -Fc --no-acl --no-owner -f "$BACKUP/db.dump"
  pg_restore --list "$BACKUP/db.dump" > "$BACKUP/contents.txt"
  for part in sources renditions; do
    if test -d "$W/$part"; then cp -Rp "$W/$part" "$BACKUP/"; fi
  done
  cd "$BACKUP"
  find . -type f ! -name SHA256SUMS -exec shasum -a 256 {} + > SHA256SUMS
  shasum -a 256 -c SHA256SUMS
)
~~~

Keep the manifest with a trusted backup. A completed dump and checksums alone do not establish recoverability. Use an isolated recovery machine or workspace and verify the result before switching.

## Restore into an empty destination

Native snapshot rows store absolute media paths. Recreate the original path on a separate machine for a full recovery, preserving the original machine. For a different path, register the same assets, import the saved object JSON and prepare a new preview. A JSON import recreates an object and leaves its previous revision history in the original backup.

1. Install the matching PostgreSQL and pgvector versions. Follow the local setup through creation of the empty database. The dump creates the extension. Leave the application stopped. Confirm the database and new socket belong to the isolated destination.
2. From the trusted backup directory, run `shasum -a 256 -c SHA256SUMS`. Copy the verified sources and renditions to the empty destination. Compare the copied files to the manifest. Keep the destination’s own socket and database directory.
3. Restore with `pg_restore -h "$S" -p 5432 -d loci_authoring --no-owner --no-acl --single-transaction "$BACKUP/db.dump"`. Use the fresh destination socket and trusted dump only. Keep the source accessible until verification is complete.
4. Compare `author history`, exported documents, counts and media hashes against the source. Start the isolated local reader. Test both clip links, bounded playback, the pin view, speaker changes and captions. Stop the test server and cluster once checks are complete. Record any mismatch before deciding on cutover.
