# AGENTS.md

## Purpose

This file is the working map for agents modifying EagleIDE. Read it before changing code, then confirm assumptions against the current implementation. Keep this document updated when files, commands, or architectural boundaries change.

## Product Summary

EagleIDE is a classroom-focused browser IDE for Python, JavaScript, HTML, and CSS. A single Flask + Socket.IO process serves the page, static assets, REST APIs, and real-time execution. The normal launcher places a Node front on the existing public HOST/PORT (8000 by default) for the native PVE relay; Flask uses a private, automatically selected loopback port.

There is no frontend build system, package manager, or separate API service. The browser UI uses plain HTML, CSS, and global JavaScript. Most application data is stored in JSON, CSV, and per-user directories beside the source tree; the wiki uses a local SQLite catalog plus ordinary Markdown/media files.

Required runtime components:

- Python 3.12+ and the packages in `requirements.txt` (including `simple-websocket` for threaded Socket.IO and Matplotlib/NumPy for charts).
- Linux Landlock ABI 3+ for native student modules (`sqlite3`, `inspect`, NumPy, and Matplotlib); those modules fail closed on unsupported hosts.
- Node.js 18+ for running student JavaScript.
- A modern browser. Critical CodeMirror, Socket.IO, DOMPurify, marked and highlight.js assets are pinned under `static/vendor/` with integrity hashes and licenses. Optional fonts may use the internet; exams use default platform font stacks.
- Ollama or an administrator-connected OpenRouter account for AI features; local Ollama remains the default.

## Repository Map

```text
.
|-- app.py                       Main Flask/Socket.IO app, APIs, auth, persistence, and runners
|-- server_launcher.py           Linux foreground supervisor and service signal forwarding
|-- server_backups.py            Private server-backup preflight, scheduling, status, and admin routes
|-- backup_runtime.py            Isolated snapshot worker, process suspension, and recovery watchdog
|-- backup_archive.py            Private archive validation, SQLite snapshots, and startup recovery
|-- backup_paths.py              Exact filename namespaces, compatibility reports and restore-volume probes
|-- exam_builder.py              Dedicated exam validation, private archive, pool/version selection and grading scale
|-- exam_curves.py               Reversible class-local score transforms and cohort previews
|-- exam_analytics.py            Unified coverage, student evidence, and question-score analysis
|-- lab_exam_reports.py          Class statistics, CSV and individual-page PDF reports
|-- openrouter_ai.py             Private provider settings, key-filtered model catalog and bounded OpenRouter transport
|-- challenge_practice.py        Python catalog, static/evidence validation, difficulty points and medal rules
|-- challenge_routes.py          Private progress, random rolls, authoritative grade-and-save and retry revisions
|-- exam_question_ai.py          Authenticated, validated AI question proposals and remix without exam mutations
|-- spa_assets.py                Content versions for IDE scripts and stylesheet imports
|-- assignment_workflow.py       Private deadlines/windows, submission bundles/history, and previews
|-- assignment_development.py    Controlled assignment files, clipboard policy, and private delta timelines
|-- workspace_history.py         Bounded editor recording, submission clips, and retention jobs
|-- assignment_organization.py   Owner-managed class folders, atomic assignment membership, and folder authorization
|-- file_provenance.py           Bounded paste ranges outside workspaces; submission snapshots use UTF-16 offsets
|-- editor_annotations.py        Bounded private discussion threads and UTF-16 anchor mapping
|-- notebook_practice.py         Bounded practice feedback, revision guards, and protected notebook checks
|-- notebook_media.py            Quota-counted photo uploads, protected previews, and shared-tab copies
|-- workspace_data.py            Bounded CSV pages and version-checked streaming workspace edits
|-- server_metrics.py            On-demand Linux/Windows per-core CPU counters
|-- classroom_features.py        Classroom signals, file-copy sharing, audit routes, and socket events
|-- group_projects.py            Class-scoped project membership, canonical files, schedules, and live presence
|-- group_project_text.py        Bounded UTF-16 operations, rebasing, and contributor ranges
|-- public_lessons.py            Published public teacher/class directory and referenced snapshots
|-- lesson_plan_features.py      Lesson-plan APIs, source linking, link previews, and public routes
|-- lesson_plan_store.py         Atomic plans, external links, source mappings, and share tokens
|-- lesson_plan_resources.py     Bounded private agenda images, immutable IDE snapshots, and student Home copies
|-- lesson_plan_pdf.py           Bounded all-class weekly PDFs from published plans and saved local media
|-- wiki_features.py             Public wiki and protected admin/teacher/student HTTP routes
|-- wiki_store.py                Wiki SQLite catalog, search, assets, drafts, revisions, and backups
|-- wiki_history.py              Private edit audit, managed recovery milestones, and admin rollback
|-- data_cleanup.py              Opt-in admin retention worker, routes, ownership guards, and scheduling
|-- cleanup_store.py             Private policy, observation clocks, and permanent SQLite deletion receipts
|-- cleanup_files.py             Bounded link-refusing, receipted file and JSON cleanup operations
|-- cleanup_accounts.py          Deleted-account remnants across owned classroom/workspace stores
|-- cleanup_wiki.py              Catalog-aware wiki Trash, backups, recovery, audit and analytics expiry
|-- network_features.py          Infra Sim auth, class access, project and lab HTTP routes
|-- network_store.py             Validated Infra Sim projects, revisions, and class access
|-- wifi_cabling.py              Site equipment and ISP catalog, port allocation, and wall penetration validation
|-- wifi_site_structure.py       Wall opening geometry and bounded raster background validation
|-- wifi_site_network.py         Infra Sim SSID, VLAN, DHCP, reservation and firewall validation
|-- wifi_scenarios.py             Built-in Infra Sim scenario catalog and starter validation
|-- wifi_guided_labs.py           Five assessed Infra Sim courses, public question projection, and stable option ordering
|-- wifi_lab_questions.py         Versioned private question banks, selected-choice feedback, and intended DOK levels
|-- wifi_lab_model.py             Server objective checks over validated devices, VLANs, and patch circuits
|-- wifi_lab_store.py             Atomic lab drafts, fixed question answers, submission counts, and teacher resets
|-- wifi_lab_features.py          Class-assigned lab routes, preview authorization, and teacher controls
|-- wifi_starter_labs.py          Guided course and saved-plan checkpoints
|-- wifi_school.py                Alder Ridge school building, landscape, and furnishing schedule
|-- wifi_stadium.py               Harborline sports site building, seating, plant, and grounds schedule
|-- wifi_industrial.py            Rivermill plant, detached buildings, and outdoor material handling schedule
|-- wifi_motel.py                 Suntrail motel courtyard, guest rooms, and endpoint schedule
|-- wifi_hospital.py              Marshpoint clinical wings, emergency command, plant, and grounds schedule
|-- eagle_lab_features.py        Native PVE lab auth, class rules, status probes, and routes
|-- eagle_lab_store.py           Atomic lab catalog and encrypted PVE credentials
|-- eagle_lab_gateway.py         PIN-gated launch capabilities, live authorization, and gateway lifecycle
|-- lab_gateway/                 Isolated Node HTTP/WebSocket relay and PVE browser compatibility bridges
|   |-- front.mjs                Fixed loopback Flask/Socket.IO forwarding on the existing public listener
|   |-- path-runtime.mjs         Opaque PVE URL and virtual cookie/storage bridges
|   |-- clipboard.mjs            Session-keyed parent clipboard requests for either relay transport
|   |-- console-keyboard.mjs     Console paste, text selection, focus and iPad modifier compatibility
|   `-- path-rewrite.mjs         Prefix rewriting for PVE documents, styles and console modules
|-- lab_reports.py               Account-isolated autosave drafts for continuous lab reports
|-- lab_report_media.py          Bounded private report illustrations and class-checked reads
|-- lab_report_uploads.py        Private videos and student/question-bound response images
|-- lab_diagrams.py              Bounded diagram validation, personal CAS storage, and account routes
|-- diagram_electrical.py        Strict electrical states, NM conductors, AC styles and breaker mounting validation
|-- external_tools.py            Generic tool registration, class grants, scoped launch sessions, and workspace routes
|-- tool_store.py                Bounded atomic private tool catalog and network policy
|-- tool_storage.py              Account/tool SQLite profiles, quotas and atomic chunked saves
|-- tool_gateway.py              Pinned private HTTP transport, resource limits and credential-redacted access logs
|-- sandbox_worker.py            Restricted Python execution worker launched by app.py
|-- js_worker.js                 Student JavaScript VM realm, safe I/O, timers, and denied imports
|-- trace_support.py             Bounded Python Step Mode snapshots and deterministic narration
|-- sandbox_policy.py            Student module catalog, ACL normalization, and locked imports
|-- sandbox_containment.py       Per-worker Linux Landlock filesystem boundary
|-- config.py                    Checked-in defaults and server constants
|-- autocomplete_metadata.csv   Editable Python completion signatures, return types, and descriptions
|-- index.html                   Entire SPA document and DOM structure
|-- lesson_plan_public.html      Public and embeddable lesson-plan document
|-- static/
|   |-- css/
|   |   |-- main.css             Ordered stylesheet import entry point
|   |   |-- tokens.css           Theme variables and design tokens
|   |   |-- base.css             Reset and base element rules
|   |   |-- layout.css           Main responsive panel layout
|   |   |-- components.css       Shared controls and surfaces
|   |   |-- legacy.css           Compatibility/older rules; imported last
|   |   `-- features/            Feature-specific styles
|   `-- js/
|       |-- app.js               Creates the `window.EagleIDE` namespace
|       |-- connection.js        Client outage warnings, health probes, and bounded workspace requests
|       |-- infra-sim.js         Lazy Infra Sim project library under The Lab
|       |-- lab-infra-settings.js Lazy class-owner Infra settings and on-demand progress
|       |-- feature-loader.js    On-demand loading for large optional browser features
|       |-- app-core.js          Active main UI state, APIs, sockets, auth, files, quizzes, admin
|       |-- challenges.js        Searchable Python studio, editor-buffer submission, feedback and sortable medals
|       |-- active-class.js      Account-scoped remembered class choice, validated against current membership
|       |-- teacher-assignments.js Teacher assignment library, section navigation, draft retention, and composer presentation
|       |-- assignment-workflow.js Collapsed assignment cards, attachments, feedback, and presentation
|       |-- assignment-development.js Clipboard guards, one-second changed-code sampling, and bounded retry journal
|       |-- workspace-history.js Changed-only workspace recording and bounded IndexedDB retry
|       |-- file-provenance.js     Silent editor paste ranges, edit remapping, and bounded undo/redo recovery
|       |-- workspace-data.js    Paged editable CSV grid and lazy JSON tree/source controls
|       |-- server-performance.js On-demand admin CPU graphs; browser history only
|       |-- external-tools.js     Tool workspace, class grants, navigation and account/session cleanup
|       |-- external-tools-admin.js Lazy generic catalog, policy, test and compatibility confirmation UI
|       |-- editor-init.js       CodeMirror setup and textarea fallback
|       |-- editor-appearance.js Saved workspace/editor palettes, read-only previews, member token styling, and gutter lifecycle
|       |-- editor-feedback.js   Local occurrences, delimiters, diagnostics, block guides, and caret visibility
|       |-- editor-behavior.js   Predictable Python Enter indentation and CodeMirror block folding
|       |-- editor-edit-menu.js  Main editor commands, find/replace overlay, and guarded clipboard actions
|       |-- editor-annotations.js Private workspace, audit, and group annotation UI
|       |-- workspace-markdown.js Markdown reading, source tools, and notebook transfers
|       |-- autocomplete.js      Bounded code analysis, catalog-backed suggestions, and completion UI
|       |-- layout.js            Responsive panels and layout controls
|       |-- lazy-libs.js         Lazy browser dependency helpers
|       |-- markdown.js          Sanitized Markdown rendering helpers
|       |-- shell-commands.js    Browser-side virtual shell over workspace APIs
|       |-- html-runtime-popup.js CSP-compatible popup bootstrap, runtime channel, stop/timeout and cleanup
|       |-- step-mode.js         Python trace playback, variables, narration, and navigation
|       |-- classroom-signals.js Raise-hand/question UI and socket handling
|       |-- classroom-files.js   File-copy sharing and teacher file-audit UI
|       |-- group-project-text.js Text operation composition, undo rebasing, and range mapping
|       |-- group-projects.js    Shared editor transport, presence, and device drafts
|       |-- group-project-ui.js  Project browser, invitations, class controls, and contribution review
|       |-- student-notebook.js  Notebook tabs, practice feedback/notes, recovery, checks, and inline runs
|       |-- notebook-sync.js     Pure three-way draft merging and conflict recovery
|       |-- notebook-photos.js   Device-photo resizing, lazy authenticated previews, and URL cleanup
|       |-- student-dashboard.js Student mastery dashboard and achievements
|       |-- public-lessons.js    Guest/classless agenda selection and temporary IDE handoff
|       |-- lesson-plans.js      Teacher editing and student home lesson-plan controller
|       |-- lesson-plan-renderer.js Shared safe weekly-plan renderer
|       |-- lesson-plan-public.js Public/embed navigation and print controller
|       |-- wiki-reader.js       Public/embedded wiki reader, tree, search, links, and IDE handoff
|       |-- wiki-admin.js        Admin authoring, uploads, ordering, analytics, and recovery UI
|       |-- wiki-tools.js        Lazy interactive binary and IPv4 subnet wiki calculators
|       |-- wifi-lab-assessment.js Guided Infra Sim question popups, score feedback, and final submissions
|       |-- wifi-site.js         Lazy floor plan editor, coverage controls, and project autosave
|       |-- wifi-site-tutorials.js Illustrated in-app Infra Sim walkthroughs and tutorial navigation
|       |-- wifi-site-model.js   Meter-based coverage estimates and signal probes
|       |-- wifi-site-view.js    Wi-Fi camera, adaptive grid, and snapping geometry
|       |-- wifi-site-heatmap.js  Viewport coverage tiles, cache, and worker scheduling
|       |-- wifi-site-worker.js  Wi-Fi coverage tile rendering off the UI thread
|       |-- wifi-cabling-model.js Cable geometry, bundles, port occupancy, and PoE paths
|       |-- wifi-site-cabling.js Equipment placement, route drafting, and cable inspector
|       |-- wifi-site-starter.js Starter Labs checklist, ghost geometry, and control highlights
|       |-- wifi-site-racks.js Zoomable rack elevations, mounting controls, front patching, and bill of materials
|       |-- wifi-site-client-model.js Wireless association, IPv4 leasing and simulated packet routes
|       |-- wifi-site-clients.js Client inspector and timed packet playback
|       |-- wifi-site-network.js Infra Sim network settings in equipment inspectors
|       |-- wifi-site-structure.js Wall openings and background image tools
|       |-- wifi-site-example.js Complete wired campus sample
|       |-- eagle-lab.js         The Lab tabs, in-page reports, keyed server cards and admin/teacher controls
|       |-- eagle-lab-access.js  Lightweight eager class entitlement check for Lab navigation
|       |-- lab-report-content.js Escaped copy commands, authenticated images, floating windows
|       |-- lab-report-editor.js Teacher report sections, image attachments, and live preview
|       |-- diagram-components.js Native vector PC components and calibrated connector layouts
|       |-- diagram-rack.js       Shared rack/equipment chassis, EIA mount alignment and physical jack artwork
|       |-- diagram-cables.js     Solid/striped cable identities and bounded self-contained SVG strokes
|       |-- diagram-wire-view.js  Short patch cords, transparent crossing gaps and Clean/Detailed wire presentation
|       |-- diagram-electrical.js Ideal split-phase continuity, switching, selective faults, lamp loads and NM cable rules
|       |-- diagram-electrical-art.js Native electrical devices, exposed conductors, realistic panels and breaker cases
|       |-- diagram-electrical-routing.js NM entry escapes and separated conductor gutters around electrical equipment
|       |-- diagram-model.js     Shared safe SVG artwork, ports, rack/socket geometry, and physical snapping
|       |-- diagram-editor.js    Lazy fullscreen diagram canvas, personal menu, autosave and device recovery
|       |-- lab-manual.js        Local searchable Linux/PVE/networking/hosting reference
|       |-- ui/modal.js          Shared modal helper
|       |-- state-socket.js      Migration-era source fragment; not loaded directly
|       `-- app-main.js          Migration-era source fragment; not loaded directly
|-- tests/
|   |-- test_execution_limits.py Execution admission, runner limits, files, and stream safeguards
|   |-- test_file_browser.py     Student file operations, creation races, and workspace path safety
|   |-- test_file_open_performance.py Bounded class snapshots and live workspace permission changes
|   |-- connection_ui.test.js    Offline warnings, file guards, reconnect state, and stalled response checks
|   |-- js_worker.test.js        JavaScript constructor escapes, imports, input, and timer limits
|   |-- test_auth_frontend.py    Session restoration and sign-in/class-refresh JavaScript checks
|   |-- test_layout_runtime.py   Pointer/keyboard resize and visual-viewport JavaScript checks
|   |-- test_classroom_signals.py Atomic simultaneous classroom signal persistence
|   |-- *_ui.test.js            Dependency-free Node tests for classroom/file UI state races
|   |-- editor_feedback_ui.test.js Local symbol, selection, diagnostics, bracket, and block-guide regressions
|   |-- editor_appearance_ui.test.js Palette contrast, gutter lifecycle, and account-response isolation
|   |-- editor_browser_checks.js Opt-in real CodeMirror gutter, scrolling, and token-style checks in a local fixture
|   |-- editor_edit_menu_browser_checks.js Opt-in Edit menu, clipboard, and responsive find overlay checks
|   |-- test_editor_preferences.py Authenticated account color validation, persistence, and isolation
|   |-- editor_behavior_ui.test.js Editor indentation, folding, and error-unfold regression checks
|   |-- student_notebook_ui.test.js Notebook toggle and visible-viewport regression test
|   |-- test_python_sandbox.py   Module ACL, native containment, SQLite, and chart security
|   |-- test_startup.py          Launcher safety, dependency pinning, and environment checks
|   |-- test_html_runtime.py     HTML runtime security, assets, bridge, and cleanup
|   |-- test_notebook.py         Notebook persistence, practice queue, cooldowns, legacy data, and access
|   |-- test_grade_exports.py    Account student numbers and notebook completion CSV exports
|   |-- notebook_export_ui.test.js Notebook export downloads, errors, and account switches
|   |-- notebook_practice_ui.test.js Draft merging, output framing, tab locks, and shared runner checks
|   |-- notebook_photos_ui.test.js Photo scaling, lazy loading, read-only checks, and stale uploads
|   |-- test_assignments.py      Assignment ownership, submissions, legacy/beta grading, and rubric validation
|   |-- test_assignment_workflow.py Deadlines/windows, multi-file storage/history, and submission access
|   |-- assignment_workflow_ui.test.js Current/past cards, submission state, and attachment rendering
|   |-- test_assignment_development.py Controlled file identity, timeline persistence, playback auth, and cleanup
|   |-- assignment_development_ui.test.js Changed-only sampling, Unicode deltas, retries, and clipboard guards
|   |-- test_workspace_history.py Workspace history, stable file identities, retention, and extensions
|   |-- test_teacher_review.py    Individual make-up access, score races/validation, and paste snapshots
|   |-- file_provenance_ui.test.js Paste range edits, undo/redo, and escaped teacher highlights
|   |-- wiki_reference_ui.test.js Class-local agenda dates and stale reference response guards
|   |-- ide_review_ui.test.js     Late submission opens, draft saves during edits, and per-document undo
|   |-- assignment_grading_ui.test.js Assignment views and unsaved grading-draft regression checks
|   |-- teacher_assignments_ui.test.js Assignment library search, sorting, filters, and account/class isolation
|   |-- test_assignment_organization.py Folder ownership, concurrent moves, finalization retention, and class deletion
|   |-- test_server_lifecycle.py Graceful shutdown state and false crash-alert regression coverage
|   |-- test_static_html.py      Static HTML structure, IDs, and local asset wiring
|   |-- test_network_sim.py      Infra validation, persistence, auth, class access and Packet retirement
|   |-- lab_infra_browser_checks.mjs Optional desktop/WebKit touch Lab integration checks
|   |-- test_eagle_lab.py        PVE catalog encryption, class auth, and lab-report draft tests
|   |-- eagle_lab_ui.test.js     Native lab/report wiring and autosave regressions
|   |-- eagle_lab_gateway.test.js Synthetic PVE HTTP, cookie isolation, binary WebSocket and revocation checks
|   |-- test_eagle_lab_single_address.py Public listener lifecycle, authenticated peer restoration and path launch/revocation
|   |-- eagle_lab_browser_checks.mjs Optional HTTPS Chromium fixture for PIN/login, clipboard, nested VM console and report recovery
|   |-- eagle_lab_console_browser_checks.mjs Optional official PVE xterm/noVNC clients against fake PTY/RFB APIs
|   |-- eagle_lab_admin_browser_checks.mjs Optional modal enrollment/editing, ordering, student view and responsive/theme checks
|   |-- test_external_tools.py   Generic HTTP fixture, tool permissions, revocation, SSRF and gateway boundaries
|   |-- external_tools_ui.test.js Tool launch, late responses, outage, navigation and lifecycle regressions
|   `-- test_wiki.py             Wiki persistence, auth, media, class features, and backup tests
|-- tools/
|   |-- migrate_ux.py            Historical one-time CSS/JS extraction script
|   `-- apply_index_migration.py Historical one-time index migration script
|-- .github/workflows/tests.yml  Linux/Landlock regression test workflow
|-- challenges.csv               Checked-in coding challenge bank
|-- exception_help.csv           Checked-in troubleshooting lookup data
|-- background.jpg               Light background asset
|-- background_dark.png          Dark background asset
|-- requirements.txt             Python runtime dependencies
|-- REQUIREMENTS.md              Dependency and compatibility audit
|-- README.txt                   User/admin documentation
`-- start.sh                     Linux setup and launch helper
```

## Public learning access

Anonymous visitors and authenticated students with no joined class use a temporary IDE: no workspace files, saves, Python imports, or file operations. Enrolled students keep their existing workspace, class-controlled IDE switch, and approved imports. Staff retain their existing privileges. `app.py` resolves this policy from the current account record on HTTP requests and execution admission/promotion; never trust a browser guest-mode flag. Restricted workers receive `EAGLE_GUEST_WORKSPACE`, use a temporary root, deny imports and filesystem operations, and preserve input, output, and basic classes. Guest Simulator documents stay in memory; their Python programs open as temporary editor drafts. Do not delete retained account files when membership is removed.

Public agendas list teacher display names and class names through `public_lessons.py`, with opaque teacher IDs and no emails, join codes, rosters, accommodations, or student work. Only published current/past weeks and explicitly public notes are exposed. A resource must still be referenced in the current published plan before its immutable image/code snapshot can be read. Guest code opens in the IDE without a Home copy. Existing public/share pages use an untrusted, bounded same-origin `window.name` text handoff, immediately cleared in the IDE; never put tokens there or execute a handoff automatically. Public browsing does not enroll an account or change Lab grants.

The compact shared header lives in `features/site-shell.css`. Wiki controls stay in the context row below it, including the persistent Show/Hide Contents button. Infra fills the Lab viewport; The Lab wordmark returns home. `tests/test_public_access.py` and `tests/public_access_browser_checks.mjs` cover the new access model. The browser fixture's `--public-access` flag seeds only synthetic classless/teacher/student records.

Direct document assets are fingerprinted by `spa_assets.py`. `site-update.js`
adds the process-cached release fingerprint to lazy assets in `feature-loader.js`
and the Wi-Fi worker; deploy the complete source tree before restarting the
application. Direct document/CSS rendering reuses bounded cached bytes while
checking source/dependency stat signatures. All SPA entry routes revalidate.
Existing health probes carry the release fingerprint, so clean Home visits and
browser-history restores refresh after updates. Exams, other surfaces, dialogs
and unsaved work defer reload. Keep new dynamic asset paths behind `assetUrl`.
`tests/infra_startup_browser_checks.mjs` checks teacher, student, and guest Infra
startup against legacy cached responses.

## Architectural Boundaries

Dedicated exams use `assignmentType: exam`, `exam_builder.py`,
`static/js/exam-builder.js`, and `features/exam-builder.css`. The teacher's
assignment dashboard has separate assignment/exam creation buttons. Exams stay
in its library but do not appear in The Lab. `examDate` injects personalized
agenda cards independently of lesson text, including weekend/future exam metadata;
future lesson content must remain hidden. `examQuestionCount` counts response
questions including every `required` star; each selected question draws one of
its base/`versions` definitions server-side. Never send unused pool items,
versions or keys to students. Drafts, uploads, reference-code execution and grading
must use the immutable selected attempt. Always shuffle new exam responses across
the pool and MC options; legacy report-exam orders remain compatible. Archive
questions privately under `assignments/.question-archive/<owner hash>.json`, with
atomic writes, owner authorization, bounded catalogs and cached archive fingerprints
so heartbeats do not reread/rewrite the catalog. Questions enter the archive during
authoring and on authenticated assignment saves. Grade via the attempt-aware
Exam dashboard; legacy grading routes reject new exams. Students see fully graded
percentage/letter summaries immediately; detailed answer review still requires
explicit release. Compare highest attempts by percent, never raw points.

Dedicated exam authoring requires `name` and `examTopics` before manual, archive
or AI question creation. `examDefaultPoints` starts at 1; model output cannot
choose weights. Only name/topics/weight enter AI authoring context, never
`examStudyMaterials`. Those bounded public wiki page/folder IDs are resolved on
disclosure through `exam-ui.js`. The same score/study/makeup cards appear in the
agenda, IDE assignments Exams tab, and student dashboard Exams menu. Dedicated
`latestScore` includes provisional credit with a pending label; `bestScore` and
mastery remain fully graded only. `testReleasedAt` separately authorizes detailed
review/media; `scoresReleasedAt` alone must never unlock dedicated questions.
Dedicated released reviews stay live through grading changes; legacy report-exam releases retain their old revocation behavior.
Dedicated test releases also store an explicit `solutionsReleased` boolean per
attempt. Question/response-only review must strip every answer key and
`solutionExplanation` server-side. Opt-in solution review projects shuffled MC
indices, accepted fill answers and the selected immutable written/coding solution;
teacher grading always receives that solution. Hiding test review revokes solution access; grading changes keep an explicitly released dedicated review current. `examAttemptLimit` (1–100, default 1) is a total per-student
class allowance enforced on start; lowering it never removes or stops attempts,
and individual retest/returned-work approvals remain independent.

`/api/exams/save` validates 1–50 owned class IDs before preparing any writes via
the existing create/update validators (`prepare_only`). Each class keeps an
independent assignment ID, schedule card, dashboard and private attempts. The
`examBatchId` links shared authoring: reopening either class restores all selected
classes and editing in the builder updates them together. `linkedRevisions` rejects
a stale edit to any member before writing. Retain the anchor class; deselecting a
class detaches its retained exam instead of deleting it. A per-draft `examBatchId` lets
storage-failure retries reuse already-saved copies without resetting their
attempts or open/release controls. JSON files do not form one atomic transaction;
partial storage failures explicitly retain the draft for retry. Archive class
context is resolved server-side from the authoring/target class, included in its
cache fingerprint, and stored as `archiveClasses` beside deduplicated content.
Never trust client class names or retain archive metadata when reusing questions.
Legacy unknown context stays unknown; GET class filters stay owner-scoped.

Student makeup requests have one retained request ID/status. Owner approvals
must match that pending ID, reject active attempts, and grant one fresh attempt
with normal timing/accommodations/security. Never send another student's state.
The API guard recognizes promoted student tokens in either user/teacher headers
and permits auth health/logout so connection recovery stays possible in an exam.

`exam_preview.py` keeps at most 32 isolated, teacher-owned rehearsals (one per
teacher; 12-hour expiry), selected immutable quizzes and bounded responses in
memory. Previews accept unsaved builder pools or saved exam IDs and never save
assignments, student attempts, archive entries or grades. HTTP/Socket.IO authority
rechecks current teacher/class, tab, status, lease, absolute deadline and exact
selected reference code. They use the regular renderer, restricted runner,
security gate and clipboard/focus/fullscreen controls, with self-resume and exit
only for preview sessions. Cleanup removes only generated preview response images.
Authenticated `/api/exams/preview/session` recovery pauses a preview on a new
document's client ID without disclosing questions or responses. Detached paused
previews permit auth/class initialization; only explicit owner resume rebinds the
tab. Restore this state before teacher class loads, once per browser auth identity.
Pagehide pauses previews even with practice focus pauses disabled.
The admission catalog caches per-file signatures and pending identities, never
questions/answers; changed files invalidate immediately without reparsing every
other assignment on each heartbeat. `tests/test_exam_workflows.py` covers these
boundaries; `exam_builder_browser_checks.mjs` exercises authoring, both preview
launches, security resume, study links, makeup approval, independent review and
student scores with synthetic data.

`examTimeLimitMinutes` sets an absolute server `deadlineAt` on start. Expiry closes
the last saved work, stops runs and rejects late writes, including after focus
pauses/disconnection. Roster accommodations add private `examTimeMultiplier` and
`examReadAloud`, independently of deadline weekdays. Only the student's effective
time/note and read-aloud flag are exposed. Speech uses gesture-triggered system
synthesis and stops on pause/cleanup. Read-only `codeSnippet`/`shellEnabled` runs
must match exact authored source in the selected variant and retain the restricted
runner. Existing exams can be edited into the dedicated type without altering
retained attempts. `docs/EXAMS.md`, `tests/test_exam_builder.py`, and
`tests/exam_builder_browser_checks.mjs` document and cover the workflow; browser
speech output is stubbed and does not certify actual device audio.

Legacy report exams use `lab_exams.py` for assignment-locked access, tab leases,
focus pauses, per-student overrides, immutable question/answer attempt evidence,
active/wall durations and revision-checked historical grades. Private
`examStudents` metadata must never reach student assignment payloads. Student
report/quiz routes remove both single- and multi-answer keys. Exam questions
stay unavailable until an authorized attempt starts. Exam history is retained
independently of bounded file submission history. Class owners manage explicit
exam open/close/resume/retest controls; ordinary deadlines are independent.
`static/js/lab-exams.js` loads eagerly to restore account-level exam restrictions
after navigation/reload. `lab-report-coding.js` loads with The Lab and uses the
existing inline runner as `lab_report`, always with no personal workspace root.
CodeMirror's `labReportDark` option fixes the default dark palette without
changing account preferences. Static reference/copy blocks and Markdown fences
use `LabReportContent.codeBlock` with bounded highlight.js rendering, escaped
fallback, and the same dark palette in `features/exam-questions.css`. Never parse
question formatting inside a code fence. Each coding editor's Autocomplete toggle
is a local, account-scoped preference; `lab-report-coding.js` updates its existing
completion engine on change and disables it while paused. It must not alter
security, timing or ordinary report autocomplete. Starter reset confirms, uses
the original selected starter rather than a saved draft, and respects account,
pause, read-only and run state. Keep shell stdin selectors scoped to `form input`
so an editor checkbox can never become program input. Browser signals and clipboard guards are advisory,
with authoritative HTTP/runner checks and a 35-second heartbeat lease. See
`docs/LAB_REPORT_EXAMS.md` for limits and operation. Tests:
`tests/test_lab_exams.py`, `tests/lab_report_coding.test.js`, and the synthetic
`tests/lab_exams_browser_checks.mjs` Chrome/Edge/WebKit walkthrough.

`exam-student-tools.js` and `features/exam-student-tools.css` provide the
full-height student exam/sidebar, account reading preferences, scratch calculator,
local per-attempt highlights/eliminations/tags and in-page confirmations. Move
the original bound submit/exit/status controls; do not duplicate handlers. Reading
preferences use `/api/lab-exams/preferences` under the users lock and never modify
editor/code preferences. Scratch annotations contain question IDs and indices,
never answer keys or graded responses; they are bounded, account/attempt-scoped
device storage. Word highlighting keeps selection/copy protection in place.

Window blur has an 800ms sustained-focus check. Owned native select/spelling
menus have a bounded 10-second visible-page allowance; hidden/pagehide and
fullscreen/split-screen signals remain enforced. Reset/submit/tag prompts stay
inside the registered exam document. `examPauseOnViolation` defaults true;
teacher-disabled practice skips automatic security pauses and fullscreen admission,
while manual exit, teacher locks, tab ownership, clipboard rules and deadlines
remain authoritative. Stale polling responses cannot replace newer pause/resume
state. Start bundles only the admitted keyless quiz and own draft, and matching
resumes keep editors mounted. In-memory lease timestamps share one full exam
checkpoint per 20 seconds, under the assignment lock; attempts/answers still use
immediate durable saves and expired leases still fail closed. No cached answers
or permissions are used. Released review returns projected correct MC indices
and own per-question scores only after the separate test-review release.
`test_exam_student_tools.py`, `exam_student_tools.test.js` and the opt-in
`exam_student_tools_browser_checks.cjs` cover these paths with the existing
EAGLE_LAB_* fixture settings; Chrome and WebKit are supported.

Legacy report-exam grades are private until `scoresReleasedAt` is set on a fully graded
completed attempt. Keep assignment summaries, student score lists, legacy quiz
reports and student mastery consistent with that rule (including cached teacher
mastery reports). The student's `/api/lab-exams/<id>/review` returns only their
own released immutable question/answer snapshot, sanitized keys and static
per-question scores; it never permits editing or running code. An active exam
blocks review of prior attempts. Grade edits revoke release. `unsubmit` records
`reopenFrom`; the next start copies answers into a new draft/attempt with
`returnedFromAttemptId`, preserving the original completed evidence and grades.
The metadata-only `/availability` route prevents stale exam cards from choosing
review instead of a teacher-authorized returned attempt. The assignment library and agenda expose the teacher monitor; The Lab excludes exams.

The active class lives in `currentTeacherClassId` / `currentStudentClassId` in
`app-core.js`. `getContext().selectActiveClass` is the coordinated switch path:
preserve lesson-plan drafts, save/close Lab work, wait for grading saves, stop
old-class streaming, and publish the new context. `active-class.js` remembers
the choice on the account through `/api/auth/active-class`, with an account-and-role
localStorage fallback. Class-list responses return the validated saved preference
so it survives a new browser/device login. Preference writes enforce current
membership/dashboard access under the users/classes locks and accept no supplied
identity. Roster refresh keeps
a valid selection and falls back only if membership is gone. The navbar's
`classSelector` is outside IDE-only tools and remains visible on Wiki/IDE/Lab.
`teacherActiveClassSelect` and `studentActiveClassSelect` mirror it at the top
of the corresponding account dashboard. Legacy per-feature active selectors
remain hidden for existing render/API helpers; notebook, lesson-plan, Wiki and
Lab views use the shared context. Assignment copy/source targeting controls
remain independent and do not change the active class. `active_class.test.js`
and `active_class_exam_browser_checks.mjs` cover persistence, synchronization,
responsive pages, unsubmit, release and read-only results with synthetic data.

The independent lazy `labExamDashboard` bundle loads `lab-exam-chart.js`,
`lab-exam-dashboard.js`
and the shared read-only report renderer without requiring The Lab to be open.
Assignment cards and workspace headers call `EagleFeatures.openExamDashboard`.
Mount the teacher monitor in `.app-shell` under the real, interactive site
navbar; `exam-monitor-mode` suspends the previous page/dialog and restores it
on close. Site navigation leaves the monitor and old modal. Use The Lab's theme
tokens and a compact student grid, with paused students first, status filters,
search and name sorting. Retain pending grading edits across roster polls and
navigation, preserve keyboard focus, and load answer snapshots only for the selected
attempt (`teacher?summary=1` is the metadata polling route). Exam maker options
hide file controls, deadlines, class-hour submission rules and automatic attempt
limits; the server rejects standard assignments with exam mode and normalizes
legacy exam rules. A resume approval remains paused until its student claims it.
`LabExams.registerSurface` binds a diagram editor to the active report; do not
exempt arbitrary elements by class name from exam navigation checks. Diagram
properties commit before focus-pause snapshots and exam diagram execution uses
the `lab_report` source with the bound question and no personal filesystem root.
Personal copies, exports, external links and IDE handoff stay unavailable there.
The additional `tests/lab_exam_monitor_browser_checks.mjs` exercises actual card
and workspace buttons, composer visibility/payloads, exam-only presentation,
diagram editing/execution, teacher diagram review, grading, retests, a synthetic
30-student grid, site navigation and Infra Sim library/project subnav behavior.
`lab_exam_security.test.js` checks autocorrect/composition versus clipboard
events, the 20-character paste allowance, iPad viewport/rotation/keyboard
boundaries and Windows fullscreen entry/exit. Fullscreen needs user activation
and remains escapable; iPad multitasking detection is advisory, comparing the
layout width with screen width, never keyboard-sensitive visualViewport width.
`LabExams.ownsTarget` lets the exam's clipboard guard govern only its mounted
report and registered diagram; ordinary IDE class clipboard restrictions still
apply elsewhere. Do not exempt an arbitrary `.CodeMirror` or CSS class.
`lab_exam_reports.py` owns score statistics, CSV and portrait vector PDF
exports. Teacher-only POST `analytics` and POST/GET `export.csv|pdf` validate the
exact filtered roster and selected attempt IDs; dashboard polling remains
metadata-only. Student status filters use the latest attempt, while scores use
the highest fully graded completed attempt by default, or a card's selected
attempt. Ungraded selections do not count as zero. Anonymous FNV-1a aliases
match JS/Python across filtering; never render names in presentation tooltips,
logs or downloads. CSV/PDF default to selected attempts, optionally all history
for only the filtered group. Bound rows/size/concurrent PDF jobs and render PDF
pages when changing the report layout. `test_lab_exam_reports.py` checks known
statistics/filters/aliases/CSV safety/PDF structure;
`lab_exam_analytics_browser_checks.mjs` checks incomplete submission, fullscreen
pause exit, pause logs, compact/manual-only grading and student arrows, filtered
statistics/attempt selection/exports and anonymous responsive presentation.
`lab_exams.randomize_attempt`, `projected_quiz` and `mapped_responses` retain
canonical private MC indices with per-attempt display mappings. Returned work
keeps its order; retests shuffle anew. Shuffle question runs only within fixed
display/instruction boundaries. Draft/submit/pause writes and draft/review reads
must map indices consistently; never expose answer keys or choiceOrder.
The Infra Sim library retains `.lab-tabs`; `site-shell.css` hides them only
while `#wifiWorkspace` is open to preserve the editor's working space.
Infra Sim object IDs use `getRandomValues` when HTTP school origins lack
secure-context `randomUUID`; these IDs are not authorization capabilities.

