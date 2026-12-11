# AI providers and exam questions

Administrators choose **OpenRouter** or **Local Ollama** in **System Settings → AI →
AI provider**, then click **Save AI connection & models**. Existing installations
keep Ollama by default. Switching providers retains the other provider's settings;
disconnecting OpenRouter explicitly removes its API key and returns to Ollama.
The original Ollama URL/model, common response timeout, rubric context limit,
general AI switch and independent notebook-feedback switch remain available.
Use **Save Settings** for those ordinary settings. **Test active AI provider**
tests the saved provider/model with a short generation.

Paste an OpenRouter API key to scan models automatically. The server validates the
key with `/api/v1/key` and fetches its filtered `/api/v1/models/user` catalog.
Refresh available models on demand and filter by model/provider name. Select a
default model, then optionally override it for:

- Auto grading, rubric generation, challenge grading and mastery feedback.
- Notebook practice feedback.
- Code explanations.
- AI chat.
- Exam question generation and remix.

Empty application selections inherit the default. No paid model is selected
automatically. The catalog includes advertised token context and input/output
pricing. Prices can change and actual charges are determined by OpenRouter.
Use a key with a provider-side credit/spend allowance for a hard spending cap;
request throttling alone does not cap the account's total bill. Selecting
OpenRouter sends each feature's supplied coding context to OpenRouter and its
model provider. Existing assignment anonymization and notebook practice guards
remain in place. EagleIDE does not create an OpenRouter account or buy credits.

The API key is write-only, encrypted with the existing server `.admin_key`, and
stored as private runtime configuration. Blank key input preserves the saved key.
Neither the plaintext key nor encrypted key is returned in configuration, model
or background-setting responses. The browser never contacts OpenRouter directly
and does not store the key in localStorage/sessionStorage. Back up the private
server key with configuration when moving the deployment. A failed connection or
invalid replacement does not replace the previous working key.

All generations still use `app.py`'s bounded shared dispatcher. Its compatibility
entry point remains `call_ollama_generate`; `feature` and background request kinds
select the configured OpenRouter application model. Ollama's generate protocol
is preserved. OpenRouter uses fixed HTTPS endpoints, verified TLS, bearer
authentication and no redirects. It never falls back to Ollama, a different model,
or another provider automatically. Byte, output-token and generation-time limits
remain bounded. The existing shared concurrency/queue limits, cooldown, circuit
breaker and bounded 429/503 retries apply to both providers. Connection/timeouts,
credit exhaustion and invalid outputs are not automatically replayed as new
generations; some failed/timed-out generations can still be billed by a provider.

Student generation admission is account-bound across tabs and AI applications:
at most eight uncached requests per minute and one queued/running request at a
time. Chat retains its 15-second student cooldown. Explain retains its student UI
cooldown, and notebook practice retains its per-prompt 180-second rule and worker
spacing. CoTeachers retain student interactive limits. Teachers and administrators
have no student rate/UI cooldowns; they still share capacity and output bounds.
Changing browser Socket.IO IDs cannot bypass account-based admission.

Native structured outputs are used when the connected catalog advertises
support. Otherwise the model receives JSON/schema instructions and all existing
server validators still run. Array rubrics are wrapped in an object for native
strict APIs and unwrapped before existing parsers. Invalid, empty, oversized,
truncated or filtered OpenRouter completions produce visible errors rather than partial
grades. Authentication, credit, policy, rate-limit, unavailable-model and network
errors use controlled messages without upstream response bodies, keys or source.
Notebook failures retain saved attempts and a visible retry/error state. Settings
changes invalidate caches; jobs with obsolete OpenRouter credentials fail before
transport. An already-running network generation can finish with its original
credentials. Configuration updates are serialized to retain unrelated concurrent
settings and connection changes.

