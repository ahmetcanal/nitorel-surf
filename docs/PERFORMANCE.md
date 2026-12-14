# Nitorel Surf — Linux performance baseline

Run from a separate terminal after starting the browser. Select the main Nitorel Surf process PID using your system monitor (not a renderer or the measurement shell).

```bash
node scripts/omarchy/measure.mjs ROOT_PID 5
node --test scripts/omarchy/test-measure.mjs
```

Replace ROOT_PID with the numeric PID. Sampling duration is 1–60 seconds. Output is JSON on stdout; nothing is uploaded or persisted automatically. No browsing history, URLs, page content, command-line arguments or credentials are collected.

## Measurements

- CPU percentage: process CPU time delta divided by wall-clock time; 100% means one fully occupied logical CPU. New, exited or reused PIDs cannot be fully measured; the aggregate is a partial estimate when process churn occurs.
- RSS: resident memory; sums can double-count shared pages.
- PSS: proportional resident memory, preferred for aggregate comparisons. Missing or inaccessible process statistics are null; inspect measured/total coverage before comparing.
- Backend presence: identifies a surf-backend descendant by Linux process name. This is process presence, not a functional health probe.
- The tool covers the process tree, not individual tabs. Detached processes, GPU allocation and kernel memory are not fully represented.

## Repeatable scenarios

Use a dedicated synthetic test profile, identical machine/build/Wayland settings and comparable page fixtures. Measure three times per scenario after a stable warm-up, and record commit, environment, sample duration, median and coverage.

1. Browser idle with one blank tab.
2. Five and ten identical test tabs (idle, then active browsing).
3. Open and navigate a synthetic PDF, then close it.
4. Exercise the local backend with synthetic inputs and repeat idle sampling.
5. Close all test tabs; compare recovery to the initial idle measurement.
6. Restart and verify that session restoration, permission prompts, Marks/Dump capture and normal authentication popups still work.

No performance improvement is claimed until real browser measurements are collected. Full Electron build, Omarchy/Hyprland smoke testing, tab attribution and backend functional health verification are separate acceptance gates.

## Memory Saver (opt-in)

Settings → General → Memory Saver disables speculative WebContentsView warm-up
for the web, Surf resource and shared notebook pools. Ready unclaimed views are
released immediately; an in-flight preparation is released when it completes.
Already claimed views and active tabs are not discarded. No reload or restart
is required to change the preference. Turning the option off resumes idle
warm-up. New tabs may take longer to open when Memory Saver is enabled.

Compare both modes using the same machine, build, test profile and workload.
After startup has settled, record PSS, RSS, CPU and process count with
`scripts/omarchy/measure.mjs` at idle and with 5/10 loaded tabs. Repeat three
times and compare medians. Measure first-new-tab latency as well. Test toggling
while warm-up is pending and while audio, a form and a download are active.
This mode does not suspend inactive loaded tabs; no measured savings are
claimed until runtime results are collected.

### Overlay previews

Memory Saver also skips the second, high-resolution UI preview capture when
opening the overlay. Normal mode retains the low preview and optional high
upgrade. Late results from an older preview or disposed WebContents wrapper
are ignored; a pending high-resolution result is not stored if Memory Saver
is enabled before it returns. This does not change explicit screenshots,
PDF capture, or AI vision capture through the underlying capturePage API.

For runtime comparison, repeatedly open and close the overlay on the same
loaded page, with the same display scale and window size. Record capture
latency, UI responsiveness and PSS/RSS; repeat with Memory Saver off and on.
Check the preview after rapid toggling and closing or moving a tab. No
automatic tab suspension or measured memory reduction is implied.

### Lazy embedding initialization

The local backend constructs model metadata and binds its socket at startup,
but initializes the FastEmbed/ONNX model on the first encode request.
Concurrent requests share a successful initialization; a failed load returns
through the existing request error path and can be retried. The selected
model, cache directory, vector dimension, batch size and persisted index
format are unchanged. The readiness marker does not guarantee that the
embedding weights are already loaded or that inference has succeeded.
By default the model remains resident after first use. Optional idle eviction
is described below.

