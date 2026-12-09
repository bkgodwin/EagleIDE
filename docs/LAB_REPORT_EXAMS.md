# Legacy lab reports and exam security

New exams use the dedicated **Create new exam** builder and class agenda. See
[Exams](EXAMS.md) for authoring, pools/versions, timed attempts, accommodations
and normalized grades. The report-exam composer described below is retained
for historical context; its creation checkbox is hidden in the current UI.
Existing report exams can be assigned a date and moved into the dedicated type
from the assignment dashboard without losing attempts. The Lab excludes exams.

In the assignment composer, choose **Lab report**. **Coding response** sections
have a description, Python or JavaScript, optional starter code, and a point
value. Students use a full-width editor with line numbers, scrolling, the IDE's
syntax highlighting and autocomplete, Run/Stop, and an input/output shell.
These editors always use the default Eagle dark palette, including on light
pages. Runs use the existing restricted runner in a disposable sandbox with no
personal workspace or notebook access. Coding responses are manually graded.

**Multiple choice** sections accept 2–20 options and a point value. Enable
**Allow multiple selections** for multi-answer questions. Enter the correct
option numbers, starting at 1. Multi-select earns full credit for an exact set
match, independent of selection order; extra or missing choices earn zero.
Answer keys remain on the server and are removed from student responses.

Enable **Exam mode** before releasing the report. An exam starts closed even
when the assignment is released. Open its **Exam dashboard** from the teacher's
assignment card, assignment workspace header, or teacher report preview. The Lab
also has an **Exam dashboard** button on each teacher exam card and beside the
selected exam in a server console's report menu. The
monitor stays beneath the site's working navbar and shares The Lab's theme.
A compact student grid shows live status, saved question progress, active time,
attempt count, pause count, and selected score. Click the pause count for a
reason/timestamp log across attempts. Each card defaults to **Highest score**
and lets the teacher select an individual attempt. The latest attempt still
controls the live status and progress shown on the card. Paused students needing approval sort first;
status counters filter the grid, with name search and alphabetical sorting also
available. Individual access and retests live in each card's menu. Attempt review
has its own tab, previous/next student arrows, compact responses, and an
**Only manually graded items** checkbox. Roster polling contains metadata rather than entire answer
and question snapshots; review loads the selected attempt on demand. The class
owner can:

- Open or close the class exam manually.
- Unlock one student for early or make-up testing, independently of class access.
- Review pause reasons and **Allow resume**. The student then uses **Return to
  exam / check teacher approval**. Approval waits for the student's return; the
  active heartbeat lease starts only when they claim it. Reloads and competing
  tabs require approval.
- Lock or close an individual attempt, preserving the last saved work.
- Grant a retest after the previous attempt ends. It starts with the original
  starter code and blank answers. Previous answers, scores and grading remain.
- Review and grade each completed attempt. Concurrent score edits reject stale
  revisions. Historical grades do not overwrite another attempt's work.
- Choose **Unsubmit · return for changes** in a student's access menu to let
  them reopen with their submitted answers. This authorizes a new working
  attempt copied from the completed one; the original answers, grades and
  duration remain available in attempt history. Returned work needs grading
  again after resubmission. A regular retest still starts blank.
- Use **Release graded scores** for the class, or **Release this attempt's
  scores** while reviewing one attempt. Only fully graded completed attempts
  can be released. **Hide released scores** revokes future review access, and
  editing a grade requires releasing that attempt again.

Closing a class exam ends active and paused attempts and revokes individual
unlocks. Students reopen completed work only through a teacher's return for
changes, a retest, or released read-only results. Merely reopening class access
does not grant another attempt. Exam
questions cannot change after attempts start; copy the exam for new questions.
Standard coding assignments cannot enable exam mode. The composer hides file
options for lab reports and hides automatic deadlines, class submission windows,
and submission limits for exams. The server also normalizes these exam settings,
including older saved deadlines, so access and retests use the explicit exam
dashboard controls. An exam needs at least one response question.

Students see only the exam report, question tools, Submit, and **Pause and exit**.
The Lab home, report browser, and site navigation remain hidden throughout a
pending attempt, including when the exam was opened from a server console.
Pause and exit saves the current answers and returns to the paused entry screen;
it does not restore access to other study resources. Closing the exam or
submitting it releases those restrictions. Students can submit incomplete exams
after confirming an in-page warning; ordinary reports retain their completion
checks. Unanswered items receive zero unless manually graded otherwise.