### Backend

`app.py` is intentionally broad and is the source of truth for most server behavior. Its major areas, in file order, are configuration and admin bootstrap, account/class helpers, file storage, notebook helpers, REST routes, HTML runtime, execution runners, Socket.IO handlers, assignments/quizzes, mastery reporting, and server health. Socket.IO uses standard threaded mode with `simple-websocket`; do not reintroduce Eventlet monkey-patching.

`classroom_features.py` is registered near the end of `app.py` with `register_classroom_features(app, socketio)`. It obtains the loaded app module through `_eagle()` and reuses private helpers and token stores from `app.py`. Changes to those private names can therefore break classroom features even if no import statement points to them directly.

`wiki_features.py` is also registered near the end of `app.py`. It adapts the existing in-memory admin, teacher, and student authentication to `WikiStore`. Keep public reads separate from protected mutations, require teacher ownership for every class feature or Lesson Material bookmark, and do not expose drafts through public routes.

`network_features.py` registers Infra Sim against the existing auth/class callbacks. Starter Labs, scenarios, and the example are public, independently of the historical school/class Infra flags. Those flags now control assessed Infra Sim Labs, with individual assignments still enforced. Only enrolled accounts/staff may persist projects. Classless accounts use the same temporary workflow as anonymous guests. Legacy class scenario visibility records are retained but do not hide public tools. Existing Data Center rules and server authorization remain separate and unchanged. The bootstrap validates `class_id` and scopes student labs to the selected current class. The site-wide active class controls the Infra library; The Lab has no additional visible class picker.

Assessed Infra Sim Labs (tests/test_wifi_guided_labs.py) are separate from Starter Labs. Their private per-account files use a guided-labs hash under network_data/wifi and participate in account cleanup. Bind each run to a current class and catalog lab ID. Recheck the class assignment under the account lock before every write. Questions expose only options until an answer is committed. Answers stay fixed for the attempt. Final submission calculates 70% current server-validated objectives and 30% questions, increments the counter once, and freezes the attempt. A teacher reset rotates the attempt identity, clears answers and scores, and retains the design. Zero allowed submissions means unlimited. Teacher previews use separate private runs and never contribute to student scores. The Infra Sim hub lists every lab for teachers, with student access indicators for a selected owned class; previews also work without a class and while class access is off. The school-wide Infra Sim switch still applies. Supply current owned classes through the get_teacher_classes registration callback and serialize only class identity and assignment flags.

Question banks are immutable once published. Missing question_version means the original bank 1, including its original option order. New attempts use the current bank and stable per-attempt shuffled options. Validate saved choices against their own bank; preserve previous answers, feedback, and scores when content changes. Authoring levels and the bank update procedure are in docs/INFRA_LAB_QUESTIONS.md.

Starter Labs maintains one saved Cedar Street project per account, independent of general Saved Sites. Commit the plan and progress atomically under the same per-account lock. The server validates saved geometry and topology. Probe, ping, and export activities come from the editor and are constrained to the current lesson. Each lesson captures its starting plan for a restart. Repeating a course archives the current design in the account’s Saved Sites and retains the best lesson count. Keep progress and checkpoints out of portable project files. Expose summaries only to owners of classes on the current roster, and clean up both Infra Sim project stores on account removal.