Measure backend readiness time and process PSS before the first embedding
request, then measure the first and subsequent encode latencies and PSS.
Use the same selected model and cached weights for both builds. Test an
empty cache separately, including download failure, retry and existing
client-side timeouts. If background indexing triggers inference immediately
after launch, lazy initialization may only shift startup work rather than
reduce settled RAM. Do not delete or rebuild the user's existing index for
this test; use a disposable profile and verify search results and dimensions.

### Optional embedding idle eviction

For a dedicated test profile, launch Nitorel Surf with
`NITOREL_EMBEDDING_IDLE_SECONDS=300` in the environment (fully exit the existing
browser process first). The backend inherits the launch environment. Unset
the variable or set it to 0 to disable eviction; invalid values disable it.
The worker checks every min(timeout, 30 seconds), releases the cached model
only after the last inference lease has finished and the idle timeout has
elapsed, and loads the same model again on demand. It never deletes cached
weights or touches the vector index. Restart required to change the setting.

Use the same cached model and disposable profile for both modes. Record
backend PSS before inference, after inference, after timeout plus 30 seconds,
and after a second inference; record first/reload latency and concurrent
inference behavior. Look for the backend log "idle embedding model released".
ONNX or the allocator may retain native memory, so releasing the model
object is not proof that PSS decreases. Leave eviction disabled by default
until the real-device trade-off has been measured.

### Optional embedding inference concurrency budget

Set `NITOREL_EMBEDDING_MAX_CONCURRENT=1` or `2` in the environment before
launching a fresh browser process. Unset, 0 or invalid values preserve the
existing unlimited concurrency. The setting caps concurrent encode calls
(including model initialization); excess calls wait for a permit. A permit
is released on completion, errors or unwinding. It does not cap ONNX's own
threads, client connection threads, waiting request memory or network/AI
chat concurrency, and it does not reject or cancel pending requests.

Benchmark with the same cached model and disposable profile. Compare the
default, limit 1 and limit 2 for simultaneous requests; measure backend
peak PSS, CPU, throughput and median/tail request latency. Verify identical
embedding results, no missing requests, and interaction with optional idle
eviction. Keep the budget opt-in until the throughput/latency trade-off
has been measured.

### Adaptive vector-search filters

Filtered search uses a borrowed linear key list for up to 32 keys and a
per-query HashSet for larger lists. Membership is unchanged, including
duplicates and empty lists. USearch index, metric, quantization, candidate
count, distance threshold and output sorting are unchanged. The request
also moves its owned key list instead of cloning it.

The larger-filter path trades temporary hash-table memory and construction
time for expected constant-time membership checks. The threshold is an
initial heuristic, not a measured optimum. Benchmark identical indexes
and query vectors with 4, 32, 33, 100, 1,000 and 10,000 filter keys, comparing
returned IDs/order, query latency, CPU and peak PSS. Test small filters
separately to detect allocation regressions. No measured speed or memory
improvement is claimed before runtime benchmarking.

### Inactive tab preview reclamation

In Memory Saver mode, a successful foreground tab activation triggers
reclamation of inactive tab UI screenshots. Active, sidebar, permanently
active, overlay-associated, focused and fullscreen views are protected.
A hidden overlay state also suppresses reclamation. Pending preview results
are invalidated rather than allowed to restore a stale image. A later
capture is allowed when a tab is used again.

Only screenshot references are released. Live pages, media, form inputs,
downloads, AI sessions and navigation state are not suspended or destroyed.
Normal mode is unchanged. The next foreground activation applies this
behavior after enabling Memory Saver.

For a disposable profile, open 10 distinct test pages, open/close the
overlay on each, switch tabs, and compare process PSS and screenshot
retention with Memory Saver off and on. Verify overlay, sidebar and
fullscreen transitions, rapid switching, and preview capture after
reactivation. This is not automatic tab suspension, and released
JavaScript references do not guarantee immediate OS-level RAM reduction.

### Tab lifecycle observation (pre-discard safety gate)

The tab service now records actual foreground selection using a monotonic
clock, independently of speculative renderer activation. The idle duration
starts when a selected tab is left. Never-selected tabs have unknown idle
time; closing a tab removes its activity state. No timers, persistent
history, page-content collection or renderer discard are introduced.

