# Live exams and metered starts

New student attempts join a server FIFO queue. The interface shows position and
allows cancellation; waiting does not use an attempt or start its timer. The
single-process server admits one new start at a time, with a 0.75-second spacing
after a successful start. Polls return immediately, with 1.5–5-second client
polling intervals. They do not sleep while holding an HTTP worker or assignment
lock. Active-attempt resumes and isolated teacher previews bypass new-start
admission. Direct session requests also respect the queue.

Places are bound to the authenticated account, exam and tab, with one place per
account, a 1,000-waiter bound and a 25-second abandoned/granted-place lease. Access,
membership, availability and attempt limits are checked again before an attempt
is created. Queue state is temporary: after a server restart, rejoin if the place
expires. Deadlines start at actual admission. This meters startup work; it is not
a benchmark or guarantee for every deployment's CPU, disk or execution capacity.

Read-aloud permission is refreshed from the teacher's current roster
accommodation during heartbeat polling. Enabling it adds question/answer speaker
buttons to the open exam; disabling it removes them and stops speech. Timed
accommodation changes still do not reset a running deadline. Code text size now
also controls static reference blocks, code answer choices and syntax tokens.
The exam canvas, cards and answer options use a darker palette in either site
theme. Calculator opens as a compact floating panel with larger separated keys
and a Minimize calculator button, inside the secured exam surface.

Owners can edit existing questions and versions in the builder after attempts
start. Saving publishes corrections to the corresponding selected versions in
active and completed attempts, including linked class copies. Original quiz and
response evidence remains in the private immutable record store, referenced by
`originalQuizRef`, `originalResponsesRef` and the private correction audit. The
selected question order, answer-option mapping, other responses and absolute
deadline remain intact. Automatic questions are rescored. Changed manually
graded items retain their answer but require new grading; old scores, rubric
scores and comments remain in original evidence. No generated/student code is
executed and no paid AI regrading is started automatically.

Live corrections preserve the pool IDs/order, version count, response format,
language, multiple-selection mode and option/checklist count. Edit wording,
reference/starter code, answer keys, solutions, rubrics or point weights. Copy
the exam for structural changes that would invalidate response mappings.
Students receive a class-authorized metadata notification; heartbeat polling is
the fallback. Before refreshing a question document, the client saves local
answers and waits for outstanding edits/uploads, then restores scroll position.

While class access is closed, an owner can release completed attempts for review
before manual grading finishes, including a global release before any attempt
is completed. Questions/responses are the default; solutions remain an explicit
opt-in. Pending grades are labeled pending. Later grading, corrections and curves
update an already released review and its visible scores instead of revoking it.
An open review polls private metadata every ten seconds and reloads only on a
changed grading/content/curve/release revision. Hiding review or reopening class
access removes review access. Legacy report-exam release behavior is unchanged.

Overlength AI proposals remain reviewable with an above-question length warning;
format, solution, truncation and size validation remain enforced. Bulk review
offers Simplify, More depth, Less wordy, More descriptive, More practical, Harder,
Easier and Change code · keep concept. A remix greys only its card while running,
then replaces it in position with a blue border and option tag. Arrows browse up
to twelve local versions. Only the selected version is accepted into the exam;
remixing does not add archive entries or publish questions. Closing/account
changes cancel requests. AI correctness still requires teacher review.

Teacher previews remain available while students are taking the exam; their
questions, timer, security testing and results are isolated from student
attempts. The agenda shows Request makeup / retest only after a first attempt
starts. The assignments/dashboard request path remains available beforehand.

Coverage: `test_live_exam_changes.py`, `test_exam_start_queue.py`, the existing
exam/AI/security suites, `live_exam_browser_checks.mjs` and
`openrouter_browser_checks.mjs`. Browser checks run with temporary classrooms,
mocked AI transports and the existing `EAGLE_LAB_*` settings. Set TEMP/TMP to a
short path on Windows so generated draft paths stay within the host path limit.
