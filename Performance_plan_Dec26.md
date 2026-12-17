# December 2026 performance and concurrency plan

Prepared December 17, 2026. Status: **proposal only**. No server thread/process
pool, admission capacity, affinity, priority, or deployment changes implement
this plan in the accompanying PR. The PR separately addresses browser updates,
session startup, responsive agendas, Python assistance, and small request/cache
inefficiencies requested in items 1–7.

## Original requests

1. After updating the site, students have to manually refresh to get the newest
   version and see/use new features. Create a mechanism to do this refresh
   automatically so users always see the newest version of the site when they
   visit it.
2. When visiting, the auto sign in from last session takes a long time to trigger
   meaning users see the un-signed in version of the site for several seconds
   before it shows them as signed in. This may be due to the sign in throttling
   that prevents server overload but see if it can be handled better. I still want
   the site protected from overwhelming sign in requests but we also want the
   site to show signed in on enter.
3. Students on the iPad or users with limited screen width see the agenda
   scrunched up and items like exams squeezed to a thin strip. See if we can
   handle this scaling better. If horizontal space is limited, maybe by default
   the wiki contents side bar starts collapsed.
4. In the editor, private attributes in classes in Python are not behaving as
   they should. Verify their functionality. For example, private `__attributes`
   are still accessible with no warning or crash in some cases; in others it is
   appropriately handled. Let me know in chat if it's supposed to be like that.
5. Autocomplete does not handle class methods and attributes well, for example
   when using `self.`.
6. `@` tags on methods are not handled by autocomplete or syntax colored
   correctly.
7. Check for performance improvement opportunities on the home page, sign in,
   coding IDE, and Exam areas of the app. Consider network and server performance
   high priority. Do not sacrifice features.
8. Perform an audit and look for opportunities to utilize multithreading on the
   server application to spread compute load or handle intensive tasks on a
   separate core, keeping primary functions working under load. General browsing,
   sign in, and teacher tasks take priority. Many students signing in or starting
   exams must not prevent the teacher entering the exam dashboard or starting
   tasks, or prevent others browsing or running code. **Do not make changes; only
   create a plan for now.** Specify cores and other hardware requirements. Avoid
   instability, desynchronization, and security issues. Save the plan in the
   project root as `Performance_plan_Dec26.md`, with original requests and
   implementation details. Make a PR.

## Audit findings and boundaries

The production host, CPU allocation, RAM, disk latency, classroom size, and live
traffic were not available. These are code findings and initial sizing budgets,
not a measured capacity guarantee. Benchmark the real LXC/container allocation,
including CPU quotas and contention on the physical host, before purchasing or
raising limits.

| Area | Current implementation | Remaining pressure / proposed work |
| --- | --- | --- |
| HTTP and real time | `app.py` uses one Flask/Socket.IO process in standard threaded mode; `server_launcher.py` supervises it; the Node public front forwards to private Flask | Threads overlap I/O but share process memory, locks, and CPU. Preserve one authoritative application owner initially. |
| Sign in | `_password_check_slots`: 8 concurrent password checks, up to 10 seconds waiting; source/account attempt limits. `/api/auth/restore` checks encrypted device credentials and current account state without bcrypt | Bursts can consume request threads/CPU. Give session validation a separate fast admission path from password hashing; bounded queues must fail promptly with Retry-After. |
| Account/class reads | Stat-invalidated catalogs; point lookup copies one user; live role/membership checks remain authoritative | Do not replace these with stale permission caches. Measure copy/serialization and lock hold time before further changes. |
| Home | `agenda_catalog.py` reads metadata without questions/answers; `lesson-plans.js` coalesces identical pending reads; wiki catalog and private Home metadata have separate lifecycles | Cold directory scans, duplicate account-context refreshes, and large static documents remain candidates for measured optimization. Never cache personalized replies publicly. |
| Code execution | Native Python/Node child processes already spread work over cores; parent has bounded FIFO, per-user fairness, pressure guards and cleanup. Defaults: 25 active, 100 queued, 2 GiB configured memory per runner | These maxima can overcommit an ordinary host. Make admission agree with measured CPU and the existing conservative memory reservation. Do not create another unrestricted execution pool. |
| AI | Separate bounded dispatcher, default 3 concurrent/500 queued; transport deadlines/circuit breaker | Threads fit network waits; model inference competes for CPU/RAM if Ollama is local. Separate the model host or cap it independently. |
| Exam starts | `exam_start_queue.py`: nonblocking FIFO, 0.75-second spacing, 25-second abandoned-place lease, 1,000 waiters; fresh authorization before start | Starting 100 students on one queue takes about 75 seconds before request/commit overhead. More workers do not remove this explicit spacing. Measure and tune only after safe commit capacity is established. |
| Exam state | `lab_exams.py`, `exam_system.py`, `exam_records.py` keep selected attempts, tab leases, revision checks, atomic persistence; heartbeat checkpoints are coalesced | Shared assignment locks and JSON serialization can stall unrelated teacher operations. Split compute from short authoritative commits before adding concurrency. |
| Reports/analytics | PDF export semaphore of 1; coverage semaphore of 1; some AI operations already snapshot and release locks | PDF/ZIP/chart/coverage aggregation are candidates for bounded processes. Preserve existing output caps, privacy and revision checks. |
| Other background work | Presence coalescing, per-workspace locks, bounded backups/cleanup, front maintenance gating already exist | Coordinate workers with backup freeze/drain. Never let a worker write through a maintenance freeze or outlive revocation. |