In a development build, inspect the read-only
`window.tabs.getTabLifecycleSnapshot()` in the trusted core renderer
DevTools console. It returns tab IDs, selection/background state, observed
idle duration, observed blockers and unknown protection signals. Pinned,
internal/notebook/resource, sidebar, overlay-associated, focused, fullscreen,
loading and reported media state are observed. The current media signal
does not reliably cover muted playback; unsaved forms, silent media,
downloads, AI work and session state remain explicitly unknown.
`discardAllowed` is always false in this phase. Do not call this method
from arbitrary guest web pages.

Validate initial restoration, background preloading, rapid selection,
close/reopen, pinning, sidebar and overlay transitions on a disposable
profile. A lifecycle snapshot is not proof of safe suspension. A dedicated
renderer lifecycle with restore and explicit protection evidence is
required before enabling any automatic discard.

### Opt-in Safe Tab Sleep & Overlay Pool Saver (`0.2.0-17+`)

Building on the monotonic idle tracker and protection signals above (form activity, media playback, active downloads, AI work, pinned tabs, and internal `surf://` views), **Memory Saver** (`Ayarlar → Genel → Bellek tasarrufu`) now includes two opt-in memory-reclamation capabilities:

1. **Idle background tab sleep (`tab_sleep_minutes`: `0 | 15 | 30 | 60`, default `30` when Memory Saver is on)**:
   - Evaluated via `canSleepTab()` (`packages/services/src/lib/tabs/tabLifecycle.ts`) on a 60-second timer that runs **only** while `memory_saver === true && tab_sleep_minutes > 0`.
   - Unmounts eligible background web views (`tabsService.sleepTab()`) to release their native `WebContentsView` and Chromium renderer process while preserving `url`, `title`, `favicon`, and `navigationHistory`. Clicking a sleeping tab immediately wakes and restores it.
   - Never sleeps selected, unobserved, pinned, internal (`surf://`), loading, media-playing, form-edited, download-active, AI-active, or overlay/sidebar-protected tabs.
   - Individual background web tabs can also be slept on demand via the tab context menu (**Sekmeyi Uyut**).
   - `inspectTabLifecycle()` remains read-only with `discardAllowed: false` for passive diagnostics.
2. **On-demand overlay creation (`OverlayManager`)**:
   - When `memory_saver === true`, `OverlayManager` disables its warm pre-created overlay pool (`poolSize = 1`), destroys any idle pooled overlay, and creates overlays on demand when context menus open.

When measuring RAM on Linux, always measure summed **PSS** (`/proc/<pid>/smaps_rollup`), not summed RSS (which double-counts shared Chromium/Electron pages across every child process).

### Positive-only form activity protection

The isolated web-page preload observes trusted beforeinput, input and
change events in capture phase. On the first observed event it removes its
three listeners and sends one boolean IPC signal. No new field content,
name, DOM target, keystroke or URL is collected by this observer. Synthetic
events are ignored. This is an edit/activity signal, not a form-save
detector. The logical view retains positive evidence for its lifetime
(including navigation and wrapper replacement); closing the logical view
ends that observation. No persistent storage or telemetry is introduced.

The lifecycle snapshot now reports a form-activity blocker when the signal
has been observed. Missing evidence never means clean: iframe and shadow
DOM coverage, programmatic edits, autofill, early events, saves, custom
editors and session restoration may be unobserved. The unsaved-form safety
signal therefore remains unknown and discardAllowed remains false.
Test a disposable profile with ordinary fields, checkbox/select, rich
text, repeated input, synthetic dispatch, reload, back/forward and close/
reopen. Verify the boolean-only IPC, no new input content collection, and
no suspension. No RAM improvement is claimed from this safety layer.

### Media and download protection evidence

Native media-started-playing notifications now mark sticky media activity
on the logical view before querying audibility. The existing audible media
indicator is unchanged. Pause, mute and navigation do not clear positive
evidence. This adds no new media IPC channel or polling. Missing native
notifications, muted autoplay, WebAudio, frame coverage and capture or
streaming sessions still require real-device verification; absence of
evidence is not proof that playback is safe to interrupt.

