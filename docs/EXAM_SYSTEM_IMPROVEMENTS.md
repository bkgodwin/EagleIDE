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


## Stopping point and follow-up

Feature expansion stopped at the user's request. This PR is a **draft**.

- Verified by new authenticated API tests: revision conflicts, independent archive
  failures, individual locks, immutable instructions, duplicate receipts, manual
  score privacy, rubric/feedback edits, audit access, AI output validation and
  manual-edit races, revocable staff grants, recovery approval, incident timing,
  availability windows, deadline maintenance, corrections, section draws,
  recorded-grade policies, deduplicated/lazy evidence, concurrent object writes,
  package round trips and question-bank maintenance.
- Browser verified: authoring solutions and AI length, refreshed preview recovery
  and confirmed exit, class attempt limits, review-release choices, compact review
  and syntax-highlighted solutions, large/red eliminated answer choices, and
  responsive review layouts. AI one-click/manual-override browser verification is
  included in the checkpoint test run.
- Still pending before claiming all 31 fully finished: expanded outage/refresh
  browser scenarios; request-count and large-editor performance benchmarks (13–14);
  larger simultaneous-class/fault testing (16); selected-student and question-at-a-
  time grading UI walkthroughs (19, 21); complete keyboard/screen-reader and physical
  iPad checks (20); reconciliation of every older label/document (24); richer
  correction-grade audit comparisons (26); and browser round trips for sections,
  staff grants and imported media (27, 30–31).
- The SQLite evidence store is a backup-format change. Take a coherent backup and
  test restoration with legacy and externalized records before deploying to a live
  class. No production data was migrated by this development session.

Exact checkpoint test results are recorded in the PR description.
