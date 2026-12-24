# Public Search and Evidence reader

Search results group object identity, timestamp, transcript excerpt and the evidence-opening action. Scene descriptions and retrieval explanations remain available in a disclosure. The additive `search_page` query parameter and navigation history retain the originating query, collection filter, page and scroll position when returning from Evidence.

Evidence pairs the object with its recording and places the selected passage beneath both media. Phone layouts retain deliberate model loading; short landscape keeps simultaneous comparison with a full passage reader. Desktop viewer height follows the recording and its controls. Enlargement preserves the mounted Canvas through modal entry, exit and rotation.

Select an annotation to play its opening passage.

- **Standalone passage.** Playback stops at the passage’s end time. To hear a later interpretation, select its card under **Clips**, even if it uses the same recording. Select the annotation again to return to the opening passage.
- **Clip sequence.** When a linked clip matches the opening passage’s recording, start time and end time, playback continues through the clips in order. Use **Next clip** to skip ahead in the sequence.

The passage, transcript and citation follow playback. Pin holds the text and citation while playback moves on. Unpin returns to the current clip. Scrubbing ends guided playback. The 3D viewer stays mounted and retains the reader’s zoom.

Transcript locates the selected lines. Copy link saves the evidence location. Cite opens a choice of citation styles with a preview and a single copy action. The reference includes a time range and stable link. Read the spoken words in the passage itself. If clipboard access fails, select and copy the text manually.

Published timed transcript lines supply a WebVTT caption track. Deployments with a Content Security Policy must permit `blob:` caption/media URLs in the applicable media policy. The interface preserves source-provided text and makes no additional transcription-review or speaker-verification claim.

The public gallery requests up to twelve objects and falls back to three on earlier servers. Optional counts come from the public manifest. On objects with several recordings the server supplies a public recording identifier per clip. The reader checks each recording against the selected object and model before switching the player, captions and credits together. A recording can play without a transcript or a known duration. The reader checks known time bounds and keeps the initial model and recording available if another recording fails validation. A short notice explains why some clips are missing. The changes require no database migration.

From `apps/web`, run the normal checks:

```sh
npm test
npm run build -- --outDir dist-ci
npm run test:browser
```

The reader and Search-return browser suites use generated fixtures. Their controlled API routing supports both the default development API address and same-origin builds. `READER_TEST_DIST` can select another build directory. Physical Safari, touch, assistive-technology and enlarged-text validation remain useful release checks alongside the automated Chromium coverage.

Desktop model loading starts automatically, including lower-memory and narrow fine-pointer desktop windows. Phone/tablet detection retains deliberate loading. Memory, Data Saver and available network estimates choose the constrained or standard server-advertised representation independently of that admission decision. The chosen URL stays stable for the mounted viewer, preserving the Canvas and camera during resizing and connection changes. Existing API capability validation, required-tier failure behavior and default-off hosting switch remain authoritative.
