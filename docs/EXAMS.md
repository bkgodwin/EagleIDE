# Exams

See [Live exams and metered starts](EXAM_LIVE_UPDATES.md) for the current startup queue, live corrections, accommodations and review behavior.

Choose **Create new exam** beside **Create new assignment** in the teacher's
assignment dashboard. Exams remain in that assignment library, with the same
folders, copying and management tools. They use their own builder and
`assignmentType: exam`; The Lab lists ordinary lab reports only.

Use **Assign to classes** checkboxes to select one or more owned classes. Saving
links one shared exam definition across the selected classes on the same Exam
Date. Each class keeps its own dashboard, access controls, roster, attempts,
scores, curves and review releases. Reopening either class restores the selected
classes; builder edits update all of them together. Keep the current class
selected. Deselect another class to retain its exam separately. All selected
classes and their authoring revisions are checked before writes.
If a storage failure leaves some copies saved, retry from the retained draft;
the retry reuses those IDs instead of creating duplicates.

The builder shows exam settings, the current question pool, and a format menu or
searchable personal question archive. Select a format before opening its editor.
The editor includes a live student preview, point weight, and the relevant
response controls. Multiple-choice answer rows let you select correct answers
directly. Written responses offer short or long response areas. Existing report
formats, image/video instructions, coding responses and diagrams remain available.

Enter an **Exam name** and **Exam topics** before adding questions manually,
reusing the archive or asking AI. Topics can be broad ("Python") or specific
("Python encapsulation"), with multiple topics on separate lines or comma-separated.
AI proposals and revisions receive this subject scope. **Default question points**
starts at 1 and supplies new question weights; AI never recommends a weight.
Existing questions and remixes retain the teacher's chosen weights.

Reference code and fenced code in question text use syntax highlighting with
the default dark editor palette in both page themes. A fence can specify its
language, such as `python` or `javascript`; otherwise it uses the question's
code language. Code remains escaped text when highlighting is unavailable.

**Study materials** lists published wiki pages and folders. Select pages or a
folder covering its pages. Students expand **What to study** on their agenda and
Exams cards. This reference list is never sent to the question AI.

The selected question editor also offers **Build with AI**, and response cards
offer **Remix with AI** for supported formats. Proposals require teacher review
and acceptance; they use the administrator-selected OpenRouter or Ollama provider.
See [AI providers and exam questions](AI_PROVIDERS.md).

**Build questions in bulk with AI** uses the exam topics, optional custom
instructions, format, focus and difficulty slider to propose 1–10 questions.
Review the numbered cards and teacher-only answer guidance, then accept or
decline each proposal. Acceptance adds that question at the exam's default point
value to the draft and archive. Invalid or duplicate batch items cannot be
accepted. Generation and decline alone never save questions. Study materials
are excluded from AI requests.

Saved questions automatically enter the private archive, including question
versions, even before the exam itself is saved. Reusing a question makes an
independent copy. An author's media can be reused across classes they currently
manage, while other authors' private files remain unavailable. The archive
retains questions after an exam is deleted. Limits are 200 pool items per exam,
12 versions per response question, 2 MB of authored question data per exam, and
3,000 archive entries / 32 MB per teacher. Archive capacity rejects new entries
without discarding existing questions.

Archive cards show **Made for** class labels and can be filtered by class.
The **Question authoring class** selects the active context among the checked
classes while building. Saved class copies also associate their questions with
their target classes. Identical content remains one archive item with those
class labels. Older entries without recorded context appear under **Class not
recorded**; the system does not guess their original class.

**Questions per attempt** counts response questions, including starred mandatory
questions. Zero means all response questions. For 30 response questions, a count
of 20 and two stars gives each student 20 questions including both stars.
Instructions appear for everyone and do not consume response slots. Each
selected question gets one randomly chosen version. Question order and
multiple-choice option order are always shuffled for new exams. Display-only
instructions retain their positions; response questions shuffle across the whole
pool. Keep question-specific context inside the question rather than in a
neighboring instruction item. Retests draw again; random draws may overlap.

Point values weight the selected attempt. Students see a percentage rounded to
one decimal and a ten-point letter grade: A at 90, B at 80, C at 70, D at 60,
otherwise F. Different draws may have different raw totals. The recorded grade
uses the configured highest, latest or average policy over fully graded attempts.
With automatic score visibility, submitted attempts show a provisional percentage
marked **Pending teacher grading** until manual questions are graded, and final
summaries appear immediately. With teacher-release visibility, scores remain
hidden until released. Grading takes place in the **Exam dashboard**, which
retains every immutable attempt and selected version.