Infra Sim is a tab inside The Lab at `/lab?tab=infra`; `/network` redirects there. `eagle-lab-access.js` requests one lightweight aggregate entitlement from `/api/eagle-lab/access`. Its Infra callback does not grant server launch access. `infra-sim.js` loads only the library; `wifiSite` loads the editor on demand. Keep editor sessions mounted across Lab tabs and IDE navigation, suspend transient controls/workers when hidden or access is revoked, and clear private state on account changes. Position floating properties away from the selected physical object without moving the camera. Teacher controls live under Dashboard → The Lab in `lab-infra-settings.js`, sharing the site-wide active class. Use `include_progress=0` for initial settings, and request student records only when the progress disclosure is opened. Preserve per-class drafts and independent save failures. Access and scenario changes remain one catalog write. Infra writes recheck entitlement under the account lock. Portable projects open as fresh drafts.

Built-in Infra Sim scenarios live in `wifi_scenarios.py`, with complex site geometry in `wifi_school.py`, `wifi_stadium.py`, `wifi_industrial.py`, `wifi_motel.py`, `wifi_office_park.py`, `wifi_hospital.py`, and `wifi_small_sites.py`. Keep starter layouts and briefs behind the scenario routes. Insert new scenarios into the catalog from smaller, simpler sites through larger campuses with more demanding network requirements. Scenario starters and the Northfield example open with the floor plan locked. Scenarios are public; legacy class visibility overrides are retained on disk but do not hide them. Enrolled accounts create private, numbered attempts under the existing Wi-Fi site save lock; guests and classless students receive temporary projects. Preserve scenario IDs and revision-checked autosave on private work.

`eagle_lab_features.py` registers the native The Lab section independently of
the generic external-tool gateway. It accepts RFC1918 IPv4 PVE endpoints only,
probes their HTTPS version route server-side, and requires both the off-by-default
global switch and a class-owner rule for student access. Admins enroll servers;
teachers can assign enrolled servers only to classes they own. Credentials are
encrypted by `EagleLabStore` and are returned only for an authorized assigned
server when the class rule permits them and the server PIN is unlocked. Class
owners can set a weekly student server schedule with an IANA time zone and
reserve one enrolled server for teacher use in that class. The gateway checks
both rules for launches and active sessions. Class lab reports stay available
outside server hours under their own assignment rules.
`eagle_lab_gateway.py` issues one-use 60-second POST launches and four-hour
capability sessions bound to the originating EagleIDE session, actor, class,
server, and server revision. PIN hashes use the existing versioned password
hasher; PIN failures are limited per account/server and globally per server.
Changes to PINs/server records, class access, and original auth revoke proxy
delivery; active transfers and WebSockets recheck every two seconds.
`lab_gateway/server.mjs` defaults to the existing public HOST/PORT with no extra
DNS or tunnel route. `front.mjs` forwards ordinary HTTP/Socket.IO to a fixed
private Flask listener. `_TrustedLabFront` restores the real transport peer only
from loopback with a per-process secret, before existing proxy-trust checks.
Lab paths use `/_eagle/lab/<server-id>/<session>/`; Flask provides fresh authority
for the enrolled RFC1918 destination only. Path mode MUST stay opaque: both the
iframe sandbox and response CSP sandbox omit allow-same-origin, even for direct
navigation. Prefix rewrites and the runtime support PVE URLs, cookie/storage
state held in bounded per-session Node profiles, and keyed parent clipboard
delegation. No browser PVE cookie is set on EagleIDE's origin. Never forward
EagleIDE credentials to PVE, expose arbitrary target URLs, remove the mandatory
sandbox, or relax the independent generic external-tool sandbox.
Existing EAGLEIDE_LAB_PROXY_DOMAIN + HTTPS EAGLEIDE_PUBLIC_ORIGIN settings retain
the previous isolated hostname mode on loopback 8010. EAGLEIDE_LAB_TRANSPORT can
explicitly select path, origin, or disabled (direct Flask, no embedded relay).
HTTP writes/uploads and raw binary console WebSockets use TLS to PVE. The
existing public HTTPS tunnel must preserve Host, all paths and WebSocket upgrades.
Deployment, limits, native PVE ACL boundaries and guest clipboard prerequisites
are in `docs/EAGLE_LAB_DEPLOYMENT.md`.
Keep inline noVNC module imports prefix-scoped as well as external modules, and
allow the console clients' Cache-Control header in opaque CORS preflights.
WebSocket wrappers must return native instances: noVNC validates immediate
prototype properties. Ctrl+C must reach xterm's PTY as ETX, without clipboard
interception when no shell text is selected. Console paste shortcuts use xterm's
paste API. Selected shell text copies through the session-keyed parent broker.
On iPad, other console-scoped Command shortcuts also send Control chords.
The console toolbar’s Clipboard controls toggle saves a device preference and
updates open console controls through the existing session-keyed parent broker.
Keep keyboard shortcuts independent of the buttons’ visibility.
Server enrollment/editing uses a native modal dialog; enrollment
always resets fields and editing preserves blank passwords/PINs. Admin-only
server-order saves atomically permute the existing catalog list, preserving
credentials, revisions and class grants. Student filtering retains that order.

`lab_reports.py` stores revision-checked, account-isolated draft responses below
`assignments/.lab-reports/`. Assignment metadata remains in the existing additive
assignment schema with `assignmentType: "lab_report"`; existing assignments
default to `standard`. A successful final quiz submission deletes only that
student's draft. Teacher practice uses a separate account namespace, class-owner
authorization, revision-checked saves and reset through the preview route. It
never creates a submission. Preserve written, fill-blank, and fixed-length boolean procedure
validation on both draft and final submission routes. Display-only text boxes
are part of report ordering and media authorization. They carry zero points
and are excluded from answer payloads, completion counts and grading.

`/api/eagle-lab/access` checks navigation entitlement without probing PVE. Students
see only enabled, enrolled classes in the lab selector. Status refreshes share
eight probe workers, at most 100 in-flight/queued probes, revision-keyed 15-second
results, and a 4.5-second whole-request wait. Never poll or remount a live console
to update catalog status. Teacher class-rule drafts are session/class scoped;
refresh and late saves must retain newer edits.
`/api/eagle-lab/bootstrap?status=deferred` returns the same authorized catalog and
class metadata with neutral checking states, without queuing or waiting for probes.
The browser paints every granted server before requesting ordinary status results;
updates retain keyed buttons and reject superseded class/account/load responses.
Never infer an online state from enrollment. Refresh uses the same bounded probe pool.
The landing feature loads only report content, manual, authoring and tab controllers.
The `labDiagramPreview` lazy feature loads shared geometry only for visible report
previews/printing; the `labDiagrams` feature adds the Simulator editor on demand.
Both paths must use identical asset URLs so shared scripts load exactly once.


Reports opened from The Lab catalog fill the in-page workspace below its cards, with folder grouping,
completion progress, revision-checked autosave and print controls. They do not
require a server session. Teacher-owned assignment folders supply the student
report grouping through a membership-checked read-only catalog. Closed reports
and exhausted attempts open read-only for review and printing. Inside server
sessions, reports and the Lab Manual are nonmodal, movable, resizable windows with pointer
capture for mouse and pen, an explicit touch gesture path, keyboard controls,
visualViewport clamping, and minimization. The
48px restore tiles and shared controls support touch, trackpad and mouse.
One finger drags non-interactive window surfaces; two fingers scroll their pages.
Keep the background interactive and retain dirty report close/unload protections. Autosave
conflicts preserve both drafts and allow explicit submission of the answers shown
in the open window. Report text is escaped; `{text}` creates a copy button, never
executable markup.
The Lab uses persistent primary site navigation and a second roving-focus tab bar:
Lab reports (home), Data Center (only when the selected class has authorized servers),
Simulator, and Lab Manual. `features/lab-home.css` owns this responsive layout.
Report folders start collapsed. Expanded folders and unfiled reports use bounded
square cards in native horizontal shelves with styled scrollbars and keyboard
focus. Each overflowing shelf has a visible range-backed scrollbar with a
proportional thumb, a larger coarse-pointer target and Arrow/Page/Home/End support.
Keep it in sync with native row scrolling; disconnect its ResizeObserver before
replacing the catalog and on account changes.
Preserve folder choices and shelf positions when replacing the catalog;
search temporarily expands matching folders without changing those choices.
Read native folder state before replacing it because toggle events may still be queued.
Full-page reports share one action renderer at their top and bottom. Bind every
submit/reset copy to the same busy state and remove all submit copies on success;
floating console reports still offer no print controls. Mirror action feedback at
the top while announcing it once through the bottom live status. Dark Lab surfaces
use near-black blue with square corners and red/cyan trim; print styles stay separate.
Reports remain mounted below their searchable cards when tabs or site sections change;
autosave and dirty-close protections still apply. Embedded reports/manuals never call
`LabReportContent.documentView` or make the site shell inert. `LabManual.open` accepts
an optional container. `LabDiagram.openLibrary` also accepts a container, retaining
personal diagrams in the Simulator tab without a modal focus trap. The full-screen
Simulator editor still uses `documentView` and restores the mounted library/report
or the exact console iframe on Done. Dispose document views on every editor/account
exit; never unmount an active console during diagram editing. Console reports/manuals retain their floating controls and offer no print
buttons. Full-page print uses the named `eagle-lab-report` portrait page so wiki
landscape rules cannot override it. Preserve command borders without relying on
printed backgrounds and keep blank image-response space together across pages.
Report/folder reads run in parallel with server probes once the class is known;
the initial bootstrap supplies a class if account restoration has not yet done so.
Reject report opens after their class, server workspace or account changes.

Lab diagrams are validated version 1 JSON documents, never uploaded SVG/HTML.
Electrical diagrams add bounded optional `switchState`, `amps`, `watts` node
fields and `conductors` (2 or 3 insulated wires plus bare ground) on NM cables.
`diagram_electrical.py` validates the same fields as `diagram-electrical.js`;
keep their defaults, mirrored breaker port positions and bay occupancy identical.
Load all three electrical browser modules before the model in both lazy paths.
The US electrical palette includes a duplex alias under Rack equipment / Power.
An NM cable connects entry ports. Its breakout ports are visible only while that
jacket exists; users separately connect black/white/bare copper/red leads to screw
terminals. Three-way pairs and 240 V outlets default to three insulated conductors.
Removing a jacket/device also removes its now-detached conductor connections.
Panel breakers use B1–B12 (two columns, six rows); two-pole breakers occupy successive
rows on one side. Left load terminals face left, right load terminals face right.
`catalog.us_panel` owns `breakerX/Y`, `breakerColumn` and `breakerPitch`; use these
in both browser snapping and Python mounting. Breakers have a 110:42 face ratio.
Neutral and ground electrical ports marked `multi` in the trusted catalog may
accept branches, including exposed return conductors. Hot/traveler/AC/data sockets
retain single-wire occupancy. A mechanical switch's `N` port is a neutral splice
outside its contacts. Clicking a shared terminal starts a new branch even if a
selected cable's reconnect handle overlaps it; explicit reconnect controls remain.
Switch handles toggle on pointer release only when the pointer did not move.
Dragging from a handle moves the device without changing the circuit state.
NM breakouts have separate captioned rows in per-cable bays (32-unit device pitch,
22-unit panel pitch) instead of overlapping at the device face. Device dimensions
provide wiring room; saved node/port identities remain unchanged. Breaker labels
and ON/OFF markings are printed on the face using `data-printed-label`; the shared
text-halo pass intentionally leaves those markings untouched.
`diagram-electrical-routing.js` keeps jackets outside enclosures and default label
space, uses inner/outer gutters for conductors, and avoids the panel's center
bus/neighboring breaker faces. Four bounded lane offsets avoid scene-wide scans.
Manual bends remain authoritative. Electrical jackets/leads bypass generic bundle
compaction and count captions; rack data/AC bundle behavior remains separate.
Browser simulation is a deterministic, bounded ideal 120/240 V split-phase graph.
Neutral/ground bond exists at the main panel. Switch contacts, common/traveler
selection, independent conductor continuity and lamp wattage determine power.
Fault-path traversal trips the affected branch rather than all same-phase breakers;
unprotected service faults trip the main. State is `on` / `off` / `tripped`;
reset is tripped→off→on, immediately retripping an unrepaired fault. All changes
use normal undo/autosave. Read-only and export rendering settle only their clone.
The fixed 100 A main also sums lamp current per leg after branch fault isolation.
This models connectivity, ideal voltage and lamp-load overloads, not NEC compliance,
wire ampacity, impedance, thermal curves, GFCI/AFCI or a full analog circuit solver.
AC ports on rack gear and wall outlets always draw black solid cords at least
4 units wide, retaining the existing routes and using opposite-device endpoint
tags. DC PC connectors keep their independent colors. Longer Clean-view trunks
use a darker 3.6-unit stroke. Socket hit areas are 44 screen pixels across and
nearest-port resolution uses 24 px mouse / 30 px touch; preserve dense-port ties.
Keep header status dimensions stable while wiring and block WebKit compatibility
clicks retargeted outside the canvas after a touch redraw; a new pointerdown clears
the guard and keyboard activation remains available.
The shared bend editor snaps newly created/edited bends to the 20-unit world grid
while leaving endpoints and untouched imported bends fixed. Click a bend to select
it; Delete/Backspace, the selected bend's red X, and the toolbar Delete remove only
that bend. Arrow keys move it by one grid cell (Shift: five). Undo restores bends.
Python block source is generated as text and runs through the existing restricted
runner, either in the diagram shell or after an explicit handoff to the IDE.
`static/diagram-catalog.json` defines symbol sizes, physical ports, rack heights
and motherboard sockets for both Python validation and browser geometry. Catalog
`shape: blueprint` entries share editable dynamic pins and sizes, including the
generic node and UE5 presets; never special-case only the `blueprint` kind.
The nested palette is collapsed initially, with search-expanded categories,
compact color-coded rows and a touch drag grip. Python blocks appear first with
Basic (default) and Advanced filters; UE5 nodes remain teaching diagrams rather
than importable Unreal assets. Epic documentation
references are recorded on the UE5 catalog entries and in `docs/lab-diagram-symbols.md`.
Physical rack placement uses numbered bottom U slots, occupancy
checks and front-port patching, matching Infra Sim's physical workflow without its
network simulation or configuration. Mounts follow their parent; one physical
connector accepts one wire. Preserve media-independent flow pin branching, bounded
wire bends and independently styled endpoints. Automatic routes approach ports
along their physical orientation; endpoint angles skip duplicate route points.
Routes turn outside connected plugs, including facing-away sockets, with rounded
cable bends. `diagram-routing.js` sends mounted cables through shared exterior
rack side rails, avoids intervening symbols on ordinary automatic routes, and
splits partially overlapping collinear paths into compact counted bundles. Manual
bends remain authoritative. `bundleLayout()` offsets every strand, packs it closely,
and caps bundle width at 12 drawing units; never paint a background jacket or drop
members. Source routes/bends are unchanged. Selecting a cable highlights its full
route above other wires. Resolve overlapping bundle hit areas by geometric distance.
Limit display expansion to 1024 shared partitions, 128 relevant partitions/points
per wire and 16000 display points; highly fragmented paths retain their original
geometry instead of expanding the SVG. Upper switch rows exit upward, lower rows
downward, using catalog `direction` values.
`diagram-wire-view.js` is a display layer loaded before the model in both lazy
paths. Adjacent front-facing rack network equipment uses short sampled curves
when there are no manual bends; no long side loop is needed. Plug directions face
the other device. Manual bends, rear connections, non-network symbols and equipment
with a gap keep their explicit/logical routes. `M.route()` remains the logical
routing helper; use `M.displayRoute()` for visible-curve hits, bend materialization,
Add bend and cropped bounds. Direct curves use 12 segments, never saved as bends
until the user edits them. Crossing gaps use bounded, render-scoped transparent
SVG masks (32 per wire / 512 total), never opaque background-colored paint.
Clean is the default `M.svg` / editor wire view. Automatic longer rack runs show
colored leads and a thin counted shared route. Detailed wiring restores every
compact strand. Unrelated/manual wires retain their drawing. The toggle changes
no document data, undo history or camera, and is hidden in Python-only classes.
SVG/PNG export uses the chosen view; reports default to Clean. Backups retain all
source data. Keep entered cable labels and all saved styles intact.
Hovering a connected port/cable previews its full route and both endpoints, fades
other cables, and shows safe source/destination text. Tapping or keyboard-selecting
pins the same trace; Clear/Escape dismisses it. Read-only diagrams support tracing.
Hover must not remount the base SVG: update only the overlay and use a lazy per-render
route cache with at most 32 hit-test candidates. Never reroute every wire per move.
Load `diagram-cables.js` before the model in both lazy paths. New rack cables cycle
through six solids, then all 28 unordered pairs from those colors plus white and
black, then repeat. White/black are absent from automatic solids. Preserve saved
styles and manual overrides. Optional `wire.pattern` (solid/striped), `color2` (hex)
and `autoColor` (boolean) are validated in both runtimes. Widths are .5, .75, 1, 1.5
and integers 2-8; new wires default to 1. Every wire has a slight black outline.
Stripe dash overlays follow the path; dashed/dotted stripes use render-scoped,
explicitly bounded user-space masks so exports and horizontal/vertical paths work.
Bundle taps/keyboard activation cycle individual wires. Drag a segment along its
perpendicular to move its route while keeping endpoints fixed; automatic collinear
waypoints are simplified for editing, while explicit manual bends are preserved.
Double click/double tap inserts a bend; Properties also offers Add bend for touch
and keyboard users. Enlarged port/endpoint/bend hit areas remain stable in screen
pixels. Resolve dense port taps geometrically to the closest visible connector,
without replacing the SVG on hover. Selected endpoints render above bundles.
`diagram-rack.js` draws the rack and every rack-mounted face with a common alloy,
ear, fastener and teal identity treatment. Load it before `diagram-model.js` in
both lazy feature paths. `catalog.rack` owns `unitHeight` (34.26), `mountX/Y`,
`frameExtra`, `holeOffset` and `holeRows`; panel width stays 372. This gives the
19-inch / 1.75-inch U ratio, 18.312-inch screw centers and the repeating three-hole
EIA pattern. Equipment is 0.62 drawing units shorter than its nominal U allocation.
Use `M.rackGeometry()` / `M.rackPosition()` for snapping and property edits; Python
canonicalizes the same catalog-based mount coordinates, rounded to two decimals.
Saved U/port IDs remain authoritative; legacy absolute child positions normalize
to the calibrated pitch. Preserve manual wire bends and all connection IDs.
Switches use three/six banks of eight jacks with four separate SFP uplinks.
Patch-panel fronts use 24 evenly spaced individual keystone apertures across the
face; the back has numbered IDC terminations with mirrored physical X positions.
Do not put oversized bank cutouts behind patch jacks. Keep stable ETH/REAR port IDs.
Power stays on the back, including UPS/PDU inputs and outputs; distinguish IEC
inlet pins from output receptacles. The server retains two redundant PSU bays.
Patch-panel `portLabels` is a bounded optional map of keys "1"-"24" to 32-character
single-line strings. Reject it on other nodes. It labels both ETHn and mirrored
REARn without changing endpoint IDs. Draw label controls above port hit circles;
click/tap/Enter opens the glass label editor, with save/cancel/default-number
controls. Read-only views cannot edit; Save/Done commits a pending label before
normal autosave. Escape cancels. Keep all label/server-name text escaped in SVG.
Connected Ethernet/SFP LEDs are derived from document wires, never live networking.
The server's ordinary `label` also appears on its front asset plate; truncate only
the drawing, retaining the complete stored name and SVG title.
Removing either rack brace opens the backplate; rails and every U guide remain.
`diagram-components.js` draws all nine PC components as native SVG
in the same illustrative style as rack equipment. Load it before `diagram-model.js`;
there are no hardware raster assets or image fetches. Socket artwork must match
catalog port and mounting coordinates. The head-on PSU ATX24 bank has exactly two
rows of twelve keyed cavities; motherboard ATX and GPU video ports stay calibrated.
All SVG text, including legends, pins and wire captions, is black with a white
outline, applied by `readableText()` so exports match the editor. Preserve saved
legacy text colors as data; rendering uses the common outline. Default server
captions migrate to `Server`; keep custom labels intact.
Coordinates are signed, bounded to ±1,000,000 in both JS and Python. Free endpoints,
bends, palette drops and mounted group moves use the same limit. Keep byte/count
quotas unchanged and reject mounted children canonicalized outside those bounds.
Wheel input zooms around the cursor; middle mouse pans even over a node or while
wiring, without editing the document. Touch pan/pinch and keyboard controls remain.
Expanding a category opens all descendant categories; search expansion does not
replace the manually opened state. Python templates cover 3.12 built-ins and
common language/value/container constructs. `template` provides empty arguments
and blank slots, never example variable names, prompts or values. Existing saved
labels are preserved. Reference links distinguish Python docs from Epic docs.
`diagram-program.js` owns structured program graphs, expanding container/parameter
layout, legacy-label migration and deterministic source generation. Keep
`program.parent`/`slot` separate from physical node `parent`/`slot`. Program values
are bounded strings (96 fields, 2048 characters each), at most 16 arguments and 24
nesting levels; existing diagram byte/node/wire limits still apply. Reject cycles,
foreign parents, duplicate expression slots and expressions in name-only fields.
`diagram_python.py` mirrors these bounds and validates syntax with AST/compile;
`POST /api/lab-diagrams/python/check` and `/python/parse` require a current
student/teacher token, never run code, and return no stored account data. Both
share two global parser slots, a bounded per-account rate window and transport,
source/AST limits. `diagram_python_import.py` maps valid ASTs to structured blocks
with advanced source fallbacks. Token-based indentation conversion preserves string
contents. Syntax/limit failures must retain the last valid graph and typed draft. Load the pure program and
routing modules before `diagram-model.js`; load `diagram-program-ui.js` before
the editor; load `diagram-code-workspace.js` before the program UI. New inline
controls live in `features/diagram-program.css`. Collapsing the outer Python blocks
palette category activates reading mode: hide editable forms, parameter boxes,
empty rows and action buttons, but keep filled SVG values and nested blocks visible.
Reopening restores inline editing without changing graph layout, source or camera.
Program interiors use a faint tint of their block color; the left accent continues
under the rounded title header.