Diagram responses open a surface bound to the current exam. Drawing, properties,
undo, zoom, expression menus, and returning with Done do not count as leaving
the test. Diagram Python code uses the same isolated exam runner and input shell.
Personal saved diagrams, exports, external documentation links, and Open in IDE
are unavailable. Color properties use hex text instead of a native OS picker
that could be mistaken for a focus loss. A real tab/window change still pauses
the attempt, including while editing a diagram. Pending properties are committed
before collecting a pause snapshot. If an autosave just won the revision race,
the pause snapshot still preserves the latest work from the leased exam tab.

After submission, the exam card shows **In progress — awaiting teacher grading**
for ungraded manual items and **Awaiting score release** after grading. Scores
remain private in cards, assignment summaries, legacy score reports, score lists
and student skill mastery until released. The card then shows the highest
released score. **View released results** opens that completed attempt's saved
questions and responses with static per-question scores. Answers, code and
diagrams are read-only; there are no Submit or grading controls, and code cannot
run. The review API checks current enrollment and exposes only the signed-in
student's released attempts with answer keys removed. Reviewing previous results
is blocked while another exam attempt is pending. Cards fetch current access
metadata before opening, so a teacher's unsubmit/release action takes effect even
if the card was already on screen. Each attempt retains start/end timestamps, elapsed wall
time, active working duration, pause events, a question snapshot, answers and
scores in private assignment metadata. Exam evidence is independent of the
bounded history used for ordinary file submissions. Back up the private
assignments directory; do not commit it.

## Question order and class results

The exam composer enables **Randomize question order** and **Randomize
multiple-choice responses** by default. Questions shuffle within runs between
instruction/display sections, preserving those boundaries. Option shuffling
supports both single-answer and multi-answer questions. Disable response
shuffling for choices that refer to their position, such as “all of the above.”
Each attempt saves its own ordering. Reload/resume and released review keep it;
a returned-for-changes attempt copies the same order and answers. A retest gets
a fresh randomization. Private mappings translate displayed choices to canonical
indices before saving/scoring; students receive no answer keys or mappings.

**Score insights** shows the filtered average, median, population standard
deviation (percentage points), distribution, fitted normal reference, and
colored average/median/±1 SD lines. Hover or keyboard-focus an individual dot
for its student, score, active time and elapsed time. Empty groups and groups
with no fully graded selected attempts show no numeric average. A normal curve
requires at least two distinct scores.

The student search and latest-status filter apply to both the grid and insights,
and to CSV/PDF exports. Default statistics use one highest fully graded completed
attempt per currently enrolled student in that group. A card's explicit attempt
selection replaces that student's default for statistics, review and exports.
An ungraded or active selected attempt remains in the list/export but contributes
no score to statistics. A student actively retaking a test appears in **In
progress**, with their earlier best graded score used until another attempt is
selected. Previous class members remain available for review/export but do not
contribute to enrolled-class statistics.

**Present anonymously** replaces names with stable numbered aliases and shuffles
the roster for that presentation. Plot tooltips, pause logs and downloads use
those aliases. Named review/access controls are hidden. An existing name-search
group is preserved without displaying the private search text. Leaving presentation
restores it. This is a teacher display feature, not access control for someone
with access to the teacher's browser or account.

CSV and portrait PDF reports default to one selected attempt per filtered student.
Enable **Include all attempt history** for all attempts of that same group;
statistics still use the selected attempt per student. PDFs include a vector
plot, statistical notes and a paginated score register. CSV strings are quoted
and spreadsheet formulas escaped. Exports contain score metadata, never question
answers/keys, require class ownership, and are not cached. Reports cap CSV at
10,000 rows and PDF at 3,000 rows / 20 MB, with one PDF generated at a time.

## Browser security boundaries

