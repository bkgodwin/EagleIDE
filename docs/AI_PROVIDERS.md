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
or analyze. Clicking the selected focus again clears it.

Review the proposed question, code, options and teacher-only answer guidance.
**Accept into question form** fills the ordinary form for further editing;
**Decline proposal** leaves it unchanged. **Send back with feedback** asks for a
revision of the previous proposal. Errors retain the previous proposal, which
can still be reviewed or accepted. Generated code is never executed as part of
authoring, and accepting a proposal does not publish or save the exam. A teacher
must check correctness and save the normal question form.

Existing response questions have **Remix with AI**. It has one optional request
box, uses the existing question as context, and preserves its format, weight and
programming language. Accepting adds an alternate to its version pool. The ordinary
12-version limit and immutable-attempt rules still apply. Diagram instruction/
response, image instruction/response, and video upload formats are authored
manually. Written, multiple choice, coding response, fill-in, checklists and text
instructions support AI authoring. The selected admin provider serves both build
and remix, including Ollama.

Implementation: `openrouter_ai.py`, `exam_question_ai.py`,
`static/js/openrouter-admin.js`, and `static/js/exam-question-ai.js`. Regression
coverage includes `tests/test_openrouter_ai.py` and the existing AI, notebook,
assignment, authentication and exam suites. `tests/openrouter_browser_checks.mjs`
uses the temporary agenda fixture's explicit `--mock-ai --mock-openrouter` flags
and existing `EAGLE_LAB_*` browser settings. It checks admin connection/model
controls, both providers, errors, proposal acceptance/revision/decline, remix,
teacher Explain/Chat and responsive light/dark layouts without a real key or a
paid API request. These checks do not certify a live account's model quality or
provider availability.

API references:
[key details](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-key),
[filtered models](https://openrouter.ai/docs/api/api-reference/models/list-models-filtered-by-user-provider-preferences-privacy-settings-and-guardrails),
[structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs),
[error handling](https://openrouter.ai/docs/api/reference/errors-and-debugging).