The on-demand lifecycle snapshot checks all current download records,
including silent/intercepted downloads, once per snapshot. Idle, progressing,
paused, interrupted and unknown states are conservatively blocking; completed
and cancelled records are terminal. Pending interceptors also block. Because
the current download records do not identify a source tab, observed pending
work blocks all tabs. Native PDF save paths and unreported or not-yet-tracked
downloads are not fully represented; download safety remains unknown.

Validate muted and audible playback, simultaneous media, pause/resume,
picture-in-picture, download save dialogs, silent PDF extraction, interrupted
and completed downloads in a disposable Omarchy profile. Confirm the observed
blockers in the trusted core lifecycle snapshot. No tab is suspended; the
discardAllowed flag remains false. No performance gain is claimed from
these protection diagnostics.

### AI work protection evidence

A renderer-local reference counter tracks pending chat and note message
requests, app creation, chat completion, AI resource queries and chat
resource searches at the SFFS promise boundary. It also protects chat
context preparation and source-tab preparation. Overlapping work retains
independent leases; success, rejection and synchronous exceptions release
only their own lease. UI cancellation alone cannot release a still-pending
tracked backend promise. The existing generation-state indicator is
additional positive evidence, not the sole source of truth.

The lifecycle snapshot reports pending-ai-work for every tab when local
work is observed because complete tab attribution is not available.
The counter is per JavaScript renderer/module instance, not a centralized
cross-process task registry. Other renderer instances, untracked backend
operations, work that outlives its frontend promise, and native indexing
remain unknown. No polling, new IPC channel, prompt/content storage,
cancellation or suspension is introduced. discardAllowed remains false.

Validate concurrent chat, cancellation while the backend is still
responding, failure, source preparation, note chat, app streaming, and
resource search with a disposable profile. Confirm blockers persist until
all observed work settles. Test separate notebook/overlay renderers before
any future discard policy. This diagnostic does not establish RAM savings.

### Native renderer replacement lifecycle

Native event unsubscription now belongs to the WebContents instance that
registered the listener. Teardown drains a snapshot of the tracked
callbacks, including when individual callbacks unsubscribe or throw. Old
release functions are idempotent and cannot unregister replacement
listeners. The existing native close path shares this teardown.

When switching page/resource preload types, explicitly detach an attached
old WebContentsView before closing it. Restore the previous attachment
state instead of unconditionally adding the new view to the window, and
retain the originally requested session partition (default persist:horizon).
The existing URL and navigation-history restoration behavior is retained.
This is renderer replacement hygiene, not a new suspension API; automatic
discard remains disabled.

On a disposable Omarchy profile, repeatedly navigate between ordinary and
internal resource pages in foreground and background tabs. Verify the
old view is detached, the new view remains hidden if previously hidden,
session partition and back/forward history, message-port and extension
behavior, sidebar/overlay ordering, and normal close. Compare actual
renderer count, listener retention and PSS over at least 30 cycles.
The isolated listener tests use Node EventEmitter; they do not establish
native Electron teardown, renderer identity rebinding or measured savings.

### Single-flight native renderer creation

Mount and preload now share one in-flight CREATE operation per logical
view. The native wrapper is assigned before resolving the shared promise;
a subsequent DOM host binds to the existing renderer rather than allocating
another one. Failed creation can retry after settlement. The existing
permanent-close gate rejects and releases a late native creation result.
The main process additionally rejects duplicate logical IDs in the ordinary
createView path before allocating a WebContentsView.

The isolated test exercises 100 overlapping requests, rejection/retry,
subsequent generations, synchronous failure and re-entry. This is not an
actual Electron process-count or memory benchmark. Check rapid mounting,
preload handoff, close while creation is pending, moving views between
hosts, duplicate IPC requests and retries on a disposable Omarchy profile.
Temporary unmount and attachMounted paths still need separate lifecycle
verification. No suspension or automatic discard is enabled.

### Temporary renderer release and generation ordering

Temporary unmount now releases the native renderer without unsubscribing
the logical view's data persistence notifications. Permanent close and pool
disposal still clean up logical subscriptions. Renderer destruction is
idempotent per wrapper; the manager removes only the matching registered
wrapper instead of issuing another native DESTROY. Transient readiness,
loading, focus, fullscreen and media indicator state are reset.