`diagram-program-ui.js` supplies direct parameter boxes, nested expression choice,
argument/advanced options, follow-up suggestions and buffered undoable edits. Body
containers grow with their children; a move carries descendants. Dragging floats
blocks without attaching them until release, with body/parameter target previews.
Coalesce pointer rendering with animation frames; autosave must use the committed
pre-drag document, never a floating preview. Adding blocks, expressions or follow-ups
must not reframe the camera. Only explicit navigation changes the viewport. Compiler output
orders module imports, classes, functions, then procedural statements. Method
parameters automatically include self/cls where appropriate. Common blocks supply
Python punctuation; advanced statement/expression/custom-suite blocks cover syntax
outside the structured palette. Generated indentation uses tabs. Retain explicitly
customized legacy block source. Rack heights accept integral 1–60 U values;
`rackTop`/`rackBottom` independently hide the horizontal supports (absent means on).
Resizing preserves bottom-numbered equipment slots and rejects truncation.

`diagram-code-workspace.js` owns an editable CodeMirror instance using the account's
IDE syntax palette plus a bounded text-only Shell. `pythonDraft` is additive bounded
source data in the version 1 document. Keep invalid/in-progress text and the last
valid graph, reject stale/aborted parses, and preserve non-code elements/wires when
merging parsed blocks. Separate draft-commit and parse timers so autosave cannot
cancel source-to-block synchronization. Keep a local over-quota draft visible and
block closing until it fits; do not silently replace it with older source.
Valid parsed source is cached only in this editor/account instance. Typed code
retains its formatting until a block edit regenerates it. IDE exports normalize
indentation tokens to tabs without changing multiline string contents.

Diagram and notebook runs share `runInlineCode` admission in app-core.js, the existing
Socket.IO connection and runner limits. Track `activeRunSource` independently as
`diagram` or `notebook`, so neither view can send input to or stop the other's run.
Diagram output is batched to animation frames and capped at 128000 characters;
decode split input markers/CRLF and let the worker echo stdin exactly once.
Stop the owned run on diagram disposal, release observers/listeners/timers, and
recheck account identity across parse/export awaits. No new execution route,
execution socket or server-side eval/exec is used for diagram parsing.

Open in IDE saves a diagram-named Home .py file through the existing file APIs and
`EagleIDE.getContext().createDiagramPython`; reuse identical source or choose a
numbered copy rather than overwrite a different file. Preserve current IDE work,
normal quotas/path/auth policy, and account guards across every await. Hide and
restore report/console layers while keeping their PVE iframe mounted; never use
the normal navigation button that disconnects the server. Return to blocks saves
IDE edits and restores the diagram; full IDE edits stay in the file, while typing
in the diagram source pane updates blocks when valid.
The teacher The Lab class rule `diagram_code_only` limits the palette and hides
unneeded diagram tools, without deleting non-code elements from existing work.
Class members read it through the protected diagram-settings route; only the
existing class-owner settings route changes it. Omitted values preserve the rule.

The viewport grid fills any pan position without a finite drawing rectangle.
Interactive rendering omits offscreen symbols; exports always include all content.
Transparent PNG export uses the shared grid-free SVG and content bounds, capped
at 8192 pixels/edge and approximately 24 megapixels. Preserve transparent padding,
connector silhouettes and complete labels in SVG, PNG and report printing.
Every SVG instance namespaces its gradient/pattern IDs so hidden report previews
cannot steal a printed copy's paint servers. Rack equipment and rack-wide controls
switch `view` between `front` and `rear`; `ports()` always returns all validated
ports while `portVisible()` controls artwork/wire visibility. Never delete wires
when switching faces. All rack power connectors are rear-only. The vector
server has rear network/management/USB/video and independently wired `POWER` and
`POWER2` redundant PSUs; keep legacy `POWER` as PSU 1. Rack cables use compact plugs
seated in their jacks. Existing kind/port IDs remain stable as artwork improves.
`fence` nodes have bounded `fenceWidth`/`fenceHeight` and sort behind every other
symbol and wire. Label offsets/rotation and 10–96 point sizes are validated for
nodes and wire labels; include transformed text in export bounds. Free text must
retain a draggable hit area. Shape/block centers still drag their whole element;
Alt+drag or label offsets move an internal label independently.
Server validation canonicalizes
mount positions and rejects overlap, dangling ports, duplicate IDs and invalid data.

`diagram` report sections are display-only with zero points. `diagram_response`
sections carry a structured answer and an optional `diagram` starter. Drafts may
hold null until opened; final responses require nonempty diagram work and receive
manual scores through existing revision-checked grading. Starters remain teacher
metadata; student reset is undoable and updates only their response. The shared
renderer lazily draws previews, supports read-only grading and eagerly prepares
native vector diagrams for portrait printing. It does not fetch external images
or code.
Opening a diagram suspends interaction with its report/console but MUST NOT unmount
or navigate the PVE iframe. Done returns to the exact report or server workspace.
Report save failures retain the edited diagram in the parent report with a visible
warning. Nested document views reference-count background inert state and release
viewport, input and account listeners on every exit.

The lazy `labDiagrams` feature supplies personal saved diagrams in the Simulator tab. Personal
documents live in `lab_data/diagrams/<account hash>/`, independently of reports and
classes, with 40 documents/account, 150 nodes/240 wires, 32 bends/wire and a 192 KB
document cap. Combined report starters cap at 384 KB; draft/final responses cap at
512 KB. Only authenticated current students/teachers access their own personal
routes. Saves/deletion use CAS revisions; conflicts preserve local work and allow
Save a copy. Account deletion and confirmed deleted-account cleanup remove personal
diagrams while retained assignment evidence follows existing submission rules.
Session-scoped device recovery lasts seven days; queued writes recheck account
identity before admission. Back up personal diagrams with the private lab directory.
Run `node --test tests/diagram_model.test.js tests/diagram_program.test.js` and
`python -m unittest tests.test_lab_diagrams -v`. The isolated
`tests/diagram_components.test.js` checks native artwork, connector layouts, label
halos, blank Python templates and signed world coordinates. The isolated
`tests/lab_diagrams_browser_checks.mjs` starts its own `--lab` fixture and uses the
existing EAGLE_LAB_PYTHON/PLAYWRIGHT_MODULE/BROWSER/SCREENSHOT_DIR settings. Set
EAGLE_LAB_TEST_ENGINE=webkit for simulated iPad input; physical iPads remain a
separate deployment check. `tests/diagram_python_browser_checks.mjs` uses the same
fixture/settings to verify class focus, inline/nested parameters, expanding bodies,
editable Python/OOP, stale/invalid draft protection, Run/Stop/stdin, native snapping,
adjustable rack supports, Home file collision preservation, and returning
to blocks with the same server iframe. `tests/test_lab_diagrams.py` additionally
checks structured graph/draft bounds, authenticated parsing and request admission.
`tests/test_diagram_python.py` roundtrips representative Python ASTs through the
browser compiler and checks tab/string preservation; `diagram_workspace.test.js`
covers snapping, follow-ups and every stdin marker/CRLF split.
`tests/diagram_wire_view.test.js` covers short adjacent routes, manual/rear/gapped
exclusions, crossing masks, both views, source immutability and trace endpoints.
`tests/diagram_wire_view_browser_checks.mjs` uses the same EAGLE_LAB_* fixture
options for a fully wired adjacent pair and long runs, native hover/touch pinning,
keyboard clearing, bend materialization/reset, base-SVG retention, view-matched
SVG/PNG export and tablet themes in Chromium and WebKit.
`diagram_electrical.test.js` checks conductor continuity, three-way truth tables,
selective short/ground faults, double reset, 240 V, mounting and AC labels/styles.
`test_diagram_electrical.py` covers strict bounded fields, account-save roundtrips,
mount conflicts, NM breakout rules and browser/server parity. The opt-in
`diagram_electrical_browser_checks.mjs` uses EAGLE_LAB_* fixture options to build
an actual circuit with mouse/touch wiring, operate switches with pointer/keyboard,
trip and reset a breaker, inspect larger connector hits, and check tablet themes.
`diagram_electrical_refinement.test.js` covers complete NM three-way circuits with
shared returns, crossed travelers, reversed drawing direction, panel clearance,
jackets outside enclosures, grid bends and deletion. The matching opt-in
`diagram_electrical_refinement_browser_checks.mjs` checks actual shared-port clicks,
all switch combinations, drag/release semantics, bend selection/Delete/red X/undo,
and a fully populated panel with twelve non-overlapping breakout bays in Chromium
and WebKit. `test_diagram_electrical.py` also persists shared neutral/ground nets
and rejects attempts to override hot-terminal capacity from saved endpoint data.
`tests/diagram_cables.test.js` covers the complete style cycle, all 24 strands,
compact bounds, expansion fallback, stripe masks, labels and escaped server names.
`tests/diagram_cables_browser_checks.mjs` uses the EAGLE_LAB_* fixture options for a
fully connected adjacent 24-port panel/switch, native label editing, front/back
mirroring, manual striped colors/weights, LEDs, server names, real save parity,
SVG/PNG export and tablet themes in Chromium and WebKit.
`tests/diagram_rack.test.js` checks rack ratios, screw/rail alignment, port bounds,
eight-jack banks, even keystone spacing and the common front/rear chassis family.
`tests/diagram_rack_browser_checks.mjs` uses the existing EAGLE_LAB_* fixture options
for the full equipment family, SVG bounds/XML, client/server saved-geometry parity,
face switching and tablet themes in Chromium and WebKit.
`tests/diagram_wiring.test.js` covers mirrored patch ports, open rack frames,
automatic/manual cable colors, bundle lanes, closest-port hits and segment edits.
`tests/diagram_wiring_browser_checks.mjs` uses the same `--lab` fixture and
EAGLE_LAB_* options for dense connector taps, color overrides, stable hover,
brace/backplate toggles, native segment dragging/double clicks, keyboard bends,
Python reading/editing transitions and responsive themes in Chromium/WebKit.
`tests/lab_diagram_refinement_browser_checks.mjs` uses the same isolated fixture
and environment settings to verify the palette, native Chromium touch grip drag,
automatic wiring, zoom/middle-button pan, large signed placements, PNG alpha/bounds,
vector artwork and narrow light/dark layouts.

`lab_report_media.py` stores immutable metadata-free JPEGs below
`assignments/.lab-report-media/<hashed author>/`. Uploads require current class
author access (including current CoTeachers), accept static JPEG/PNG up to 5 MB
and 25 million decoded pixels, resize to 1920px, and allow two concurrent encodes.
Each author has 100 images / 50 MB. Referenced reads require the original class,
current membership or staff authority, and the assignment's actual image token;
IDs alone grant no student access. No remote images or HTML are rendered.
Image tokens remain additive plain assignment text. The section editor exposes
image descriptions/removal and movable image markers without exposing token
identifiers. Live previews retain loaded image nodes during text edits. The shared
renderer lazily loads two images per window, releases object URLs, and bounds
its account-scoped preview blob cache to 12 items / 12 MB. Preserve auth headers
instead of putting tokens into image URLs. Full UI verification uses
`tests/lesson_plan_browser_fixture.py --lab` and
`tests/eagle_lab_polish_browser_checks.mjs`; media authorization/quota tests live
in `tests/test_lab_report_media.py`. The teacher assignment workspace reuses the
revision-checked quiz scoring route for Lab Reports, with a roster view and
progress filters for each written section. See `docs/EAGLE_LAB_UI.md` for workflows.

Dedicated `image` and `video` items are display-only, like `text_box`: zero points,
no response, no completion or grading count. `image_upload` is a graded response
with an immutable private image ID. `lab_report_uploads.py` stores cleaned static
image responses below `assignments/.lab-report-uploads/responses/`, bound to the
assignment, account and question. Validate these bindings for drafts, practice
and final submission; arbitrary IDs or another question's image are invalid.
Teachers read only images referenced by the selected student's submission.
Teacher practice uses its own account namespace. Current membership/authority
is checked on every media read. Videos accept MP4/WebM signatures and MIME types,
50 MB each, with 20 videos / 250 MB per author. Response images accept static
JPEG/PNG/WebP/GIF, 5 MB / 25 million pixels, and are reencoded without metadata;
200 images / 100 MB per account/report includes retained replacements. Preserve
media for submission history; this feature does not age-delete uploads.
The shared renderer supplies student, individual grading and print documents.
Print loads all image evidence before opening the dialog; blank worksheets use
writing lines, checkboxes and drawing space. The isolated browser walkthrough is
`tests/lab_report_full_page_browser_checks.mjs`; set `EAGLE_LAB_PYTHON` and the
existing Playwright/browser/screenshot variables. Without `EAGLE_LAB_TEST_URL`
it starts and stops its own temporary `--lab` fixture. No live class is used.

Authentication uses ephemeral in-memory token maps. Protected HTTP requests pass one of `X-Admin-Token`, `X-Teacher-Token`, or `X-User-Token`. Socket events carry the corresponding token in their payload and join role-specific rooms. Preserve authorization and class-ownership checks on every new route or event.

Admin-created `wiki_manager` accounts use a separate expiring token map and
`X-Wiki-Manager-Token`; execution carries `wiki_manager_token`. They can author
wiki content/settings/media, use their personal IDE, and open globally enabled
verified tools and the enabled network simulator. They have no teacher/class,
account-administration, wiki analytics/export, or whole-wiki rollback authority.
Creation uses the staff role selector in User Management. Never accept this role
from public registration or place its tokens in student/teacher token maps.
Account/profile/editor/password controls must retain this independent identity.

Class-room Socket.IO delivery rechecks token lifetime without refreshing idle
time, enabled/current role, and current class access. Session bindings retain
the originating token server-side; never serialize these bindings to clients.
Logout, account disable (including bulk), deletion, and password resets revoke
the relevant sockets on the server. Changing a socket's identity removes its old
class rooms. The shared `socketio.emit` room guard covers feature modules too.

Student profiles retain `name` as the joined display name and store `first_name`,
`last_name`, and a string `student_id` (preserving leading zeroes). Legacy names
become first names without splitting, and missing last names/IDs remain blank.
Teacher rosters and grading views sort by last name, then first name. Assignment
CSV exports use student IDs, with blank IDs for accounts that have not added one.
Class `coteachers` are a subset of the student roster, not a global account role.
Only routes explicitly using `allow_coteacher=True` may accept a promoted student's
token in `X-Teacher-Token`; they must check current class membership on every
request. CoTeachers can read class reports/rosters, edit lesson plans, create
assignments/prompts, and grade submissions. Owners retain membership, profile,
lock/unlock, delete, assignment-setting, and lesson-plan sharing/source controls.

All AI generation goes through the shared in-memory dispatcher in `app.py`.
`ai_provider` selects `ollama` (default) or `openrouter`. Keep the compatible
`call_ollama_generate` entry point; its `feature` plus background request kinds
route to the configured model for default/grading/notebook/explain/chat/
exam_questions. Retain Ollama URL/model behavior when switching back. OpenRouter
uses fixed HTTPS endpoints in `openrouter_ai.py`, no credential-bearing redirects,
bounded response bytes/times/output, and controlled errors. Never expose API keys
or raw upstream errors. Its encrypted `ai_openrouter_key_encrypted` is managed only
through admin-only `/api/admin/ai/openrouter`; redact its whole key prefix from
ALL config/background responses. Model scanning validates `/key`, then reads the
key-filtered `/models/user` catalog. Generic config saves cannot replace encrypted
keys. Serialize config read-modify-write with the reentrant config lock.

Native JSON schema output is optional by model capability; all grades/notebook
results/questions retain server-side validation. Wrap native array schemas in a
`result` object and unwrap before legacy rubric parsers. Never apply partial or
truncated model completions as grades. Student dispatcher requests share an
account-bound eight-per-minute limit and one outstanding request across features;
CoTeacher interactive identities remain students. Teachers/admins are exempt
from student rate/UI cooldowns, not shared queue, token or resource bounds.
Keep notebook resubmission/worker spacing and chat cooldowns. Do not automatically
fall back between models/providers or replay credit/auth/invalid-output failures.

`exam_question_ai.py` authorizes current class teachers and creates unsaved,
validated proposals only. The eager `exam-question-ai.js` supports build/revision/
accept/decline and optional-description remix; existing form save/archive and
version limits still own persistence. Exclude upload/diagram formats, never run
generated code, and treat descriptions/source/proposals as untrusted data.
Single/bulk/revision requests validate `questionLength` (1–5, default 2), separately
from cognitive rigor and response length. Written/coding schemas request a bounded
`solutionExplanation`, retained through ordinary pool/archive/version acceptance.
`tests/test_exam_review_updates.py`, `exam_review_updates.test.js` and optional
`exam_review_updates_browser_checks.mjs` cover release privacy, class attempts,
preview refresh recovery and the associated UI with synthetic data only.
Use per-format schemas and selected-level cognitive-demand guidance (1–10);
focus controls never change the question format. Remix retains source difficulty
and asks for a small meaningful task change requiring a different correct answer.
Compare normalized answer text rather than shuffled option indices; reject
unchanged tasks and overlapping fill-in answers. Written/coding remixes require
different bounded original/alternate expected answers in teacher-only
`remixAnswers`, displayed as text outside the saved question. These model claims
still need teacher review; never execute generated code to validate them.
Remix schemas request bounded literal `taskChanges`, applied only to task/code
fields with unique exact before matches. Revisions retain the original task.
Normal generation does not receive remix instructions. Each focus has explicit
format-specific guidance; generation requests teacher-only `answerGuide`, never
persisted inside questions. Explicit validation-feedback retries require a click.
`exam-bulk-builder.js` uses `/api/exams/questions/ai/bulk` for 1–10 unsaved response
proposals, independently checked for format and duplicate tasks. Accept/decline
is per card; only acceptance enters the ordinary pool/archive path. Bulk requests
retain teacher/class auth, dispatcher limits and no-store responses. The internal
`exam-question-bulk` kind alone permits up to 14,000 output tokens; do not relax
the 4,096-token cap for other features. No auto-repair calls or paid generations
in regression tests. Invalid or truncated proposals are never accepted.
Build/revision/remix can request thinking through the dispatcher's optional
`thinking` flag. Admin `ai_thinking` settings centrally control default, grading,
notebook, explain and chat; exam authoring uses the teacher's flag independently.
Validate the feature map as booleans. Honor
OpenRouter advertised reasoning support/mandatory effort and Ollama `think`;
never return separate reasoning traces. `tests/test_exam_question_ai.py` covers
format recovery, all focus/rigor selections, thinking, auth and diagnostic bounds.
Failed question outputs can return a teacher-only, private/no-store diagnostic
with at most 16,000 final-answer characters, rendered with textContent. Never
include provider envelopes or credentials, replay invalid output automatically,
or accept truncated/ambiguous questions. Recheck class access after generation.
`openrouter-admin.js` keeps key inputs transient and rejects stale identity/model
responses. `docs/AI_PROVIDERS.md`, `tests/test_openrouter_ai.py` and
`tests/openrouter_browser_checks.mjs` cover operation and synthetic checks. The
browser fixture's `--mock-openrouter` flag stubs only the fixed transport boundary;
never use real credentials or paid generations in regression tests.

The dispatcher keeps the configured concurrency full while healthy, queues excess interactive and background work, applies a global cooldown when the selected provider reports overload, and retries overloaded requests. Assignment grading adds a durable submission-status layer with teacher queue inspection and cancellation; do not bypass the dispatcher with direct provider generation calls.

The default teacher Reports view lists pending extension requests across all
classes the teacher owns. Refreshing the feed preserves edits to pending forms.
Accepting, changing the approved school days, and denying share the existing
request-ID-checked assignment endpoint. Class join codes can be projected from
Class Management in a native dialog.

### Group projects

Group projects are opt-in per class and separate from file-copy sharing. The
class owner can schedule access in the class time zone, browse active projects,
remove members and cancel all groups. Each project has up to four places,
including pending invitations. The class owner can also open and edit shared
text through the dashboard. Their project-specific contributor identity is
separate from the student roster and never counts toward capacity or turn-in.
Membership and canonical files live under
`group_projects/` (override `EAGLEIDE_GROUP_PROJECTS_DIR`) in private SQLite.
Cancellation revokes live access and retains a bounded 30-day download for
members. Class deletion removes project storage. Account deletion revokes
membership before the address can be reused.

