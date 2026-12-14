# Import exam questions from CSV

In the exam builder, select **Download CSV template**. Open the downloaded UTF-8
CSV in a spreadsheet editor, replace or remove the example rows, then select
**Import questions from CSV**. Review the preview and choose **Add questions to
draft**. Save the exam to publish it. Cancel and invalid files leave the pool
unchanged. Existing questions are retained; the combined pool cannot exceed 200.
CSV import is unavailable once linked attempts have begun.

Keep the template header names. `type` and `question` are required columns. Other
columns can be omitted or left empty. Unknown/duplicate headers are rejected.

| Column | Format |
| --- | --- |
| type | multiple_choice, written, coding_response, fill_blank, procedure, text_box |
| question | Prompt or instruction text; quote cells containing commas/newlines |
| points | Whole-number weight, 1–10000; defaults to 1 (instructions use 0) |
| required | true/false, yes/no or 1/0; defaults to false |
| option_a through option_f | Consecutive choices without gaps |
| correct_answers | Letter such as B, or multiple letters A\|C (multi-select) |
| options_json | Alternative JSON string array for up to 20 choices (letters A–T); do not also fill option columns |
| accepted_answers | Fill-in alternatives separated by \| |
| solution | Teacher solution/explanation for written and coding questions |
| language | python or javascript for editable or reference code; defaults to python |
| code_snippet | Student-visible reference code for multiple_choice, written or fill_blank; raw multiline code, at most 20,000 characters |
| shell_enabled | true to allow running reference code; defaults to false and requires code_snippet |
| starter_code | Optional coding starter; quoted multiline cells are supported |
| steps | Checklist steps separated by \|; these are completion-only scoring |
| response_length | short or long for written questions; defaults to long |
| topic | Optional bank topic, at most 120 characters |
| difficulty | Optional whole number 1–10 |

Import up to 200 items and 2 MB per file. Use UTF-8 (a BOM is accepted). CSV uses
commas; spreadsheet exports handle quoting cells containing commas, quotes and
newlines. Error messages identify the affected CSV line. Only supported fields
are imported; images, diagrams and private variants use the existing question
editor or portable exam package importer. Solution visibility follows the same
teacher-controlled review policy as manually authored questions.


## Creating the CSV with AI

Choose **AI instructions for CSV** in the builder, then **Copy instructions**.
The prompt includes the current template header, supported question formats,
answer-letter conventions, CSV escaping, code/reference/solution fields and
import limits. Replace its bracketed subject, count and student-level instructions
before using it with your AI tool. The text box also supports manual selection
and copying if clipboard access is unavailable. Review all generated code,
questions and correct answers before saving the exam.

Use `code_snippet` for code a student reads in an MC or written question, and
`starter_code` for code the student edits in a coding-response question. Use
`solution` for the private teacher solution. Reference code does not run unless
`shell_enabled` is true. Older CSV files without these new columns still import.

## Selection, deletion and import undo

Use each pool item's checkbox, **Select all items**, or **Clear selection**.
Selection follows item IDs when items are reordered. **Delete all selected** asks
for confirmation and removes those items and their versions from the current
draft. It does not remove reusable archive entries. Review section draws and the
question count after deleting items; normal validation still applies on Save.

**Undo last CSV import** removes the most recent imported batch still present in
the draft, including edits to those imported items, after confirmation. Other
items (including new duplicates), question edits and exam settings remain in
place. Undo supports the latest 20 batches; its history survives device draft
recovery. Cancelled and failed imports create no undo entry. Saving and closing
the builder ends this draft's undo history. Structural imports/deletion/undo are
disabled after an attempt has started in a linked class; existing question edits
still follow live-correction rules.
