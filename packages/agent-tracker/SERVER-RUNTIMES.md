# Server runtime adapters — qualification status

Checked against `app/docs/agent-time-tracking.md` and `agent-data-sources.md` on
2026-10-17; statuses as of 2026-12-04. **Claude Code, Codex, OpenClaw and Kimi Code are
available on servers** from collector 0.2.1: their [live check](#live-check) passed on
2026-11-14, with an emulated model, on Claude Code 2.1.211, Codex 0.169.0, OpenClaw
2026.10.4 and Kimi Code 0.38.0 and 2.6.2. **Hermes Agent is experimental**: 2026.9.24
failed interruption, and it needs an interruption recorded. The ingest API
(`POST /agent-tracking/events`) is in place; wait subtraction and Windows qualification
remain separate work. Other tests use synthetic metadata fixtures derived from the
linked contracts.

Keep these packages in the app monorepo: they share the versioned contract, durable
queue, tests and release checks. Hermes needs a small Python distribution; it does
not need a separate repository. OpenCode runs its plugin under Bun and invokes the
Node collector rather than loading Node's SQLite module into Bun.

| Runtime / transport | Implemented behavior | Qualification / remaining limitation |
| --- | --- | --- |
| OpenClaw | Separate pinned plugin: trusted diagnostic run start and terminal; a run whose model call was aborted is cancelled (2026.10.4 reports it as `error`) | Pinned to 2026.10.4, checked live on a gateway with an emulated model; host needs Node >=24.16 <25 or >=26.1. A model error is answered as a completed run, as OpenClaw reports it. No waits/replay/lineage |
| Hermes Agent | Python `hermes_agent.plugins` entry point, `pre_llm_call` (with the prompt, `user_message`), `on_session_end` and `api_request_error`; outcome flags distinguish success/failure/interruption; a non-retryable request error fails the turn | Partial, observer v1 schema enforced; root turns only; start follows compression; ambiguous outcome stays unknown. Live check on 2026.9.24 failed interruption: Ctrl+C on a one-shot `hermes -z` hard-exits before any hook |
| Claude Code headless | Separate provisional records per `UserPromptSubmit`, provisional `Stop`, definitive `StopFailure`; `SessionEnd` inside a turn cancels it (Claude Code has no interrupt hook) | Checked live on 2.1.211 with an emulated model; successful Stop stays provisional because other hooks may continue |
| Codex headless hooks | Native turn IDs, provisional `Stop`, `Interrupt` cancellation; `SessionEnd` inside a turn fails it (an API error sends nothing else) | Checked live on 0.169.0 with an emulated model; successful Stop stays provisional |
| Codex `exec --json` | Live `thread.started`, `turn.started/completed/failed`; per-launch run identity; disconnect remains unknown | Partial; receipt-time measurement, no replay/native timestamps or wait accounting |
| Current Kimi Code | `TurnStarted` of `user` and `task` turns (the prompt of a `user` turn; turn ids are numbers per session); system-triggered turns left out; `StopFailure` and `Interrupt`; the end of every turn read from Kimi's own session store (`turn.ended`), since 2.x fires no `Stop` | Checked live on 0.38.0 and 2.6.2 with an emulated model; no waits or child attribution; a headless `kimi -p` killed by a signal leaves its turn open |
| Kimi Code Server API | Explicit unavailable registry entry; use the hook transport above | Installed `/openapi.json` and `/asyncapi.json` and replay/epoch fixtures required. Collector does not poll APIs that might resume work |
| OpenCode server | JS plugin forwards allowlisted status; busy/idle/error become running/unknown observations | Partial **observation only**, no qualified run boundaries and no billable elapsed-time claim; no replay/child attribution |
| Claude Cowork | Explicit unavailable registry entry | Its cloud hook payload, executable deployment, credentials and delivery at VM teardown need qualification. Use the existing manual timer; Claude Code payloads are not assumed interchangeable |
| Legacy Kimi CLI | Explicit unavailable registry entry, separate from current Kimi | Optional route needs negotiated Wire version and launched-session fixtures; not implemented |
| Generic runtime | Strict `emitEvent(queue, envelope)` SDK and `agent-tracker emit` stdin | Caller must provide native lifecycle evidence and stable IDs; model-generated timer calls are not native observations |
| Optional OTel | Explicit unavailable registry entry | No receiver/span mapping implemented. Organisation-wide Cowork OTel remains out of scope |

`agent-tracker adapters` exposes the same statuses without requiring credentials.
The label each agent shows, "Available" or "Experimental", comes from the shared
support list in `@work-address/agent-tracking-contract` (`src/support.ts`), which
the dashboard and address.work read too. The Claude Code, Codex and Kimi Code
adapters need no switch from collector 0.2.1; collector 0.2.0 and earlier still need
`WORK_ADDRESS_EXPERIMENTAL_ADAPTERS=1` for them. Hermes Agent and OpenCode need it in
every version, because neither is `available` on servers in that list; see
[Live check](#live-check). The OpenClaw plugin has no switch. Set `WORK_ADDRESS_RUNTIME_VERSION` to the
installed runtime version (or source commit); absent values are recorded as
`unqualified`. This label is operator-supplied, not automatic version attestation.
Schema matching and fixture tests do **not** establish compatibility with every
runtime release. Unknown Hermes schema versions are rejected without affecting the
agent. Other adapters ignore unrecognized events and do not serialize extra fields.

## Install and operate

Install the collector with `npm install -g @work-address/agent-tracker`, which puts
`agent-tracker` on the PATH. Requires Node >=22.16 (the separate
OpenClaw host has its stronger requirement). Set up the collector once using the
README's endpoint/project/credential command. Configure a fixed project and private
state directory for each deployment; no task/project inference from prompt text.

Export these variables into the **runtime's** environment:

```sh
export WORK_ADDRESS_STATE_DIR=/absolute/private/collector-state
# Replace with the actual installed version or source revision.
export WORK_ADDRESS_RUNTIME_VERSION=your-runtime-version
# Only for Hermes Agent and OpenCode, or with collector 0.2.0 and earlier:
# export WORK_ADDRESS_EXPERIMENTAL_ADAPTERS=1
```

Each agent's own steps follow; OpenClaw's are in its plugin's
[README](../agent-tracker-openclaw/README.md#connect-to-work-address). The
dashboard shows the same install line when a server agent is added.

### Claude Code and Codex

Merge `bridges/hooks/claude-code.json` into the `hooks` of Claude Code's
`~/.claude/settings.json` (or pass it with `claude --settings`). For Codex, copy
`bridges/hooks/codex.json` to `~/.codex/hooks.json`, set `hooks = true` under
`[features]` in `~/.codex/config.toml`, and trust the hooks once when Codex asks
(a throwaway run can pass `--dangerously-bypass-hook-trust`). The files are in
the installed package: `"$(npm root -g)/@work-address/agent-tracker/bridges/hooks"`.
Both send the prompt that starts a run unless `WORK_ADDRESS_PROMPTS=off`.

Claude Code has no interrupt hook: a session that ends inside a turn (Ctrl+C, a
killed `claude -p`) cancels the turn. Codex ends a turn that failed on an API
error with `SessionEnd` alone, which records it as failed.

### Kimi Code

Append the shipped rules to Kimi Code's user configuration (hooks are read only
from there and from local plugins):

```sh
cat "$(npm root -g)/@work-address/agent-tracker/bridges/hooks/kimi-code.toml" >> ~/.kimi-code/config.toml
```

Only turns whose `origin_kind` is `user` or `task` are recorded, with the
prompt of a user turn. `system_trigger` and any other origin are left out, along
with their `Stop`; a release that sends no origin is read as `user`.

Kimi Code 2.x fires no hook when a turn ends normally. The collector reads the
end from Kimi's own session store
(`~/.kimi-code/sessions/*/<session>/agents/main/wire.jsonl`, `turn.ended`, its
reason and time): on the next Kimi hook, on every `agent-tracker sync`, and in
a detached uploader that `TurnStarted` starts, which waits up to 30 minutes for
the turn to end. Set `WORK_ADDRESS_KIMI_HOME` when Kimi's home is not
`~/.kimi-code`. In CI, run `agent-tracker sync` after Kimi Code exits. Kimi runs a
session's hooks in parallel, so on a quick turn `Stop` may arrive before
`TurnStarted`; it is held for that turn.

### Shared rules

Resolve `agent-tracker` through the runtime's PATH or
replace it with an absolute executable path. Hooks are synchronous, return neutral
JSON and exit zero on capture failure. Codex additionally requires its own hook
trust review. These examples are configuration templates, not automatically
installed plugins or a published marketplace.

### Hermes Agent

Install the plugin with pip in the same Python environment as Hermes:

```sh
pip install work-address-hermes
```

The dashboard's install command does the same. The collector also ships a copy:
`pip install "$(npm root -g)/@work-address/agent-tracker/bridges/hermes"`. The plugin is
published to PyPI by pushing the tag `work-address-hermes-v<version>`
(`.github/workflows/hermes-publish.yml`, PyPI trusted publishing);
`scripts/publish-wizard.sh` walks through the PyPI and npm side the first time.

Turn the plugin on, then start a new Hermes session:

```sh
hermes plugins enable work-address --no-allow-tool-override
```

Hermes Agent is experimental, so set `WORK_ADDRESS_EXPERIMENTAL_ADAPTERS=1` in its
environment. The command adds `work-address` to `plugins.enabled` in Hermes configuration. The plugin only
observes, so it needs no permission to replace tools. The plugin collector 0.1.1 ships
does not load in Hermes 0.19.0 and earlier ("no register() function"): update Hermes or
the collector. The pip entry point names the module, whose `register` adds three callbacks accepting
`**kwargs` and returning `None`; the bridge never returns context or directives.
Set `WORK_ADDRESS_COLLECTOR_BIN` to an absolute collector executable if needed.
Only session/turn/parent identity, schema version, boolean outcome flags
(`completed`, `failed`, `interrupted`, `retryable`) and the prompt that starts a
turn (unless `WORK_ADDRESS_PROMPTS=off`) cross the Python-to-Node boundary. The subprocess has a five-second timeout
(`WORK_ADDRESS_BRIDGE_TIMEOUT`, in seconds, up to 60) and no network operation. Bridge failure emits one generic warning per Python process;
loss before reaching SQLite cannot be counted durably and requires host-log
monitoring. Collector failures after queue opening increment `status.lost`.

### OpenCode

Copy `bridges/opencode/work-address.mjs` into
`.opencode/plugins/` or `~/.config/opencode/plugins/`. The host plugin passes only
session ID and status to a bounded Node subprocess. Status events are ephemeral;
this integration never reconstructs missed activity from process uptime.

### Codex exec

Consume one live invocation (not a saved transcript):

```sh
set -o pipefail
codex exec --json 'your task' | agent-tracker stream codex
agent-tracker sync
```

The stream command consumes output and does not echo messages/tool payloads. Each
invocation creates a launch UUID; turns without native IDs use that namespace.
Truncated streams emit unknown observations, not successful completion. A retry
must launch a fresh invocation; replaying saved JSONL is unsupported and would
create new receipt-time measurements. The stream reader limits each line to 1 MiB. On malformed/oversized input,
configuration failure or storage failure, it warns once and drains the remaining
output without interpreting it, keeping the producer pipe open until EOF. Skipping
a record could lose a turn boundary, so parsing does not resume mid-stream. It
reports failure after draining; an unfinished observed turn remains unknown.
Source event numbers continue increasing across all turns in one launch epoch.

**Delivery:** no resident service. `SessionStart`, `SessionEnd`, `Stop`,
`StopFailure`, `Interrupt`, Hermes `on_session_end` and OpenCode `idle`/`error`
start a short-lived detached `agent-tracker sync` when events are queued; the
upload lease keeps it single. When `CLAUDE_CODE_REMOTE` or a CI variable (`CI`,
`GITHUB_ACTIONS`, `GITLAB_CI`, `BUILDKITE`, `CIRCLECI`, `JENKINS_URL`) is set,
`Stop` and `StopFailure` also flush for up to 8 seconds before returning, which is
why the bundled configs give those hooks a 10-second timeout. A flush never starts
a request with under a second left, and waits out a short backoff after a failed
request while its budget allows. The detached uploader waits out backoff for up to
five minutes (`WORK_ADDRESS_SYNC_WAIT_MS`, which it sets for itself; a plain
`agent-tracker sync` defaults to 0 and exits on the first failure). Set
`WORK_ADDRESS_HOOK_UPLOAD=0` to leave delivery to `agent-tracker sync`. Still run
`sync` before a CI job or ephemeral VM exits, even when the agent command fails
(for example, a CI `always()` cleanup step), to drain what a flush left. Sync can
retry at most 20 batches with a 10-second request timeout each; budget teardown time
accordingly. A failed upload requires persistent state to survive VM reclamation.
Sync exits 0 only when no retained events remain, 1 for command/transport failures,
and 2 for an incomplete drain (including pending backoff, a competing upload lease,
batch limit or rejected events). Preserve the state directory on either nonzero
result; examine rejection/loss counts rather than repeatedly retrying rejected data.
This package does not install a service or guarantee delivery from reclaimed VMs.

Enable **one authoritative product** for an execution chain. OpenClaw launching
Codex/Claude must not be billed independently by both integrations until proven
cross-product execution identity/deduplication is implemented. Hermes children are
suppressed when parent identity is present; anonymous/late terminal-only records
must remain pending downstream, never become guessed duration.

Claude hook submissions carry no reliable turn ID or steering indicator. Every
submission therefore gets a separate provisional record; a preceding open record
becomes unknown, never guessed complete. This prevents a later task's failure from
being attached to an interrupted earlier task. Follow-ups, autonomous submissions
and duplicate hook invocations cannot be classified as distinct logical tasks with
these signals alone; run-boundary capability remains false. Prompt text is never
used to guess identity. See the [UserPromptSubmit contract](https://code.claude.com/docs/en/hooks#userpromptsubmit).

## Publishing

The npm packages are published by pushing the tag `agent-tracker-v<version>`
(`.github/workflows/agent-tracker-publish.yml`, npm trusted publishing): it
publishes the contract, the collector and the OpenClaw plugin at the versions in
their `package.json`, skipping versions npm already has. The Hermes plugin is
published by `work-address-hermes-v<version>`. `scripts/publish-wizard.sh` sets
up both registries' trust the first time and pushes the tags. Both registries match the
repository's current name, `work-address/dashboard`; a publisher set up under its former
name, `work-address/app`, refuses the publish. On npm the publisher must also allow direct
`npm publish`; a new one allows only `npm stage publish`. A tag whose run published
nothing stays on its old commit, so the script offers to move it to `main`.

## Live check

An agent becomes "Available" on servers when all four hold (app `SPEC.md`,
"A worker's agents are the worker's"): what it installs is published; this live check passed on a
named release of the agent; the dashboard shows its own install steps; and an API
test uses its product id. Then set its `servers.status` to `available` and add
the release to `servers.versions` in `agent-tracking-contract/src/support.ts`,
rebuild the contract so `schema/agent-support.json` follows, and copy that file to
the website (`web/web/src/features/agents/agent-support.json`).

The check runs by hand before a release, because it needs the agent's own account
and model key. `scripts/live-check.mjs` in this package drives it:

```sh
node packages/agent-tracker/scripts/live-check.mjs <product> -- <command that runs one agent turn>
```

Add `--emulate-model` to answer from a stand-in model API (`scripts/mock-model.mjs`)
instead of a real model, so no model account is needed; the agent release and its
hooks or plugin still run for real. Point the agent at the printed base URL. The
prompt decides the answer: `WA_FAIL` returns a model error, `WA_SLOW` streams for a
minute so the turn can be interrupted, `WA_DROP` cuts the connection. OpenClaw
answers model errors as completed runs, so its failure is a turn past its time
limit (`openclaw agent --timeout 4 -m WA_SLOW`), and its interruption is
`openclaw gateway call chat.abort`. Fixtures say whether the model was emulated.

It starts the loopback receiver (`examples/mock-ingest.mjs`), sets up a fresh
collector state directory against it, and asks for four scenarios in turn:

1. **success**: a turn that ends normally;
2. **failure**: a turn that fails (an invalid model or a tool that exits non-zero);
3. **interruption**: a turn stopped by the person (Ctrl+C or Esc);
4. **concurrency**: two turns in two sessions at the same time.

For each it records the events that reached the receiver, checks that each
scenario produced a run with the expected ending, and writes them to
`test/live/<product>/<version>/<scenario>.json`. CI replays these fixtures
(`test/live-replay.test.mjs`): each must still parse against the contract and
end as its scenario says, so a later change that breaks a real agent's events
fails in CI. Note the agent release and
OS in the fixture directory's `README.md`.

## Evidence and validation

- Hermes source revision reviewed: `26f1b2753056f877b6db25bd0697f1adb4df2049`,
  [observer contract](https://github.com/NousResearch/hermes-agent/blob/26f1b2753056f877b6db25bd0697f1adb4df2049/website/docs/developer-guide/observer-hooks.md),
  `agent/turn_finalizer.py`, `hermes_cli/plugins_dispatch.py` and
  `hermes_cli/plugins_discovery.py`. Package version `0.0.0` is insufficient for
  release qualification. Tests exercise the shim, not an installed Hermes host.
- [Claude Code hooks](https://code.claude.com/docs/en/hooks): Stop continuation,
  definitive StopFailure and headless teardown constraints.
- [Codex hooks](https://learn.chatgpt.com/docs/hooks) and
  [exec JSONL](https://learn.chatgpt.com/docs/non-interactive-mode): native hook turn
  identity versus anonymous exec turn events; Stop can continue.
- [Current Kimi hooks](https://moonshotai.github.io/kimi-code/en/customization/hooks),
  [Server API](https://www.kimi.com/en/help/kimi-code/cli-server-api) and
  [legacy Wire](https://moonshotai.github.io/kimi-cli/en/customization/wire-mode.html).
  Server API payload qualification remains blocked on installed schemas; Wire is
  an optional, separately versioned transport.
- [OpenCode plugin API](https://opencode.ai/docs/plugins/) and
  [status schema](https://github.com/anomalyco/opencode/blob/dev/packages/schema/src/session-status-event.ts):
  session ID, busy/idle/retry, ephemeral status events. Retry is not a human wait.
- [Cowork plugin documentation](https://support.claude.com/en/articles/13837440-use-plugins-in-claude)
  confirms hook availability, not interchangeability with CLI fixtures.

Run `pnpm agent-tracker:test`, `pnpm agent-tracker:test-hermes`,
`pnpm agent-tracker:demo`, and `pnpm agent-tracker:pack-smoke`. Synthetic conformance
covers privacy allowlists, terminal ordering, continuation, restart correlation,
duplicate callbacks, unknown schema, failure/interruption, child suppression,
truncated streams and fail-open behavior. Live success/failure/interruption/wait,
concurrency, teardown and offline recovery fixtures per runtime/version/OS are
still release gates. These server paths use no Qt runtime; on a computer the
desktop TimeTracker reads Claude Code and Codex from their local logs instead.

Local validation (2026-10-18): 54 Node tests and 2 Python tests passed, including
both bridges calling the real Node collector; the suites have grown since (the
Hermes bridge has 5 Python tests). All npm tarballs install outside the workspace.
Python wheel construction is included in CI but could not be verified locally:
the host Python 3.14 pip fails while detecting the macOS version, before building
the package. The Python callback/module path is tested; wheel installation remains
a packaging qualification item.