**Release graded scores** and **Release test for review** are separate controls.
Scores alone never reveal questions or answers. Review release offers questions
and original responses, or questions, responses and solutions. Only the latter
includes correct choices, accepted answers and written/coding solutions. Review
never includes unused variants or other students' responses. **Hide test review**
revokes review access. Grading updates an already released dedicated review.

An **Exam Date** places a special card on the class agenda, independently of
published lesson text and assignment due dates. Weekend exams appear beneath the
week. Future weeks with scheduled exams expose exam metadata without exposing
future lesson content. The **Start** button appears after the teacher opens
access in the Exam dashboard, or grants individual access. A completed attempt
requires an explicit retest or return-for-changes before another attempt is
available. Opening/closing access and grading refresh agenda cards through the
existing authorized classroom socket event.

Students can **Request makeup / retest** even before their first attempt. The
request appears on that student's card in the teacher Exam dashboard, with pending
requests first. When the student is signed in and ready, approve the request to
grant one fresh attempt, even while class access is closed. Normal randomization,
time limits, accommodations and security apply. Declining grants no extra access.
Repeated or stale approval clicks cannot grant additional attempts.

**Preview / test exam** is available in the builder (including unsaved changes)
and the Exam dashboard. It selects random questions, versions and choices and uses
the student's exam interface, isolated code runner, timer, clipboard restrictions,
focus pauses and device/fullscreen checks. A security event shows a preview alert
with **Resume preview / test security** and **End preview**. Submit to see the
provisional or final auto-score, for rehearsal or class discussion. Previews never
create student submissions or affect grades. Previews are private to the current
teacher/tab, replace that teacher's earlier preview, expire after 12 hours and
are lost on a server restart. Close or end a preview to return to its builder or
dashboard. Browser restrictions retain the limitations described below.

Set **Time limit** in whole minutes, up to 480; zero is untimed. The server records
an absolute deadline when the student starts. Pauses, page suspension, reloads
and disconnections do not reset or stop it. A timer shows remaining time. Background deadline maintenance closes and grades the last saved
work at expiry; protected requests also enforce expiry and stops active/queued exam execution. Late writes/runs are rejected.
Offline edits never replace saved timed answers automatically. Device recovery
can be inspected and explicitly approved by the teacher, retaining originals.
Teacher-returned work starts a new authorized attempt with its own time limit.

In the roster's **Edit accommodations**, set the timed-exam multiplier
(1–5, such as 1.5 for 50% extra time) and **Read exam questions and answer options
aloud**. These are separate from assignment deadline weekdays. The effective
duration and adjustment note appear on the student's agenda card. Timing is captured when an attempt starts; read-aloud permission refreshes during the attempt; other students'
accommodations are never exposed.

Written, fill-in-the-blank and multiple-choice questions can include a read-only
Python/JavaScript reference block. Enable **Run and Shell** to allow execution.
The server verifies the exact authored source and selected version before
admission, including queued runs. Runs retain the existing isolated sandbox,
resource limits, shared execution admission and lack of personal file access.

Each coding response shows an **Autocomplete** checkbox next to its editor.
Students can turn IDE suggestions off or on without pausing the exam
or changing its security controls. It defaults on and remembers the choice for
that account on that browser/device. Ordinary coding reports keep their normal
autocomplete behavior. Teachers can test the toggle in exam previews too.
When a question provides starter code, **Reset code** asks for confirmation
before replacing that answer with its original selected starter. Cancel keeps
the draft intact. Reset is disabled while paused, read-only or running code;
it cannot reset a timer, attempt or other answers.

