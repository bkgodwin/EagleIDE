# Exam and AI workflow review

This change builds on `origin/main` at `6d8d343`. It covers the dedicated exam
system, its shared legacy exam boundaries, and the shared AI dispatcher.

## Fixes and safeguards

| Area | Result |
| --- | --- |
| Score disclosure | Submitted dedicated attempts expose a provisional percentage marked pending, then a final percentage. Highest scores/mastery still require complete grading. No question-level feedback or keys are included in score cards. |
| Test release | Separate per-attempt or class-wide release/hide controls authorize detailed review and referenced media. Releasing scores alone never authorizes dedicated exam review; editing a grade revokes both flags. |
| Student surfaces | Agenda cards, the IDE assignment Exams tab and the student dashboard Exams menu share score, study and makeup controls. Effective time accommodations are included. Released review closes back to its original page. |
| Makeup requests | Students may request before a first attempt or after submission. Duplicate pending requests retain their identity. Approvals match the pending ID, reject active attempts and grant one fresh attempt with normal limits. Stale/double approvals cannot mint more attempts. Repeat requests have a cooldown and retain only the latest request. |
| Authentication during exams | Promoted student tokens cannot escape the resource guard by changing from user to CoTeacher headers. The actual auth health and logout routes remain available so connection recovery and sign-out work during an exam. |
| Teacher rehearsals | Unsaved builder or saved dashboard previews use selected immutable random questions/versions/options, the regular renderer, security gate, timer and isolated runner. Self-resume is specific to teacher previews; student approval requirements remain authoritative. |
| Preview authority | Every preview request/run rechecks the current teacher, class, tab, lease, status and absolute deadline. Personal/other-report execution is denied during a rehearsal. Reference code must exactly match the selected version, and runners have no personal filesystem root. |
| Preview resources | One preview per teacher, at most 32 process-wide, 12-hour expiry, bounded pool/instructions/responses/event history. Uploads retain the normal private image bounds. Ending/replacing a preview deletes its generated response images. No student attempt, submission, grade or archive entry is created. |
| AI subject scope | Name and topics are required for manual/archive/AI authoring. Requests carry broad or specific topics for any subject. The server ignores model-suggested weights and applies the teacher's default, starting at 1. Remix preserves the original weight. Study selections never enter AI context. |
| AI thinking | Admin boolean settings cover grading/rubrics, notebook, explanations, chat and other/default requests centrally for both providers. The exam teacher's choice is independent. Existing capability checks, queue/resource bounds, controlled provider errors, validation and reasoning-trace exclusion remain in force. |
| Dashboard controls | Release buttons recover after access mutations; per-attempt test review can be independently released/hidden. Pending makeup requests sort first. |
| Polling cost | Admission caching reparses only changed files and loads only exams with pending work for that account. Cached metadata contains no questions, answers or keys. Preview heartbeats return metadata rather than question bodies. Published wiki trees load on disclosure and are shared in the browser. |
| Rendering | The score plot has clearer axes, a framed plot area, restrained distribution/normal shading, larger accessible score dots, a deviation band and a labeled legend. Student/model text stays escaped or sanitized. |

## Validation

The Python and Node suites use temporary stores and synthetic accounts. The exam
browser walkthrough checks required subject metadata/default points, both preview
entry points, exact reference-code execution, security pause/self-resume,
submission scoring, study links, makeup approval while the class exam is closed,
student dashboard cards and independent review release. It runs in Chromium and
WebKit with an iPad viewport, with desktop/narrow and light/dark screenshots.
The AI browser fixture exercises both providers without real keys or paid calls.

Focused regressions cover header bypasses, class revocation, wrong tabs, expired
deadlines, immutable selected questions, normalized scores, duplicate approvals,
AI topic context, ignored point suggestions and independent thinking controls.
The private-data guard runs before committing. Actual command results are recorded
in the PR.

## Operational limits

Browser focus/fullscreen/clipboard signals remain advisory. A web application
cannot prevent another device, cameras, modified clients or public material opened
outside the authenticated exam. Server authorization, clocks, submissions and
runner isolation provide the enforced boundaries. WebKit automation does not
certify physical iPad multitasking, keyboards or speech. Live provider availability,
model output quality and paid usage are not tested by synthetic fixtures.

Thinking switches request supported model behavior, as described in the
[Ollama thinking documentation](https://docs.ollama.com/capabilities/thinking) and
[OpenRouter reasoning documentation](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens).
Mandatory-reasoning models may use their lowest supported effort when disabled.
Previews are temporary and disappear on server restart; full exam attempt evidence
continues to use the existing durable student store.
