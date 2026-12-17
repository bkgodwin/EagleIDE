Python challenge practice
=========================

The studio in the IDE's Challenge tab offers 250 Python challenges, with 50 at
each difficulty. All 100 original tasks have revised requirements and examples;
150 additional tasks cover strings, collections, algorithms, files, simulation,
and program design. Search, topic and attempted/unattempted filters apply to the
selected difficulty. Students may choose a task or roll randomly at that level.

Work stays in the ordinary IDE. Submit open Python file snapshots the currently
displayed editor buffer, including unsaved changes. It does not select another
workspace file, require a notebook response, or replace the editor's contents.
Staff can browse and preview, but only a current student account records scores.

Points and medals
-----------------

| Difficulty | Maximum | Bronze | Silver | Gold |
| --- | ---: | ---: | ---: | ---: |
| 1 · Foundations | 10 | 6 | — | — |
| 2 · Control flow | 20 | 12 | 16 | — |
| 3 · Problem solving | 30 | 18 | 24 | 29 |
| 4 · Applied Python | 40 | 24 | 32 | 38 |
| 5 · Advanced projects | 50 | 30 | 40 | 48 |

Bronze requires at least 60%, silver 80% at difficulty 2+, and gold 95% at
difficulty 3+. Integer thresholds round up. Each task awards only its highest
eligible medal. Requirements become more demanding at higher difficulty:
foundational syntax/output, branches/loops/boundaries, reusable functions and
collections, validated state/files, then modular and efficient complete projects.

The grader rates each requirement, general correctness and code quality from
0–4. The server computes 70% requirements + 20% correctness + 10% quality, scales
by the difficulty maximum and rounds half up using integer arithmetic. No credit
is awarded for unrelated work or for quality alone without task implementation.

Placement points = raw points + 10 × bronze + 30 × silver + 75 × gold.
The medal bonuses reward mastery while retaining every earned raw point. Each
row includes rank, student display name, placement points, raw points and medal
counts, with sortable columns. Placement ties compare gold, silver, bronze and
raw points in that order. Identical achievements share a competition rank;
names only determine display order. The current class roster includes zero-score
students and excludes disabled accounts. Responses do not disclose email addresses.
Scores are account-wide; the selected class determines who appears in the table.

Progress and retries
--------------------

`challenge_scores.json` retains the latest result per student/task, its integer
revision, earned/possible points, difficulty, feedback and submission timestamp.
Source code is not stored by this feature. Existing records remain readable;
explicit catalog IDs retain all IDs produced by the old CSV reader, including
its historical truncation of unquoted comma-containing prompts. Revised CSV
fields quote embedded commas correctly. Legacy scores are bounded to the task's
difficulty maximum on display. This is an additive record change within the same
existing backup inventory; it does not replace/delete legacy educational data.

A random repeat returns the old score and feedback. Roll again keeps it. Try
again enables a submission that replaces the previous score, including a lower
score or zero. Provider/format/storage failures preserve the previous record.
Revision checks reject stale retries across tabs; one request per account can be
grading at once. Authorization and challenge content are rechecked after grading.
The library marks an attempted task even when its result is zero. Refresh/reload
retrieves private progress from the server, and identity/class changes clear it.

AI operation
------------

Both `/api/challenge/submit` and the compatible `/api/challenge/score` endpoint
require a catalog ID and Python source, then grade and save on the server. Client
score, maximum, difficulty, prompt and grading-rigor fields have no authority.
The source limit is 16,000 characters; oversized requests fail without truncation.
Bounded AST/token checks reject empty, prose-only, comment/docstring-only,
placeholder and syntactically invalid submissions before model admission.
Student/generated code is never executed by the grader.

Other source is passed as untrusted data to the shared dispatcher, using the
admin-selected **grading** model on Ollama or OpenRouter. Challenge requests
force thinking off independently of the general grading thinking preference.
OpenRouter requests disable reasoning; known mandatory-reasoning models are
rejected with an actionable configuration error. Providers can impose internal
behavior; use a non-reasoning grading model. See
[OpenRouter's reasoning controls](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens).
Existing provider credentials, concurrency, rate limits, overload management and
safe transport remain in the shared dispatcher. No automatic provider fallback
or invalid-format replay is introduced.

The model must judge relevance, rate every requirement in order, and support
each positive rating with an exact executable source excerpt. Comments and string
contents cannot serve as implementation evidence. The server rejects malformed,
out-of-range, fabricated-evidence or duplicate-feedback results rather than
extracting arbitrary digits as grades. Successful results contain a summary and
exactly three distinct improvement tips shown on the student's score card.
Static checks/evidence validation do not prove semantic correctness; AI relevance
and fulfillment judgments remain probabilistic. There is no claim of sandboxed
test execution or proof of student authorship.

Verification
------------

Run `python -m unittest tests.test_challenges -v` for catalog, medals, score
forgery, relevance/evidence, progress, lower-score retries, failures, revision
races and roster authorization. The normal Python discovery includes transport
checks in `test_openrouter_ai.py` for provider selection and forced thinking off.

`node tests/challenges_browser_checks.mjs` starts the isolated
`lesson_plan_browser_fixture.py --mock-ai`. It checks the visible editor source,
Python execution, feedback, repeats, replacements, filters, sorting, outage/reload,
stale logout responses, staff preview and desktop/tablet/mobile in both themes.
Use `EAGLE_LAB_PYTHON`, `EAGLE_LAB_PLAYWRIGHT_MODULE`, optional
`EAGLE_LAB_BROWSER`, `EAGLE_LAB_SCREENSHOT_DIR` and `EAGLE_LAB_TEST_ENGINE=webkit`
as in the other opt-in browser checks. No credentials or paid AI calls are used.