Read aloud uses the operating system's Web Speech synthesis API from a speaker
button beside each question and answer option. It is supported by current Safari
on iPadOS and Chrome/Edge on Windows. Device voices, language packs, audio volume
and administrative browser policies can affect availability. Local voices are
preferred where present; otherwise the browser's default voice is used. No
external speech service is called by EagleIDE. Unsupported devices show a visible
message. Speech stops on pause, exit or an account change. References:
[MDN SpeechSynthesis](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis),
[browser support](https://caniuse.com/speech-synthesis).

Answer keys, unused questions and unused versions stay server-side. Student
question, draft, upload, execution and review routes enforce current membership,
attempt identity, deadline and tab lease. Authenticated responses use no-store
caching. The existing focus, fullscreen and clipboard protections remain in
place. A browser cannot prevent another device, screenshots, a modified client,
or all operating-system multitasking; focus/clipboard signals are deterrents,
not proof of misconduct or a secure kiosk. See
[the existing security model](LAB_REPORT_EXAMS.md).

Existing report exams remain readable. Open one through **Edit** in the
assignment dashboard, choose its Exam Date, and save to move it into the new
system. Existing attempts and choice mappings are retained. Pool structure, class and timing remain fixed after the first attempt. Existing
questions can be corrected and rescored; original evidence is retained. Copy the
exam for structural changes. Titles, student instructions and the schedule date can still change.

Regression coverage: `tests/test_exam_builder.py` plus the existing exam suites.
Run `node tests/exam_builder_browser_checks.mjs` with the same `EAGLE_LAB_*`
fixture settings documented for other Lab browser checks. It uses only temporary
accounts and tests real authoring, archive search, closed/open agenda cards,
variants, read-only execution, accommodations and percentage results in Chromium
and an iPad-shaped WebKit viewport, plus light/dark and narrow layouts. Speech
output is stubbed at the device boundary; audible output needs a physical device.

Student exam layout, reading preferences, scratch tools, practice pause policy and the focus/lease audit are documented in [Student exam tools](EXAM_STUDENT_TOOLS.md).

AI question builders, including bulk generation, have a **Question length** slider:
1 requests a statement or short sentence (up to 20 words), and 5 permits a full
paragraph (up to 180 words). The default is 2, up to 40 words. This controls question
wording independently of difficulty and the length of a student's response.

Written and coding questions have a **Solution/explanation** field. AI proposals
fill it with a model answer; teachers can edit it before saving. For coding, enter
plain solution code, or use Markdown code fences when combining code and prose.
Solutions stay with the immutable selected question version, appear while grading,
and stay out of active attempts and private previews. Solution code uses the
existing bounded syntax highlighter and never runs automatically.

**Release test for review** now asks whether to release questions and responses,
or questions, responses, and solutions. The second choice also shows correct MC
options and accepted fill answers beside each student's original response. The
first choice omits answer keys from the response itself. Hiding review or changing
a grade updates an already released dedicated review; releasing scores alone still does not release review.

The Exam dashboard's **Total attempts per student** control applies a total of
1–100 attempts to the whole class (default 1), including attempts already used.
Students still need open class or individual access. Reducing the total keeps all
saved work and allows active attempts to finish. Individual retests can grant an
extra attempt beyond the class limit; returning work retains the previous evidence.

Refreshing a teacher preview pauses it and restores **Resume preview / test
security** and **End preview** after sign-in. Resume retains saved preview answers;
End preview releases the teacher's resources without a server restart. Refresh
pauses practice previews too, even when ordinary focus pauses are disabled.

Exam reading fonts are Arial, Verdana, Georgia, Trebuchet MS and Times New Roman;
code uses Courier New, with generic fallbacks. These are system fonts in
[Apple's font catalog](https://developer.apple.com/fonts/system-fonts/) and
[Windows 11's shipped font list](https://learn.microsoft.com/en-us/typography/fonts/windows_11_font_list).
Tahoma is downloadable on iPadOS, so older Tahoma preferences now display Verdana.
Multiple-choice bubbles are 30px inside labels at least 52px high. Eliminated
choices are red, faded and struck through in both themes.

`tests/exam_review_updates_browser_checks.mjs` uses the existing `EAGLE_LAB_*`
fixture settings to check authoring, preview refresh/resume/exit, class attempts,
both review releases, syntax highlighting and larger choice controls in Chromium
and WebKit. AI responses are synthetic; no paid generation is performed.


### Policies, recovery and grading checkpoint

Availability times govern new starts after the teacher opens the exam. Already
admitted students keep their allotted deadline. Highest, latest or average of
fully graded attempts can determine the recorded grade. Score visibility can be
automatic or require teacher release, independently of releasing questions and
responses or questions, responses and solutions. Review-release dialogs warn
about students with unused or ongoing attempts.

The dashboard separates class access from result releases. Class operations can
target selected students or the enrolled class. Extra time adds to pending timed
attempts. A classroom incident pause protects time until the owner ends it;
ordinary focus/security pauses continue using the original deadline.

Written/coding questions support an optional point rubric and teacher feedback.
The teacher can request AI grading for an individual question or choose **AI
grade all manual items** to process the student’s written, coding and diagram
responses one question at a time. A teacher solution is optional; without one,
the grader uses its topic knowledge, question, reference code and rubric. Stop
the queue after the current question when needed. Saved question scores remain
editable. Concurrent teacher edits prevent older AI results from overwriting
them. Failed items keep their previous scores; successful items remain saved.
Uploaded image answers remain for teacher grading. Trusted grading access can be
granted to existing enabled teacher accounts, separately from student CoTeacher
status.

Device recovery retains account/attempt-scoped unsaved work and warns if device
storage is unavailable. Divergent recovered answers require a teacher decision.
Submission receipts confirm the server-saved attempt. Exported exam packages
contain questions, settings and referenced media, with no student records. Import
replaces the authoring draft after confirmation; review it before saving.

This is a draft implementation checkpoint. The detailed item-by-item status and
remaining browser/load checks are in `EXAM_SYSTEM_IMPROVEMENTS.md`.

## Code answer choices, scored students and curves

Each multiple-choice option has its own multi-line editor. Choose Text, Python
code or JavaScript code. Code choices display as syntax-colored blocks in the
preview, student exam and released review. AI proposals can also supply fenced
code options. Adding reference code is independent of using code answer choices.

On Students, a submitted or closed attempt gets a green border and **Scored** tag
when manual grading is complete. Automatically scored exams get the tag upon
submission. Active attempts and attempts awaiting any manual score do not.

Open **Class score curve** in the exam dashboard to preview and apply a curve to
the entire class: add percentage points, scale the highest grade to 100%, shift
the class mean to a target, or use a square-root curve. Choose No curve to remove
it. Shifts and scales are calculated from fully graded enrolled students using
the recorded attempt policy and remain fixed for later grades and retakes.
Scores are capped at 0–100%, so a capped result may miss the target mean.

Curves change displayed percentages, letters, statistics and exports while
preserving original question points. Replacing a curve always uses the original
scores, so adjustments do not compound. Curves stay specific to the class even
when exam authoring is linked. Already released dedicated reviews update to show the changed score;
automatic score visibility still applies. CSV includes raw and curved percentages.


The builder also provides **Download CSV template** and **Import questions from
CSV**. Imports preview questions before adding them to the draft and report row
errors without partially importing the file. See [CSV format help](EXAM_CSV.md).


## Coverage and class analytics

Open the exam dashboard and choose **Exam analytics**. **Prepare
coverage report** asks the configured AI to identify skills and topics for each
question version in one combined list. It favors skills or topics based on the
nature of the assessment. Existing separate skill and topic tags appear together;
case-only duplicates merge. Review the tags before interpreting the results. Coverage is
the percentage of authored versions tagged with an item; randomized draws do not
necessarily give every student the same coverage. The report supports up to 150
question versions and 160 distinct labels. Preparing coverage may
take several minutes because questions are analyzed individually. **Enable AI
thinking** applies to coverage and class reports and is off by default. Models
may ignore the setting or require thinking; the dashboard reports known model
limitations. If a model still runs out of output, turn thinking off or choose
another model. Changing a question marks coverage out of date; prepare it again
after editing.

The page summarizes coverage, question versions, student evidence and final
exam averages, with question performance and expandable student profiles below.
Question performance is available before AI coverage. Sort questions by average
or filter by a coverage item. A scored question contributes its earned fraction. A harder
correct answer receives more positive weight and a harder miss less negative
weight. The class result is the average of students with scored evidence. Items
not given to a student are **Not tested**, rather than a failing score; questions
awaiting a manual score and voided questions do not contribute. Unmatched older
question versions show **Coverage unknown**. Analytics use the selected completed
attempt; for average-grade policies they use the latest eligible attempt. Exam
score curves do not change the underlying question evidence.

**Generate class report** sends aggregate exam evidence to the configured AI and
saves the text and generation scope for teachers. The page flags the report when
the selected group or results have changed. Review the AI's suggestions before
using them. The page renders the saved report as Markdown. The PDF includes score
statistics, the score register, combined coverage and question performance, the
class report, and a separate page for each selected student. Each student page
shows raw points and percentage, curved percentage if applicable, question results
and skill-or-topic results. Long student pages are scaled to fit one page, so
very large exams produce smaller text. Anonymous presentation and its PDF omit
the saved class report. Detailed views are limited to 2,000 selected students and
the PDF to 30,000 question results; use roster filters for larger classes.

To export one student's report, expand their profile in **Exam analytics** or
open their attempt in **Attempt review**, then choose **Download student PDF**.
In analytics, the report uses the attempt selected on the Students tab or the
exam's attempt policy. In review, it uses the attempt you are viewing. Submitted
and closed attempts can be exported, including those awaiting manual grades.
The download contains one page for that student. It is available to teachers
with grading access.
