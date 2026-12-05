# Eagle Lab workspace and reports

The Lab button appears for students with current membership in an enabled lab
class while the global lab switch is enabled. Its lightweight access request
does not contact Proxmox. Teachers retain their existing class-owner controls;
administrators retain enrollment and private preview authority.

## Student workspace

Choose a class, search the assigned server cards, and open a server's details to
connect. Refresh updates the catalog without reloading an open PVE console.
Reports open directly from the Lab page and from the top right of the console
toolbar.

The Lab Reports sidebar groups reports in the teacher's assignment folders.
Teachers create, rename and move reports into folders in the class assignment
library. Reports outside a folder remain directly accessible in the sidebar.
Clicking a report opens a full-page document with a progress bar, instructions
and response areas sized for desktop or tablet use. This works without connecting
to a server, including labs using real hardware or offline software. Responses
autosave. Switching reports or closing waits for pending saves and uploads.
After submission, the completed report stays open for review and printing.
Locked reports and reports with no remaining attempts open read-only.

Report cards show a short description; the full instructions appear at the top
of the opened report. **Reports** toggles the sidebar, which starts collapsed on
phones. Its report list scrolls independently with **Lab Manual** at the bottom.
The manual uses the same full-page reader and sidebar from the Lab page. Opening
it from a report saves pending responses first. Escape collapses the sidebar.
Full-page controls follow the visible viewport when a touch keyboard opens.

**Print completed report** prints the answers currently shown. Teacher practice
and grading also offer **Print blank report** with writing lines and image space.
Both use portrait pages and bordered monospace command blocks, including when
print backgrounds are disabled. Print controls appear only in the full-page
report and grading interface.

Reports opened inside a server session float above the workspace. Drag any
non-interactive surface with a mouse, trackpad or one finger. Use two fingers
to scroll the report page on touch screens. Focus the window and use arrow keys
to move it, drag the bottom corner to resize, or use the square corner button
to minimize it. The 48px square restores the window. **Open report** also expands
the existing window and places it at the top right.
Viewport/keyboard changes keep controls on screen. Close saves pending work;
a failed save keeps the report open. Every procedure checkbox must be selected
for credit. Server-side draft/final response validation and scoring still apply.
The server toolbar groups **Lab Manual** with the report selector. Here the
manual floats beside the console. The red **Return to Eagle Lab** button saves
and closes the report and removes the console and manual.

Highlighted report text copies to the clipboard on click or keyboard activation.
If browser clipboard permission is unavailable, the copied text stays available
inside the current Eagle Lab session. Paste it with Ctrl+V, Cmd+V, either modifier
with Shift+V, or the console's **Paste** button. **Select text** enables shell
text selection with a touch drag or trackpad; **Copy** copies the highlighted text.
Use **Clipboard controls** at the top of the workspace to show or hide the
console’s on-screen buttons. The setting is remembered on this browser and
starts on for touch-capable devices. Keyboard shortcuts work either way. Ctrl+C
interrupts when no shell text is selected.
The report retains the same revision conflict and account isolation controls.

## Teacher workflow

### Diagrams

In a lab report section, choose **Diagram instruction** to draw a read-only reference,
or **Student diagram response** to collect a graded diagram. **Enter Diagram Tool**
opens the fullscreen canvas. For a response, draw the starting layout or leave the
canvas blank; students receive their own copy and can **Reset to starting diagram**.
Reset can be undone. Diagram instruction sections have no points. Teachers grade
submitted diagram responses manually alongside the other report sections.

The palette includes flowchart shapes, networking symbols, rack equipment, desktop
computer parts, programming blocks and a generic Blueprint node with editable input
and output pin labels. Drag equipment over a rack to snap into free numbered U slots,
or use Properties to choose a rack and bottom U. Compatible CPU, RAM, GPU and M.2
components snap to motherboard sockets. Move the parent to move installed components.
This is a physical diagram; it does not run network or electrical simulations.

