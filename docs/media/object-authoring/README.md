# Author a complete object

[Download the 84-second MP4](object-authoring.mp4?raw=1) · [Timed descriptions](object-authoring.vtt) · [Still image](poster.jpg) · [Install the workspace](../../object-authoring.md)

A two-clip annotation links one point on a cube to two independent recordings. Watch the color change from blue to violet as the credit changes. The example uses the standalone editor, a private PostgreSQL database and the local reader. All names and lines in the demonstration are fictional.

https://github.com/user-attachments/assets/c327a469-41aa-4177-bf1c-052e258a1a50

| Start | Action |
| --- | --- |
| 00:00 | Create Color study in the Teaching collection. Give it a stable ID and accession. |
| 00:03 | Add the generated cube as a GLB, then choose a PNG cover. |
| 00:08 | Add the forward color sequence. Enter its title, speaker credit and date. |
| 00:13 | Import timed text, check the lines and mark the first recording reviewed. |
| 00:16 | Add the reverse sequence and give it a separate credit. |
| 00:20 | Check the second track against its own timeline. Confirm the review. |
| 00:26 | Wait for live 3D. Choose Place annotation and click the cube. |
| 00:28 | Name the pin Upper edge. Rotate, set its angle, reset the view and preview the pin. |
| 00:35 | Add The front face. Trim to 250–3900 ms and play the range. |
| 00:43 | Add The far face. Choose the second recording and set 500–3750 ms. |
| 00:47 | Check permissions and pin placement. Run Check files and edits in Review. |
| 00:51 | Save the draft. Version 1 opens with a two-clip annotation. |
| 00:55 | Return to Review and prepare the private preview. Then open the reader. |
| 01:01 | Select Upper edge to play the blue sequence credited to Robin Example. |
| 01:05 | Choose Next clip. The violet sequence, text and Sam Example credit appear together. |
| 01:09 | Reopen the saved object. The pin and both clips remain editable. |
| 01:13 | Use author read to export a new JSON file for the same object. |
| 01:15 | Run author check on that file to validate the document. |
| 01:18 | Run author plan against revision 1. There are no changes or issues. |

## Try it locally

Start with the [generated files](../../../apps/web/tests/fixtures/README.md). Use the GLB, PNG and MP4 from that folder. To make the second silent recording, run this from the repository root with a fresh output path in your private workspace.

~~~sh
ffmpeg -nostdin -n -i apps/web/tests/fixtures/synthetic-12s.mp4 -an -vf reverse -c:v libx264 -pix_fmt yuv420p "$W/reverse.mp4"
~~~

Import [forward.vtt](forward.vtt) and [reverse.vtt](reverse.vtt) with their matching recordings. Each track starts at zero. When changing the second clip’s recording, confirm the switch before entering its new bounds. Check the speaker and passage after choosing **Next clip**. Use the controls in **Annotation details** for the pin angle. **Set object opening** affects the whole model.

The final card shows commands and selected fields from the actual responses. In the [authoring shell](../../object-authoring.md), choose a new file in the private workspace. The stable ID in the video is `color-study`.

~~~sh
(set -C && author read color-study > "$W/export.json")
author check "$W/export.json"
author plan "$W/export.json" --expect 1
~~~

Check the current revision first if you have made additional saves. Plan shows the proposed differences without saving them.

[Run the walkthrough and recovery test in Chromium](../../object-authoring-recovery.md#repeat-the-full-walkthrough-in-chromium).

## Credits

Unlock Digital recorded this silent walkthrough in December 2026 using the 3D Humanities Lab’s generated cube and color cards. The demonstration uses the real local editor and reader. Pauses between steps are shortened. The command-line card condenses output for readability. [License and scope](../../licensing/scope.md).
