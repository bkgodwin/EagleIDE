# Exam system improvements

Draft PR checkpoint requested when usage became low. Implementation is mapped
to all 31 review items below; this table is **not a claim that every item has
completed end-to-end verification**. Existing
educational evidence is retained; normal saves accept legacy inline records.
The private `.exam-records.sqlite3` database and its WAL must be included in
backups together with assignments and report media.

| Item | Implemented behavior | Verification scope / remaining work |
| --- | --- | --- |
| 1 | Save generations and authoring revisions preserve edits during requests and reject stale tabs. | Draft/UI and API conflict regressions. |
| 2 | Account/attempt-scoped recovery journals, explicit sync failure status and teacher-approved answer recovery. | Reload/outage/account isolation checks. |
| 3 | Class closure and explicit individual locks retain distinct provenance. | Close/reopen/individual-lock regressions. |
| 4 | Authoring archive availability cannot veto exam state saves. | Corrupt/full archive checks. |
| 5 | Preview departure waits for server confirmation and permits retry. | Failed deletion and refresh browser checks. |
| 6 | Automatic/manual score visibility is explicit and independent of detailed review. | Score/review privacy matrix. |
| 7 | Original title, instructions and policy are captured with each attempt. | Edited-instructions regression. |
| 8 | Combined answer capacity is visible before the 512 KB server limit. | UTF-8 byte-bound checks. |
| 9 | Monotonic synchronized timers, pre-expiry saves and browser-independent deadline maintenance. | Clock/deadline/incident tests. |
| 10 | Idempotent submission receipts settle ambiguous network outcomes. | Duplicate/lost response checks. |
| 11 | AI proposals validate requested wording length and nonempty solutions. | Synthetic model-output checks. |
| 12 | Immutable questions and answer/history objects are stored once outside the hot exam JSON. | Deduplication, lazy reads and legacy migration tests. |
| 13 | Summary polling reuses analytics, omits unused chart work and suspends while hidden. | Polling/request-count checks. |
| 14 | Coding editors mount near the viewport; progress work is coalesced. | Large-exam editor/DOM checks. |
| 15 | Search pagination, filters, capacity and bank maintenance use a separate archive index/lock. | Search/deletion/retained-evidence checks. |
| 16 | Synthetic class-load, concurrency and failure tests exercise persistence and lifecycle bounds. | Load and fault regression suite. |
| 17 | Read-only exam review shows compact responses, solutions and scores without execution shells. | Review browser checks. |
| 18 | Navigation shows current/answered/unanswered/flagged states and remaining attempts. | Keyboard/progress checks. |
| 19 | Teacher controls separate access, grading and release, with selected-student operations. | Dashboard browser checks. |
| 20 | Keyboard highlights, focus restoration, response/code sizing and threshold timer warnings. | Accessibility behavior checks; physical iPad testing remains a deployment check. |
| 21 | Question rubrics, feedback and question-at-a-time grading retain manual scores. | Feedback/rubric/revision checks. |
| 22 | Private audit retains actor, action, time and grade/control changes. | Authorization and audit checks. |
| 23 | Checklist authoring explains completion-only scoring and evidence alternatives. | Authoring presentation check. |
| 24 | Labels/docs, last-name ordering and recorded/latest/best scores are consistent. | Report/UI policy checks. |
| 25 | Owner-controlled extra time and incident pauses preserve absolute timing evidence. | Time-extension and incident tests. |
| 26 | Previewed question exclusions and accepted-answer corrections retain original questions and old-grade audit. | Correction preview/apply/privacy tests. |
| 27 | Section draws keep shared instructions with their questions and support topic/difficulty organization. | Balanced selection/mandatory/variant tests. |
| 28 | Highest/latest/average policies, remaining counts and solution-release retake warnings. | Attempt-policy and release tests. |
| 29 | Availability windows and a preflight check precede admission; critical browser libraries are local. | Window, readiness and blocked-CDN checks. |
| 30 | Variant/distractor analysis, student-ID gradebook export and portable exam/media packages. | Analytics/export/import tests. |
| 31 | Explicit teacher-only AI grading uses question, solution and student work; editable manual grading remains available. Trusted staff grants are independent of student CoTeacher status. | Synthetic grading, revocation, concurrent-edit and malformed-output tests. |


## Completion checklist and follow-up status

The same draft PR continues the original checkpoint. All 31 implementation areas
are mapped above. These follow-up checks are now complete:

- [x] Combined UTF-8 answer capacity rejects oversized writes without replacing saved work.
- [x] Successive accepted-answer corrections retain earlier accepted alternatives.
- [x] Authoring save race: edits typed while a save is in flight stay in the draft.
- [x] Account-scoped authoring recovery survives a browser refresh.
- [x] Browser loads critical libraries with all external origins blocked.
- [x] Lazy editor measurement: 2 initial CodeMirror instances for 35 coding items;
  scrolling to the last item mounts its editor.
- [x] Roster polling adds zero redundant analytics requests in an eight-second sample.
- [x] Selected-student time extension and classroom incident pause/resume walkthrough.
- [x] Question filter clears correctly; unsaved feedback blocks attempt switching.
- [x] Rubric grading and feedback saving; feedback edits revoke release controls.
- [x] Keyboard highlighting exposes pressed state and supports arrow navigation.
- [x] Grouped sections round trip through the builder and select balanced quotas;
  instruction blocks are excluded from numbered question navigation.
- [x] Package/gradebook browser round trips and authenticated image-package tests.
- [x] Rich correction audit retains old/new grades; large detail is loaded on demand
  through an exam-authorized endpoint instead of bloating the audit list.
- [x] Audit outbox retries once after storage failure, without duplicating events.
- [x] Sixteen concurrent grade requests at one revision produce one successful
  mutation and fifteen conflicts. Failed JSON publication retains previous evidence.
- [x] Three metadata summaries of 1,601 attempts hydrate no historical question or
  response objects; the regression enforces a generous 15-second aggregate bound.
- [x] Coherent SQLite backup plus assignment JSON restores all 81 student histories.
- [x] Earlier score/review/timer documentation reconciled with policy controls.

Validation: 846 Python tests run successfully (2 skipped); 396 JavaScript tests pass.
`tests/exam_system_browser_checks.mjs` exercises the added workflows in Chromium
and WebKit. The earlier review/AI walkthrough remains a separate regression.
These synthetic measurements describe the fixture, not production capacity.

Deployment/manual acceptance remains:

- [ ] Physical iPad Safari with device keyboard, page suspension and speech voices.
- [ ] Human VoiceOver/NVDA walkthrough; automated keyboard/ARIA checks do not replace it.
- [ ] School-sized sustained load measurements on the actual deployment hardware.
- [ ] Operator backup/restore rehearsal against a private deployment copy, including
  report media. The automated coherent-backup regression covers synthetic evidence.

The evidence database and WAL must be backed up coherently with assignment JSON
and media. No live classroom data was migrated or modified during development.