Unmount invalidates pending creation. A stale CREATE result is released
before a replacement generation can begin. Remount waits for the previous
DESTROY IPC promise to settle; this is not proof that Electron has reclaimed
the native process or its memory. The main process duplicate-ID guard
remains in place. No new suspension policy or automatic discard is enabled.

Validate temporary unmount/remount, host transfer, rapid selection, close
during CREATE, native DESTROY failure, navigation data updates after remount,
and renderer counts in a disposable Omarchy profile. The isolated
generation tests do not verify actual Electron destruction, attachMounted
handoff, complete session restoration, or protection coverage. Record peak
and settled PSS plus remount latency before enabling discard.

### Navigation session restoration contract

Ordinary native creation validates the stored history array and active index
before choosing a preload or initial URL. Valid histories retain entry
order, active position and opaque Electron navigation-entry fields.
Missing or invalid history falls back to the explicitly stored URL,
without guessing another entry. History restoration starts after the main
process event handlers are registered, without blocking CREATE on network
loading. Native restore failures are logged; a rejected valid restore
does not silently launch a second navigation.

Main-frame navigation events request current history even when the URL
string has not changed or navigation was programmatic. Only the newest
valid reply from the current live renderer wrapper updates the stored
history; cleanup invalidates outstanding reads. The existing persistent
partition selection remains unchanged.

Reference: https://www.electronjs.org/docs/latest/api/navigation-history

Validate back/forward restoration (including repeated URLs and same-page
history), malformed persisted index, offline restore, rapid navigation,
preload selection and repeated renderer recreation in a disposable
Omarchy profile. This is navigation restoration hardening, not a full
session restore engine: cookies follow the existing partition, but
in-memory JavaScript state, unsaved form state, scroll, media and cross-
preload transitions are not guaranteed to survive. Native recreate across
preload types and full Electron event ordering need separate validation.
Automatic suspension remains disabled. Record actual PSS and resume
latency before enabling it.

## Repeatable performance comparison (read-only)

Do not use the legacy bench.sh against a real profile: it launches browser
instances with the default session and kills the launched process group.
The full browser backend also has name-based process cleanup during startup.
Do not launch multiple Surf builds concurrently, migrate a live profile, or
reuse production authentication and browsing data for a benchmark.

Use a dedicated disposable test profile, the same machine, fixture URLs,
tab counts, display resolution, Wayland configuration and settled warm-up.
Run each browser/build separately, with equivalent extensions and caching
conditions. Select and verify its main process PID from the local system
monitor. The collector never starts, stops or changes the measured browser.

```bash
# Replace PID and BUILD with verified main-process PID and commit/version.
node scripts/omarchy/benchmark.mjs collect PID surf idle-1 BUILD 3 5 > surf-idle-1.json
node scripts/omarchy/benchmark.mjs collect PID ardia idle-1 BUILD 3 5 > ardia-idle-1.json
node scripts/omarchy/benchmark.mjs compare ardia-idle-1.json surf-idle-1.json
```

Repeat for idle-5, idle-10, active-5, active-10, pdf, after-close,
backend-idle and backend-active where applicable. Compare Memory Saver off/on
using distinct build labels. Do not compare unlike workloads. Collect three
to ten samples, one to sixty seconds each. A series reports medians only
for metrics with complete sample coverage; CPU additionally rejects known
process churn. A null median or percentage means insufficient evidence.
The comparison checks matching scenario, sample count/duration and selected
environment fields; it cannot independently prove equivalent workloads,
profiles or hardware. Negative percentage change means lower consumption.
No short-lived processes between snapshots, detached children, GPU
allocation or peak memory are fully measured. PSS is preferred over RSS.

The passive collector does not measure launch, page-load, or input-to-frame
latency. Record these separately with repeatable instrumented local fixtures,
including first launch, first new tab and tab switch, not internet timing
alone. Real-device measurements are required before declaring the performance
phase complete. Keep automatic tab discard disabled until lifecycle and
protection gates pass. The tests include synthetic reports; a smoke run
against a disposable Linux process is not a browser benchmark.