In the exam builder, choose a question format, then click **Build with AI** inside
its normal editor. Describe the intended question, choose whether to include a
reference code snippet or coding starter, set rigor from 1–10, and optionally
select one focus: Concept, Vocabulary, explain, create, synthesize, troubleshoot,
analyze, apply, compare, predict, trace, evaluate, justify, test, or optimize.
Clicking the selected focus again clears it. Synthesize means combining ideas in
one self-contained question, while retaining the chosen response format.
Focus help explains how it fits the selected format. For example, explain/justify
multiple choice selects a reason; coding still requires a program; fill-in asks
for one objectively matchable short answer. New-generation, revision and remix
instructions are separated. The prompt asks for all needed scenario data, explicit
assumptions/units, checked answer keys and plausible distractors, with a concise
teacher-only answer guide kept outside the saved student question.

The **Difficulty / rigor** slider shows a concrete description at every level.
Its selected level and full calibration are sent to the model. Difficulty means
cognitive work rather than obscure vocabulary or longer wording. For example:

| Level | Requested demand |
| --- | --- |
| 1 | Recall one fact or perform a direct operation, with no inference. |
| 3 | Apply a familiar rule in one or two direct steps. |
| 5 | Connect two taught ideas in a standard multi-step task. |
| 7 | Solve an unfamiliar problem with a meaningful constraint or edge case. |
| 10 | Transfer concepts to a novel bounded scenario, evaluate alternatives, and justify a robust solution and its failure cases. |

The prompt keeps the requested topic, prerequisites and response format. Higher
rigor multiple choice uses a reasoning scenario and misconception-based choices;
it does not become an essay. Remix preserves the source question's approximate
difficulty rather than applying the hidden new-question slider value. Teachers
still review whether a generated question meets their students' learning level.

**Enable thinking** is available for builds, revisions and remix. It defaults off
to request faster output. Ollama receives the `think` flag. OpenRouter receives
its reasoning control where supported, with reasoning text excluded. Advertised
mandatory-thinking models use the lowest supported effort when off; models without
an advertised control use their default. Unknown/dynamic OpenRouter models receive
a best-effort request. The result reports these limitations. Turning thinking on
can increase latency and billed tokens. Model/server support determines whether
thinking can actually be disabled. The output budget grows from 1,600 tokens
(2,200 with code) to at most 4,096 with thinking; advertised reasoning-budget
support caps OpenRouter thinking at 1,024 tokens within that total.
Bulk builds scale their bounded output budget with count/code, up to 14,000 tokens
and a 32,768-token context ceiling. Only the internal exam-batch request kind
can exceed the shared 4,096-token output ceiling; other features keep that limit.

Question authoring requests only fields used by the selected format, constrains
language/response-length values, and avoids repeating native schemas in the
OpenRouter prompt. Revisions send the latest proposal; remix revisions also keep
the original task so literal edits always target the original. The response
handler tolerates JSON fences, surrounding prose, a single-question wrapper,
trailing commas, literal code newlines, known language names and explicit answer
letters/text/indexes. It does not invent a missing answer, accept duplicate choices,
complete truncated JSON, execute code, or automatically spend another generation
on repair. Provider latency and model instruction-following still vary.

Review the proposed question, code, options and teacher-only answer guidance.
**Accept into question form** fills the ordinary form for further editing;
**Decline proposal** leaves it unchanged. **Send back with feedback** asks for a
revision of the previous proposal. Errors retain the previous proposal, which
can still be reviewed or accepted. Generated code is never executed as part of
authoring, and accepting a proposal does not publish or save the exam. A teacher
must check correctness and save the normal question form.

When a final answer cannot be validated, **Show error details & raw AI output**
expands the specific validation reason and up to 16,000 characters of final answer
text. A truncated final answer can also be inspected, but cannot be accepted.
The disclosure renders text rather than HTML, remains teacher-only, and is cleared
on the next request or closing the dialog. Responses are private/no-store; raw
diagnostics are not saved in the exam/archive or a diagnostic log. Provider HTTP
bodies, credentials and separate reasoning fields are never included. A previous
valid proposal remains reviewable after a failed revision.
**Try again using validation feedback** starts a new, explicitly requested
generation with the previous validation reason. It does not automatically retry
or charge for a repair request.