Tap two connectors to make a wire. The Properties panel also provides element/port
selectors for small connectors. Physical connectors take one cable. Use **Wire / line**
for free endpoints, tap canvas points for bends, then **Finish line here**. Select a
wire to edit its label, color, weight, line type, independent end symbols and bends.
Use **Edit bends on canvas** for drag handles, or enter bend coordinates in Properties.
Reconnect either end independently. Node labels support multiple lines, font size
and text color. Blueprint inputs and outputs are listed one per line.

Drag the empty canvas to pan. Pinch, use Ctrl/Command with the wheel, or use the zoom
buttons to change scale. Arrow keys move a selected element; Shift moves farther.
Delete removes it; Ctrl/Command Z and Shift Z undo/redo. Symbols and Properties panels
can be collapsed to leave more drawing space on a tablet. All main controls have
touch targets, and connectors have an alternate selection workflow in Properties.

Diagrams autosave as you edit. **Done** returns to the report or server session;
the Proxmox frame stays mounted, including work in its console. If a report cannot
save, its local diagram remains in the report with a warning. Keep the tab open,
retry saving, or download a backup. Completed and blank report printing includes
vector diagrams, with starters shown on blank worksheets.

**Diagram Tool** below **Lab Manual** opens **My diagrams**. Personal diagrams save to
your account independently of assignments. Create, open, import a JSON backup, export
SVG, or delete a diagram there. Within any editable canvas, **My diagrams → Use as copy**
copies a personal diagram into the current canvas without changing the original.
Revision conflicts keep your local canvas; **Save a copy** preserves it as a new
personal diagram. The account limit is 40 personal documents, with 150 elements and
240 wires per document. Diagram data remains private to its account unless included
in an assigned or submitted lab report.

Teachers can open their class reports from the Lab page or console toolbar,
work through them, and resume their own autosaved practice. **Reset my practice**
clears their practice responses. Student drafts and submitted work remain private
to the student workflow. Teachers have no submission action in practice.

Class access changes remain in memory per class and session until saved. Refresh
and class switches preserve them; signing out clears them. If you continue
editing while a save is in progress, the response retains those newer edits and
shows that they still need saving.

Select **Lab report** in the assignment composer. Its student preview updates as
you write. Add written-response, fill-in-the-blank, procedure, text box, image,
video, or student image upload
sections. Text boxes display instructions and illustrations without collecting
an answer or adding points. Existing
sections can be edited, deleted, and moved up. Accepted answers stay private.

Wrap a command or other copyable text in curly brackets, for example
`{ip -br addr}`. Braces can span multiple lines. The highlighted copy button
preserves the line breaks and blank lines. Use **Add image** to insert an
illustration at the caret. Move the image marker within the section to place it
between passages, and use the image description field to provide alt text. The
section editor supports removing illustrations. The task description also
supports image insertion. Only uploaded local images load; external image URLs
are never fetched.

Images accept static JPEG/PNG uploads of at most 5 MB and 25 million pixels.
The server removes metadata, reencodes JPEG, and scales the longest edge to at
most 1920 pixels. Each author has 100 images / 50 MB, including images from
abandoned drafts. Images are retained when removed from a report, so other
reports referencing them keep working. This release does not add automatic
media deletion. Back up `.lab-report-media` together with assignments.

Image access requires authenticated author access or a referenced report in the
image's original class with current student/staff access. Copying an image token
into a different class does not grant access. Upload it in the destination class
when preparing a separate class report. No auth token enters an image URL.

Dedicated **Image** and **Video** items have their own upload/drop area,
instructions and image description/video caption. Images use the existing
JPEG/PNG limits. Video accepts MP4 or WebM up to 50 MB, with 20 videos / 250 MB
per author. Videos play in the report with standard playback controls.

**Student image upload** collects a graded image response. Students can drop a
static JPEG, PNG, WebP or GIF or use **Upload image** (5 MB maximum). The uploaded
image appears immediately, resumes with the draft and is retained with the
submission. **Replace image** uploads a new immutable image. The server rejects
other file types and images belonging to another student, assignment or question.
Response storage is limited to 200 images / 100 MB per student/report, including
replacements retained for submission history. Back up `.lab-report-uploads`
alongside assignments and `.lab-report-media`.