The signed-in student cannot use other study APIs, personal files, notebooks,
other reports, or ordinary code execution while an active or paused exam is
pending. The exam code runner receives no personal filesystem root. The exam
interface permits autocorrect, spelling replacements, keyboard suggestions and
composition. Clipboard text up to 20 Unicode characters is allowed in written
responses and coding editors, including diagram code; longer pastes and drops
are blocked. These exam limits apply to the mounted report and registered
diagram editor even if the class's ordinary IDE clipboard setting is stricter;
the ordinary IDE retains its class policy. Text selection/copy outside the
inline IDE remains blocked.
Printing and resource navigation are unavailable.

On Windows, starting or resuming an exam requests browser fullscreen when the
Fullscreen API is available. It needs a student click; if the browser rejects
the request, reopen the exam or use Return to exam. No attempt starts before
the request succeeds. Leaving fullscreen pauses the attempt and records the
reason for the teacher. Pause and exit, submission, and teacher closure exit
Fullscreen API mode on Windows, including a pre-existing API fullscreen session.
Browser F11 fullscreen remains under browser/OS control. Browsers that disable
or do not implement the API retain the existing focus and visibility checks.
A website cannot prevent Escape, switching apps, or OS-level window controls.
See [Fullscreen API](https://developer.mozilla.org/en-US/docs/Web/API/Fullscreen_API).

iPad Safari has no public API that reliably identifies Split View, Slide Over
or other window arrangements. A best-effort check rejects entry and pauses an
active exam when the layout viewport is less than 90% of the reported screen
width, accounting for portrait and landscape. The teacher sees a possible
split-screen reason. Expanding Safari is required before resuming, along with
teacher approval. The check ignores visual viewport changes from the on-screen
keyboard and pinch zoom, and waits for rotation/resize to settle. It cannot
detect overlays that leave Safari full-width, other devices, or OS/browser
configurations that conceal the actual screen size. Physical iPad testing is
required for the school's device/OS settings.

Windows Edge, Windows Chrome and iPad Safari support the visibility/focus events
used here. Hiding the tab, sustained window focus loss, leaving the exam or a
page exit pauses editing and requires teacher approval. Brief blur is rechecked
after 800ms; owned visible native menus have a bounded ten-second allowance.
Browser offline signals have a four-second recovery window. A new random tab
identifier prevents a normal reload or second tab from silently continuing.
An 8-second heartbeat maintains a 35-second server lease. An expired lease
rejects work immediately and is recorded as a pause at the next authority check.
Active duration excludes recorded pauses, with up to the lease interval of
uncertainty after an unreported disconnect. Wall time includes pauses.

This is a monitored web exam, not an OS kiosk or lockdown browser. JavaScript,
paste and selection restrictions can be bypassed. No website can prevent
screenshots, cameras, retyping, another device, developer tools, modified clients,
or opening publicly accessible wiki material anonymously. Already downloaded
content cannot be recalled. Mobile operating systems can suspend or terminate a
browser without delivering an exit event; `visibilitychange`, `pagehide` and a
server heartbeat reduce that gap but cannot prove continuous attention. See
[MDN visibility events](https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event)
and [mobile page-exit limitations](https://developer.mozilla.org/en-US/docs/Web/API/Window/pagehide_event).

The automated walkthrough uses synthetic accounts and temporary loopback data:

```powershell
$env:EAGLE_LAB_PYTHON = (Resolve-Path '.venv/Scripts/python.exe').Path
$env:EAGLE_LAB_PLAYWRIGHT_MODULE = 'C:/path/to/playwright/index.mjs'
$env:EAGLE_LAB_BROWSER = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
node tests/lab_exams_browser_checks.mjs
node tests/lab_exam_monitor_browser_checks.mjs
node tests/active_class_exam_browser_checks.mjs
# Use Edge's executable to test Edge. For WebKit with an iPad touch viewport:
$env:EAGLE_LAB_TEST_ENGINE = 'webkit'
node tests/lab_exams_browser_checks.mjs
node tests/lab_exam_monitor_browser_checks.mjs
```

WebKit automation verifies engine behavior and responsive layout; physical iPad
Safari autocorrect, Split View/Stage Manager, app switching, on-screen keyboards and OS suspension need deployment
testing on actual devices.

For the current full-height student layout, account reading preferences, question tools, released correct-answer review and audited pause tolerances, see [Student exam tools](EXAM_STUDENT_TOOLS.md). That document supersedes the older immediate-blur behavior described above.