The server orders UTF-16 edits by revision, keeps a bounded operation journal,
and acknowledges committed updates. Two or more distinct participants on the
same file trigger live edit and cursor delivery. Recipient checks use current
class policy, session lifetime and student membership or current class ownership.
The teacher cursor is shown while their group editor has focus. A single viewer
saves over HTTP. Imported text starts with one UTF-16 span for its sharer.
Group annotation threads use the same file identity and transaction as the edit
journal; rebase their UTF-16 anchors through committed edits and drop an anchor
when no original text remains. Send annotation invalidations only to authorized
file viewers. Personal and teacher audit annotations share the private
provenance sidecar and follow renames, Trash, and permanent file cleanup.
Validate new anchors against the saved digest or group revision.
Device drafts use tab-scoped storage with an expiration and are scoped to
account, project and file. A stale draft is offered
for recovery when the revision journal cannot reconcile it. CodeMirror marks
are viewport-bounded. Server-authenticated contributors and surviving ranges
are separate from paste evidence.

Group submission snapshots preserve file-open intervals from authorized shared
editor sessions in teacher-only sidecars beside the protected attachments.
Heartbeats renew the existing interval and explicit unwatch closes it. A lost
connection can extend the interval through the 35-second lease. Keep the latest
512 visits per file, clip the snapshot at submission time, and copy it with an
immutable quiz resubmission. Source contributions remain UTF-16 spans. Students
receive submitter credit and the original group file submission timestamp.

Project reads and tree mutations use stable IDs and bounded storage. Tree
revisions order path and structure changes independently of text revisions.
Group Trash preserves file identities and their histories for up to 30 days.
Never map
a group file into a personal workspace path. Runner and isolated HTML preview
sessions receive disposable project snapshots, with current access checked at
launch and on HTML asset fetches. Keep project data and recovery copies out of
personal workspace cleanup and worker write paths.

Assignment group credit is opt-in per assignment. Validate each recipient and
selected file revision and path under the assignment lock. Stage the protected
bundle outside the group database lock, then revalidate before committing one
metadata update. The protected bundle is shared by independent grading records. Keep
contribution sidecars with immutable files and copy them when a new quiz revision
copies the file bundle. Teachers can toggle contributor highlights in the
attachment preview independently of paste highlights. Maintain lock order from
the assignment lock to the group database, and from the group lock to class
catalog reads. Never broadcast project source to a class room.

### External applications

`external_tools.py` registers an empty, disabled-by-default external application
gateway with the existing auth/class callbacks. Admins own destinations and global
enablement; teachers can open all globally enabled, verified tools without class
grants or class ownership. CoTeachers retain student tool-access rules. Only class
owners mutate student grants. Students use the union of current
class grants; guests receive none. `tool_store.py` owns private atomic
`tool_data/catalog.json` (override `EAGLEIDE_TOOL_DATA_DIR`), including explicit
allowed private application CIDRs and denied management/EagleIDE CIDRs. Never
seed third-party apps or put project contents in this catalog.

Tool capabilities are revocable in-memory credentials bound to the originating
auth session, current entitlement and tool revision. Keep their URL segments
redacted in access logs. `tool_gateway.py` validates all DNS answers and pins the
checked numerical destination, preserving TLS hostname validation; do not add an
arbitrary URL proxy, ambient credentials or permissive localhost flags. Restrict
methods, uploads, responses, connections and timeouts independently of runners.
Keep binary resources streamed (256 MiB / 180-second cap) with bounded asset-burst
waiting (64 global / 12 per session, 15 seconds), 16 global / four per-session
active transfers, and fresh authorization after promotion. HTML alone is buffered
up to 2 MiB, with bounded gzip/deflate decoding. Add anonymous crossorigin to
SRI-bearing link/script tags lacking it; preserve hashes, scripts, URLs and CSP.
Cookie/login, WebSocket/SSE, workers and unsupported native storage flows fail
closed. HTML/application responses enforce CSP sandbox without allow-same-origin
as well as the iframe sandbox; direct document navigation must not bypass it.
Opaque Origin:null CORS applies only to authorized instance resources, never
EagleIDE APIs. Preserve upstream CSP/frame restrictions and existing HTML runtime
isolation. Compatibility confirmation is an admin attestation after a private
preview, not an automated security certification. Setup and operational limits
are in `static/docs/external-tools.html`.

Tool routing extends the current wiki/IDE/network lifecycle. Do not retain hidden
application iframes after confirmed departure or account changes. Preserve IDE
and notebook buffers, reject stale launches, revalidate suspended/restored views,
and distinguish transient outages from confirmed revocation. The tool frame fills
the available viewport beneath a single compact site banner.
Keep status/save help in its Info disclosure and preserve the mounted frame during
access refreshes, renewals, viewport changes and transient outages. The wider admin
manager separates Applications, Network & access, and Compatibility guide; its
permission descriptions must distinguish HTML forms from HTTP writes without
implying that cookies, native IndexedDB/OPFS or live connections can be enabled. Never clear all
origin storage. The operator manages LXC/network isolation, not EagleIDE.

`tool_storage.py` owns private account/tool localStorage profiles under
`tool_data/storage/`. `app.py` assigns a private stable `tool_storage_id` UUID under
its users lock, retained across sign-ins and removed with account deletion. Never
key profiles by reusable email or expose EagleIDE tokens to the frame. Runtime
compatibility code in `static/js/external-tool-runtime.js` loads before upstream
scripts, disables unavailable File System Access pickers to activate normal file
inputs, and optionally exposes synchronous localStorage with bounded chunked CAS
commits. At most two full storage snapshots/exports are materialized; release
admission on iterator exhaustion and close, including failed/HEAD requests. Native
IndexedDB/OPFS/cookies are still unavailable. Preserve epoch
invalidation after clearing/policy changes, revision conflict detection, visible
unsynced work, and independent project downloads. The shared account storage UI
lives in `external-tools.js`; admin per-user policy lives in `external-tools-admin.js`.
Optional popups/dialogs must be enabled in BOTH the iframe and response CSP;
popups inherit the sandbox, never escape it. Existing registrations retain these
options off until reapproved. `tests/test_tool_storage.py` and
`tests/external_tool_runtime.test.js` cover persistence/quotas/conflicts/chunks.

The optional `tests/external_tools_browser_checks.js` Playwright check uses only
`tests/external_tools_browser_fixture.py`. It checks viewport bounds, rendering,
outage recovery, and a live document/draft beyond its original 90-second lease.
For a public static app build, start the same fixture with `--app-directory` and
run `tests/external_tools_solidcraft_browser_checks.js` to verify a real SolidCraft
release (CAD box, undo/redo, canvas sizing and retention beyond the lease). Never
serve a private source/data folder. The test does not download or install apps.
Set `EAGLE_TOOL_TEST_URL` to the fixture's loopback URL, `EAGLE_TOOL_BROWSER` to an
installed Chromium browser, and `EAGLE_TOOL_SCREENSHOT_DIR` to a scratch folder.

### Frontend

Workspace file and notebook saves use HTTP. The connection controller starts the
initial health/session check immediately and staggers later checks/retries. The
header shows a pending sign-in status until validation and confirmed identity
before class metadata finishes. Restart recovery still gates writes. `/health`
exposes process instance/release headers; temporary account-store failure keeps
the saved cookie. Socket.IO gates execution separately. A busy password queue
returns HTTP 503 with Retry-After and one staggered browser retry.

Classroom reconnects send one acknowledged join per class and socket. The server coalesces presence snapshots per classroom and checks current account and class access before sending to room recipients. Point account lookups copy only the matching record from the account catalog, with the existing file-change invalidation.

`index.html` contains the complete UI markup. Scripts are classic global scripts, not ES modules, and their order is significant. The active order at the end of the page is:

1. `app.js`, then `connection.js` and shared modal/lazy/layout/editor/Markdown/shell helpers.
2. `app-core.js`, which owns the central mutable state and main socket connection.
3. The wiki reader/admin, classroom, notebook, and student dashboard feature scripts. These consume state exposed through `window.EagleIDE`. The feature loader loads the Infra library and teacher controls separately; the complete `wifiSite` editor bundle loads only when opening a project.

`app-core.js` is the active main application script. `state-socket.js` and `app-main.js` are not referenced by `index.html`; editing them alone has no browser effect. The historical `tools/migrate_ux.py` can rebuild `app-core.js` from those fragments, so do not run either migration script as a normal build or formatting step. They can overwrite newer UI work. Interactive wiki calculators live in `wiki-tools.js` with `features/wiki-tools.css`; both are loaded together by `feature-loader.js` only when a tool page is opened.

`static/css/main.css` is the only local stylesheet entry point. It imports tokens, foundations, feature styles, and finally `legacy.css`. Prefer the closest feature file for new rules and preserve the import order. Check desktop, tablet, mobile, light, and dark appearances after layout or token changes.

The shared header stays on one row. `features/site-shell.css` bounds class/file
labels; IDE appearance and teaching commands live in `#ideToolsMenu`. At widths
below 600px, `layout.js` moves the existing language/class controls and secondary
save/presence indicators into that
disclosure and restores them on widening, preserving handlers and selections.
`tests/compact_navigation_browser_checks.cjs` starts the synthetic agenda fixture
and checks header height, hit targets, dropdown bounds, shell tools and navigation
for teachers, students and guests in both themes. Use the existing `EAGLE_LAB_PYTHON`,
`EAGLE_LAB_BROWSER`, `EAGLE_LAB_TEST_ENGINE=webkit` and optional
`EAGLE_LAB_SCREENSHOT_DIR` settings with Playwright available to Node.

The Flask IDE document revalidates and fingerprints local scripts and stylesheet imports from their content. Versioned assets retain their immutable cache policy.

Opening a submission from a roster row or its filename closes the dashboard. The grading row below the topbar returns to the same assignment's Submissions section. Its navigation follows the assignment roster order for all submitted work, including attachments and quiz responses. Submitted originals are read-only. Open test copy creates an editable workspace draft. Show the selected file's playback controls once its protected index confirms recorded edits. Fetch edit frames only on playback or seeking. Score and feedback edits use the reviewed revision. Clearing the code score removes the AI suggestion and preserves quiz credit and feedback. The student API removes teacher-only integrity notes before sending shared feedback.

### Execution Flows

Notebook AI feedback is formative practice without mastery contributions. The teacher
Notebook Responses dashboard exports completion grades through
`/api/teacher/notebook-prompts/csv`: a saved nonempty response earns 100%, a blank
or missing response earns 0%, independently of AI feedback. Exports include the
current class roster and use account `student_id` values (blank if missing), with
percent or numeric 0–100 output. Completion grades are derived at export time;
preserve legacy score/feedback fields on disk. `notebook_practice.py`
registers student submission and teacher read-only notebook-check routes against
the loaded app module. Its durable per-block snapshot/status is protected from
student saves; a bounded 256-job worker uses only the shared AI dispatcher, with
one pending job per student and a 180-second per-prompt resubmission cooldown.
Failed feedback bypasses that cooldown while preserving its submission timestamp.
The private `notebooks/.practice-queue.json` identity journal restores accepted
jobs at startup without an open browser; preserve FIFO order and never put source
in this journal. Background admission waits for dispatcher capacity without
spending generation timeout. Overload pauses/retries remain in the shared
dispatcher. Practice requests run sequentially with minimum start spacing and
one bounded correction for invalid feedback format; exceptions must settle
status instead of leaving stale queued labels.
AI results check submission identity and current enrollment before applying.
A bounded local check rejects blank/comment-only and clearly noncoding attempts
before model admission. The model reviews relevance for remaining code. Prompts
treat all source as untrusted coding data; solution code blocks are rejected.
`ai_notebook_feedback_enabled` (admin AI settings, default true) applies independently
of general `ai_explainer_enabled` and class `ai_enabled`. Feedback evaluates code
quality and assignment fulfillment; topic notes define the primary coding concept
and give reusable reminders without critiquing the submitted attempt.
Student-edited Markdown notes survive later AI
results. Teacher comments remain editable without grading controls.

Notebooks carry an incrementing `revision`; stale saves return HTTP 409 plus the
authorized current notebook. `notebook-sync.js` merges disjoint editable fields
and preserves overlapping local work in recovery tabs. Scoped device drafts cover
offline edits, slow responses, class/account changes, and iPad page suspension;
never apply a stale load/save after its account/class changes. Browser-storage
failure must remain visible. `editLocked` is a student's per-tab padlock, separate
from the fixed Assignments tab and teacher prompt locks. Serialize only source
HTML, never CodeMirror controls, runtime shells/output, or highlight spans.
Only one prompt body is mounted at a time; highlighting and output are bounded.
Notebook resizing uses pointer capture and visualViewport bounds. Inline runners
claim the IDE's shared execution state before emitting, frame split input tokens,
and accept input only from the active notebook block.
Execution workers own stdin echo. Strip INPUT_TOKEN's following protocol newline,
including split CRLF/chunks, without removing the student's prompt spacing.

Notebook photos are bounded, metadata-free static JPEG/PNG files under each
workspace's `images/` folder, at most 1920 pixels per edge and subject to storage
and file-count quotas. Protected previews use current notebook/class access,
including read-only teacher/co-teacher checks. Persist `data-notebook-image`
paths, never tokens, blob URLs, or preview controls. Lazy previews limit parallel
loads and release offscreen/closed image URLs. Removing a photo from a page keeps
the workspace file available in Files; ordinary file deletion remains recoverable
through Trash. Sharing a tab copies referenced photos to the recipient workspace
and checks its quotas rather than granting access to the sender's files.

`connection.js` combines browser online/offline events, the execution socket, and bounded same-origin `/health` probes. Outages keep the editor local and editable, show red page/Shell/file warnings, and block workspace requests and execution. Reconnection saves the retained buffer without reloading its source. Saves are serialized; file opens reject stale account, file, and editor-buffer responses. The close-tab warning applies to an outage or actual unsaved editor/notebook work, so saved connected sessions can exit immediately. No service worker, offline execution, third-party cookies, or browser security-policy relaxation is used. Autocomplete menus pause during outages without changing the saved preference; local indentation and highlighting remain available.

Python and JavaScript runs begin with the Socket.IO `run_code` event. Output returns through `output`, startup is acknowledged by `run_ack`, and completion returns through `finished`. `send_input` and `stop` control the active runner for a socket session.

Run admission is centralized and bounded before a process is created. It enforces global capacity, one active or queued run per authenticated account, constrained guest capacity, start/input rate limits, connection limits, and server memory/disk pressure checks. Excess validated Python, JavaScript, and Step Mode requests enter a bounded in-memory FIFO queue, receive targeted position updates, and are authorized again before promotion. Finished, stopped, failed, disconnected, and administrator-halted runs must release runner/queue state and their admission slot; queued source must never be persisted or exposed in admin status responses.

Assignment AI grading uses a durable background queue sorted by student name for whole-class grading. It processes one submission at a time by default (`EAGLE_ASSIGNMENT_AI_BATCH_SIZE`, bounded by global AI concurrency) so multi-stage beta requests do not compete for a local model and time out; the shared dispatcher remains available to other AI features. Grading JSON contains itemized point deductions, and the server computes the score from those deductions. AI feedback is teacher-only unless the assignment owner enables `shareAiFeedback`; shared browser views use student-facing labels and omit the integrity-review section from the rendered card.
The default legacy grader categorizes deductions as core, objective, execution, or incidental; the saved 1–10 rigor level controls which categories count, caps incidental deductions at two points, and limits no-effort scores. The per-assignment `rubric_beta` mode instead uses only teacher-selected criteria and an explicitly accepted rubric. The `external` mode reuses the selected criteria and validated point rubric but disables the built-in queue. Its owner-only package route exports a system prompt, assignment/rubric, and code keyed only by normalized student email; it excludes stored student names, class/teacher identity, filenames, timestamps, and EagleIDE's generated submission header. Its multipart CSV import requires the exact `student_email,score,feedback` schema and a complete, unique current submission set, then atomically saves scores and feedback. `ASSIGNMENT_GRADING_CRITERIA` in `app.py` supplies the checklist catalog. Rubric generation uses the shared dispatcher and returns an unsaved draft plus a context hash. Accepted plain-text headings use exact criterion labels followed by `(N points)` and a final `Total: N points` line; server validation enforces total/per-criterion budgets and complete selected-criterion evaluation. Description, maximum-score, or checklist changes invalidate acceptance. Queued/running grading settings are fingerprinted so stale results cannot overwrite scores. Browser assignment refreshes preserve unsaved grader drafts. Legacy rigor and automatic deductions never apply to beta or external results.
Each assignment has a stable `createdAt` value for chronological teacher views; legacy records receive a timestamp from their metadata file on first load. The Teacher Dashboard uses a searchable, filterable assignment library beside a workspace with Submissions, Overview, Grading setup, and Manage sections. `teacher-assignments.js` moves the existing bound controls into these sections and groups the create/edit form; mutation handlers remain in `app-core.js` and `assignment-workflow.js`. Grading drafts stay in memory across assignment switches, are scoped to the current authentication context, and are restored only while the saved grading context matches. The dashboard styles live in `features/teacher-assignments.css`. The right-side teacher Assignment tab presents only unlocked assignments from the selected class.

The assignment library and workspace scroll independently. Fresh visits show Unfiled first, collapse named folders, and sort cards newest first within each group. Returning from a submission retains the visit. `assignment_organization.py` stores named, flat class folders and assignment memberships atomically under `assignments/.organization/`, using hashed class filenames and the assignment lock. Only the class owner may organize folders; current CoTeachers may read them. Folder deletion moves work to Unfiled without deleting assignments. Drag-and-drop and the Manage section's folder selector use the same protected endpoint, and stale class/account responses must never repaint the current library.

Finalize grading closes submissions and playback and durably schedules removal of the assignment's history clips and legacy development store within 72 hours. Pending AI grading must finish or be canceled first. Keep submitted versions, quiz answers, scores, feedback, and workspace files. Shared clips stay pinned by other unfinished assignments. Assignment or class deletion releases the associated pins. Creation, copying, class deletion, folder mutations, and finalization share the assignment lock.

`assignment_workflow.py` is registered against the loaded app module and owns assignment file submissions, protected read-only attachment previews, teacher feedback editing, un-submit, and roster accommodation/window routes. Student Resources has collapsed Current/Past cards with personalized deadlines. Private per-class `accommodations[email]` never appear in student class summaries; only that student's effective deadline/note are returned. Extended deadlines skip Saturday/Sunday in the class IANA time zone; `tzdata` supplies zones on hosts without an OS catalog. No-deadline work moves to Past on the ordinary deadline but remains submittable while explicitly unlocked. Weekday submission windows gate files and quizzes equally; an assignment may bypass its class window. Only the class owner manages accommodations/windows/un-submit; class co-teachers may view attachments/history and edit feedback under existing assignment-access checks.

`assignment_development.py` registers clipboard policy and development-history
routes. Class `editor_clipboard` is `allow` (default), `block`, or `outstanding`.
The strictest enrolled-class rule applies across class switches; outstanding means
released work accepting that student's submissions with required files/questions
still missing and attempts remaining. Policy probes share a source-free summary
cache, invalidated by assignment saves. The browser guards code editors, textarea fallback, notebook code,
cut, paste, copy, and dropping text; teacher/admin views remain exempt. This is a
browser deterrent, never an authorship guarantee.

New standard assignments use a single Turn in picker for workspace files or
uploads. Teachers select one or multiple files and In class only or Any time.
Existing quiz-only assignments and Lab Reports retain their rules. Legacy
controlled assignments use the same picker and can still expose the original
Home file and retained recordings. Preserve existing bindings and never
overwrite or recreate the original file.
Move/rename/delete/upload guards and Python worker write guards protect the file
through the student's effective deadline (including accommodations/make-ups and
manual reopen), or indefinitely without a deadline until grading completion.
Recording stops at that effective deadline; ordinary editing/saving may continue.
Protected bindings live in `assignments/.development/index.sqlite3`, outside
workspaces. Each assignment's separate SQLite database stores compressed UTF-16
splices, server receipt/device sample times, and checkpoints every 120 changes.
Unchanged code creates no frames. The browser samples changes once per second,
batches every ten seconds, flushes on save/suspension, and keeps a bounded 2 MB
device retry journal. Batches are idempotent and version checked; resynchronization
and direct file saves are labelled. Large changes use the normal save snapshot.
Playback is teacher/co-teacher only, paged to 120 changes with bounded browser
cache and seek reconstruction from checkpoints. `assignment-workflow.js` shares
one playback controller between the history modal and the submission editor's
review bar. Historical editor frames are read-only and bypass autosave; returning
to submitted code restores its source and paste marks. Pause/dispose on file,
student, or account changes and reject late responses. Follow edits scrolls only
when the changed position leaves the viewport, and can be disabled for reading.
Completion minutes measure first-to-last recorded edits, including idle time,
never active typing time. `tests/assignment_playback_ui.test.js` covers playback,
checkpoint seeks, scrolling, lifecycle races, and save/restore safety.
Limits: 2 MB source, 30 frames /
512 KB request, 100,000 frames / 16 MB compressed history per student-assignment,
and a 512 MB server recording budget checked at most every 30 seconds. Limit or
network failures must remain visible and never prevent saving source. Device
times are untrusted; accept bounded delayed uploads up to seven days old.
Legacy history access and cleanup share `_assignment_lock`; take it before
the workspace provenance lock. Inactive unsubmitted legacy streams expire
after 14 days. Keep legacy submitted recordings until finalization.

