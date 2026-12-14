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
| language | python or javascript; defaults to python for coding |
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
