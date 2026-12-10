# Student exam tools and pause audit

Student attempts use the full viewport. The title, time remaining, progress,
save status, reading controls, Submit and Pause and exit live in the side panel.
The panel collapses to a narrow question navigator on small screens; its menu
button expands it. Opening a tool does not add a top or bottom bar.

## Reading and scratch tools

- Reading font: Arial, Verdana, Tahoma, Georgia or Trebuchet MS, with local
  fallbacks. Text sizes: 16, 18, 20, 22, 24 or 28 pixels. These affect question
  prose and answer choices. Response editors, code snippets, CodeMirror and
  the ordinary IDE retain their fonts. Preferences are validated and saved to
  the signed-in account, with a device fallback; they survive exams and logins.
- The strike-through icon after an answer choice toggles elimination. It never
  selects, deselects or disables the graded answer. A crossed-out answer can
  still be selected deliberately.
- Highlight mode lets students tap words or drag over a phrase in a question.
  Normal question selection, the touch copy callout and clipboard restrictions
  remain in place. Tap an existing highlight to remove it, or use that
  question's Clear highlights button. Code blocks are excluded.
- The calculator supports decimal arithmetic, parentheses, percentages as
  fractions, square roots, clear and backspace. It does not execute JavaScript,
  navigate away or use an external website.
- Flagged questions have a yellow square border and a yellow marker in the
  question navigator. Submit and manual Pause and exit list their numbers and
  require Continue. Go back keeps the exam active. Automatic security pauses
  cannot be vetoed by leaving questions flagged.

Scratch state is bounded device storage scoped to the account, assignment and
immutable attempt. It contains only question IDs, indices and flags, and never
changes submitted answers, grades or teacher answer keys.

## Pause triggers

| Action or signal | Assessed exam behavior |
| --- | --- |
| Reset code, cancel reset, toggle autocomplete, calculator, reading settings, highlights, elimination, flags, read aloud, registered diagram tools | Remain active. Confirmations are inside the exam document. |
| Native spelling/correction menu or font select inside the exam | Allow a bounded native interaction while the document stays visible; replacement/composition input remains allowed. |
| A brief window blur | Recheck after 800ms; no pause if focus has returned. |
| Sustained visible-window focus loss | Pause after the focus check. An owned native menu has at most ten seconds of allowance. |
| Hidden tab, app switch reported as hidden, pagehide/navigation | Pause immediately; the native-menu allowance does not exempt these signals. |
| Windows fullscreen exit or iPad split-screen detection | Pause under the existing supported-device checks. Keyboard/pinch visual viewport changes only resize the document. |
| Browser offline event | Allow four seconds for a transient event, then pause if still offline. HTTP failures retain the existing recovery window and server lease. |
| Missing heartbeat | The 35-second server lease still rejects assessed writes and records a pause. |
| Reload or different tab marker | Require teacher approval; stale or foreign tabs cannot edit, run or claim a lease. |
| Manual Pause and exit | Save the current snapshot, pause and exit after any flagged-question confirmation. |
| Teacher lock, class close, expired exam timer | Enforce on the server regardless of local tools or practice settings. |
| Clipboard input | Retain existing copy/select restrictions and short-paste limit. Long paste and drop remain blocked. |

The exam builder's **Pause on security violations** defaults on. A teacher can
disable it for practice. Focus, hidden, fullscreen and split-screen signals then
do not automatically pause, and fullscreen entry is not required. Manual exit,
teacher locks, membership checks, tab ownership, resource isolation, clipboard
restrictions and absolute deadlines remain enforced. Clients cannot turn this
policy off through session payloads.

Browser signals are still best-effort deterrents rather than a lockdown browser.
The bounded visible native-menu allowance cannot identify every operating-system
popup or prove continuous attention. Physical iPad Safari spell menus, Stage
Manager and suspension should be checked on the deployment devices.

## Loading, resume and heartbeat work

Start returns the admitted keyless question snapshot and this student's draft in
one response. It removes two subsequent report/draft GETs. An approved resume
compares the authoritative draft with the retained response fields and reuses
the existing document, code editors, scroll state and scratch tools when they
match. A changed draft forces an authoritative rebuild. A generation counter
rejects polling responses from before a newer pause/resume transition.

Paused clients check approval every two seconds. Working clients heartbeat
about every eight seconds. Valid leases live as bounded timestamp-only process
state, and all students on an exam share one full-record checkpoint per twenty
seconds. Starting, pausing, submitting and teacher controls still persist
immediately. A checkpoint incorporates all current lease timestamps. Answers
continue to use the independent revision-checked durable draft store. Restart
or loss of the process cache never authorizes a stale assessed lease.

## Released review

Score release alone does not reveal the test. After explicit test-review release,
the signed-in student sees their immutable submitted responses, question scores,
and correct multiple-choice options in the original displayed/shuffled order.
Written and coding questions show their own response and score. Review cannot
edit answers or run code, is blocked during another pending exam, and never
returns another student's answers, unused variants or written-answer keys.

## Regression checks

`tests/test_exam_student_tools.py` checks preferences, privacy, policy, lease
expiry/tab authority, checkpoint write counts and released answer mapping.
`tests/exam_student_tools.test.js` exercises the calculator parser and rejection
paths. `tests/exam_student_tools_browser_checks.cjs` runs a synthetic loopback
class in Chrome or WebKit using the existing EAGLE_LAB_* fixture settings. It
checks native menu/reset interactions, real focus loss, tools, login persistence,
full-height responsive rendering, approved resume, release and teacher locks.