Students request an extension for released work with a private reason of up to
500 characters. Only the class owner sees requests and approves, denies, or
changes the requested days. Grants use configured school days and local dismissal.
Positive grants retain the assignment's submission hours. An explicit zero-day
grant bypasses the class window through today's dismissal and preserves a later
deadline. Legacy zero-day requests still revoke a grant. Keep per-student
extension data and reasons out of class-wide payloads.

`workspace_history.py` stores rolling compressed edit frames and immutable
submission clips under `assignments/.workspace-history/`, outside workspaces.
Record changed editor text every two seconds, batch with jitter around 15
seconds, and bound browser retry to 2 MiB. Capture supports text up to 256 KiB.
A bounded writer commits batches independently of workspace saves. Server
timestamps bound the released-assignment clip and retention, while device times
and recorded class schedules supply the playback clock. Rename, move, Trash and
restore retain file identity. Require a current teacher or CoTeacher and the
specific assignment, student, revision and attachment before returning source.
Discard rolling data after 14 days. Preserve pinned submitted ranges until
finalization and distinguish partial recordings. Administrator Trash cleanup
shows rolling/pinned usage. Enforce a 2 GiB total budget, a 1 GiB rolling budget,
64 MiB per workspace, 16 MiB per file, and a free disk floor. Apply the same
retention policy to any operator-managed backups of this private store.
Use rollback journaling on SQLite versions older than 3.51.3.
`EAGLE_WORKSPACE_HISTORY_ENABLED=0` pauses new
capture while preserving replay and scheduled cleanup.

`file-provenance.js` tracks paste events in the student's text editor without
student-facing indicators. `file_provenance.py` stores bounded UTF-16 ranges and
content hashes in private `file_provenance/<workspace>/` sidecars outside student
workspace roots. File saves, moves/Trash/restore, and immutable submitted files
preserve provenance. Teacher previews and the submission editor highlight these
ranges; a locally saved assignment-menu toggle hides highlights and roster flags
for presentations. Public/student submission payloads omit this metadata. This
is an observed paste signal, not proof of outside authorship, AI use, or misconduct;
browser telemetry can be inspected/evaded and does not cover direct attachments,
changes outside the IDE, or historical files. Do not inspect unrelated clipboard
content. Never send pasted content separately or put it into source-file markup.

Written responses can be graded by question across the class using 0/half/full
credit or fractional manual scores. Both manual grading endpoints share locked,
range-checked server updates; browser requests carry the submission revision to
reject stale scores. AI question results reload under that lock and check the
question and submission revision before applying; manual overrides take priority.
Student answers are canonicalized and duplicate/unknown
question IDs and client-supplied scoring fields cannot influence quiz scores.
The reference pane keeps its contents toolbar and a bounded, collapsible current
class agenda above the article. Load the shared lesson-plan renderer before the
wiki reader, guard late class/article responses, and preserve an open reference
article during background home refreshes.
Programmatic main-editor source loads clear CodeMirror history so Undo cannot
restore another file/account's source. Draft saves preserve edits made while the
request is pending, and late teacher submission opens obey the editor/auth guards.

Teacher assignment list responses omit submission source and carry `hasGradableFiles`; opening a file fetches its content separately. Student dashboard source excerpts are capped at 4,000 characters, while protected file previews retain their individual size limits. Keep list rendering and queue/navigation eligibility compatible with these metadata responses.

Attachments of any type are copied into protected class/assignment/student/revision folders (20 files, 25 MiB combined; direct uploads remain subject to the existing 16 MiB HTTP request limit). Python/JavaScript sources have a 2 MiB individual limit and are the only files passed to AI grading. Unsupported attachments download with an attachment disposition and `nosniff`. Stage files outside `_assignment_lock`, then recheck access, deadlines, and attempts inside the lock before publishing the immutable revision. Retry keys recover the original receipt within the retained revisions. Quiz resubmissions also snapshot the associated files. AI results check revision identity before applying. Un-submit retains evidence and restores one consumed attempt. History finalization removes exclusive recorded frames and preserves frames still referenced by another assignment. Assignment event and grading refreshes can request only the affected assignment IDs.

Rubric generation uses a compact array JSON schema passed through the dispatcher (`response_schema`) and server-side text formatting, with one bounded correction attempt for invalid model output. Each generated criterion has one expectation of at most 120 characters, with shared partial/no-credit rules; generated drafts are capped at 4,000 characters while teacher edits retain the 12,000-character limit. Creation sends only the saved description, maximum, selected criteria, and prompting/schema, never submissions or browser editor context. Generated point weights are proportionally apportioned to the exact maximum using integer largest remainders; invalid weights remain rejected. Normalization applies only to generated drafts, never teacher acceptance or grading. Valid older structured/string rubric responses remain supported with strict totals. Beta grading verifies coverage/budgets, derives deductions and totals, and rejects copied expectations, generic placeholders, or unsupported full-credit claims. Every ordered result must include concrete source evidence, including full-credit results; scoring uses proportional best-fit judgment and reserves zero for absent or fundamentally incorrect requirements. Small requests use one ordered earned-credit response. Broad rubrics or long submissions inspect every source character in line-labelled evidence chunks, then grade at most six criteria per response and combine validated earned credit server-side; no source truncation is permitted. Each stage gets one bounded correction attempt, and cancellation is checked between stages. Only creation/beta grading opt into `ai_rubric_context_tokens` (admin AI settings, default 16,384, bounded 2,048–65,536). Model context uses a conservative UTF-8-aware token estimate with separate response/template headroom; serialized HTTP bytes have an independent 2 MiB safeguard. Smaller requests allocate less context. Oversized single stages warn without score/rubric mutation. Legacy grading and other AI context defaults remain unchanged. Checklist `rigorLevel` values organize a single-column browser list into four guidance groups without affecting scoring. Generation failures return JSON with `errorCode`, `requestId`, and allowlisted diagnostics; rejected attempts log controlled validation reasons without prompts, code, credentials, or raw output. Invalid output is HTTP 422 (not 502). The browser reports status, endpoint, context/request size diagnostics, and guidance for non-JSON application/proxy responses, including settings-save failures.

- Python: `Runner` writes a temporary script, launches `sandbox_worker.py`, reserves the configured per-run memory, restricts filesystem access to the user's root, and applies import, CPU, process, memory, file, file descriptor, wall-time, write-budget, and output limits. `sandbox_policy.py` permits standard-library, reviewed chart-dependency, and student-workspace imports while keeping process/network/FFI modules locked. On Linux, `sandbox_containment.py` applies Landlock before enabling SQLite, Inspect, NumPy, or Matplotlib. Matplotlib's reviewed `mpl_toolkits` namespace enables static 3D projections without adding a native/browser GUI. `plt.show()` uses Agg and writes uniquely indexed PNG artifacts beside the Python source file, retaining at most 20 per source; new images are announced through `run_artifacts`. Before execution, the worker performs bounded, non-blocking educational checks for protected/private member access; a trusted trace callback checks supported parameter and return annotations at runtime without evaluating student annotations. These checks emit capped `[Warning]` lines and never reject or stop a run. Student tracebacks retain source names and line numbers but redact server and sandbox paths.
- Python Step Mode: `trace_code` uses `TraceRunner` and the same execution admission, authentication, resource limits, module policy, workspace boundary, and `sandbox_worker.py` process as ordinary Python runs. `trace_support.py` records bounded student-file line/call/return/input/exception events with safe value serialization, deterministic AST narration, defined-item metadata, and recorded custom-call boundaries. Imported-module frames remain outside the trace. Trace payloads are framed separately from student output and chunked for Socket.IO delivery. Playback, step-over, and autoplay are browser-side, so navigation never re-executes code or requests captured input again; calls that raised exceptions cannot be stepped over.
- JavaScript: `JsRunner` invokes `js_worker.js` in Node with a restricted `vm` context, a 384 MB V8 heap, a separate 1.5 GB POSIX virtual-address ceiling for V8 startup/native overhead, and CPU, process, wall-time, and output controls. Student globals and I/O wrappers use the VM's own realm; host functions, Errors, and Timeout objects must never be returned. Dynamic imports are denied with a realm-created Error (the VM-module flag is needed to invoke the deny hook); timers return numeric handles and callback/microtask execution is bounded. Node's VM remains defense in depth, not an OS security boundary. Windows Python venv workers launch the actual interpreter directly with only the trusted venv package path so the redirector cannot exceed the one-process Job Object limit.
- Operating-system containment: POSIX runners use process groups, resource limits, lower priority, and per-worker Landlock for native Python modules; Windows runners are assigned to kill-on-close Job Objects with CPU, memory, and active-process limits but native modules fail closed because Landlock is unavailable.
- HTML/CSS: `/api/html-runtime/*` serves files from the user's live workspace. JavaScript is enabled only through an operator-attested, cross-site preview origin; otherwise the preview applies `script-src 'none'` and safely renders HTML/CSS only. See `docs/HARDENING_AND_PERFORMANCE.md`.
- Interactive input: `INPUT_TOKEN` must remain identical in `app.py`, `sandbox_worker.py`, and the browser runtime.

Do not weaken path validation, sandbox restrictions, CSP, resource limits, or process cleanup to make a feature easier to implement. Treat execution code as a security boundary, not just application logic.

## Data and Persistence

Full deployment recovery is owned by `backup_archive.py` (fixed data inventory,
streamed checksums, staged SQLite recovery and journaled replacement),
`backup_runtime.py` (out-of-process Linux/Windows suspension and crash watchdog),
and `server_backups.py` (admin routes, schedule, inventory, exam-time protection).
`start.sh` executes `server_launcher.py`, a store-free foreground supervisor.
Its application process group owns the interactive terminal; the supervisor stays
running during backup SIGSTOP/SIGCONT and forwards service-manager signals.
Backup workers/watchdogs start separate sessions so keyboard signals cannot kill
both the paused application's recovery helpers. Keep this foreground ownership.
Read-only source preflight runs in the manager thread before standby or exam
pauses; the frozen worker validates again to reject changes after preflight.
Format-3 archives stage every payload under a neutral `objects/<12-digit ID>`;
the manifest retains exact original logical paths, directories, sizes and hashes.
Never use a student filename as a staging or ZIP payload filename. Case/Unicode
differences and POSIX-only names are valid archive data. Validate exact logical
namespaces and source mappings before standby, and recheck the frozen inventory.
`backup_paths.py` probes the actual restore volume using empty private entries,
tracking file/directory identities and normalization before extracting or replacing
live stores. Incompatible restores stop with complete private diagnostics and
retain current accounts/work. Do not merge, rename or sanitize original names.
Formats 1 and 2 remain readable through their original payload mappings.
Archives preserve links strictly below real `user_files/<account>/`
directories as inert path/source-path/target/kind metadata. Never follow them or
recreate them on restore. Checksummed `user_files/.server-backup-links.json`
retains current and previously restored records across subsequent backups.
Workspace/account roots and links in
other data roots still fail closed. Restore cleanup may unlink old workspace
links after validating their parent tree; never visit their targets.
Private per-archive `.links.json` sidecars and admin-only paged/searchable warning
logs expose exact paths/targets across hundreds of account folders. Ordinary
inventory/public standby must never embed those records. Reports have a 32 MiB
explicit bound, pages cap at 100 records / 256 KiB, and no account-count cutoff.
Preparation failures are polled without needing an overlay.
Filename compatibility/source reports use private `.paths.json` sidecars,
`.last-path-errors.json`, and admin-only paged/searchable reports. Restore failures
write `backups/.restore-path-conflicts.json` before publication. These records
never enter public standby. Native SQLite recovery uses unique neutral temporary
directories, including legacy restores; never borrow a `.snapshot` data filename.
`app.py` acquires the deployment lock and restores BEFORE any configuration/store
imports; preserve this ordering. The public Node front uses
`lab_gateway/backup-standby.mjs` and private `.status.json` to serve standby while
Python is suspended. Non-path deployments use `backup-front.mjs`. Both public
listeners must gate all HTTP and upgraded/proxy connections during maintenance.
`static/backup-standby.js` keeps unsaved drafts mounted; lazy `admin-backups.js`
shows private metadata only. Never introduce an archive download/upload route.

`backups/` is private runtime data, never an archive source or Git content.
`.server-backups.json` retains the schedule; `.server-deployment.json` retains
allowlisted deployment settings after migration. Restore accepts `restore.zip`
or literal `restore`, replaces the fixed data roots, and archives successful input
as `restored <UTC timestamp> <id>.zip`. Only compatible backup-format versions are
accepted; bump the version and implement an explicit migration for incompatible
storage schemas. Add every new persistence root/environment override to the
archive inventory. Whole-server capture includes bookmarks and recovery history,
unlike portable wiki exports. Never restore executable code or arbitrary paths.

Verification: `python -m unittest tests.test_backup_paths tests.test_server_backups tests.test_backup_workspace_links tests.test_backup_runtime tests.test_backup_launcher`
and `node --test tests/backup_front.test.js`. The opt-in
`tests/server_backups_browser_checks.mjs` starts the synthetic fixture with
`--server-backups` and uses existing EAGLE_LAB_* and EAGLE_PLAYWRIGHT_MODULE
settings. It exercises real OS suspension, blocked mutations, standby, draft
retention, estimates, protected deletion and narrow layouts; never target live
data. Operator scope and disaster recovery are in `static/docs/server-backups.html`.
The Linux launcher test uses a temporary deployment and interactive Bash PTY,
the actual `start.sh` and a setup-only-prepared `.venv`. It checks dangling-link
rejection before standby, exact private diagnostics, two verified ZIPs, foreground
ownership and Ctrl+C cleanup. CI prepares that venv before the full suite.
`test_backup_workspace_links.py` verifies 128 accounts and 384 links, all source
account/work bytes, SQLite integrity, restored administrator/teacher/student
access and disabled-account state, metadata carry-forward, v1 compatibility,
malformed-report rejection, private log pagination and unchanged outside targets.
The browser walkthrough seeds the same report scale and checks every log page
and a last-account search on desktop/narrow light/dark layouts.
`tests/backup_cross_platform_fixture.py` writes real Linux-generated archives
with 128 accounts, case-only files/directories, Unicode/normalization, POSIX-only
and raw-byte names, and inert links. CI restores them on Linux and passes the same
synthetic archives to Windows: compatible formats 1/2/3 restore all data; an
unrepresentable format-3 archive must refuse without changing live accounts/work.
`tests/test_backup_paths.py` adds native destination, hostile index, complete
source-overlap reporting, temporary-name collision and publication-failure checks.

CSV reads return metadata followed by `workspace_data.py` pages of at most 50
records and 40 columns, with a 512 KB page-content budget and 256 KB record cap.
Edits stream through a temporary file with version checks, quota enforcement,
and atomic replacement; keep byte-offset remapping and quoted newline handling.
JSON files use the normal bounded text editor plus a lazy tree for files up to
1 MB. Python's reviewed `json` module works with workspace files. Admin Python
execution time is `python_execution_timeout_seconds` (default 30, range 1–300),
sampled when a Python/Step Mode worker starts. JavaScript limits stay separate.
Per-core CPU counters are sampled only while the admin performance menu is
visible; no background collector or persistent history is created.

Checked-in seed/reference data is limited to files such as `challenges.csv` and `exception_help.csv`. Normal application use creates local state including:

- `config.txt` and `.admin_key`
- `users.json`, `classes.json`, and `skills.json`
- `assignments/` (assignment metadata), `assignment_submissions/` (class/assignment
  submission files that do not count against teacher workspace quotas), `notebooks/`,
  `user_files/`, and `sandboxes/`; each user workspace
  has a protected visible `Trash/` folder and private `.eagleide/trash.json`
  restore metadata. Ordinary file-browser and teacher-audit deletes move items to
  Trash and top-level items restore to their original paths. Age expiry is
  administered by data_cleanup; startup and file-tree access never purge Trash.
- `lesson_plans/` (weekly plans, class-source mappings, and revocable public-link tokens)
- `background_assets/` (administrator IDE/home backgrounds and per-class home backgrounds)
- `wiki_data/` (SQLite catalog, Markdown, media, drafts, and revisions) and `wiki_backups/`
- `network_data/` (class access, lab assignments/progress, and per-account saved topologies and Wi-Fi sites)
- `lab_data/` (atomic native The Lab catalog plus its local Fernet key) and
  `assignments/.lab-reports/` (hashed-account, revisioned report drafts)
- `challenge_scores.json` and `leaderboard.csv`
- `classroom_events.json` and `classroom_signals.json`
- `group_projects/` (private group membership, project files, and bounded recovery)
- server/sign-in event JSON files and `server.log`
- `cleanup_data/cleanup.sqlite3` (private policy, observation clocks, permanent deletion ledger)

Treat all of these as runtime data, not source fixtures. Do not delete, reset, commit, or hand-edit them unless the task explicitly concerns persistence or recovery. Some runtime files are not currently listed in `.gitignore`, so always inspect `git status` before finishing.

Persistence helpers generally use a lock plus write-to-temporary-file and replace. Follow that pattern for shared JSON state. Validate all user-relative paths with the existing path helpers and keep per-user storage inside `USER_FILES_DIR`.

Wiki content is runtime data. `WikiStore` owns its SQLite connections and file layout; use its methods instead of hand-editing the database or media directories. Portable restores intentionally exclude bookmarks, preserve live bookmarks, validate archive paths/checksums, and make a pre-restore backup. `EAGLEIDE_WIKI_DATA_DIR` and `EAGLEIDE_WIKI_BACKUP_DIR` can isolate these paths for deployment or testing.

`wiki_history.py` stores a private SQLite audit and content-addressed immutable
files under `WIKI_BACKUP_DIR/history/`, outside the replaceable wiki root. If the
backup directory is inside the wiki root, history uses its sibling
`.<wiki directory name>-history/`. Each authoring mutation (including draft
autosave, media deletion, and restore) captures the state before the edit under
the wiki write lock; chunk transport alone creates no milestone. Upload sessions
belong to their originating editor; only administrators may upload restores.
Milestone expiry is administered by data_cleanup and starts disabled. The
suggested enabled age is 14 days; shared blobs remain until their last retained
reference expires. Standalone WikiHistory callers retain the legacy seven-day
default unless they supply the app's retention provider. The
20 GiB file/manifest budget rejects new edits when full rather than discarding
unexpired milestones. The audit retains actor/action/target/status without
source or credentials and survives rollback and milestone expiry. Whole-wiki
rollback is admin-only, preserves live bookmarks/analytics/class features where
their nodes still exist, and advances the public catalog version. Back up this
history directory separately from portable wiki exports. `tests/test_wiki_history.py`,
`tests/test_wiki_manager.py`, and `tests/wiki_manager_ui.test.js` cover these paths.
Optional `tests/wiki_manager_browser_checks.js` uses the isolated agenda fixture
and its existing environment variables to check staff creation, manager editing,
admin rollback, account controls, IDE execution, themes and Home scroll chaining.

Infra Sim scenarios and guided labs are source data in `wifi_scenarios.py`, `wifi_starter_labs.py`, and `wifi_guided_labs.py`. Use `NetworkStore` for bounded revision-checked project storage under `EAGLEIDE_NETWORK_DATA_DIR`.

## Where to Make Changes