## Grading

In the teacher assignment’s **Submissions** tab, choose **Grade report by
question** to compare the class’s answers to a written section. Switch sections
with the selector or arrow buttons. Filter for responses that need grading,
already graded responses, or students without a response. Award zero, half, or
full credit in one click, or enter and save a custom score. **Grade report** on
a student row opens their individual responses.

The individual grading window uses the student's report layout, including all
instructions, illustrations, videos and uploaded screenshots. Enter each
question's score alongside its response; scores save through the existing
revision-checked grading route.

## Printing

**Print report** beside the student submit button prints the current answers
and uploaded images. It stays available after submission and when a report is
locked. Teachers can print completed work from the individual grading window.
**Print blank report** in teacher practice, the builder preview, or grading
creates a paper worksheet with name/date fields, ruled writing areas,
checkboxes and space to draw or attach image evidence. Images load before the
print dialog opens. Video instructions remain on paper with a reminder to view
the video in the digital report. The print document uses a white, formal layout
independent of the application's theme.

## Lab Manual

The manual opens from the Lab page or console toolbar and can stay beside a
report. It shares the report's translucent design, drag/resize behavior and
minimized restore square. Search or select chapters for Linux commands, Proxmox host commands,
Proxmox vocabulary, IP addressing and ports, LXC/VM creation and backups, and
hosting Python apps or static websites. Commands copy without executing.
Examples identify whether they run inside the guest or on the PVE host and use
placeholders for classroom-specific IDs and addresses.

Official references include the [Proxmox documentation hub](https://pve.proxmox.com/pve-docs/),
[administration guide](https://pve.proxmox.com/pve-docs/pve-admin-guide.html),
[container command reference](https://pve.proxmox.com/pve-docs/pct.1.html),
[VM command reference](https://pve.proxmox.com/pve-docs/qm.1.html),
[Python virtual environments](https://docs.python.org/3/library/venv.html), and
[Flask deployment guidance](https://flask.palletsprojects.com/en/stable/deploying/).

## Performance and verification

Catalog status probes share one eight-worker pool across the classroom, with a
maximum of 100 queued/in-flight probes. Identical server revisions share a
probe and a 15-second cache. A request waits at most 4.5 seconds for probes;
unfinished nodes show checking or their previous status. Status is requested
on demand rather than continuously polling. Console HTTP/WebSocket streaming,
backpressure, PVE sandboxing, PINs, TLS and fresh authorization are unchanged.
Once the class is known, reports and their folders load in parallel with status
probes. A slow server check does not prevent opening coursework. Superseded
class/account responses and report opens from a departed server are discarded.

Illustrations load near the viewport with two parallel reads per window. Preview
blobs are session scoped, limited to 12 images / 12 MB, and discarded on account
change; object URLs and observers are released when windows close. Draft writes
remain debounced and serialized; unchanged reports do not cause another write.

Automated regression checks:

```text
python -m unittest tests.test_eagle_lab tests.test_lab_report_media -v
node --test tests/eagle_lab_ui.test.js tests/lab_report_content.test.js
```

For full browser verification start `python tests/lesson_plan_browser_fixture.py
--lab`. Set `EAGLE_LAB_TEST_URL` to the printed loopback URL, optionally set
`EAGLE_LAB_BROWSER` to an installed Chromium executable and
`EAGLE_LAB_PLAYWRIGHT_MODULE` to Playwright's module entry point, then run
`node tests/eagle_lab_polish_browser_checks.mjs`. `EAGLE_LAB_SCREENSHOT_DIR`
selects a private scratch screenshot directory. All accounts, files and report
images in this fixture are temporary. The synthetic gateway checks in
`eagle_lab_browser_checks.mjs` separately cover console isolation and revocation.
Set `EAGLE_LAB_TEST_ENGINE=webkit` to run the report/manual touch regression
with an installed Playwright WebKit browser and iPad input emulation.
Test a real classroom PVE deployment separately for its console latency and
available bandwidth; the synthetic fixtures do not measure production throughput.
