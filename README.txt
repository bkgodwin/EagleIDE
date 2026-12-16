================================================================================
                     EAGLE WEB IDE (Python + JavaScript + HTML + CSS)
================================================================================

A browser-based IDE with real-time code execution for Python, JavaScript, and
browser-based HTML/CSS projects, AI-powered features, assignment management,
interactive challenges, and a full user management suite for educational
environments. Designed for public-facing classroom deployment.

See docs/HARDENING_AND_PERFORMANCE.md for security controls, capacity tuning,
isolated HTML preview deployment, monitoring, and load-test guidance.

Full server backup and migration:
- Admin Settings > Server backups controls scheduled backups (off by default),
  retained automatic archive count, forced backups, sizes and timing estimates.
- The site shows a standby screen during backups; editor drafts remain mounted.
  Source checks run first while the site remains available. Links inside account
  workspaces are preserved as text metadata; targets are never followed, copied
  through the link, or recreated on restore. All ordinary files remain included.
  The private workspace-link warning log is paged/searchable across all account
  folders, with exact paths and targets. Root/configuration links still block a
  backup and show their exact path. Failed checks do not suspend the server.
  Backup format 3 stores payloads under neutral IDs and preserves exact original
  filenames in its index, including capitalization and Unicode differences.
  Filename compatibility warnings are paged/searchable. Restore checks the actual
  destination filesystem and stops before changing accounts if names would merge
  or cannot be represented; it never silently renames or drops files.
  Formats 1 and 2 remain restorable. The backup retains the inert link
  report at user_files/.server-backup-links.json across subsequent backups.
  The Linux launcher retains console control across backup pauses; Ctrl+C still
  stops the server after the snapshot safely releases its writers.
  Forced backups and archived restores are never automatically rotated.
- Private ZIPs stay in backups/ beside app.py; no archive download route exists.
- On a prepared host: clone a compatible release, privately copy the ZIP to
  backups/restore.zip (or backups/restore), then run ./start.sh. Recovery runs
  before account setup and renames the input to restored plus a UTC date stamp.
- Complete scope, consistency, failure recovery, permissions and infrastructure
  boundaries: static/docs/server-backups.html. Never expose backups/ as static.

Optional External Tools (empty and disabled by default):
- Setup and limits: static/docs/external-tools.html, also linked in Settings >
  External Tools. Keep the existing listener and hostname; the current tunnel
  must already forward all paths and honor protected no-store responses.
- Admins configure narrow allowed application CIDRs and denied management/
  EagleIDE addresses, then register a full private HTTP/HTTPS backend URL and
  single-segment public path. Save, test connectivity, privately preview, then
  explicitly confirm restricted-browser compatibility before enabling.
- The wider setup panel separates Applications, Network & access, and a
  Compatibility guide. Permissions explain server writes, forms, account cloud storage, popups and
  prompts. Server uploads default to 1 MiB and can be raised to 16 MiB per tool.
- Tools fill the screen beneath a compact site banner. Info contains status
  and saving help. Routine access renewals keep the current app and draft loaded;
  leaving the tool, signing out or expired access closes it.
- Class owners grant globally enabled tools in Dashboard > Classes > External
  Tools for students. Teachers can open all enabled tools without class grants.
  Students receive the union of current class grants; guests get none.
  CoTeachers cannot change these settings. Logout/removal/disable revokes delivery.
- Apps stay independently deployed and unchanged. Only compatible relative/
  prefix-hosted HTTP apps work. The opaque-origin sandbox has no same-origin
  fallback. Local file selection and downloads work without server-write permission;
  the compatibility bootstrap activates SolidCraft's normal file input fallback.
  Optional account cloud storage synchronizes localStorage across EagleIDE sign-ins,
  with per-user quotas (64 MiB default), usage, backup and clear controls in Account.
  Test each app's actual save/reopen workflow; in-memory edits are not captured.
  Cookies/third-party SSO, native IndexedDB/OPFS, offline workers, WebSockets/SSE
  and external-host dependencies remain unsupported. Popups inherit the sandbox.
- The operator owns Proxmox/firewall isolation and application resource quotas.
  Pin app releases; use maintenance, retesting and data-format backups for updates.
  Private registry/grants: tool_data/catalog.json (EAGLEIDE_TOOL_DATA_DIR override).
  Account profiles: tool_data/storage/catalog.sqlite3, keyed by a private UUID in
  users.json. Back up these together with the server stopped or SQLite backup API.
  Existing registrations keep new permissions off until edited/tested/reapproved.

Native The Lab (disabled by default):
- Administrators enable The Lab in Settings > The Lab and enroll each local
  Proxmox VE server by RFC1918 IPv4 address, HTTPS port, username, and password.
  Credentials are encrypted at rest in lab_data/secret.key + catalog.json; back
  up both together and restrict the directory to the EagleIDE service account.
- Class owners open Dashboard > The Lab to enable the section per class, choose
  which enrolled PVE servers students can see, and decide whether students may
  reveal the enrolled credentials. Removing a server safely removes it from all
  class selections without changing accounts, classes, assignments, or PVE data.
- Connect opens an embedded PVE management window, including node/LXC terminals
  and nested VM/noVNC consoles. Only the EagleIDE host needs LAN access to PVE;
  students use the existing public EagleIDE HTTPS address. The normal launcher
  provides the relay automatically on the same HOST/PORT; no additional DNS,
  public ports, or per-node tunnel routes are needed. The existing tunnel must
  forward all paths and WebSockets. See docs/EAGLE_LAB_DEPLOYMENT.md for details
  and compatibility with previously configured separate proxy hostnames.
- Administrators can set/change/remove a 4–12 digit server PIN. Students need
  both class access and the PIN before connecting or revealing credentials.
  PIN changes and server edits revoke existing gateway sessions. Exiting the
  window disconnects; class removal, logout, and disablement stop active proxies.
- Enroll server opens a blank dialog; Edit opens the selected server separately.
  Blank passwords/PINs on edit keep their saved values. Administrators can use
  up/down arrows or an exact Position to set the student-facing server order.
- PVE accounts and permissions remain managed in PVE. Shared root credentials
  grant cluster-wide rights where PVE allows them; use dedicated PVE accounts
  and native ACLs for isolation within a cluster. A PIN does not change PVE ACLs
  or a password a student already knows. Do not expose PVE itself publicly.
- Teachers can create the Lab report assignment type with written responses,
  fill-in-the-blank answers, and procedure checklists. Students open the report
  below the report cards on The Lab home page, or in a floating window beside a
  server console. Drafts autosave, survive closing and
  reopening, detect edits from another session, and are removed after submission.
- Upgrades are additive: existing assignments default to the standard type, the
  feature starts disabled, and lab data lives in new ignored runtime paths. For a
  customized deployment, set EAGLEIDE_LAB_DATA_DIR or EAGLEIDE_LAB_REPORT_DATA_DIR.

Workspace data and classroom accounts:
- Create .csv and .json files with New File. CSV opens in an editable grid with
  sticky headers, row/column paging, Save, Add row, and Add column. Large files
  stay on the server; individual CSV records are limited to 256 KB in the viewer.
- JSON supports source editing, formatting, validation, and a lazy tree preview
  up to 1 MB. The Python json module can read/write these workspace files.
- Students register with first name, last name, and student ID number. Existing
  names become first names, leaving last name and student ID blank. Edit them
  anytime in Dashboard > Account. Teachers can edit student profiles in Classes.
- Teacher rosters/grade views sort by last name. Assignment grade CSV exports
  use student IDs; missing IDs export as blank values, so fill them before export.
- Classes shows signed-in students and their currently open filenames. Owners
  can grant class-specific CoTeacher access there. Promoted students use the
  CoTeacher dashboard button to view reports/classes, edit lesson plans, create
  assignments/notebook prompts, and grade submissions manually or with AI.
  Only the owner can lock/unlock/delete or change membership and grading settings.
- Admin Python runtime settings include a 1–300 second execution limit (default
  30 seconds). Server performance shows live per-core CPU graphs while open;
  closing or hiding the menu stops graph sampling and clears its history.

================================================================================
                              TABLE OF CONTENTS
================================================================================

1. System Requirements
2. Installation
3. Configuration
4. Running the Application
5. Using the IDE
5A. Public Coding Wiki
5B. Weekly Lesson Plans
6. AI Features
7. Assignment System
8. Admin Panel
9. User Management
10. Security Architecture
11. File Structure
12. Important Notes
13. Troubleshooting
14. Network Deployment
15. Optional Network Simulator
16. Native The Lab

================================================================================
                           1. SYSTEM REQUIREMENTS
================================================================================

Required:
- Python 3.12 or higher (required by the pinned Matplotlib/NumPy runtime)
- Node.js 18 or higher (for JavaScript execution)
- Linux with Landlock ABI 3+ for SQLite, Inspect, NumPy, Pillow, and
  Matplotlib in student sandboxes. These native modules fail closed on
  unsupported hosts.
- Modern web browser (Chrome, Firefox, Edge, Safari)
- Internet connection (for CDN resources; required at page load for CodeMirror,
  Socket.IO, marked, DOMPurify, highlight.js, and Google Fonts)