The PR removes the initial randomized health wait before session restoration,
shows confirmed identity before waiting for class metadata, fingerprints optional
feature requests with a release ID, reuses rendered document/CSS bytes, shares
concurrent editor catalog fetches, and enables private conditional catalog reads.
It does not reduce exam polling, security checks, save durability or features.

## Proposed design

### 1. Baseline and bounded admission first

Instrument request wall time, queue wait, worker CPU/RSS, lock wait/hold time,
disk/fsync latency, response bytes and queue depth using bounded histograms.
Record endpoint groups and opaque job identifiers, never credentials, raw email,
student source, answers, or full request bodies. Separate session restore,
password sign in, teacher control, exam start, exam save, browsing, and exports.

Measure both the direct private listener and the complete public Node/tunnel
path. Test WebSocket and polling transport, reconnect storms, cold caches and a
slow disk. Check proxy caching/compression; keep HTML and personalized APIs out
of immutable/public caches. Compress compressible assets at the public edge
without buffering interactive output or compressing private token-bearing API
replies indiscriminately.

### 2. Keep primary application authority in one process

Use bounded thread executors for network/file waits and bounded separate
processes for CPU-heavy trusted calculations. Normal CPython threads do not
provide general Python CPU parallelism; processes isolate that work. See
[Python threading performance guidance](https://docs.python.org/3/library/threading.html#gil-and-performance-considerations).

Keep authentication/token maps, exam admission, tab leases, runner accounting,
classroom sockets, revision checks and all persistent mutations in the main
application process. Workers must not import `app.py`, inherit an initialized
Flask/socket/SQLite connection, execute user code as a trusted job, or write
classroom stores. Start trusted workers using explicit spawn, after deployment
preflight, with small immutable validated inputs and typed bounded results.

### 3. Separate workloads with reserved capacity

Introduce authenticated admission lanes with bounded queues and per-account
fairness. A teacher/export request is not automatically high priority: cheap
dashboard reads, pause/resume, and control actions are high priority; a teacher's
large PDF, AI batch, or ZIP remains background work. Determine role from current
server authentication, never a client priority header.

On the recommended 8-vCPU host, start with a budget of 2 CPUs for the primary
application and Node front, 4 for sandbox runners, 1 for trusted report/analytics
workers, and 1 for the OS/storage and short password bursts. These are initial
resource budgets, not strict per-endpoint CPU pinning. Application HTTP threads
share their process; reserving CPUs alone does not prioritize teacher requests.

Implement short nonblocking job admission and asynchronous status/results for
heavy jobs. Reserve request/admission capacity for session validation and teacher
controls; cap password checks initially at 2–4 on this profile, subject to bcrypt
benchmarks, rather than increasing the existing limit. Keep account/source rate
limits, dummy verification for unknown accounts, and identical failure timing
policy. Never queue unlimited request threads behind password work. Use jitter
and server Retry-After only on overload/reconnect, not every normal restoration.

Use Linux cgroup v2 CPU quotas/weights, memory ceilings, process limits and
optional CPU sets for *worker groups*, with a supervisor-controlled private
launch path. A weight is only relative preference; use quotas/cpusets and queue
admission where a hard reserve is required. Account for SMT siblings and host
oversubscription. Avoid realtime OS priorities and in-process thread affinity.
Maintain bounded FIFO fairness and aging so ordinary students can still run code
and background jobs cannot starve indefinitely. Cancel only at defined safe
boundaries; never preempt a half-committed exam save.

### 4. Move expensive trusted work outside state locks

Start with PDFs/ZIP exports, chart generation and bounded exam-analysis
aggregation. Have the parent authenticate and snapshot the exact attempt IDs,
assignment/content/grading revisions, membership and requested presentation.
Release locks before computation. Recheck access, cancellation, deadline and
all relevant revisions before serving or atomically committing the result.
Reject stale work; never overwrite a newer score or silently rebase an old report.

Limit queue length, input/output bytes, memory, wall/CPU time and retries. Use
random account-bound job IDs; validate ownership on every status/download read.
Keep private outputs in a quota-bound directory, use no-store responses, expire
them deterministically, and add any new durable job/output root to backup and
cleanup inventories. Do not return answer keys in status or student results.

Use idempotency keys and a small durable parent-owned state machine for jobs
whose result must survive a restart. Acknowledge mutations only after durable
commit. A dead worker marks a job failed/retryable; a bounded retry cannot grade
twice, release twice, add an attempt or restart an exam clock. Untrusted student
execution always remains in the existing fresh sandbox process, with Landlock,
audit hooks, limits, ACLs and process-tree cleanup intact.

### 5. Shorten contention before changing storage or adding web workers

Profile `_assignments_lock` and other shared locks. Prepare immutable question
selection, formatting and report data outside the lock; then revalidate and
perform a short version-checked commit. If evidence justifies per-assignment
locking, define a single lock order, keep cross-class batch/folder operations
coherent, and test deletion/closure/backup races. Never hold a state lock while
waiting for a future, HTTP call, queue space, bcrypt check or child process.

Do not simply add Gunicorn workers, use Eventlet monkey patching, or switch to a
free-threaded interpreter. Independent web workers would duplicate token maps,
queues, locks, leases and runner reservations. Flask-SocketIO also requires
sticky routing and a coordination message queue for multiple servers; see its
[deployment requirements](https://flask-socketio.readthedocs.io/en/latest/deployment.html#using-multiple-workers).
That is insufficient by itself for this application's JSON/in-memory authority.
Horizontal HTTP scaling needs a separate design for shared transactions,
distributed leases, auth/revocation, admission, Socket.IO rooms, and backup
consistency, likely including a transactional database migration.

## Hardware starting points

These allocations preserve features through queuing rather than allowing every
student to consume a full CPU and maximum RAM simultaneously. vCPUs mean
available, sustained host CPU capacity, not an oversubscribed advertised count.

| Profile | CPU | RAM | Initial concurrent sandboxes at 2 GiB reservation each | Trusted CPU jobs |
| --- | --- | --- | --- | --- |
| Minimum pilot, limited headroom | 4 vCPU | 16 GiB | 3 (6 GiB reserved) | 1, time-sliced; pause background admission under pressure |
| Recommended classroom starting point | 8 vCPU | 32 GiB | 8 (16 GiB reserved), with a 4-CPU aggregate runner quota | 1 initially; raise only after measurements |
| Larger simultaneous classes | 16 vCPU | 64 GiB | 16 (32 GiB reserved), with an 8–10 CPU aggregate runner quota | 2 after serialization and memory tests |

On the 8-vCPU profile reserve roughly 6 GiB for the primary application/front/OS,
up to 4 GiB for a trusted worker, 16 GiB for runner reservations and 6 GiB for
file cache/headroom. Actual peaks must fit those budgets. Do not treat these as
additional reservations beyond physical RAM. The existing 25 × 2 GiB default
already represents 50 GiB before application/OS overhead, so it is unsuitable
as a guaranteed simultaneous capacity on a 32 GiB host. Keep the runtime pressure
guard and size by the stricter of measured CPU, configured memory, and disk.

Use local SSD/NVMe with reliable atomic replace/fsync and enough IOPS for
concurrent autosaves; avoid shared/network storage until locking and durability
are validated. Budget usable disk from actual quotas, retained exam/history/media,
temporary worker outputs, and at least one full backup/restore staging copy, plus
20% free space. A 100 GiB pilot disk is only a starting floor, not an adequate
retention guarantee. Use a separate backup destination and test restoration.

Prefer a wired 1 Gb/s server uplink and verify the external tunnel/bandwidth path.
Use Linux with Landlock ABI 3+ and cgroup v2 available to the container, pinned
project dependencies, supported Python 3.12+ and Node 18+. Preserve current
Windows behavior during development; Linux-only resource controls need explicit
platform checks. Avoid swapping active runners as a capacity strategy. Keep
Ollama/GPU model memory out of the above budget: a separate model host is preferred,
or add measured model RAM/VRAM and independent CPU quotas.

## Validation, rollout, and rollback

1. Capture a baseline on a synthetic copy with the real host allocation. Test
   30/60/120 users entering together, separate restore and fresh password bursts,
   and a 5–10 minute mixed browse/save/code workload. These counts are test cases,
   not claimed supported limits.
2. Saturate password, runner, export and exam-start lanes independently and
   together. While saturated, measure teacher dashboard entry, pause/resume,
   ordinary browsing and session validation. Initial acceptance targets: p95
   under 1 second for cheap teacher controls and session validation, under 2
   seconds for metadata browsing; report cold-page/asset time and actual network
   separately. Queue delays must be visible and bounded. Tune targets to the
   real classroom and security rules before rollout.
3. Ensure no lost/duplicate autosave, score, attempt, queue place or deadline.
   Kill workers during calculations and parent commits; test stale revisions,
   class removal/account disable/password changes, another tab taking a lease,
   expired exams, queue cancellation, disconnect/restart storms and disk-full.
4. Test malicious payloads, job/result enumeration, cross-account result reads,
   oversized outputs, worker escape attempts, audit/backup failures and quota
   exhaustion. Verify private data never enters shared caches or worker logs.
5. Drain/cancel jobs before backup freeze, stop/restart, code upgrades and restore.
   Include every mutating worker in the existing process-group/watchdog model;
   preferably keep all writes parent-owned. Test backup capture and restoration
   during queued and completed work with job schema versions.
6. Introduce instrumentation, then one feature-flagged job family, then resource
   limits, then priority admission. Run the existing full suite plus Linux
   containment/lifecycle/concurrency tests and Chromium/WebKit exam walkthroughs.
   Keep the existing synchronous path available where bounded and safe. Roll
   back by stopping new admissions, draining workers and restoring the prior
   path; retain durable accepted work and avoid incompatible data migrations.

No design can promise availability under unlimited overload or a failing host.
The goal is measured reserved capacity, safe backpressure and preserved authority,
with explicit operating limits rather than extra threads without bounds.

## Python and browser-update notes for implementation

Python `__name` members are name-mangled, not enforced access modifiers. Outside
the class, a direct read normally fails; `_Class__name` access can succeed, and
assigning `object.__name` can create a separate public spelling. Keep that
language behavior. The IDE warnings are advisory, bounded static analysis;
computed names, custom `__getattr__`, and imported code cannot all be resolved
reliably without execution. See [Python private variables](https://docs.python.org/3/tutorial/classes.html#private-variables).

Deploy the full source tree and restart the application so its process-cached
release identifier covers all JS/CSS, including optional features. Navigations
revalidate every SPA entry route. Existing clean Home pages see release changes
through the existing health probe, including restored browser history pages.
Active exams, editors, dialogs and unsaved work defer automatic reload; normal
future visits load the current release. A client that never reconnects cannot
receive a new release. Configure reverse proxies to respect document revalidation
and forward the public health headers. Do not purge private work to force updates.