Existing response questions have **Remix with AI**. It has one optional request
box, uses the existing question as context, and preserves its format, weight and
programming language. It asks for a small, meaningful change to an input, value,
condition or detail that requires a different correct answer. Validation rejects
unchanged tasks, multiple-choice answers that only move to another option, and
fill-in answers overlapping the original accepted answers. Written/coding remixes
must include different original and alternate expected answers, shown as
teacher-only guidance outside the saved question. This guidance is not a proof
of correctness; teachers still check the question and answer before accepting.
Manual-response remixes use a 2,800-token output budget with thinking off.
The model supplies 1–6 literal `taskChanges` (field, unique before passage, changed
after passage) plus recomputed answer fields. The server applies these to the
original task, checks size/format and answer differences, and returns a normal
reviewable question. It never runs code, applies executable patches, or changes
an exam automatically. This avoids relying on the model to recopy a whole
question while remembering to modify its task.
Accepting adds an alternate to its version pool. The ordinary
12-version limit and immutable-attempt rules still apply. Diagram instruction/
response, image instruction/response, and video upload formats are authored
manually. Written, multiple choice, coding response, fill-in, checklists and text
instructions support AI authoring. The selected admin provider serves both build
and remix, including Ollama.

The builder's **Build questions in bulk with AI** proposes 1–10 response questions
from the exam topics, optional custom instructions, format, focus and rigor.
Existing question summaries help avoid repeating tasks. One bounded generation
returns numbered proposals; each is independently validated, with invalid or
duplicate items disabled for acceptance. A teacher accepts or declines each card.
Only accepted questions enter the exam draft/archive, at the teacher's default
weight. Closing or declining never saves a proposal. Factual correctness and
appropriate difficulty still require teacher review; automated checks do not
prove a model's subject knowledge. Browser checks use mocked provider outputs.

Implementation: `openrouter_ai.py`, `exam_question_ai.py`,
`static/js/openrouter-admin.js`, `static/js/exam-question-ai.js`, and
`static/js/exam-bulk-builder.js`. Regression
coverage includes `tests/test_openrouter_ai.py`, `tests/test_exam_question_ai.py` and the existing AI, notebook,
assignment, authentication and exam suites. `tests/openrouter_browser_checks.mjs`
uses the temporary agenda fixture's explicit `--mock-ai --mock-openrouter` flags
and existing `EAGLE_LAB_*` browser settings. It checks admin connection/model
controls, both providers, errors, proposal acceptance/revision/decline, remix,
teacher Explain/Chat and responsive light/dark layouts without a real key or a
paid API request. These checks do not certify a live account's model quality or
provider availability.

API references:

Admin AI settings also contain separate **thinking** switches for grading/rubrics,
notebook feedback, explanations, chat and other/default features. They default
off and apply in the shared dispatcher for either provider. Exam question AI
keeps its teacher-controlled thinking switch. The model must support the requested
control; mandatory-reasoning models may use their lowest supported effort when
off. Separate reasoning traces are never returned to students or teachers. The
exam name and required topics constrain any subject's questions; the teacher's
default point value is applied on the server. Study page selections are excluded
from AI context.
[key details](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-key),
[filtered models](https://openrouter.ai/docs/api/api-reference/models/list-models-filtered-by-user-provider-preferences-privacy-settings-and-guardrails),
[structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs),
[error handling](https://openrouter.ai/docs/api/reference/errors-and-debugging),
[OpenRouter reasoning controls](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens),
[Ollama thinking controls](https://docs.ollama.com/capabilities/thinking).

Bulk quick remixes and overlength warnings are documented in [Live exams and metered starts](EXAM_LIVE_UPDATES.md). Quick remixes revise the selected unsaved proposal and keep local history; acceptance remains required.