- Accounts, classes, files, assignments, quizzes, mastery, admin, AI, or core API behavior: `app.py` plus the matching section of `app-core.js`. Keep the Trash root protected, use the locked metadata helpers for restore records, and preserve the distinction between recoverable active-workspace deletion and permanent deletion inside Trash.
- Infra Sim rack slots, front/rear patch routes, the 90 m building Ethernet limit, and the cost/UPS catalog are validated or defined in `wifi_cabling.py`. Existing saved runs longer than 90 m can load and shorten. Floor-plan routing selects a rear patch panel port or a supported direct fiber/WAN port. A front patch closes each independent circuit, passing PoE and VLANs. Rack parts use built-in electrical draw plus supplied PoE for the UPS runtime estimate. Radio plans use a fixed US channel catalog in `wifi_site_network.py` and `wifi-site-model.js`. The worker, probe, and client link model share the same teaching penalty for overlapping in-use channels.
- Infra Sim permissions and storage: `network_features.py`, `network_store.py`, and `wifi_lab_features.py`. Landing-page navigation belongs in `infra-sim.js` and `features/infra-sim.css`; teacher controls belong in `lab-infra-settings.js`. Do not add a separate Network Sim navigation or dashboard entry.
- Infra Sim editing is lazy loaded through `feature-loader.js`. Keep the version 13 project schema in `network_store.py` and geometry in meters. Save revisions are serialized per account using bounded lock sharding. The browser probe and worker share `wifi-site-model.js`. Keep backing canvases sized to the viewport or to a single tile. The camera, grid, and label collision index in `wifi-site-view.js` are independent of site extents. Preview object moves in the scene frame and commit geometry only on drop. In dense plans, place overview labels first so they get priority at Fit Site. The saved `floor_locked` flag protects architectural layers in the editor, including undo and in-flight background imports. Network objects and view controls stay available. Site editor styles belong in `features/wifi-site.css`.
- Infra Sim design layers use `wifi-site-design.js` for symbol geometry and enclosed faces and `wifi_site_design.py` for save validation. Site schema version 11 adds hospital beds, operating tables, CT scanners, ambulances, helipads, and diesel generators. Surface fills are visual only; the probe and heatmap use the same tree and car loss model. PDF export prepares grid-free artwork and print annotations offscreen in `wifi-site-export.js`. `wifi_site_pdf.py` builds three diagram sheets from the same floor plan with vector labels, cable references, a scale, and the account-derived author. Tabloid appendix sheets hold the cable schedule and device inventory, with continuation pages as needed. Coverage sheets use powered radios on both bands and the same radio interference and camera models as the editor. Rack elevation sheets follow the schedules, one per rack. The bill of materials is the last sheet.
- Infra Sim derives PoE and usable wired links in `wifi-cabling-model.js`. Client association and the map use the same SSID and radio filters. The client model traverses VLAN-enabled ports, assigns dynamic leases in memory, and runs routed ping requests through the firewall. Static reservations and configuration live in the project schema. Schema version 13 adds rack server service VMs, validated against the catalog in `wifi_site_network.py`. VMs share their host NIC and have independent VLANs and addresses. Client service discovery uses the packet model's VLAN and firewall routes. Keep animation timing independent of modeled latency. Optional per-port switch limits, per-client per-SSID AP limits, and per-VLAN routed-flow limits are saved in the network schema. Zero or a missing entry means unlimited. The client graph applies these limits to connection throughput without changing RF signal or packet latency. Rack compacting is a view preference and preserves physical U numbers and port positions for PDF elevations. Residential routers bridge an untagged LAN and one shared SSID, with local power, 100 Mb/s links, and IP-only firewall rules. The same radio source drives association, probing, coverage, and PDF export. TVs and consoles prefer a live Ethernet link and fall back to Wi-Fi. Speakers and wall-mounted light switches use Wi-Fi only. Wired clients include PoE cameras (12 W), VoIP phones (7 W), POS terminals, and copy machines. Cameras have a directional ceiling footprint with an independent view toggle. The selected camera’s aim handle previews changes in the scene and saves a single angle on drop. The None door material cuts a visible gap and adds no RF loss. The coffee shop, house, and high school scenario starters include meter-scaled furnished plans and omit all network equipment.
- Wi-Fi cabling uses the equipment/ISP catalog from `wifi_cabling.py` through network bootstrap. Browser checks guide routing, while the same port, wall, spacing, and capacity rules are enforced by the server on save. The coverage worker and probe receive wired APs plus at most the currently selected preview AP.
- Wi-Fi openings stay anchored to their walls and feed both coverage paths. Background images are bounded JPEG references embedded in the private site document; the browser normalizes imports and the server verifies the decoded image and dimensions.
- Native PVE lab enrollment/access: `eagle_lab_features.py` and `eagle_lab_store.py`; continuous report draft validation/storage: `lab_reports.py`; assignment-type normalization/scoring: `app.py`; browser section/report overlay: `eagle-lab.js` and `features/eagle-lab.css`.
- Raise hand, classroom questions, file sharing, or teacher audit: `classroom_features.py`, `classroom-signals.js`, and/or `classroom-files.js`.
- Notebook prompts and student notes: notebook helpers/routes in `app.py`, `student-notebook.js`, and `features/student-notebook.css`.
- Student mastery dashboard: mastery routes in `app.py`, `student-dashboard.js`, and `features/student-dashboard.css`.
- Weekly lesson plans: `lesson_plan_features.py`, `lesson_plan_store.py`, `lesson-plans.js`, `lesson-plan-renderer.js`, `lesson-plan-public.js`, `lesson_plan_public.html`, and `features/lesson-plans.css`.
- Agenda media and file snapshots: `lesson_plan_resources.py` keeps immutable files outside workspaces under `lesson_plans/assets/<class hash>/<week>/`. Images are metadata-free JPEG/PNG, resized to 1920 pixels, at most 5 MB each; files are supported IDE text formats capped at 2 MB. Enforce 100 resources / 25 MB per week and 100 MB per source class. Unpublished assets require teacher access. Public directory resources require a current reference in a published current/past plan; private notes never authorize public reads. Existing member/share image reads and future print tickets retain their authorization. Enrolled file opens copy into Home without overwriting and enforce current IDE access and workspace quotas. Guests and classless students open immutable published code as temporary IDE drafts through `public_lessons.py`. Authenticated saved-file handoff retains only an account-bound, short-lived pending path in sessionStorage. Publishing removes unlinked snapshots while retaining student copies. Source-linked sections use their own membership to read source-class media; assignments remain class-specific. Class deletion purges its media.
- The lesson-plan editor shows one weekday with a live student preview, retained in-memory drafts scoped to teacher session/class/week, and version-checked publishing that preserves edits made during a request. `wiki_links` supports page/section targets with legacy `wiki_node_ids` migration; ordinary Markdown wiki links become inline tiles. Day colors are translucent. The shared renderer powers home, public/print, and the current-day reference agenda, with bounded image loading/cache and object-URL cleanup. Personalized due indicators use the existing assignment deadline calculation and never expose class accommodation maps. Featured wiki changes retain owner-only authorization. `tests/test_lesson_plan_resources.py` covers media/copy/deadline authorization. For optional browser verification start `tests/lesson_plan_browser_fixture.py`, set `EAGLE_AGENDA_TEST_URL` to its loopback URL and `EAGLE_AGENDA_BROWSER` to Chromium, then run `node tests/lesson_plan_browser_checks.js` with Playwright available; `EAGLE_AGENDA_SCREENSHOTS` selects a scratch screenshot folder. All fixture data is temporary.
- Wiki catalog/search/assets/backup or HTTP authorization: `wiki_store.py` and `wiki_features.py`; reader/teacher actions: `wiki-reader.js`; admin authoring: `wiki-admin.js`; visuals: `features/wiki.css`.
- `lesson_plan_pdf.py` uses pinned ReportLab and Matplotlib's bundled DejaVu fonts to export the selected published week for every currently authorized teacher/CoTeacher class, including separate sections sharing a plan source. It never fetches remote media. Keep two global/one per-account export admission, class/text/image/output/page/time limits, fresh access checks, landscape pagination, and repeated class/day headings. `tests/test_lesson_plan_pdf.py` checks pagination and limits. Agenda images use a keyboard-accessible dismissible popout in the shared renderer.
- Wiki contents load from the public catalog independently of personalized home metadata. Deduplicate in-flight reads, retain the catalog across account/class changes, abort superseded metadata, and bound network timeouts/retries. `/api/wiki/home?include_tree=0` omits the duplicate tree; private metadata must use `Cache-Control: private, no-store`. Empty, loading, and failed contents have distinct UI states with explicit retry. Extra-large article/reference text is 28px; migrate saved 20px preferences. `tests/wiki_loading_ui.test.js` and optional `tests/wiki_account_browser_checks.js` (same isolated agenda fixture) cover initial-load races, retry, and account layouts.
- Shared account cards and responsive grids live in `features/account-settings.css`. Teacher/student/admin Account panes contain external tool storage controls; keep the storage dialog above its parent settings modal and preserve existing profile/password handlers and account-scoped editor previews.
- Editor initialization or teacher stream editor: `editor-init.js`; predictable Enter indentation and folding: `editor-behavior.js`; most run/open/save behavior remains in `app-core.js`. CodeMirror folding uses the pinned CDN fold addons loaded by `index.html`. Validate the caret and selection anchor against the same stream snapshot using UTF-16 columns. The viewer remains scoped to the selected class and session; draw selection without taking focus and preserve independent scrolling unless the student enables Follow teacher. Stop the broadcast before opening a private group file from the teacher dashboard.
- The Edit dropdown lives in `editor-edit-menu.js` and `features/editor.css`. Find locks editor input while keeping scrolling available. Programmatic clipboard actions honor classroom policy, and menu paste uses the same provenance path as keyboard paste. The editor's duplicate request sends a snapshot of the current buffer and paste ranges to the existing workspace duplicate route. It allocates a separate `-copy` file in the same folder.
- Workspace Markdown uses the same source editor and save path in personal and
  group files. The reading view renders bounded, sanitized HTML without remote
  images or embedded content. Notebook transfers are explicit copies and must
  preserve editing locks and class/account boundaries. Keep the stream out of
  the Files layout and hide it until an editor file is open.
- Workspace orientation and viewport sizing: `layout.js`; pointer/keyboard splitters and per-orientation sizes: `app-core.js`. Vertical (side-by-side) is the default; horizontal puts the editor above Shell/Resources and uses a right-hand file-action rail. Orientation and each layout's sizes persist in localStorage. Keep collapse/view controls and splitter ARIA axes working in both orientations.
- Editor occurrences, local lexical diagnostics, delimiter shading, block guides, and caret-line visuals: `editor-feedback.js` and `features/editor.css`. Feedback is bounded, debounced, and browser-local; no student code is sent or executed. Undefined-name hints are advisory Python/JavaScript checks, not full scope analysis. The removed indent-guide toggle must not be restored; guides follow actual blocks. Insert overwrite is disabled in the editable editor (including its textarea fallback), while Shift+Insert keeps paste.
- Autocomplete analysis, popup lifecycle, import/from-module suggestions, and user-symbol inference: `autocomplete.js`; editable Python member help belongs in `autocomplete_metadata.csv`, while the effective import-module list comes from `sandbox_policy.py` through the read-only catalog API in `app.py`.
- Completion placement uses fixed positioning with CodeMirror window coordinates
  and visualViewport bounds (including keyboard/zoom offsets). Keep both list and
  details scrollable when constrained. Shared blurred surfaces need a nearly
  opaque fallback and must respect reduced transparency for every account role.
- Workspace profiles in `editor-appearance.js` scope matching tones to
  editor/Files, Shell and Resources panels. Custom dark/light background overrides
  apply only to editors. Preserve the existing preference schema and keep the
  backend `EDITOR_COLOR_SCHEMES` allowlist synchronized. Legacy profiles use the
  September 21 Monokai/default token categories with contrast correction;
  `eagleLegacyColors` disables added semantic tokens without changing source or
  undo history. Python/JavaScript dotted members get bounded depth styles through
  balanced indexing/calls (quoted keys and argument dots do not add depth); never
  classify strings/comments or run student code. Palette changes must not restart
  mode tokenization on ordinary context refreshes. The optional
  `tests/editor_polish_browser_checks.js` uses the isolated agenda fixture with
  `--mock-ai` and existing EAGLE_AGENDA variables; all five account roles, three
  viewport sizes, profile previews/persistence and class streaming are covered.
- `features/workspace-themes.css` scopes inherited prose, link, placeholder,
  semantic Shell/status colors, and rendered Markdown syntax to the three
  workspace panels, independently of page mode. Never recolor the public wiki or
  admin dialogs through a profile. `tests/workspace_themes_browser_checks.js`
  uses the same isolated fixture and checks actual rendered contrast across all
  profiles in both page modes, indexed Python/f-string/JavaScript tokens, and
  persistence. Keep default and overridden editor backgrounds independent from
  workspace prose/code colors. Palette descriptions/credits are in
  `static/docs/workspace-colors.html`.
- `selectTeacherClass` stops the old class stream and cancels pending flushes
  before changing identity/rooms. Never automatically enable streaming for the
  new class. Keep the wider class selector bounded on narrow screens.
- Editor color controls live in every role's Account settings. `editor-appearance.js` owns named light/dark palettes, per-mode custom backgrounds, contrast adjustment, and noneditable CodeMirror previews. `/api/auth/editor-preferences` stores student/teacher preferences in their user record and administrator preferences in config; never accept a client-supplied account identity. Local caches are account-scoped, and late loads/saves must not repaint a different account. The CodeMirror init hook also handles notebook editors and releases measurement listeners when editors are removed. Reserve three gutter digits and remeasure on digit boundaries, resize/unhide, and font loading without refreshing on ordinary edits. Page-theme changes must preserve explicitly selected editor schemes. Python logical declarations and balanced function signatures in `autocomplete.js` are shared with advisory hints; annotation-only/dataclass fields are bindings.
- Virtual shell parsing: `shell-commands.js`; it must call workspace APIs and must never expose an operating-system shell.
- DOM structure or third-party CDN versions: `index.html`.
- Theme values: `tokens.css`; reusable UI primitives: `components.css`; feature visuals: the matching `features/*.css` file.
- Defaults exposed through `/api/config`: update `config.py` and the fallback `DEFAULT_CONFIG` in `app.py` together.
- Python execution policy: `sandbox_policy.py`, `sandbox_containment.py`, `sandbox_worker.py`, and the `Runner`/admission integration in `app.py`. Keep native modules fail-closed without active Landlock.

When a feature crosses the browser/server boundary, trace and update the full path: DOM element, event binding, request or socket payload, server validation, persistence, response/event, and render state.

## Setup and Startup

Linux LXC (recommended):

```bash
./start.sh
```

The launcher installs supported Debian/Ubuntu or Fedora system prerequisites
when authorized, creates an isolated `.venv`, installs pinned binary wheels
with required hashes when the requirements or lock files change, verifies package provenance/versions, reports
Landlock status, validates Node.js 18+, and executes the `server_launcher.py`
foreground supervisor with the venv interpreter. `EAGLEIDE_SETUP_ONLY=1 ./start.sh` performs setup without starting
the server. Landlock must be enabled on the container host and cannot be
enabled by the launcher.

Manual Linux/macOS development:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --require-hashes --only-binary=:all: -r requirements-bootstrap.lock
python -m pip install --require-hashes --only-binary=:all: -r requirements.lock
HOST=127.0.0.1 PORT=8000 python server_launcher.py
```

Windows PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --require-hashes --only-binary=:all: -r requirements-bootstrap.lock
python -m pip install --require-hashes --only-binary=:all: -r requirements.lock
$env:HOST = "127.0.0.1"
$env:PORT = "8000"
python app.py
```

`app.py` performs admin credential setup during import. On a fresh non-interactive environment, pre-seed `config.txt` and `.admin_key` before starting:

```python
import json
import os
from pathlib import Path
import getpass
from cryptography.fernet import Fernet
from credential_security import hash_admin_password, ADMIN_HASH_SCHEME
from config import DEFAULT_CONFIG

base = Path(".")
key = Fernet.generate_key()
(base / ".admin_key").write_bytes(key)
os.chmod(base / ".admin_key", 0o600)
password = getpass.getpass("New private administrator password: ")
if not password:
    raise ValueError("An explicit password is required")
config = {
    **DEFAULT_CONFIG,
    "admin_email": "admin@eagleide.local",
    "admin_password_hash": hash_admin_password(password),
    "admin_password_scheme": ADMIN_HASH_SCHEME,
}
(base / "config.txt").write_text(json.dumps(config, indent=2), encoding="utf-8")
os.chmod(base / "config.txt", 0o600)
```

Both generated credential files must remain uncommitted. Existing encrypted administrator credentials migrate atomically at startup without changing the password; keep a private configuration/key backup before upgrading. No checked-in administrator password is accepted by default.

## Security controls and maintenance

`data_cleanup.py` owns the admin-only `/api/admin/cleanup`, `/policy` and `/run`
routes. The master switch and all ten type switches default off; manual runs
apply saved retention ages too. `cleanup_store.py` retains private policy,
successful account-deletion timestamps, first-observation grace periods and
permanent deletion receipts under `cleanup_data/` (override
`EAGLEIDE_CLEANUP_DATA_DIR`). Never expose or expire this ledger. File names and
paths are intentionally retained admin-only; never copy deleted contents into it.
Every physical unlink must commit a planned receipt first and record its outcome.
Ledger failure stops further deletes. No arbitrary cleanup path API is allowed.

Use existing store locks, strict readable ownership stores, and unresolved-path
link/containment checks before deleting. Disabled/recreated accounts are live;
old orphan data receives a fresh grace period. Account saves check the manager's
busy identity/workspace guard while a deleted account is purged. Preserve current
classroom and shared/peer-owned content; this is not universal identity erasure.
Known runtime disposal and byte/count quotas remain independent. `WikiHistory`
must use the retention provider and only the cleanup worker may age-prune its
managed files, so ordinary edits cannot bypass the permanent receipt ledger.

The lazy `static/js/admin-cleanup.js` integrates through Admin Settings and
`EagleIDE.getContext()`, never browser credential/history storage. Guard stale
account/load responses and preserve a draft's original policy revision during
polling. Tests: `tests/test_data_cleanup.py`, `tests/admin_cleanup_ui.test.js`.
For opt-in Playwright checks, run `tests/lesson_plan_browser_fixture.py` with
`EAGLE_CLEANUP_BROWSER_FIXTURE=1`, then `tests/data_cleanup_browser_checks.js`
using the existing `EAGLE_AGENDA_TEST_URL`, `EAGLE_AGENDA_BROWSER` and optional
private `EAGLE_AGENDA_SCREENSHOTS` variables. Never target production. Operator
scope/defaults/deployment are in `static/docs/data-cleanup.html`.

`security_controls.py` owns explicit proxy trust, bounded attempt windows and access-token lifetimes. `credential_security.py` owns versioned long-password-safe hashes and legacy bcrypt verification. Do not replace an existing token's issue timestamp during profile updates or renew its absolute lifetime. `media_security.py` strips metadata from JPEG/PNG/GIF/WebP while bounding decoded frames and pixels.

HTTP student, teacher and wiki-manager guards share `_current_session_user`:
require a current enabled account of the matching role in its separate token
store. Never fall back to a cached identity for a missing record. Route-specific
class checks remain mandatory; co-teacher use requires explicit opt-in and current
student membership. Keep full co-teacher catalog enumeration in profile responses,
not the frequent workspace auth path. Session-cap eviction disconnects only the
removed token's sockets, after releasing issuance/token locks. Teacher disable
uses the same account revocation helper as admin disable.

`_current_session_user` uses an authoritative `_find_user`/`_load_users` read:
unavailable, malformed or missing account stores return retryable HTTP 503 without
revoking the token. A successfully read store confirming deletion, disable or a
role change still rejects and revokes. Rejections log a bounded reason, expected
role, endpoint and normalized field types; the account fingerprint matches private
sign-in logs. Never log full records, raw emails, credentials, tokens or source.
AI Explain/Chat must use `aiRequestHeaders()` on every request, including a
co-teacher's student identity; a Socket.IO SID is not authentication. Keep the
versioned app-core asset fresh when changing browser requests.
`tests/test_ai_auth.py` and `tests/ai_auth_ui.test.js` cover auth/legacy/recovery and
the actual UI handlers. `tests/ai_auth_browser_checks.js` clicks both AI buttons
for every role against `tests/lesson_plan_browser_fixture.py --mock-ai`; this
explicit fixture option uses a loopback Ollama stub through the real dispatcher.

All new admin/class background uploads use `media_security.clean_image` before
atomic storage, retain their supported format and apply byte caps after cleaning.
Existing media is not rewritten on update. HTML popup bootstrap must remain in
`static/js/html-runtime-popup.js` to run under the main enforcing CSP; do not
restore an inline script or relax the script policy. Its channel attribute is
limited by the popup route's channel-ID validation.

`tests/test_security_followup.py` covers these boundaries and local Ollama default
compatibility. The optional `tests/security_followup_browser_checks.js` runs only
against `tests/lesson_plan_browser_fixture.py`: popup ready/load/stop/timeout/exit,
cleanup, desktop/mobile rendering and live revocation with retained editor work.
It disables the fixture student, so run it last or restart the fixture before
other browser suites. The private-data guard also rejects database extensions,
SQLite sidecars and renamed SQLite header signatures outside known runtime roots.

`requirements.lock` and `requirements-bootstrap.lock` are hash-required installation inputs. Regenerate with `tools/update_dependency_locks.py` and review the Python 3.12/3.13 resolutions together. Run `python tools/check_private_data.py --staged --history` before committing; CI also checks the complete tracked tree. This guard does not replace a full-history or PII review.

Maintenance scripts default to dry runs and must be applied only against a private backup with the server stopped: `tools/migrate_legacy_passwords.py`, `tools/rotate_device_key.py`, and `tools/strip_image_metadata.py`. Wiki media changes require `--wiki-catalog` to preserve quota accounting. Never run these automatically during an ordinary update or delete retained educational data as an incidental security migration.

The October 2026 audit, finding-by-finding limitations, and deployment sequence are in `docs/security/`. Account deletion currently removes account/workspace/tool-profile data, not every retained educational record. Owners with classes receive a conflict instead of silently orphaning those classes; storage failures retain a disabled account for retry. Full multi-store erasure remains a separate migration and must not be represented as complete.

