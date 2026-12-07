# Lab reports and exams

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
assignment dashboard or the teacher report preview. The class owner can:

- Open or close the class exam manually.
- Unlock one student for early or make-up testing, independently of class access.
- Review pause reasons and **Allow resume**. The student then uses **Return to
  exam / check teacher approval**. Reloads and competing tabs require approval.
- Lock or close an individual attempt, preserving the last saved work.
- Grant a retest after the previous attempt ends. It starts with the original
  starter code and blank answers. Previous answers, scores and grading remain.
- Review and grade each completed attempt. Concurrent score edits reject stale
  revisions. Historical grades do not overwrite another attempt's work.

Closing a class exam ends active and paused attempts and revokes individual
unlocks. Students cannot reopen completed attempts; grant a retest to permit a
new one. Merely reopening class access does not grant another attempt. Exam
questions cannot change after attempts start; copy the exam for new questions.
The ordinary assignment release/lock and deadline controls do not replace the
explicit exam dashboard's access controls.

After submission, the exam card shows the highest earned score and an **In
progress — awaiting teacher grading** label while any completed attempt has
ungraded manual items. Each attempt retains start/end timestamps, elapsed wall
time, active working duration, pause events, a question snapshot, answers and
scores in private assignment metadata. Exam evidence is independent of the
bounded history used for ordinary file submissions. Back up the private
assignments directory; do not commit it.

## Browser security boundaries

The signed-in student cannot use other study APIs, personal files, notebooks,
other reports, or ordinary code execution while an active or paused exam is
pending. The exam code runner receives no personal filesystem root. The exam
interface blocks paste/drop into answers and code, and text selection/copy
outside the inline IDE. Printing and resource navigation are unavailable.

Windows Edge, Windows Chrome and iPad Safari support the visibility/focus events
used here. Hiding the tab, losing window focus, leaving the exam, a page exit or
connection loss pauses editing and requires teacher approval. A new random tab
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
# Use Edge's executable to test Edge. For WebKit with an iPad touch viewport:
$env:EAGLE_LAB_TEST_ENGINE = 'webkit'
node tests/lab_exams_browser_checks.mjs
```

WebKit automation verifies engine behavior and responsive layout; physical iPad
Safari app switching, on-screen keyboards and OS suspension need deployment
testing on actual devices.