Optional (for AI features):
- Ollama installed and running (https://ollama.ai)
- Compatible AI model (default: gemma3:4b)

See REQUIREMENTS.md for a full dependency audit including Python packages,
browser-side CDN libraries, and optional Ollama setup.

--------------------------------------------------
INSTALLING NODE.JS
--------------------------------------------------
Node.js is required for JavaScript (.js) file execution.

  Ubuntu/Debian:
    sudo apt install nodejs

  Fedora/RHEL:
    sudo dnf install nodejs

  macOS (with Homebrew):
    brew install node

  Windows:
    Download installer from https://nodejs.org/

Verify installation:
  node --version    # should print v18 or higher

================================================================================
                              2. INSTALLATION
================================================================================

Step 1: Clone or download the repository
  git clone https://github.com/bkgodwin/EagleIDE.git
  cd EagleIDE

Step 2: Start EagleIDE
  ./start.sh

On a fresh Debian/Ubuntu or Fedora LXC, start.sh:
- Installs Python, venv, Node.js, CA certificates, and system fonts when run as
  root or through sudo
- Requires Python 3.12+ and Node.js 18+
- Creates an isolated .venv that cannot inherit system Python packages
- Installs and verifies the pinned requirements only when they change
- Reports whether Landlock ABI 3+ is available
- Always launches app.py with .venv/bin/python

Use a current LXC image such as Debian 13 or Ubuntu 24.04+. Older images whose
package repositories only provide Python 3.11 are not supported. Landlock is a
host-kernel feature and must already be enabled on the Proxmox host; start.sh
cannot modify or reboot the host from inside a container.

To prepare and validate dependencies without starting the server:
  EAGLEIDE_SETUP_ONLY=1 ./start.sh

For a manual non-Linux development setup:
  python3 -m venv .venv
  . .venv/bin/activate
  python -m pip install --only-binary=:all: -r requirements.txt
  python app.py

The server should start on http://0.0.0.0:8000

================================================================================
                             3. CONFIGURATION
================================================================================

Configuration defaults are defined in config.py. Runtime settings changed in
the Admin Dashboard are persisted to config.txt and take effect immediately;
the dashboard intentionally does not rewrite the source-controlled config.py.
Key settings include:

--------------------------------------------------
ADMIN CREDENTIALS (ENCRYPTED ON FIRST START)
--------------------------------------------------
On first startup, the server prompts for admin email/password in the terminal.
Both are persisted to config.txt, and the password is encrypted at rest using
Fernet symmetric encryption. Admin email is stored in plaintext for login lookup;
password is Fernet-encrypted. If either value is blank or unreadable, the server
prompts again on next start.

--------------------------------------------------
AI/OLLAMA CONFIGURATION
--------------------------------------------------
"ai_explainer_enabled": True          # General AI features (separate from notebook practice)
"ai_notebook_feedback_enabled": True # Notebook prompt feedback and topic notes
"ai_ollama_url": "http://192.168.0.105:11434"  # Ollama server URL
"ai_model": "gemma3:4b"              # AI model name
"ai_request_timeout_seconds": 120    # Bounded 15-300 second model timeout
"ai_rubric_context_tokens": 16384    # Rubric creation/beta grading only; match model capacity (2048-65536)

Ollama URL Examples:
- Local installation: "http://127.0.0.1:11434" or "http://localhost:11434"
- Network server: "http://192.168.0.105:11434"
- Remote server: "http://your-server-ip:11434"

To disable general AI features: Set "ai_explainer_enabled": False.
Notebook prompt AI feedback has its own admin switch and works even when general
or class AI access is disabled. Set "ai_notebook_feedback_enabled": False to
disable notebook AI feedback too. Both switches default to enabled.

The Admin Dashboard includes "Test Ollama & Model". It runs a short generation
against the values currently in the form, so the URL, selected model, model
loading time, and response format can be checked before a class uses it.

--------------------------------------------------
LESSON CONFIGURATION
--------------------------------------------------
"lesson_url": "https://..."          # External lesson URL
"lesson_use_local": False            # Use local HTML instead of URL
"lesson_html": "<p>...</p>"          # Local lesson content (if enabled)

--------------------------------------------------
PAGE CUSTOMIZATION
--------------------------------------------------
"page_title": "Eagle IDE (Python)"
"topbar_color": "linear-gradient(90deg,#a5c8f0,#7fb2eb)"
"notes_html": "<h2>Welcome</h2>..."   # Home panel content (admin instructions)

--------------------------------------------------
AI ASSISTANT BEHAVIOR
--------------------------------------------------
"ai_assistant_preprompt": "..."      # System prompt for AI tutor
Customize how the AI assistant responds to students.

--------------------------------------------------
ENVIRONMENT VARIABLES (Optional)
--------------------------------------------------
You can also use environment variables:
- ADMIN_PASSWORD: Override default admin password
- HOST: Server host (default: 0.0.0.0)
- PORT: Server port (default: 8000)

Example:
  export ADMIN_PASSWORD="MySecurePassword123"
  export PORT=5000
  python app.py

================================================================================
                        4. RUNNING THE APPLICATION
================================================================================

--------------------------------------------------
BASIC USAGE
--------------------------------------------------
Use the project virtual environment so the compatible Socket.IO and WebSocket
packages from requirements.txt take precedence over Linux distribution packages:

  .venv/bin/python server_launcher.py      # Linux/macOS
  .\.venv\Scripts\python.exe app.py        # Windows PowerShell

The server will start at: http://0.0.0.0:8000

The embedded Werkzeug server is intended for local or classroom-network use.
EagleIDE includes a compatibility guard for a known harmless Werkzeug/Engine.IO
traceback that some package combinations log when a healthy WebSocket disconnects.

--------------------------------------------------
CUSTOM HOST/PORT
--------------------------------------------------
HOST=127.0.0.1 PORT=5000 python server_launcher.py

--------------------------------------------------
PRODUCTION DEPLOYMENT
--------------------------------------------------
For production use, consider:
1. Using a production WSGI server (gunicorn, waitress)
2. Setting up reverse proxy (nginx, Apache)
3. Enabling HTTPS via reverse proxy (Let's Encrypt / Certbot)
4. Setting a strong admin password on first startup
5. Restricting network access as needed

================================================================================
                            5. USING THE IDE
================================================================================

Students can:
1. Write Python, JavaScript, HTML, or CSS code in the editor
2. Run code with the "Run ▶" button
3. Stop execution with "Stop ⏹"
4. Create, save, and run .py, .js, and .html files
5. Import/export source, text, CSV, JSON, Markdown, image, and SQLite files
6. Adjust font size with the slider
7. View output in the terminal panel
8. Provide input when programs use input()
9. View lessons and Home content in the sidebar

Features:
- The Vertical/Horizontal button beside the theme button switches between the
  default side-by-side workspace and an editor-above layout. In Horizontal mode,
  Shell and Resources share the bottom row, and file actions occupy a scrollable
  rail on the right. Your browser remembers the layout and separate splitter sizes
  between sessions. Drag splitters or focus them and use arrow keys to resize;
  double-click a splitter to restore that layout's default size.
- Syntax highlighting for Python, JavaScript, HTML, and CSS
- Dashboard > Account > Workspace colors (Settings > Account for administrators)
  offers light/dark syntax palettes, color-vision-friendly Blue & Gold palettes,
  minimal-color high-contrast palettes, Legacy dark/light (September's Monokai
  and default token colors), Midnight, Forest, Graphite, and deep-green Alpine.
  Additional palettes are Ember Rose, Pastel Aura, Nightglass, Cinder, Gilded
  Night, Fern, Harbor Paper (light), Phosphor Amber, Meadow Fog, Clay Study,
  Mineral Ink, Crimson (dark red), and Industrial (grey, rust, and gold). Profiles
  apply matching tones to Files, Shell and Resources. Custom backgrounds affect
  editors only; Use scheme background restores that profile's default. Preview
  the noneditable Python sample, then choose Save editor colors. Preferences
  follow your account across sessions and devices; custom dark/light backgrounds
  are separate. Text colors adjust for readable contrast on custom backgrounds.
  Workspace prose, links, placeholders, Shell messages, and rendered code use
  profile colors even when the page uses the opposite light/dark mode. Palette
  descriptions and inspiration credits are in static/docs/workspace-colors.html.
- Intelligent autocomplete with Python file, CSV reader/writer, collection, NumPy,
  and Matplotlib object members; every admin-togglable module and the effective
  student import catalog after `import` or `from`; user-defined
  functions, methods, variables, attributes, signatures, and docstrings; and a
  keyboard-navigable help panel showing arguments, return types, and descriptions.
  Values returned by input(), common collection methods, and aliases inherit their
  inferred types so string and list member suggestions remain available.
  The blurred completion surface is shared by every role. It fits above/below
  the caret within the visible viewport and scrolls internally on small screens.
  Eagle Dark uses progressively shaded green members; other current profiles
  shade their own accent colors. Depth continues through indexed/called values
  such as self.elements[index].atomic_mass, without counting dots inside the
  index or arguments. Method calls are underlined. Legacy retains the earlier
  token categories with readable contrast.
  Dataclass annotation-only fields and generated constructor arguments appear in
  completions. Multiline function contracts, nested defaults, quoted return
  annotations, and comma-separated/aliased imports are recognized locally.
  Enter or Tab accepts the highlighted suggestion; arrow keys change the selection.
  Clicking a suggestion also inserts it. Suggestions appear only at word endings
  or after a new member dot, never at the beginning or middle of an existing word.
  Autocomplete can be disabled from the IDE toolbar; while disabled it does not
  load its metadata catalog or analyze editor changes.
- Python Enter indentation preserves the current level; Enter on an empty indented
  line clears the indentation. A block header ending in a colon adds one level.
- Line numbers and +/- folding controls beside code blocks; Ctrl+Q toggles the
  block at the cursor. An error inside a folded block expands it for highlighting.
- Caret highlighting finds uses of user-defined names (excluding builtins and
  text in strings/comments). Selected text highlights literal matches in all
  editor languages, including strings and comments. Multiline selections work too.
- Local editor hints underline unclosed/mismatched brackets, unclosed strings,
  missing Python block colons, and potentially undefined Python/JavaScript names. Click the
  editor-hint button, then an issue to jump to its line. Name hints are conservative
  lexical checks, not full scope/type analysis; run the program to check it fully.
  Analysis pauses above 100,000 characters, with at most 100 hints and 1,000 matches.
- Bracket groups shade from the opening delimiter through its matching closer;
  an unclosed group shades through the end of the file. Code-block guides follow
  actual blocks and multiline groups; the caret line has horizontal outlines.
- Leading spaces are marked red to encourage tab indentation. Insert cannot
  switch the code editor into overwrite mode; Shift+Insert still pastes.
- Real-time code execution (30 second timeout)
- Python Step Mode beside Run records one sandboxed execution and lets students
  or teachers move backward and forward through line or function events. The
  active line is highlighted, deterministic speech-bubble narration explains
  the operation, and the panel replays variables, output, function returns,
  captured input, and detailed exception troubleshooting. Recorded inputs are
  reused during playback and are never requested a second time. Narration
  describes file modes, common file methods, CSV readers/writers, imports,
  classes, special methods, and super(). Recorded custom calls can be stepped
  into or over unless the call raised an exception. Autoplay advances from
  every 0.5 to 5 seconds and pauses at custom-call decisions.
- Interactive input support (input() works in both Python and JavaScript)
- Drag-and-drop file organization
- Checkbox-only multi-selection: tapping a file opens it and tapping a folder enters it without changing the selected set.
- A protected Trash folder for every account. Normal deletes move items to Trash,
  top-level trash items can be restored to their original location, and students
  can choose Delete Forever. Automatic expiry is disabled until the administrator
  enables User file Trash in Settings > Trash cleanup and saves retention rules.
- Scaled previews for PNG, JPEG, GIF, and WebP images
- Safe metadata views for .db, .sqlite, and .sqlite3 database artifacts

Account and classroom defaults:
- New student and teacher workspaces include an Examples folder with Python, JavaScript, HTML, CSS, CSV, and text starter files.
- Every workspace includes a protected Trash folder; its restore metadata is stored privately under that account's workspace.
- Opening the file browser repairs the Examples folder for an older account if the folder is missing; files users intentionally remove are not recreated on every refresh.
- Live editor streaming is available to teachers only and remains limited to classes they own.
- A class's AI enabled switch controls student access. The owning teacher retains AI explaining, chat, grading, and reporting tools while site-wide AI remains enabled.

--------------------------------------------------
SCREEN LAYOUT AND SCROLLING
--------------------------------------------------
- The workspace stays fitted to the visible browser area; the browser page itself does not scroll.
- The editor side and the shell/resources side scroll independently.
- Shell output remains inside its panel, scrolls automatically to the newest output, and can still be scrolled manually to review earlier output.
- Connection and run lifecycle messages are hidden by default so the shell focuses
  on program output, input, warnings, and errors. Teachers can restore those
  diagnostics from Dashboard > Account; admins use Settings > Account. This is a
  browser-local debugging preference.
- Admins can allow or block unsigned visitors from opening the IDE under Settings
  > Access. Disabling guest IDE access leaves the public wiki available and also
  rejects anonymous execution requests at the server.
- Teachers can allow or block student IDE access for each class from Dashboard >
  Classes > Classroom features. The selected class controls navigation, program
  execution, workspace file APIs, and starting HTML previews; teacher and admin
  access is unchanged.
- On tablets and phones, use the bottom Editor, Shell, and Resources buttons to switch panels.
- Touch scrolling and drag handles use larger touch targets on touch-capable devices.
- When an on-screen keyboard changes the visible browser height, the workspace resizes to keep the active panel and shell controls on screen.

--------------------------------------------------
HTML/CSS WEBVIEW RUNTIME
--------------------------------------------------
- Create and edit .html and .css files in the file browser
- Click Run on an .html file to open a popup WebView window
- HTML output renders live with linked CSS/JS from the project folder
- Runtime auto-stops at the configured timeout (default 30 seconds)
- JavaScript runtime errors are mirrored to the shell panel
- Popup includes a header and Exit button, and auto-cleans on close

Admin HTML runtime config keys:
- "html_runtime_enabled": true/false
- "html_runtime_timeout_seconds": 30
- "html_runtime_allow_external_internet": true/false
- "html_runtime_allow_popups": true/false
- "html_runtime_allow_navigation": true/false
- "html_runtime_max_fps": 30
- "html_runtime_memory_limit_mb": 128
- "html_runtime_max_dom_nodes": 3000
- "html_runtime_max_popups": 2

--------------------------------------------------
JAVASCRIPT SUPPORT
--------------------------------------------------
- Create .js files in the file browser
- The editor switches to JavaScript syntax highlighting automatically
- A synchronous input() function is available in JavaScript files:
    let name = input("Enter your name: ");
    console.log("Hello, " + name + "!");
- Output (console.log, console.error, etc.) appears in the shell
- All shell input features work the same as with Python
- JavaScript files are identified by the ⚡ icon in the file browser

--------------------------------------------------
PYTHON STANDARD LIBRARY, SQLITE, AND CHARTS
--------------------------------------------------
Classroom-safe standard-library modules are available, including dataclasses,
collections.abc, contextlib, datetime, functools, inspect, itertools, logging,
pathlib, statistics, time, timeit, typing, and unittest. Students may also
import Python modules and packages saved in their own workspace.

Process creation, raw networking, native-memory/FFI access, module reloads,
and server-only packages stay blocked. The Admin Settings → Python Runtime
page can disable managed classroom modules globally. Security-locked modules
cannot be enabled from the dashboard.

SQLite example:

  import sqlite3

  with sqlite3.connect("classwork.sqlite3") as connection:
      connection.execute("CREATE TABLE IF NOT EXISTS scores (name TEXT, score INTEGER)")
      connection.execute("INSERT INTO scores VALUES (?, ?)", ("Ava", 95))
      rows = connection.execute("SELECT * FROM scores").fetchall()
      print(rows)

SQLite databases must be inside the student's workspace; ":memory:" is also
supported. URI database paths, extension loading, and access outside the
workspace are blocked. Clicking a database in the File Browser opens a
read-only table viewer with a table selector and a bounded sample of rows.
The viewer never accepts SQL or modifies the database. Database files can
also be downloaded, renamed, moved, or deleted.

Matplotlib example:

  import matplotlib.pyplot as plt

  plt.plot([1, 2, 3], [2, 4, 3])
  plt.title("My chart")
  plt.show()

The non-interactive Agg backend is always used. plt.show() saves each open
figure as a PNG beside the Python file that generated it. The shell reports
the saved path, the File Browser refreshes, and clicking the PNG opens a
scaled image preview in the editor area. Calling savefig() directly also
creates a normal image artifact that appears after the run.

Repeated plt.show() runs use increasing file numbers instead of replacing the
previous image. EagleIDE retains the newest 20 automatically generated charts
per Python source file and removes the oldest when the limit is reached.

Static 3D Matplotlib projections are supported through projection="3d" and
render through the same safe PNG workflow. Open Examples/matplotlib_3d.py for
a surface-plot starter. Static rendering was chosen instead of an interactive
browser renderer so 3D lessons retain the same sandbox, bandwidth, and iPad
behavior as other charts.

================================================================================
                         5A. PUBLIC CODING WIKI
================================================================================

The public wiki is the application's landing page. Guests can browse, search,
follow topic links, view uploaded media, and open runnable examples in the IDE
without signing in. Guests cannot bookmark content. The IDE's Wiki tab uses an
embedded reader for the same content.

Reader features:
- A show/hide contents sidebar on both the home and article views, with an
  admin-ordered folder tree and keyboard, mouse, and touch controls
- Folder rows expand or collapse their children; only pages and media open a reader
- Two home reference columns: a structured Standards table and an External
  Resources table with a title, HTTP/HTTPS link, and description
- Full-text search across page titles, aliases, headings, and Markdown content;
  opening a result jumps to and highlights the matching text
- Automatic links for unambiguous page titles, aliases, and section headings
- Mouse hover previews show clean context at each matching location with arrow
  controls when a term occurs more than once; on touch devices, first tap previews
  and second tap opens
- Sanitized Markdown, stable section links, and a generated table of contents
- Expandable standards-covered tags beneath each page's table of contents
- A standards coverage report with root class-folder icons, folder filtering, and
  a print/PDF layout that preserves the active filter in the report title
- Copy and Open in IDE buttons on Python, JavaScript, HTML, and CSS code fences.
  For signed-in users, every click atomically creates a new correctly typed file
  such as "Wiki Examples/Wiki Example - Loops - 1.py"; an existing editor file
  or prior wiki example is never replaced. Guests continue to use a temporary
  unsaved editor buffer.
- Inline images, pre-encoded MP4 video, and PDF viewing; other allowed files can
  be organized in the same tree and downloaded. Wiki images reserve their
  dimensions and begin loading shortly before they enter the viewport to reduce
  bandwidth without causing content to jump.

Student and teacher workflow:
- Signed-in students can add or remove personal bookmarks. They appear in the
  Bookmarks menu.
- Teachers use Feature for class to select a page or folder for one owned class.
  A featured folder always includes its current descendants, including children
  added later.
- Guests see the complete published tree in the order chosen by the admin, with
  no class-specific featured section.

Admin Wiki Manager:
1. Sign in as admin and choose Wiki Manager in the top bar.
2. Use the Home tab to change the landing-page title, supporting text, site footer,
   structured Standards, and External Resources table. Standards require an ID and
   description and can be assigned to individual pages from Item settings. The
   page editor's standards browser searches full IDs and descriptions, can show
   selected standards only, and keeps the complete description readable. To add
   standards in bulk, choose Import CSV and upload a UTF-8 file with Standard ID and
   Description headers. Existing matching IDs are updated and new IDs are appended.
3. Use the Content tab to create folders and pages, or upload an existing .md
   page. Folder and page icons accept standard Unicode emoji; the picker includes
   coding, JavaScript, server, and system-administration choices. Drag the tree handle to move
   items before, after, or inside folders; Move Up/Down remains available. New pages are drafts;
   expand their folders in Wiki Manager and select Published when they are ready
   to appear in the public contents sidebar.
4. Edit Markdown with an independently autosaved draft. Page settings collapse to
   keep the editor in view, and Editor, Split, and Preview modes make better use of
   the available screen. Published content remains unchanged until explicit save.
5. Place the Markdown cursor where an image belongs and choose Insert Image. The
   device file picker opens first; after selecting a file, set its alt text,
   caption, alignment, and width. A visible image directive is inserted at the
   saved cursor position and controls its vertical placement and preview. Removing
   the directive removes the image from the page. Image assets do not appear in
   the public or admin content tree.
6. Use the Media tab to upload and review images. Permanent deletion also removes
   the stored file and its directives from published pages and autosaved drafts.
   Upload videos and other attachments from Content, then move and reorder them in
   the folder tree.
7. Review the latest three published page revisions and the compact admin-only analytics tab. Search analytics
   count completed searches only: selecting a result or submitting with Enter or
   the Search button.

Allowed uploads are PNG, JPEG, WebP, GIF, MP4, PDF, TXT, CSV, PY, JS, HTML, CSS,
JSON, and ZIP. The server verifies both the extension and basic file signature.
HTML, JavaScript, and ZIP attachments are always downloaded rather than rendered.
For predictable playback and good iPad compatibility, encode video as an MP4 with
H.264 video, AAC audio, and web-optimized/fast-start metadata before uploading.

Wiki backup and restore:
- Download Backup creates a portable ZIP containing the catalog structure,
  settings, Markdown, media, drafts, revisions, class features, and analytics.
- Personal and Lesson Material bookmarks are intentionally excluded.
- Restore validates paths and checksums, creates an automatic pre-restore backup,
  replaces wiki content/settings, and preserves the bookmarks currently on the
  server.
- Runtime data is stored in wiki_data/ and temporary/downloadable archives in
  wiki_backups/. Both are ignored by Git. For isolated deployments or testing,
  set EAGLEIDE_WIKI_DATA_DIR and EAGLEIDE_WIKI_BACKUP_DIR to absolute paths.

Default limits are 1 GB per asset and 10 GB total wiki media. Operators can change
wiki_max_asset_mb and wiki_total_asset_mb in the application configuration.

================================================================================
                         5B. WEEKLY LESSON PLANS
================================================================================

Teachers open Lesson Plans from their dashboard, choose one of their classes and
a Monday-through-Friday week, write each day's plan in Markdown, browse the full
published wiki contents tree to attach pages, add external webpage links with
automatically detected titles, add weekly notes, and choose Apply & Publish.
Standards assigned to linked wiki pages are collected separately for each day and
shown in a layered, scrollable standards popout. Long daily content scrolls inside
that day only.

Use Plan source to link sections owned by the same teacher. A linked section uses
the selected source class's canonical weekly plans, so publishing from either
section updates one shared plan while each class keeps its own title, students,
public link, and embed link. Choose This class (independent plan) to unlink it.

Signed-in students and teachers see the selected class's current weekly plan on
the wiki home. Students can move backward one calendar week at a time, including
weeks without a published plan, then move forward again through the current week.
Teachers can also copy an unlisted public link or a responsive 16:9 iframe embed
code for families, principals, and other nonusers. Public and embed views show the
current week by default, expose previous/next calendar-week controls, and never
list themselves on the wiki home. Reset Link immediately revokes old public and
embed URLs.

Choose Print / Save PDF in the teacher dashboard to open the selected past,
current, or future week in a short-lived, teacher-only landscape print view. Then
select Save as PDF in the browser print dialog. Screen views preserve independent
day scrolling; print expands content for a readable, printer-friendly document
and shows standard IDs without full descriptions. Printed standards use two
columns per day, show at most 12 IDs, and summarize the remainder as "+ n more."
Runtime data is stored in lesson_plans/ and can be relocated with
EAGLEIDE_LESSON_PLAN_DATA_DIR.

================================================================================
                            6. AI FEATURES
================================================================================

Requires Ollama to be running with a compatible model.

--------------------------------------------------
CODE EXPLAINER
--------------------------------------------------
- Click "Explain Code" button
- AI analyzes your code and provides feedback
- Identifies errors and suggests fixes
- 30-90 second cooldown between requests

--------------------------------------------------
CODING CHALLENGES
--------------------------------------------------
- Select difficulty level (1-5)
- Get random challenge from challenges.csv
- Submit solution for AI grading while signed in
- Each account keeps one latest score per challenge
- Leaderboard totals all challenge scores for every account
- Teachers can enable or disable student challenge access per class from the
  Classes dashboard. The switch hides the Challenge tab and is enforced by the
  challenge APIs; teachers and admins retain preview access.

--------------------------------------------------
AI ASSISTANT (TUTOR)
--------------------------------------------------
- Chat-based help for Python questions
- Provides hints, not complete solutions
- 15 second cooldown per message
- Guided learning approach

================================================================================
                          7. ASSIGNMENT SYSTEM
================================================================================

--------------------------------------------------
FOR STUDENTS
--------------------------------------------------
1. View assignments in the Assignments tab only after joining a class
2. Join a class from the Assignments tab using the 6-character class code
   (once joined, students cannot self-leave)
3. Current and Past tabs show released assignment titles and due dates. Click a
   title to expand details. Unreleased drafts stay hidden.
4. Sign in with your student account
5. Turn in selects your open file by default. Choose a workspace file or upload
   an attachment. When multiple files are enabled, combine the files you need.
6. Submitted work shows a green checkmark. View submission opens your saved
   files read-only; scores and shared feedback also remain available in Past.
7. A teacher-provided extended deadline skips weekends and stays in Current
   until that deadline. With a no-deadline accommodation, late submissions
   remain available in Past while the assignment is explicitly unlocked.
8. In class only assignments use the class meeting schedule. Choose Request
   extension on released work to send the teacher a reason and number of days.

--------------------------------------------------
FOR TEACHERS
--------------------------------------------------
1. Login with a teacher account (created by admin)
2. Teachers create classes and receive random 6-character join codes
3. Teachers manage class membership (remove students, lock/unlock, reset
   passwords) and can delete classes
4. Deleting a class unassigns all enrolled students so they can join a new class
5. Create new assignments with:
   - Assignment name
   - Task description
   - Maximum score
   - Target class
6. Lock/unlock assignments
7. Edit or delete assignments from the assignment manager
8. Review the complete class roster, including students marked Not turned in
9. Open submissions in the teacher editor, move between them with previous/next
   controls, and return through the minimized dashboard bar
10. Set manual scores, queue built-in AI grading, or export all submissions for
    grading by an external AI
11. Review grading feedback and override suggested scores at any time
12. Export student-number/score CSV files as points or one-decimal percentages
13. In Classes, edit each student's extended weekdays or no-deadline
    accommodation, and set the class submission hours/time zone. Accommodations
    are private to that student. Manual assignment locks still apply.
14. Assignment creation/editing controls multiple files, maximum file attempts
    (0 means unlimited), and In class only or Any time submission.
15. Submitted files are kept together in protected student/revision folders.
    Select any file to preview/download; History retains three prior submissions.
    Grading always uses the latest; AI includes only its .py and .js files.
16. Edit feedback under a student's submission. Students see the edited version
    only when assignment feedback sharing is enabled. Un-submit restores one
    used attempt after accidental submission and keeps the previous evidence.
17. In Resources > Assignments, Present opens a large title/details display for
    classroom screens. Close or Escape returns to the ordinary view.

AI grading systems (per assignment):
- Legacy grader remains the default, with its existing instructions and rigor.
- External AI is the third option. Select criteria, enter or generate a valid
  point-based rubric, then save it. Download grading package creates one text
  file with a system prompt, assignment details, approved rubric, and every code
  submission. EagleIDE excludes roster names, class details, teacher identity,
  filenames, and its name/timestamp submission headers; each submission is keyed
  only by student email. Student-authored source remains verbatim.
- The package instructs the external AI to return only RFC 4180 CSV with the exact
  columns `student_email,score,feedback`. Upload completed CSV validates the exact
  header, one unique row for every current submission, score range/precision, and
  feedback limits before changing anything. A valid file atomically fills code
  scores and feedback. Built-in AI queue controls are unavailable in External AI
  mode.
- To try the new system, expand the assignment in Manage & Grade and select
  "Rubric grader (Beta test)". Check the criteria the grader should consider,
  then click Generate rubric. The AI uses the saved assignment description,
  selected criteria, and maximum code score to propose point-based criteria.
- Review the rubric, edit its expectations or point weights, or regenerate it.
  Keep each heading as "Criterion name (N points)" and the final "Total: N points"
  line. Criterion weights must add up to the maximum. Accept rubric & save beta
  grader enables grading. Generation alone does not replace the accepted rubric.
- Beta grading uses only selected, accepted rubric criteria, not legacy rigor or
  automatic extra penalties. The server verifies every criterion was evaluated
  and sums earned credit, deriving deductions from each criterion's budget. Each
  result must cite concrete source evidence even when awarding full credit; the
  grader uses proportional best-fit judgment: full credit for reasonably
  demonstrated expectations, partial credit for meaningful incomplete work, and
  zero only when a requirement is absent or fundamentally incorrect. Teacher
  feedback presents the score, strengths, criterion-by-criterion evidence, gaps,
  and deductions as readable cards. In the teacher table, feedback opens in a
  full-width row and its cards flow across the available width. Full credit means
  earned points equal the budget, not a deduction of that value.
- Changing the assignment description, point maximum, or checklist requires a
  new accepted rubric. Jobs reject changed grading settings instead of saving a
  stale result. You can switch back to Legacy grader and save its settings.
- AI reviews source code; it does not execute submissions or prove runtime
  behavior. Teachers should review suggested scores and can override them.
  Feedback stays teacher-only unless the teacher explicitly shares it. Shared
  student views use friendlier labels and hide the teacher integrity-review card.
- The checklist is one column ordered into Foundation (rigor 1-4), Working and
  clear code (5-6), Robustness and maintainability (7-8), and Advanced quality
  (9-10). These groups guide selection only; they never apply automatic penalties
  or select extra criteria. Existing checklists and accepted rubrics are preserved.
- Generation requests structured criterion data from Ollama, then the server
  formats canonical headings and scales the AI's nonnegative relative point
  weights to the exact assignment maximum using deterministic largest-remainder
  allocation. This removes exact arithmetic from the model's responsibilities;
  teachers still review/edit all final point values before accepting. All-zero
  weights, missing/extra criteria, and incomplete descriptions are rejected.
  All criteria may be selected. Each generated criterion has one short full-credit
  expectation (120 characters maximum), with shared proportional partial/zero
  credit rules. Drafts are limited to 4,000 characters; teacher edits still allow
  12,000. Creation never sends submissions, legacy instructions, or editor context.
  Small beta grading requests return one compact earned-credit entry per selected
  criterion. With many criteria or a long submission, EagleIDE inspects every
  source character in line-labelled chunks, collects compact rubric evidence,
  grades at most six criteria per response, and combines validated earned credit
  on the server. Invalid or length-truncated output receives one correction
  attempt; copied rubric expectations, generic full-credit claims, and placeholder
  feedback cannot replace a saved grade. Grade All processes one submission at a
  time by default so multi-stage requests do not compete for local Ollama memory
  and expire. Operators with a model proven to sustain parallel grading may raise
  `EAGLE_ASSIGNMENT_AI_BATCH_SIZE` up to the global AI concurrency setting.
  Admin Settings > AI Features > Rubric context limit defaults to 16,384 tokens
  and accepts 2,048-65,536. Match it to the model's supported context; larger
  settings may require more memory. Creation and beta grading conservatively
  estimate context tokens from text and UTF-8 size, reserve output/template
  headroom, and keep the HTTP byte safeguard separate from the model context.
  Smaller calls allocate less context. A stage that still cannot fit fails without
  truncating source or replacing a saved grade. Legacy grading and other AI
  features retain their settings.
  Use a current local Ollama server with JSON-schema structured-output support.
- Troubleshooting: generation/save errors show the HTTP status and endpoint.
  Server-generated rubric errors also include a reference ID, failure stage,
  model, timeout, context size, and available output-size/finish details. Each
  rejected attempt logs the specific validation reason without raw model text.
  Rejected model output returns JSON HTTP 422 instead of 502 so reverse proxies
  that intercept server errors do not replace the details with an HTML error.
  Give the reference
  to the administrator to correlate server logs. HTTP 404 with a non-JSON response
  can indicate an outdated/unrestarted server; non-JSON 502/504 responses can
  indicate a reverse-proxy failure or timeout. Do not share credentials or student
  code to troubleshoot these errors; neither is included in the diagnostics.

Notebook assignments use the same teacher-owned skill catalog shown in Dashboard
> Skills. The prompt composer includes a searchable, scrollable skill sidebar
with each tag's description plus Select visible and Clear actions. Selecting a
skill for a notebook assignment attaches it to that class automatically so the
tag and description stay consistent with the class skill catalog. Notebook
practice is formative and does not add scores to mastery reports.

Notebook practice and reliability:
- Students expand one challenge at a time, insert an editor code snapshot or
  write a coding explanation, then choose Submit for feedback. Feedback is
  queued automatically through the shared AI dispatcher. A red-ink comment and
  short sticky note evaluate code quality and the assignment requirements.
  Separate Markdown topic notes explain the primary coding concept and give
  general reminders. Expanded challenges sit on paper index cards in the notebook.
- Edit / add notes lets students personalize the generated notes. Personal edits
  survive later feedback. Empty, comment-only, and unrelated responses receive
  a request for a coding attempt, rather than a worked answer. AI feedback stays
  within the programming topic. The admin notebook feedback switch applies;
  general and class AI switches do not affect notebook prompt feedback.
- Wait three minutes before resubmitting the same prompt. One feedback job per
  student may be pending; the notebook queue holds up to 256 jobs and sends
  practice requests one at a time. Time waiting in the queue does not spend the
  model's generation timeout; Ollama capacity errors trigger shared backoff and
  retries. Accepted pending work resumes at server startup, even with browsers
  closed. Failed feedback keeps the attempt and allows an immediate retry.
- Drag the notebook's left edge, or focus it and use the arrow keys, to resize.
  The padlock locks only the current tab for browsing. Unlock to edit again.
  Teachers can choose View notebook beside a student in Dashboard > Classes for
  a read-only notebook check; class co-teachers have the same viewing access.
- Notes save after a typing pause. Unsaved drafts are also kept on this device
  when browser storage is available, including on class changes or page hiding.
  Reopening restores drafts. Newer server changes are merged; overlapping edits
  are preserved in a Recovered notes tab. Use Save copy if storage or networking
  fails. Device recovery is not a substitute for a successful server save.
- Run Here uses the same execution slot as the IDE. Only the active code block
  accepts input. Edit code opens a dedicated code editor that preserves mobile
  indentation; notes, code, and legacy prompt responses remain readable.
- Insert Photo opens the device photo picker (including the iPad camera/library).
  Photos are scaled to at most 1920 pixels per edge and saved in the workspace's
  images folder. They count toward storage and file limits and open in Files.
  Teacher notebook checks include photos. Remove photo removes it from the page;
  the image file stays available in Files and can be deleted there. Shared tabs
  include independent, quota-counted image copies in the recipient's workspace.

================================================================================
                            8. ADMIN PANEL
================================================================================

Access: Click the "⚙" button in the top bar and sign in with admin credentials.

--------------------------------------------------
ADMIN SETTINGS (⚙ button)
--------------------------------------------------
- Edit page title and top bar color
- Configure AI settings (Ollama URL, model, assistant preprompt)
- Enable/disable general AI features and notebook prompt AI feedback independently
- Configure Python memory per run (750 MB by default)
- Configure the site-wide concurrent run limit (8 by default; operator and CPU ceilings still apply)
- Enable or disable managed Python modules through a dependency-aware access list
- View live active/queued runs, reserved-memory, and native-containment status
- Halt an active or queued execution; the affected user receives a shell message
- Configure HTML runtime settings
- Enable/disable student self-registration
- Create teacher accounts
- View student list with registration and last-sign-in timestamps

--------------------------------------------------
USER MANAGEMENT (👥 Users button, admin only)
--------------------------------------------------
See Section 9 (User Management) for full details.

--------------------------------------------------
IMPORTANT
--------------------------------------------------
Admin sessions are temporary (token stored in memory) and cleared on server
restart. Always keep your admin password secure. Admin credentials (email +
encrypted password) are stored in config.txt.

================================================================================
                           9. USER MANAGEMENT
================================================================================

Access: Click the "👥 Users" button in the top bar (visible only when signed
in as admin).

--------------------------------------------------
OVERVIEW
--------------------------------------------------
The User Management panel provides the admin with full control over all student
and teacher accounts. Admin cannot view the contents of user files from this
panel — all file operations are performed blindly to protect user privacy.

--------------------------------------------------
PER-USER STATISTICS
--------------------------------------------------
Each user row displays:
- Name and email address
- Role (student / teacher)
- Enrolled class (if applicable)
- Account creation date
- Last sign-in timestamp
- Last known IP address (recorded at each login)
- Storage used (total bytes / KB / MB)
- Total file count
- Account status (Active / Disabled)

--------------------------------------------------
BULK OPERATIONS
--------------------------------------------------
Select multiple users with checkboxes (or use "Select All") to perform:

  Enable Selected    - Re-activate disabled accounts
  Disable Selected   - Prevent selected accounts from signing in without
                       deleting any data; active sessions are revoked
  Clear Files        - Permanently delete ALL stored files for selected
                       accounts; the accounts themselves remain active
  Delete Selected    - Permanently delete the account record AND all files
                       for each selected user; this cannot be undone

--------------------------------------------------
SINGLE-USER ACTIONS
--------------------------------------------------
Each row has individual action buttons:
- Reset PW   - Generate a temporary random password (shown only to admin)
- Disable / Enable - Toggle account lock status
- Files      - Clear all stored files for that account
- Delete     - Permanently delete the account and all its files

--------------------------------------------------
DELETION BEHAVIOR
--------------------------------------------------
When a user is deleted:
- Their account record is removed from users.json
- All active login tokens are invalidated
- They are removed from any enrolled class
- If a teacher, all their classes are deleted
- All files in their user directory are permanently deleted
- New accounts registered with the same email start completely fresh

--------------------------------------------------
PRIVACY NOTE
--------------------------------------------------
Admins cannot browse or read the content of user files from any admin panel.
The clear-files action deletes files without exposing their content. This design
ensures user data remains private while giving admins the administrative control
they need.

================================================================================
                         10. SECURITY ARCHITECTURE
================================================================================

--------------------------------------------------
AUTHENTICATION
--------------------------------------------------
- Student/teacher passwords hashed with bcrypt (cost factor >= 12)
- Admin password encrypted at rest with Fernet symmetric encryption
- Admin credentials compared using HMAC constant-time comparison to prevent
  timing-based enumeration
- All session tokens are 128-bit random hex strings (uuid4)
- Tokens are ephemeral — server restart invalidates all sessions

--------------------------------------------------
RATE LIMITING
--------------------------------------------------
- Student/teacher login: max 20 attempts per 15 minutes per IP
- Admin login: max 10 attempts per 15 minutes per IP
- Registration: max 5 accounts per hour per IP

--------------------------------------------------
CODE EXECUTION SANDBOX
--------------------------------------------------
Python:
- Code runs in a dedicated sandbox worker process (sandbox_worker.py), separate
  from the web server interpreter
- User code executes in a dedicated namespace with explicit safe builtins only
- Imports are restricted to the Python standard library, reviewed
  Matplotlib prerequisites, and modules stored in the student's workspace.
  Server-only packages are not exposed just because they are installed.
- Security-locked modules include process, raw networking, FFI/native-memory,
  GUI, and interpreter-control surfaces such as subprocess, multiprocessing,
  socket, ssl, ctypes, cffi, mmap, resource, fcntl, pty, and tkinter.
- Linux Landlock ABI 3+ provides the native filesystem boundary required by
  sqlite3, inspect, NumPy, Pillow, and Matplotlib. These modules fail closed
  without it.
- File I/O is boundary-checked against the user's workspace root (realpath +
  normalized path checks to block traversal and symlink escapes)
- os process-spawn APIs (fork/exec/spawn/system/popen) are blocked; sensitive
  os filesystem helpers are path-guarded to the same workspace boundary
- Resource limits include 750 MB virtual memory by default, 64 open file
  descriptors, bounded processes/threads, CPU time, file size, write budget,
  output, and active wall time
- SQLite URI paths and extension loading are blocked; native writes remain
  subject to workspace, storage, per-file, and run limits
- Matplotlib uses the Agg backend with one thread for common numerical runtimes
- Wall-clock timeout enforced per execution
- Output capped at a maximum byte limit to prevent flooding
- Supported function parameter and return annotations are checked while Python
  runs. Access to underscore-prefixed protected/private members outside a class is
  also diagnosed. These educational warnings appear in yellow, are capped, and do
  not stop execution or change the program's result.

JavaScript:
- Code runs in a Node.js subprocess
- Student code runs in a restricted VM context without require(), process,
  Buffer, or network APIs
- The V8 heap is capped at 384 MB; POSIX also applies a separate 1.5 GB
  virtual-address ceiling because V8 reserves address space beyond its heap
- Standard execution timeout applies

--------------------------------------------------
API SECURITY
--------------------------------------------------
- Every API route requires appropriate token in request headers
  (X-Admin-Token, X-Teacher-Token, or X-User-Token)
- Path traversal prevented on all file operations via _validate_user_path()
- User files are strictly isolated -- users can only access their own files
- All HTML rendered from user data uses DOMPurify sanitization
- Text rendered in the DOM uses textContent / escapeHtml() (no innerHTML
  with raw user data)

--------------------------------------------------
HTTP SECURITY HEADERS
--------------------------------------------------
All HTTP responses include:
- X-Content-Type-Options: nosniff
- X-Frame-Options: SAMEORIGIN
- Referrer-Policy: strict-origin-when-cross-origin
- Permissions-Policy: geolocation=(), camera=(), microphone=()

--------------------------------------------------
STORAGE LIMITS
--------------------------------------------------
- Per-user storage cap (configurable in config.py, default 250 MB)
- Per-account file count limit (default 100 files)
- Per-folder file count limit (default 20 files)

--------------------------------------------------
SECURITY RECOMMENDATIONS FOR PRODUCTION
--------------------------------------------------
1. Run behind a TLS-terminating reverse proxy (nginx + Let's Encrypt)
2. Set a strong, unique admin password at first startup
3. Restrict the HOST to 127.0.0.1 and proxy through nginx/Apache
4. Isolate the server process (Docker, systemd sandboxing, or similar)
5. Keep Python and Node.js updated
6. Regularly review access logs for suspicious patterns
7. For JavaScript execution: network-isolate the server if students
   could abuse Node.js network APIs
8. Run EagleIDE as a dedicated unprivileged service account, not root
9. Confirm "Native containment ready" in Admin Settings → Python Runtime before
   assigning SQLite, Inspect, NumPy, Pillow, or Matplotlib work

================================================================================
                          11. FILE STRUCTURE
================================================================================

Core Files:
  app.py              - Main Flask application server
  sandbox_worker.py   - Isolated Python execution worker runtime
  sandbox_policy.py   - Student module catalog and security-locked import policy
  sandbox_containment.py - Linux Landlock filesystem containment
  config.py           - Configuration settings and defaults
  index.html          - Single-page web interface
  challenges.csv      - Coding challenge bank
  requirements.txt    - Python dependencies
  README.txt          - This file

Auto-Generated Directories:
  sandboxes/          - Temporary code execution folders
  assignments/        - Assignment JSON files
  assignment_submissions/ - Uncounted class/assignment submission copies
  user_files/         - Per-user file storage (one subdirectory per account)

Auto-Generated Files:
  config.txt          - Runtime configuration (persisted)
  users.json          - User account records (passwords bcrypt-hashed)
  classes.json        - Class records and enrollment data
  challenge_scores.json - Per-account challenge score tracker
  .admin_key          - Fernet key for admin password encryption (keep secure)

================================================================================
                          12. IMPORTANT NOTES
================================================================================

WARNING: SECURITY
--------------------------------------------------
- Set a strong admin password at first startup
- Python code runs in a sandboxed subprocess with import, native filesystem,
  process, and resource restrictions; native modules require Linux Landlock
- Execution timeouts prevent infinite loops
- For public internet exposure: always use HTTPS via a reverse proxy
- The .admin_key file must be kept secure; losing it requires re-running
  first-time setup

WARNING: OLLAMA CONFIGURATION
--------------------------------------------------
If Ollama is on the SAME machine:
  "ai_ollama_url": "http://127.0.0.1:11434"

If Ollama is on a DIFFERENT machine:
  "ai_ollama_url": "http://<ollama-server-ip>:11434"
  Example: "http://192.168.0.105:11434"

Make sure Ollama is running and the model is downloaded:
  ollama serve
  ollama pull gemma3:4b

WARNING: CHALLENGES.CSV FORMAT
--------------------------------------------------
File must have columns: difficulty,points,text
Example:
  difficulty,points,text
  1,5,Write a function that adds two numbers
  2,10,Create a loop that prints even numbers from 1 to 20

================================================================================
                          13. TROUBLESHOOTING
================================================================================

Problem: JavaScript files won't run
Solution:
- Verify Node.js is installed: node --version
- Ensure version is 18 or higher
- Check that the file has a .js extension
- Check browser console for errors

Problem: input() not working in JavaScript
Solution:
- The input() function is provided automatically for .js files
- Wait for [[_IDE_INPUT_]] token to appear in the shell
- Type your input and press Send or Enter
- Do NOT use readline or process.stdin directly; use input() instead

Problem: Browser trying to autofill the shell input with saved passwords
Solution:
- This is prevented by autocomplete="off" on the shell input field
- If autofill still appears, dismiss it; it will not affect code execution

Problem: Server won't start
Solution:
- Run ./start.sh rather than system Python directly
- Check that Python 3.12+ and Node.js 18+ are available
- Check if port 8000 is already in use, or set a different PORT
- On Linux, run EAGLEIDE_SETUP_ONLY=1 ./start.sh to revalidate the environment

Problem: AI features not working
Solution:
- Verify Ollama is running: ollama serve
- Open Admin Settings > AI Features and check the runtime URL/model values
- Use "Test Ollama & Model"; the first load of a larger model can take longer
- Verify model is installed: ollama list
- Check ai_explainer_enabled is True
- For notebook practice, check ai_notebook_feedback_enabled instead; general
  and class AI switches do not control notebook prompt feedback
- Increase the bounded response timeout if the selected model loads slowly
- Runtime dashboard values are stored in config.txt; config.py is defaults only

Problem: Code won't execute
Solution:
- Check browser console for errors
- Verify Python is installed
- Check file permissions on sandboxes/ directory

Problem: Can't login to admin
Solution:
- Verify admin credentials set during first-time setup
- Server restart clears admin tokens (re-login required)
- If credentials were lost, delete config.txt and .admin_key — server
  will prompt for new credentials on next start (WARNING: this resets
  the encrypted admin password)

Problem: Getting "Too many login attempts" error
Solution:
- Sign-in attempts are no longer limited by IP or account. Students,
  teachers, and administrators can retry immediately on a shared school network.
- Deploy the latest server code and restart the server if an older instance
  still returns this message; also check any external proxy/authentication rules.
- New-account registration has a separate default allowance of 120 successful
  registrations per hour per network (EAGLE_REGISTRATIONS_PER_HOUR_PER_IP).
  Sign-ins and incorrect passwords do not count against it.
- Removing sign-in throttles also removes application-level brute-force
  lockouts. Use strong passwords and appropriate school network protection.
- Sessions survive reloads and temporary network failures within the same tab.
  Closing the tab or restarting the server still requires signing in again.

Problem: Input() not working
Solution:
- Wait for [[_IDE_INPUT_]] token to appear
- Type input and press Send or Enter
- Check terminal panel is visible

================================================================================
                        14. NETWORK DEPLOYMENT
================================================================================

For classroom or multi-user deployment:

1. Find server IP address:
   - Windows: ipconfig
   - Mac/Linux: ifconfig or ip addr

2. Start server on all interfaces:
   HOST=0.0.0.0 PORT=8000 python server_launcher.py

3. Students access via:
   http://<server-ip>:8000
   Example: http://192.168.1.100:8000

4. Configure firewall to allow port 8000

5. If using Ollama on a different machine:
   - Update the Ollama URL in Admin Settings (persisted to config.txt)
   - Ensure Ollama server is accessible on network

6. For HTTPS (strongly recommended for internet-facing deployments):
   - Run a reverse proxy (nginx, Apache, Caddy)
   - Obtain a TLS certificate (Let's Encrypt / Certbot)
   - Proxy HTTPS traffic to localhost:8000

================================================================================

================================================================================
                  15. OPTIONAL NETWORK SIMULATOR
================================================================================

EagleIDE includes a modular browser-based Network Simulator for LANs,
routing, VLANs, IPv4/IPv6, wireless, RSTP, stateful firewalls/PAT, safe
cybersecurity scenarios, Wireshark-style packet capture, and automatically
graded labs. Seeded background traffic runs in a Web Worker so realistic ARP,
DHCP, DNS, HTTP/TLS, and attack-indicator traffic does not block the editor UI.

DHCP clients support Automatic and Manual addressing. Router LAN ports have
independent gateway addresses, masks, and VLANs; a DHCP scope binds to one LAN
interface and derives its gateway/mask/VLAN to prevent contradictory settings.
Packet Test can broadcast DHCP Discover and display the full
Discover, Offer, Request, and Acknowledgment exchange.

Physical ports are finite: PCs and laptops have one LAN port, servers have four,
Layer 2 and Layer 3 switches have eight Ethernet ports, and routers separate WAN from LAN. Cable
creation prompts for an available port at each endpoint. Ports expose link state
and speed controls. Ethernet, fiber, and serial links render differently, and
line thickness reflects the slower endpoint's negotiated speed. Authenticated
wireless clients display a dotted association to their nearest matching WAP.
Server LAN ports have independent IPv4 configuration.
Routers support static or ISP-DHCP WAN addressing and NAT.

Layer 2 switches provide access/trunk VLAN behavior without routing. Layer 3
switches add SVIs, inter-VLAN routing, static routes, and ordered ACLs. Routers
also support ordered protocol/source/destination/port ACLs. Layer 3 switch ACLs
can be attached to an SVI such as VLAN20, matching common inter-VLAN practice.
Blocked packet animation stops at the enforcing device and clearly identifies
ACL, VLAN, firewall, link-state, routing, gateway, or service failures.

DNS servers include structured A, CNAME, and NS records, recursive resolution,
fallback forwarders, TTL caching, and multi-level delegation. The DNS + HTTP
packet workflow resolves a domain and then simulates TCP/80 and an HTTP GET.
Packet traces can be stepped or played in a continuous loop with an animated marker
moving one physical link at a time; the Play button becomes Stop while looping.
Device settings use touch-friendly menus for finite choices and topology-aware
suggestions for masks, VLANs, SSIDs, networks, domains, and ports. IPv4, gateway,
DNS, and pool-address fields remain direct entry to avoid long menus. The
Configuration and Network Tools panes are resizable. The bottom Reference tab
lists supported CLI commands, common service ports, and common acronyms.

Administrator:
- Open Settings -> Network Sim to enable or disable the app globally.
- Admins can privately preview it while disabled.

Teacher:
- Open Dashboard -> Network Sim.
- Select a class, allow class access, and assign one of the built-in labs.
- Use Open to Demonstrate for a temporary teacher copy with the Lab Guide and
  solution visible beside the simulator.
- Expand a lab to see student instructions, the step-by-step solution, and each
  student's completion state, objective progress, score, and last save time.

Student/guest:
- Use Network Sim in the top bar when access is enabled.
- Start blank, open an example, or resume an assigned lab.
- Follow the practice objectives included with every example topology.
- Reset any selected device to defaults without removing its cables.
- Guests can simulate and export but cannot save.

See docs/NETWORK_SIMULATOR.md for the full illustrated workflow, device
capabilities, lab descriptions, command reference, and operations notes.

================================================================================
                         16. NATIVE THE LAB
================================================================================

The Lab is the hands-on workspace for lab reports, simulations and class servers.
Its home page focuses on searchable lab reports. Folders start collapsed; open one
to browse square report cards in a horizontal row using its scrollbar, a trackpad,
or a touch swipe. Selecting one opens a full-width
report directly below its cards, with autosave and portrait printing. Site navigation
and square-cornered report action bars at the top and bottom stay available.
The Lab tabs remain available while working. Tabs retain your open report and
manual search. Simulator keeps your personal saved diagrams and returns to the same
tab after editing. Data Center appears when the class has assigned servers; every
authorized server is shown as Checking before its status is known, then updated
in place. Lab Manual has its own searchable reference tab.
It is off by default. See "Native The Lab" near the beginning of this file for
deployment, classroom access, credential storage, and lab-report instructions.

================================================================================

Teacher make-ups and review
--------------------------
Open an assignment in Teacher Dashboard > Assignments and choose Extension
requests or Grant extension. The class owner can approve, deny, or adjust the
requested days. A positive grant ends at school dismissal after the selected
number of school days and follows the assignment's submission hours. A zero-day
grant reopens submissions immediately through today's dismissal. Use Revoke
extension to remove a grant. Previous work and grades stay intact.

"Grade written responses by question" shows the class answers together. Use 0,
Half, Full, or enter a score and choose Save. Half credit can include fractions.

The assignment-menu "Highlight pasted text" toggle controls yellow highlights in
teacher submission views and small roster flags. It is saved on this browser and
can be turned off for presenting. Students see no added editor indicators. This
records paste events after this feature is installed; it cannot identify the
source, detect AI, prove misconduct, or cover direct uploads/outside-IDE changes.
Client-side tracking is inspectable and can be bypassed. Treat flags as a prompt
for review, alongside the student's work and classroom context.

The IDE reference pane shows today's agenda for the active class. Wiki links open
in that pane, and Wiki contents stays at the top. Collapse the agenda for more
reading space. Students can show or hide the teacher stream with the arrow over
the editor's line numbers. It turns red when the teacher is live. Use Follow
teacher to keep the teacher's current line centered, or turn it off to scroll
independently. The stream shows the teacher's caret and highlights the text
they select to point out parts of the code. It only takes space when a file is
open in the editor. You can keep browsing Files while the teacher is live.

Select text in a personal or group file, then choose Edit > Add Annotation.
Hover over a highlight to read it, or click it to reply. Close a single message
to check off an item, or close the annotation to remove the whole thread.
View Annotations in the Edit menu also opens threads with the keyboard.
Annotations follow their text through edits and close when the selection is
deleted. Teachers can annotate during a group visit or from read-only audit.

Open a .md file to read its formatted notes, or choose Edit Markdown to write.
The toolbar includes headings, formatting, lists, checklists, and Python code
blocks. Try Examples/markdown.md for a sample. While a Markdown file and a
notebook notes tab are open, use Notes → Markdown to insert the notebook
selection (or page) into the file, or Markdown → Notes to insert a formatted
copy into the notebook.

Clipboard controls and recorded assignment files
-----------------------------------------------
Teacher Dashboard > Classes has an "Editor copy and paste" setting: Allow,
Always block, or Block while an outstanding assignment accepts submissions.
Outstanding is personal to each student: required files or questions are still
missing, and their submission window is open. Restrictions apply across enrolled
class switches and cover copy, cut, paste, and text dropping in code editors.
Teachers and administrators are exempt. These browser controls discourage casual
copying; they cannot establish independent authorship.

Student workspace text files up to 256 KiB record changed editor samples about
every two seconds. Small batches upload in the background around every 15
seconds. A bounded device journal retries interrupted uploads. Original files
from existing controlled assignments remain available in the same Turn in picker.

Open a submitted file and choose Edit history to play or seek through recorded
changes. The slider is green during the configured class meeting hours and red
outside class. Timestamps appear in the class time zone. Pasted text is
highlighted when the original editor recorded it. Gaps are possible with
direct uploads, old assignments, large edits, or network outages.

Unsubmitted history expires after 14 days. Submitted timelines stay available
until the class owner chooses Finalize grading. Submissions and playback close
then, and the server schedules history deletion within 72 hours. Submission
files, grades, and feedback remain available. Administrators can check storage
in Trash cleanup. Set EAGLE_WORKSPACE_HISTORY_ENABLED=0 to pause new recording
while retaining playback and cleanup.

For support or issues: https://github.com/bkgodwin/EagleIDE

Last Updated: 2026-11-02
WIKI MANAGER ACCOUNTS AND RECOVERY (October 2026)
-----------------------------------------------
Administrators can create a Teacher or Wiki manager in Users > Create staff
account. Wiki managers sign in normally and can add, edit, publish, move and
delete wiki pages, folders and media, and edit wiki Home content. They also have
a personal IDE and access to globally enabled tools. They cannot manage accounts
or classes, read wiki analytics, export wiki backups, or roll back the whole wiki.

The main administrator can open Wiki Manager > History & rollback. Every content
edit, including draft autosaves, records its actor and creates a milestone of the
wiki immediately BEFORE that edit. Milestones begin with the first edit after
upgrade; earlier edits are not retroactively recoverable. Restore before this
edit rolls back wiki content/settings and creates a new milestone of the state
being replaced. Current bookmarks, analytics, and class features survive where
their target nodes still exist. The private audit log survives all rollback.

Milestone expiry is managed in Settings > Trash cleanup and starts disabled
(suggested age: 14 days). Enabled cleanup runs hourly or with Clean now.
Unchanged media are shared across milestones. A 20 GiB
history file/manifest budget blocks new edits if necessary to retain unexpired
milestones. History normally lives in wiki_backups/history; if the configured
backup directory is inside the wiki directory, it uses the sibling hidden
.<wiki directory name>-history folder. Include it in private encrypted instance
backups; portable wiki exports do not include this audit/recovery history.

This update also disconnects revoked classroom sockets on the server, rechecks
classroom recipients before broadcasts, and allows Home scrolling to continue
when the pointer is over an agenda day. The other open security items described
in docs/security/remediation-2026-10.md still apply.

ADMINISTRATOR TRASH CLEANUP (October 2026)
-----------------------------------------
Settings > Trash cleanup provides a master enable switch, independent switches
and retention days for ten data types, Clean now, recent runs and a permanent
file-name/path deletion log. All switches start off. Save cleanup rules before
running; Clean now deletes only data older than saved enabled limits. Disable
and save to stop further operations. Existing quotas/count caps and successful
runtime/upload disposal still apply independently.

The private cleanup_data/cleanup.sqlite3 holds policy, clocks and permanent
receipts; EAGLEIDE_CLEANUP_DATA_DIR overrides its directory. Preserve and protect
it with instance backups. Paths in its permanent admin-only log may contain
personal information; deleted file/record contents are not copied into the log.
See static/docs/data-cleanup.html for defaults, exact scope, failure handling,
deleted-account limitations, deployment and operator instructions.

THE LAB DIAGRAMS

Open the Simulator tab in The Lab to create diagrams saved to your account.
Teachers can also add diagram instructions or diagram response questions to lab
reports, with an optional starting diagram. Students use Enter Simulator,
then Done to return to the report or the same open server connection. Changes
autosave; Reset to starting diagram is undoable.

Expand a symbol category to open its subcategories, or search by name. Click a symbol to
add it, or drag it onto the blue canvas. On touch screens, use the grip beside
the symbol to drag while the rest of the list scrolls normally. Tap a connector
to enter wiring, then tap another connector; canvas taps add bends. Each end
can have its own arrow or cable connector. Properties also provides precise
position and connector selectors. The mouse wheel zooms at the cursor; middle
mouse pans. On touch screens, drag empty space to pan and pinch to zoom.
V selects, H pans, W wires, and Ctrl/Command Z undoes.

Hardware snaps to matching motherboard sockets or free rack units. Automatic
rack cables use short curved patch cords between adjacent front-facing devices.
Crossings have small transparent gaps. Longer runs use the side rails; Clean view
shows colored leads entering one darker, thicker shared route with a cable count. Detailed
wiring shows every individual strand. The toggle keeps your diagram and camera
unchanged, and SVG/PNG export follows the chosen view. Manual bends keep your path.
Hover a connected port or cable to trace it; tap/select to keep the trace visible.
Its whole route and endpoints stand out, other cables fade, and the source and
destination appear above the canvas. Clear or Escape dismisses the trace. Tap a
shared route again to select its next cable.
New rack data cables use six solid colors first, then all 28 two-color combinations
(including white and black), then repeat. White/black are only automatic stripes.
In wire Properties choose Solid color or Alternating stripes and set both colors;
manual choices stay saved. Automatic cable color restores the generated style.
Wires have a slight black border to keep pale colors visible; weights start at 0.5.
Drag a wire segment across its direction to shift that portion of the route;
connected endpoints stay fixed. Double click (or double tap) a wire to add a bend.
Properties also has Add bend. New/edited bends snap to the 20-unit grid, while
connected endpoints stay fixed. Click a bend to select it; Delete/Backspace or
its red X removes only that bend. Arrow keys move it one cell; Shift moves five.
Larger connector targets choose the nearest visible port in dense patch panels.
AC cords stay black and thicker, with a small tag near each end naming the device
at the opposite end. They retain side-rail routing. PC DC cables stay independent.
Ordinary automatic wiring
routes around other symbols. Manual bends keep your chosen path.

US electrical diagrams
----------------------
The US electrical category contains a duplex outlet, 240 V NEMA 14-30 outlet,
single-pole and three-way switches, a round-base light fixture, a 12-position main
panel, one/two-pole breakers, a junction box and a five-port wire splice.
The duplex outlet also appears under Rack equipment / Power for AC rack cords.

Drag breakers into panel bays, or use Properties to choose a numbered position.
Two-pole breakers need two free adjacent rows on one side. Click a switch handle
to flip it; click a breaker handle to turn it off/on. A switch changes on release,
and dragging its small handle moves the device without changing the circuit.
Keyboard Enter/Space works. Breaker labels and ON/OFF markings are printed on the case.

Connect NM cable entry circles first. The jacket snaps to each device and exposes
black hot, white neutral and bare copper ground leads. Connect each lead to its
labeled screw terminal. Each cable has separate, clearly labeled conductor rows.
Cables between two three-way switches automatically add
a red traveler; Properties can select two or three insulated wires plus ground.
Junction/splice terminals permit proper branches and pigtails. Cable entries in
the panel terminate inside its enclosure before the individual terminations.
Neutral and ground terminals accept multiple connections. Switches have a neutral
splice point separate from their common/traveler contacts. Start another wire from
a connected shared terminal to branch it. Hot, traveler and AC sockets still take
one wire. Automatic jackets route around the enclosure; individual leads follow
its wiring gutters, clear of the center bus. Manual bends keep your chosen route.

The main panel supplies ideal 120/240 V split-phase power. A properly connected
light glows; outlets show a lightning bolt when a hot terminal is live. Open
neutrals and reversed duplex polarity appear in Properties. Ground connection
and load voltage are shown there too. Three-way switches select either traveler.
Shorts trip the affected breaker red; click once to OFF, again to ON to reset.
An unrepaired fault immediately trips again. Lamp wattage and breaker amp ratings
also drive simple overload trips. Switch and breaker states autosave and undo.
This is a connectivity/ideal-voltage teaching model; it does not model wire
ampacity, thermal timing, GFCI/AFCI or replace electrical design/code assessment.

Python blocks are first in the symbol menu. Basic starts with procedural coding
and functions; Advanced adds built-ins, classes/OOP, exceptions and other language
features. Start with Program, then click blocks to add them to the selected body,
or drag blocks into a body/parameter. Loops, conditions, functions and classes
grow as you add blocks. Drag a block away to detach it with its children.

Collapse the Python blocks folder to read the diagram with plain filled parameter
text and no editing boxes or buttons. Expand it again to edit. Block interiors
carry a faint tint matching the header and continuous left accent.

Fill parameter boxes directly on the canvas. Use the function button beside a
value to nest input(), int() or another expression. Argument + / - controls add
or remove values; More offers keyword arguments, parameter defaults, type hints
and decorators. Common blocks supply parentheses, colons and indentation. Type
quotes for strings, True/False for booleans, numeric values normally, brackets
and commas for lists, and a variable's name to use it. Advanced expression,
statement and custom body blocks let you write less common Python syntax.

Show Python or Code viewer opens an editable, syntax-colored Python pane and
Shell using your IDE colors. Type Python here to update the blocks when the code
is valid. Incomplete text stays saved while blocks show the last valid program.
Run executes through the normal IDE runner without leaving the diagram; enter
input in its Shell and use Stop to end a run. Closing the diagram stops its run.
Small buttons below appropriate blocks add related blocks (Elif, Else, Return,
and others). The function chooser groups and colors expressions by category.
Adding blocks keeps the camera in place; use Fit diagram, pan or zoom as needed.
Dragging previews a snap target and attaches the block on release.

Open in IDE saves
a .py file named after the diagram in Home and opens it ready to run. Imports
come first, then classes, functions and procedural code. Indentation uses tabs. Existing files with
different contents are preserved by creating a numbered copy. Return to blocks
restores your diagram and the same server session; text changes in the IDE stay
in its file and do not change the blocks. Teachers can enable Focus diagrams on
Python blocks in the per-class The Lab settings to simplify the menu/toolbar.
UE5 presets include editable common
Blueprint, material and landscape nodes with links to Epic's references.
Select rack equipment and use Front/Back on the canvas or in Properties. Selecting
the rack switches all mounted equipment. Power is on the back; the server has two
separate redundant power inputs and rear network/management I/O. Both views keep
the same wiring. Patch-panel rear numbering mirrors the front layout and uses IDC
terminal artwork. Click or tap a patch port's label to rename it; Enter works when
its label is focused. Save commits the name to both front and back. Cancel discards
an edit; Use number restores the original port number. Labels autosave with the
diagram and keep the same cable connections. The patch panel has individual
keystone jacks spaced evenly across the face. Switches use banks of eight and four separate SFP uplinks.
Rack equipment shares matching chassis/ears, status indicators and teal accents.
The 19-inch panels, 1.75-inch U spacing and mounting holes use matching proportions;
equipment screws align with the rack rails. Existing mounted gear keeps its U slot
and connections when it adopts the corrected geometry. Connected switch/router
ports show green link lights. A server's custom name appears on its front plate.
Rack Properties accepts a height from 1 to 60 U and separate Draw
top support / Draw bottom support options. Removing either opens the backplate
while keeping the U guide lines. Shortening a rack cannot discard mounted
equipment. Networking includes logical routers, switches and other devices.
Computer components and Server use matching vector illustrations with realistic
connector shapes and layouts. The canvas supports positions up to one million
units in every direction, including left and above the starting view.
The PSU shows its connector panel head-on, with an exact 2-by-12 ATX socket.
Connected ports show seated plugs with short cable boots and rounded cable bends.

Choose Fence (or F) and drag a box to frame related elements. Its label starts in
the top-left corner. Use its corner handle or Properties to resize the fence.
Drag a free text label to move it; its corner and top handles resize and rotate
the text. Text size, rotation and offsets are also in Properties. Alt+drag moves
a shape's internal label independently; wire labels can be dragged directly.
Save as PNG exports the diagram bounds on a transparent background. Export SVG
keeps all artwork and labels as vectors; Download backup creates an editable JSON
copy. Labels use black lettering with a white outline on every background.

GROUP PROJECTS

In Teacher Dashboard > Classes, open Group Projects to enable collaboration
for the selected class. Use Only during class to set meeting days, hours and
a time zone. The same panel shows linked projects and open files. Select a
project to browse its files and manage membership. Select a shared text file
and choose Edit in IDE to make changes alongside the students. The teacher's
cursor is visible while their editor has focus and their changes appear in
contribution highlights. The teacher stays off the group roster. Opening a
group file stops any active teacher stream. Turning group projects off cancels
the groups and gives members 30 days to download their last saved copy.

Students can open the action menu for a file or folder in Files, choose Share
as group project and invite up to three classmates. Invitees join from the
Group Projects section in Files. Sharing creates a separate working copy.
Rename the shared copy from Group Projects, including projects made from a
single file. Use Rename or move for files and subfolders in a folder project.
Group Trash keeps removed items for 30 days and lets members restore them to an
available location. The class owner can download the saved project for 30 days
after its last member leaves and its last invitation closes.

Open a shared file to see its member icons.
A green ring shows who has that file open. Hover or focus a colored cursor
to see its name. Show contributions adds color to the text each member entered,
including existing text credited to the student who first shared the file.

Shared text files up to 2 MiB support live editing. Other assets sync as saved
files and can be downloaded or replaced from the project browser. Choose
Unlink and leave group to stop access. Download a personal copy before leaving
if you want to keep the saved files. Unsynced recovery drafts are available from
Files on the same browser tab for up to 24 hours. Signing out clears them.

For assignments where group credit is appropriate, select Allow group
submissions in the assignment editor. Students choose group files during turn-in
and can submit for themselves or for the current group. Saved project files can
be submitted outside the collaboration schedule while the assignment accepts
turn-in. The teacher sees the
contributors for each submitted file. In its preview, use Highlight
contributions to see who entered the surviving text. File credit, individual
questions and grades appear on each student's assignment record.

Public learning access
----------------------
Visitors and students without a joined class can browse published agendas by teacher and class, use Wiki tools, run temporary IDE code, and explore the public Lab tools. Their Python runs cannot import modules or access files; their IDE and Simulator work is not saved to an account. Joining a class restores the normal student workspace and approved imports. Existing account files and Data Center class grants are preserved.

The Lab's single class selector filters assessed Infra Sim Labs. School-wide and per-class Infra settings now control assessed labs; Starter Labs, scenarios, and the example are public. Individual lab assignments and Data Center grants retain their existing checks. Public agendas expose only published current/past weeks, public notes, and currently referenced snapshots. Guest file links open temporary IDE code without creating Home files.


DEDICATED EXAMS
Create new exam in the teacher assignment dashboard opens the dedicated builder.
Exams have dated agenda cards, randomized pools and question versions, mandatory
starred questions, timed attempts, percentage/letter grades, and roster read-aloud
and extended-time accommodations. The Lab lists ordinary lab reports only.
See docs/EXAMS.md for operation, security boundaries, browser speech support,
legacy exam migration and verification.


AI PROVIDER CHOICE AND EXAM QUESTION MAKER
Admin Settings > AI now lets administrators choose OpenRouter or Local Ollama.
Ollama remains available with its existing URL/model settings. OpenRouter keys
are encrypted and write-only, with automatic model discovery and optional model
choices per AI application. Student request limits remain in place; teachers
have no student cooldowns. Both providers use the same bounded shared queue.
The exam builder supports AI question proposals, feedback revisions, acceptance/
decline and alternate-version remix. See docs/AI_PROVIDERS.md for setup, supported
formats, provider errors, cost controls, security and isolated verification.
