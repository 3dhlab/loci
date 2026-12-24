# Author one detail with several recordings

A draft describes one point on one existing model and an ordered set of recording ranges. Multiple people can discuss the same detail. Give each person a separate clip and recording reference. An author, a script and an agent can exchange the same file. Keep real drafts private. They contain internal identifiers, placements and speaker notes.

## Try the editor

1. Open the [local authoring console](demo-authoring.md). Choose **3D Model**, select your object, give the annotation a title and capture a point on its surface.
2. Choose a recording and enter its range in whole milliseconds. Select **Add current range**. Give the clip a short descriptive title, review one speaker and identify the caption language. Check the spoken words and the actual edit before setting bounds. Split at a change of speaker.
3. Add another recording from the same project, then use **Make first**, **Up** and **Down** to set the order. Each clip uses its own recording clock. For the generated cube example the first range is 0–4000 ms and the second is 4000–8000 ms. The first row supplies the annotation's primary range. A change of recording clears the old evidence links and review notes.
4. Open **Exchange a draft** and choose **Export draft**. Retain the original and edit a copy. Use the file for the same project and model. The recording list includes only sources used by this annotation. To add a new recording, add a range in the editor first, then export the file.
5. Paste a revision into **Draft JSON**, choose **Check draft**, and compare the sequence. Check the model point, time bounds, clip links and participant attribution. **Load as new annotation** replaces the unsaved form. Export any unsaved work first. You can still discard the new form.
6. Choose **Create annotation** when ready. Review the private result and reopen it to verify order and placement. The ordinary **Save** action for an existing annotation edits that record. Use the new-annotation path for experiments.

Use an annotation title of up to 255 characters. Saving a private time range alone does not publish a clip. Public playback requires a separately published clip linked to that range.

Speaker and caption-language fields are editorial review notes on the private playlist. Public credits and timed captions come from their reviewed source records. The application keeps the new fields outside the public playlist schema. Upgrade the console and API together. An older API could discard these fields. A newer API rejects replacement of reviewed sequences by clients that omit the review fields.

## Try the offline CLI

Use Node 22 from the repository root. The [example](../examples/annotation.json) uses generated identifiers and illustrative checksums. Export your own draft to match an installed project.

```sh
node scripts/annotation.mjs check examples/annotation.json
node scripts/annotation.mjs plan examples/annotation.json
node scripts/annotation.mjs check - < examples/annotation.json
```

Both commands read a file or standard input and write JSON. Exit code 0 indicates successful local validation. Exit code 1 reports an error on standard error. The CLI uses the [same validator](../apps/web/src/authoring/annotationDraft.js) as the console. It runs offline without an API token or third-party dependencies. The commands never write to a server.

- **check** verifies the version, allowed fields, identifier and checksum formats, finite placement, referenced sources and time bounds. Intervals include the start and exclude the end. The editor also compares the active object, model and recording metadata to the draft.
- **plan** emits the method, relative path and JSON body for one authenticated private annotation creation. Use the reviewed editor path for normal work. An integration can independently compare current source hashes and durations, inspect the plan, then use the existing authoring API with an authorized session. The server checks ownership and recording links. The plan contains no credentials. The general creation endpoint accepts no checksum precondition. Recheck immediately before writing. After an uncertain response, look up the result before retrying. A repeated creation can duplicate the annotation.

An agent can read exported drafts, propose shorter clips, group clips under one point, check the result and return the revised JSON for inspection. Keep original titles, speaker spellings and cue identifiers until reviewed. A generated transcription or OCR suggestion needs human review. Never invent a source reference, credit, translation or clip identifier. The file carries links to existing clips and transcript segments. The current editor and CLI leave media production, transcription and publication as separate operations.

## Next steps toward full object authoring

| Step | Shared capability | Acceptance test |
| --- | --- | --- |
| Source inventory | List models, versions, recordings, caption tracks, rights and credits through one project-scoped API for the editor and CLI. | A changed edit or unmatched checksum prevents reuse of its timestamps. |
| Review timeline | Show playable in and out points, speaker boundaries, translations, OCR suggestions and revision history. | A range crossing speakers is flagged and can be split without changing the source. |
| Prepare clips | Attach approved existing clip IDs or queue missing renditions with stable IDs. Verify stream, poster, captions and stop time. | A failed export resumes without duplicate clips. The original media stays intact. |
| Object change set | Group points and playlists into one versioned change set. Support diffs, expected revisions, idempotent apply and rollback. | Replaying a request has one effect. A stale draft preserves concurrent changes. |
| Publication preview | Compare identity, credits and media in a read-only public projection. Require a separate publication decision. | Selecting the same point alternates two speakers without resetting the camera. Both citations reopen the intended clips. |

The code, format documentation and generated example follow the repository’s [Apache 2.0 license](../LICENSE). Fork the tools, use another agent or build a different interface. Research material retains its [separate terms](licensing/scope.md).
