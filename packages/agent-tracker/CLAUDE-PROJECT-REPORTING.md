# Record headless Claude Code work by client project

Use `CLAUDE.md` to tell Claude what verification to report after a task. Use Work Address lifecycle hooks to record the turn against the project selected during collector setup. The contributor can check Claude’s verification summary alongside the recorded duration before sharing the project report with a client.

## Set up one project

1. Install the [`@work-address/agent-tracker`](https://www.npmjs.com/package/@work-address/agent-tracker/v/0.2.1) collector with Node.js 22.16 or later.

   ```sh
   npm install -g @work-address/agent-tracker@0.2.1
   ```

2. Choose a private collector state directory outside the client checkout. On the Work Address project’s Team page, use **Add a server agent** and run the generated setup command in this shell. The setup command reads the project credential on standard input. Use a separate state directory and setup for every client project.

   ```sh
   export WORK_ADDRESS_STATE_DIR="$HOME/.work-address/client-project-claude"
   export WORK_ADDRESS_RUNTIME_VERSION=2.1.211
   export WORK_ADDRESS_PROMPTS=off
   export WORK_ADDRESS_HOOK_UPLOAD=0
   ```

   Set `WORK_ADDRESS_RUNTIME_VERSION` to the version shown by `claude --version` if it differs. The last two settings keep the starting prompt out of collector events and leave delivery to an explicit `sync` step.

3. Add a project convention to `CLAUDE.md`, or append this line to the file already at the root of the client repository.

   ```markdown
   When you finish a task, list the verification commands you ran and their outcome.
   ```

## Run and verify

From the client repository, point Claude Code at the collector’s shipped hook configuration and run the task. This starter command only asks what the project expects in a verification result.

```sh
claude -p --settings "$(npm root -g)/@work-address/agent-tracker/bridges/hooks/claude-code.json" \
  'Summarize how this project records a verification result.'
agent-tracker sync
agent-tracker status
```

Run `sync` in the same shell so it drains the same project’s queue. Check the project’s agent runs and compare their duration with the verification outcome. In the report you share with a client, keep agent runtime and contributor hours separate because they can overlap. [Project time reports](https://address.work/en/docs/projects/time-reports/)

## What was evaluated

The published collector 0.2.1 ran with Claude Code 2.1.211 on macOS, with a loopback model emulator and a loopback receiver. The model request contained the project’s `CLAUDE.md` convention. The receiver got `run.started` and `run.observed` for the configured test project. The collected events excluded both the user prompt and the project instruction. The emulator checked that the instruction was loaded. It did not evaluate a model’s answer quality. Claude Code’s successful `Stop` is a provisional observation because another hook can continue the turn. [Runtime coverage and limits](https://github.com/work-address/dashboard/blob/agent-tracker-v0.2.1/packages/agent-tracker/SERVER-RUNTIMES.md#claude-code-and-codex)