## Verification

`tests/test_group_projects.py` and `tests/group_project_text.test.js` cover access,
revisions, group turn-in and simultaneous edits. For the opt-in five-browser
group check, make Playwright available to Node, set `EAGLE_GROUP_PYTHON` to the
application Python interpreter and optionally set `EAGLE_GROUP_BROWSER` and
`EAGLE_GROUP_SCREENSHOTS`. Run `node tests/group_projects_browser_checks.js`.
It starts a temporary loopback fixture with synthetic accounts.

Run `node tests/group_editor_browser_checks.js` with the same fixture settings
to check shared gutters, cursors, and phrase replacement on desktop and in an
iPad viewport. Set `EAGLE_GROUP_ENGINE=webkit` to run with Playwright WebKit.

The opt-in Infra Sim walkthrough starts its own temporary loopback classroom.
Make Playwright available to Node, set EAGLE_INFRA_PYTHON to the application Python
interpreter, and optionally set EAGLE_INFRA_BROWSER and EAGLE_INFRA_SCREENSHOTS.
Run node tests/wifi_guided_labs_browser_checks.js. It completes the home lab,
checks scoring and teacher controls, switches teacher class-access indicators,
opens unassigned and class-free previews, and verifies rack guidance and a two-wing
backbone at desktop and narrow widths in both themes. It never targets a live class.

`tests/the_lab_browser_checks.mjs` starts its own synthetic `--lab` fixture using
the EAGLE_LAB_* options above. It checks deferred stable server cards, report
autosave/printing inside the home page, lazy previews, Simulator save/return, manual
search, stale opens, keyboard tab focus, narrow light/dark layouts, class grants
and floating console windows with the same iframe, in Chromium or WebKit.
It also seeds eight reports in a folder to check horizontal square-card layout,
collapsed/search state, scroll retention, both print/close/reset bars, and narrow
layouts. `eagle_lab_ui.test.js` verifies that duplicate submit controls share one
request, disable together and both disappear after a successful submission.

Run the automated suite from the repository root:

```bash
python -m unittest discover -s tests -v
node --test tests/*.test.js
```

Focused runs:

```bash
python -m unittest discover -s tests -p test_execution_limits.py -v
python -m unittest tests.test_python_sandbox -v
python -m unittest tests.test_html_runtime -v
python -m unittest tests.test_notebook -v
python -m unittest tests.test_wiki -v
```

The tests patch application globals to temporary directories and restore token maps during teardown. New persistence tests should do the same so real local accounts and classroom data are never touched.

There is no configured linter or frontend build system. Dependency-free frontend
regressions use Node's built-in test runner and Python wrappers; put Node on PATH
to include those checks in the full suite. For browser-facing changes, also start the server and verify:

1. `GET /health` returns `{"ok": true}`.
2. Sign-in and the affected student, teacher, or admin view work.
3. A Python hello-world run streams output and reaches `finished`.
4. JavaScript execution works when Node.js is installed if runner code changed.
5. HTML runtime opens and resolves local CSS/JS if web runtime code changed.
6. The modified UI works at desktop and narrow viewport widths in both themes.

Ollama is not required for editor, file, notebook, classroom, or code-run tests. If it is unavailable, verify that AI features fail gracefully rather than blocking unrelated workflows.

## Coding and Safety Conventions

- Keep Socket.IO in standard threaded mode unless a separately reviewed deployment migration replaces it.
- Preserve existing JSON response style: success/error payloads use an `ok` boolean and appropriate HTTP status codes.
- Reuse auth, ownership, rate-limit, path, normalization, and atomic-write helpers rather than duplicating weaker versions.
- Keep student HTML and Markdown sanitized. DOMPurify is the browser-side default; server-generated HTML must still be treated as untrusted.
- Avoid introducing a build system or framework for a small UI change. This project deliberately runs directly from checked-in assets.
- Keep script-global naming and load order in mind. Prefer the existing `window.EagleIDE` integration pattern for new feature modules.
- Add or update tests for server behavior, especially authorization, traversal, locking, normalization, grading, and persistence.
- Never commit credentials, auth tokens, student information, submissions, logs, generated reports, or local runtime state.
- Do not run the scripts in `tools/` unless the task explicitly asks to repeat the historical UX migration and the overwrite impact has been reviewed.

## Completion Checklist

Before handing work back:

1. Review `git diff` and `git status`; preserve unrelated user changes and exclude runtime data.
2. Run the full automated suite, or state exactly why it could not run.
3. Exercise the affected browser flow for UI or Socket.IO changes.
4. Confirm authorization and path boundaries for new server behavior.
5. Update this file if the repository map, startup process, tests, or architectural boundaries changed.

## December visit, agenda and editor improvements

Wiki contents use an overlay closed by default through 1180px; wide desktop
contents still reserve space. Agenda hosts are inline-size containers: at 1280px
of actual content width or less, days stack rather than compressing exam cards.
Keep print and explicit embed layouts independent of these Home container rules.

Python completion recognizes inherited members, custom receiver names, properties,
static/class methods and typed member returns. Private mangled names are offered
only in their defining class; ordinary Python runtime semantics remain unchanged.
Decorator completions include empty `@`, builtins, imported and local functions;
Python meta tokens use the callable tone in nonlegacy palettes. Concurrent coding
editors share only pending catalog transport, with an eight-second deadline.
Completed catalogs are not shared in memory; HTTP private revalidation uses an
ETag incorporating current module policy.

`tests/dec26_browser_checks.mjs` uses the isolated lesson-plan fixture and existing
EAGLE_LAB_* settings in Chromium or WebKit. It checks identity before delayed class
metadata, both themes at 390/820/1024/1180/1440/1920px, sidebar controls, catalog
revalidation, lazy release URLs, actual self/decorator completion/color and clean
Home refresh. `site_update_ui.test.js` checks deferred updates during unsaved work,
exams and dialogs. `Performance_plan_Dec26.md` is a proposal only: do not treat its
hardware budgets, process pools or priority lanes as implemented or benchmarked.


## Live exam corrections and admission

`exam_start_queue.py` is a bounded, account/exam/tab-bound nonblocking FIFO for
new starts (0.75-second spacing, 25-second abandoned-place lease, 1,000 places).
Admission polling returns metadata, never questions. Validate fresh access and
attempt limits before creating an attempt, even for a direct session request;
waiting never starts the deadline. Resumes/previews remain independent. Do not
sleep under the assignment lock. The single-process queue is intentionally
transient. Unit fixtures configure zero spacing only for their own temporary root.

`exam_live_updates.py` permits audited edits to existing selected question versions.
Preserve structural IDs/order, response/choice mappings and deadlines. Original
quiz/response references and the private audit retain evidence. Assign a new quiz
and remove the old lazy Record quiz reference before publishing its new immutable
object; compact_record intentionally reuses an unmodified quiz reference.
Automatic questions rescore; changed manual items need regrading. Notify only the
class room with assignment metadata, with heartbeat contentRevision as fallback.
The client flushes unsaved work before refreshing. Current roster read-aloud is
refreshed on heartbeats and speaker controls synchronize without a reload.

Dedicated test review can be released while grading is pending when class access
is closed. Global release policy covers completed attempts; per-attempt hide is
an override. Keep explicit solution opt-in and score visibility independent.
Already released reviews retain release flags through grading/correction/curve
changes; private metadata polling updates open reviews. Legacy release behavior
stays compatible. `docs/EXAM_LIVE_UPDATES.md`, `test_live_exam_changes.py`,
`test_exam_start_queue.py` and `live_exam_browser_checks.mjs` cover these boundaries.
Bulk quick remixes revise an unsaved proposal, keep bounded local version history,
and require acceptance before persistence. Overlength proposals carry a warning;
never relax format, size, solution or truncation validation.

## Exam system checkpoint (December 2026)

`exam_system.py` registers policies, trusted staff grading grants, private audit,
recovery proposals, incident pauses/extensions, correction previews, item analysis,
gradebook and explicit one-click AI grading. Graders must be enabled global
teacher accounts explicitly granted by the owner; student CoTeachers are excluded.
Only owners control access/releases/policies. AI uses the shared dispatcher and
question + optional teacher solution + student work (including structured diagram
responses), validates bounded scores, releases the
assignment lock while waiting, and checks the grading revision and authorization
again before saving. Manual grading remains available and takes precedence over
an older AI request. No student or generated code is executed by the grader.

`exam_records.py` stores immutable questions, answers, instructions and submission
history in private `assignments/.exam-records.sqlite3`; assignment JSON publishes
content references atomically after object commits. Legacy inline records migrate
on an ordinary save. Include this database and its WAL in coherent backups with
assignment JSON and report media; never copy only assignment JSON after migration.
The SQLite audit uses a retryable private outbox in the assignment. Completed
summary polling must not hydrate historical questions or answers. The production
entry point starts deadline maintenance; unchanged files use stat/due-time checks.

`exam_archive.py` owns the separate bank search lock and derived SQLite/FTS index.
Bank failures cannot veto authoritative exam state saves. `exam_packages.py`
exports/imports bounded exam/media JSON without student records. Its media writes
use new IDs and rollback on import failure. `exam-recovery.js` journals only the
current account's drafts/answers, preserves divergent device recovery separately,
and never applies late answers without teacher approval. `exam-studio.js` owns
authoring policies/sections/packages; lazy `exam-monitor-tools.js` adds teacher
operations and grading tools. Critical vendor assets retain upstream bytes/SRI;
update `static/vendor/manifest.json` and licenses together. `spa_assets.py` also
fingerprints the local vendor URLs.

Availability windows gate new starts. An admitted attempt keeps its allotted
absolute deadline, including normal security pauses; only an explicit classroom
incident pause protects time. Score visibility and test/solution release are
independent. Corrections preserve original questions and answers. Read
`docs/EXAM_SYSTEM_IMPROVEMENTS.md` for the current checkpoint and remaining checks.


`tests/exam_system_browser_checks.mjs` extends the synthetic EAGLE_LAB_* browser
fixture with save races, refresh recovery, blocked external dependencies, lazy
editors, selected operations, incident time, rubric/feedback and keyboard checks,
section quotas, packages and gradebook export. Run it with Chromium and
`EAGLE_LAB_TEST_ENGINE=webkit`. `test_exam_system.py` also covers 1,601-attempt
metadata reads, revision contention, publication failures, audit retries and a
coherent SQLite backup/restore. Large audit details are immutable evidence;
`/api/lab-exams/<id>/audit/<event>` checks current grading access and exam identity.

`exam_curves.py` owns reversible class-local percentage curves: additive points,
scale highest to 100, shift to target mean, square root and removal. The owner-only
`/api/lab-exams/<id>/curve` endpoint validates revisions and previews the cohort.
Target-mean and highest-score parameters recalculate on assignment saves; additive and square-root curves retain their selected formula. Raw
question/attempt scores remain immutable under curve changes, which revoke prior
releases. Student summaries, teacher cards, analytics and gradebook/CSV/PDF reports
use the same curve. Analytics cache keys include `curveRevision`.

MC options remain strings; fenced Python/JavaScript blocks preserve multi-line
code through editor/AI/archive/shuffle/review and render with the shared escaped
code highlighter. Each option is bounded to 8,000 characters; the pool stays 2 MB.
`exam-monitor-tools.js` sends one manual question at a time, carries each returned
grading revision and permits stopping after the current question. Images remain
for teacher grading. `fullyScored` metadata drives the green Scored roster tag.
`test_exam_improvements.py` and `exam_improvements_browser_checks.mjs` cover linked
editing/conflicts, curves, optional solutions, code options and responsive insights.


## Exam CSV and Home agenda reads

`exam_csv.py` registers teacher-only CSV template and import-proposal routes under
`/api/exams/questions/`. Imports validate the currently owned class, UTF-8 size,
headers, row count and existing question rules; one invalid row rejects the whole
proposal. Import does not mutate an exam or archive. The builder previews the
proposal and adds it to the current draft only on acceptance. Structural imports
are disabled once linked attempts have started. Format help is in the builder and
`docs/EXAM_CSV.md`.

`agenda_catalog.py` projects assignment JSON into bounded metadata-only snapshots
for lesson-plan agenda reads. It strips submissions, question/answer content and
lazy evidence references before normalization, and never runs submission-file
migration. Stat signatures refresh changes and remove deleted entries; cache
entries and memory are bounded. Authorization, deadline/window calculation and
per-student score projection still execute per request. The cache is not used
for admission or grading authority. Cold reads still enumerate assignment files;
this is not a production capacity guarantee. `lesson-plans.js` shares identical
in-flight account/class/week requests without caching completed responses.

`tests/test_exam_csv_and_agenda.py`, `lesson_plan_ui.test.js` and
`exam_csv_home_browser_checks.mjs` cover CSV proposals, cache freshness/privacy,
account isolation, concurrent agenda requests and the responsive browser workflow.
The browser test uses the temporary EAGLE_LAB_* fixture in Chromium or WebKit.


CSV `code_snippet` maps to authoring `codeSnippet` (visible to the admitted student) for MC/written/fill-in
reference code; `language` maps to `codeLanguage`, and `shell_enabled` explicitly
opts into the existing isolated reference runner. `starter_code` remains editable
coding-response starter text. The teacher-only `/api/exams/questions/csv-prompt`
returns copyable external-AI instructions generated from the same column list as
the template. No exam data or external AI call is involved in displaying it.
The builder's item selection and CSV undo use stable IDs. Undo removes only the
last still-present imported batch, retaining unrelated draft edits. Its bounded
20-batch ID history is retained with the account-scoped recovery journal and ends
on a completed save/close. Structural operations stay disabled for linked started
attempts; server authoring validation remains authoritative.


## Exam coverage and class analytics

`exam_analytics.py` keeps deterministic coverage fingerprints and calculates
question, unified skill-or-topic and student evidence from saved scores on the selected
completed attempt. Harder correct work has greater positive weight and harder
misses less negative weight; pending, voided, untested and unmapped questions
never contribute zero. Class skill results average individual student results.
Coverage percentage counts tagged authored question versions, not expected
random-draw probability. The average-grade policy uses its latest eligible
attempt for question evidence.

Owner-only `coverage` and `analysis-report` routes use the shared AI dispatcher,
release the assignment lock during generation, recheck access/content/score
snapshots before atomic save and bound model inputs, output and concurrency.
Coverage uses one question version per call, a bounded whole-exam outline and a
single skill-or-topic vocabulary with structured JSON; legacy separate skill and
topic tags merge case-insensitively without rewriting stored data. Reuse prior
names; the class report sends aggregate evidence only. The
teacher's default-off thinking toggle applies independently to both requests; keep
the dispatcher's 4,096-token cap and show model capability/mandatory-thinking
notes. Never replay truncated provider output. Coverage may make one targeted format-correction request per question within the original deadline; an invalid correction preserves all previous coverage. Question authoring still does not replay invalid output automatically. Remove these
private assignment fields from student payloads. Anonymous analytics and exports never include the
saved report. Explicit analytics/PDF requests hydrate only selected immutable
attempts; metadata polling stays lightweight. Changed questions are marked stale,
unknown coverage is not reported as untested, and saved AI text is labeled stale
when its evidence or selected group changes. PDF and the dashboard display the
same evidence, with scope and generation time. The analytics page uses overview
cards, two evidence columns (three on wide screens), and labeled cards on narrow viewports.
Render the saved class report as sanitized Markdown in the browser and as escaped
Markdown in PDF. PDF exports include one page per selected student, including raw/curved scores, selected
question results and unified coverage; compact oversized profiles to one page.
Only PDF and released personal report requests include question-level student results, bounded to 30,000
results and 2,000 students; metadata polling stays lightweight.
`test_exam_analytics.py` and the synthetic
`exam_analytics_browser_checks.mjs` cover scores, privacy, concurrent
edits, AI persistence, bank draws, exports and responsive presentation.

Analytics shows saved question scores before coverage is generated. The dashboard
can sort question versions by average and filter them by coverage. Use the
same selected attempt as the score register, keep student disclosures on
refresh, and suppress individual downloads in anonymous presentation.
The POST student-report PDF route uses normal grading access, binds one
completed attempt to its student, and shares the PDF export slot. It renders
only that student's page, with no class narrative, peer data or answer keys.

The `student-reports.zip` POST exports one completed selected attempt per student
in the filtered group, preserving attempt selections. It shares the PDF admission
slot and caps ZIP output at 100 MiB. Named individual/ZIP exports are unavailable
in anonymous presentation. Owner-only `release-reports` releases or revokes the
selected attempts independently of answer/test review. The membership-checked
student `student-report` GET serves only a released own attempt, excludes answer
keys, and returns an anonymous class distribution with the student's dot marked.
`student-exam-report.js` is loaded on demand from Dashboard → Exams; use the
shared chart with a compact mobile plot, raw/curved scores and evidence columns.
Active exams block reading personal reports. Every report response is private/no-store.

Class AI analysis sends only aggregate coverage and basic statistics, with a
concise output request; no question text or individual rows. Summary-only analytics
uses metadata for live filtered averages outside the evidence tab. Coverage,
questions and student profiles have independent order controls; student names
sort by account last name. `exam_curves.refresh` runs during assignment saves to
recompute target-mean/highest-score curve parameters as submissions and grading
change, advancing the curve revision while preserving raw scores. Additive and
square-root curves keep their selected formula. Execution-session restoration
must allow the authorized `/api/classes/current` metadata read during active exams;
workspace access remains blocked. `test_exam_report_release.py` covers exports,
release privacy/revocation and live curves; the browser checks cover the released
student page and actual coding execution after refreshing an active exam.


## Exam dashboard session controls and released responses

Owner-only `pause_all`/`resume_all` actions in `lab_exams.py` freeze active attempt
clocks with the incident-pause mechanism, stop runs, and block new starts through
`examPausedAt`. Resume restores protected time and approves paused students to
return; it never unlocks individually locked or removed students. Class closure
still ends pending attempts. Keep drafts, pause history and audit records.
A resumed browser keeps unsaved answers only when the same attempt, question
revision and server draft revision are unchanged; newer teacher-approved recovery
wins. Do not write while paused or silently discard the leased tab's unsaved buffer.

`remove_student` is reversible exam-only removal. End pending work, retain all
attempt evidence and prior access, exclude the student from class statistics,
curves and gradebook exports, and hide the exam from their dashboard and agenda.
Do not change class membership or delete accounts. `restore_student` restores
prior access without granting an extra attempt. Current membership and owner
checks apply to both operations. The metadata catalog carries only removal/pause
flags; never hydrate question or response evidence during agenda reads.

Coverage normalizes whitespace, duplicate labels and bounded legacy/label-name
wrappers before checking 1–8 distinct labels. Names change only after validation.
The schema requires at least one label. One bounded format correction uses the
shared dispatcher; truncated output and provider failures never trigger replay.
On failure identify the question version and keep previous saved coverage intact.

Released student review uses separate original-answer and solution/feedback
panels, retaining shuffled option identity and every submitted text/code response.
Use static code in read-only review, show no starter code as an absent answer,
and keep solutions hidden until released. The student Exams pane has account/class
scoped search and status filters. New browser checks in
`tests/exam_dashboard_controls_browser_checks.mjs` cover class pause/resume,
removal/restoration and original answers alongside solutions in both themes and
viewport sizes. `test_exam_dashboard_controls.py` covers clock, access, evidence
and membership boundaries.


## Python challenge practice

`challenge_practice.py` owns the 250-row Python CSV catalog, difficulty maxima
(10–50), increasing rigor, bounded non-executing AST/evidence checks and medal
rules. `challenge_routes.py` registers catalog/random/leaderboard and the shared
score/submit grade-and-save flow. Reuse app auth, dispatcher and `_lb_lock`;
never accept browser scores, prompts or maxima as authority. Requests bind a
catalog ID and visible Python buffer, force thinking off with the internal
`challenge-grading` kind, recheck current access/content after AI and reject stale
retry revisions. Mandatory-reasoning OpenRouter models must fail with configuration
guidance. Positive rubric ratings require exact non-comment/non-string source
evidence. Scores are server-computed; invalid results never replace prior work.

Keep all 100 original IDs stable when editing CSV prompts. Scores remain in the
existing private `challenge_scores.json` backup root, additive with feedback and
revision fields; source is not persisted. Each task's latest attempt (including a
lower retry or zero) contributes to points and its single highest eligible medal.
Bronze is 60%+, silver 80%+ at level 2+, gold 95%+ at level 3+. Placement is raw
points + 10 bronze + 30 silver + 75 gold; keep tie rules, projections and displayed
formula consistent. Class roster reads expose display names, never emails.

The eager `challenges.js` module reads `getEditorSnapshot` at submit time and
never replaces IDE work. `features/challenges.css` owns square, responsive studio
styles; tables scroll inside their section. Clear progress and reject stale
responses on account/class changes. Staff preview cannot record student scores.
`docs/PYTHON_CHALLENGES.md`, `tests/test_challenges.py`, provider transport tests
in `test_openrouter_ai.py`, and `tests/challenges_browser_checks.mjs` document and
verify the flow. The browser test starts the synthetic `--mock-ai` fixture only.
