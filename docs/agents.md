# Agents

This repository defines Pi agents for Claude models served through
`pi-claude-bridge`. Each file in
`agents/` combines a bounded role with an explicit model, thinking level, tool
set, skill set, and completion behavior. `AGENTS.md` supplies the global
engineering and authorization policy.

## Agent inventory

| Agent | Category | Purpose |
|---|---|---|
| `scout` | Read-only specialist | Map a bounded code area, its behavior, tests, and risks |
| `researcher` | Read-only specialist | Answer an external or technical question with primary-source evidence |
| `reviewer` | Read-only specialist | Review a defined change for material engineering issues |
| `security-auditor` | Read-only specialist | Audit applicable trust boundaries and exploitable risks |
| `test-engineer` | Specialist writer | Analyze coverage or, when explicitly authorized, write tests only |
| `visual-tester` | Read-only specialist | Exercise browser-visible UI behavior and report visual defects |
| `web-performance-auditor` | Read-only specialist | Audit measured or potential browser performance problems |
| `worker` | Implementer | Complete one scoped task and return validation evidence |
| `planner` | Orchestrator | Resolve material choices and write an implementation-ready plan |
| `context-builder` | Orchestrator | Coordinate bounded evidence gathering and write one context artifact |
| `code-quality` | Orchestrator | Propose and coordinate approved behavior-preserving simplifications |

“Read-only specialist” describes product-code behavior. Some specialists have
`write` so they can produce a requested report artifact. Their role instructions
limit that permission to the artifact.

`researcher`, `context-builder`, `security-auditor`, and
`web-performance-auditor` set `disable-model-invocation: true`.
`subagents_list` omits them, and a prompt or agent can still spawn them by name.

## Execution contract

The main session defaults to `claude-bridge/claude-opus-5-5`. Agents route by
the judgment a role needs, following Anthropic's
[model selection guidance](https://platform.claude.com/docs/en/about-claude/models/choosing-a-model).
Use `claude-bridge/...` ids, not `anthropic/...`, so requests go through Claude
Code and the Claude subscription:

- `claude-bridge/claude-fable-5-2`: planner and code-quality, whose
  judgment-heavy choices of approach and refactor warrant the most capable
  model
- `claude-bridge/claude-opus-5-5`: reviewer and security-auditor, where a
  subtle mistake is expensive
- `claude-bridge/claude-sonnet-5-5`: worker, test-engineer, researcher,
  context-builder, visual-tester, and web-performance-auditor, which do
  well-scoped implementation, analysis, or coordination
- `claude-bridge/claude-haiku-5-5`: scout, for fast read-only reconnaissance

Promote another agent to Fable only when Opus at higher effort still falls
short; it is the slowest model, uses the most plan quota, and may require Extra
Usage on Pro plans.

Thinking levels map to Claude effort levels. Current Claude models do not
support `off` or `minimal`, so the validator rejects them:

- `medium` for reconnaissance, routine orchestration, browser QA, and
  experiment batches
- `high` for planning, implementation, testing, review, security, performance,
  and external research
- `xhigh` or `max` only for long-horizon work that demonstrably needs it

Agent system prompts append to the global policy. Do not switch them to
`replace` unless the replacement preserves authorization, evidence, testing,
and commit boundaries.

Agents with `spawning: false` are leaves. The three orchestrators may launch
bounded children:

- `planner` applies the `subagent` tool's delegation guidance to substantial
  independent investigations, reuses current evidence, and keeps small checks
  local.
- `context-builder` coordinates independent scouts and researchers.
- `code-quality` may use scouts during analysis and workers after checklist
  approval.

Do not add delegation to a leaf agent merely to route work. Give each child one
job, clear resource ownership, relevant evidence, and an output contract.
Parallelize independent read-only work; serialize changes to shared files.

## Agents, skills, and prompts

These layers have separate responsibilities:

| Layer | Responsibility | Example |
|---|---|---|
| Agent | Role, judgment boundary, tools, and output contract | `reviewer` |
| Skill | Specialized procedure loaded when relevant | `code-reviewer` |
| Prompt | User-facing command that composes a workflow | `/review` |

Keep detailed procedures in skills. Agent files should state only the role,
permission boundary, role-specific judgment, and result contract. Prompt
templates decide when to compose agents and who owns shared artifacts.

## Choosing an entry point

Invoke a named agent when one bounded role is enough:

- Use `scout` to understand a code path without designing a solution.
- Use `researcher` for current external facts or primary-source evidence.
- Use `reviewer`, `security-auditor`, or `web-performance-auditor` for one
  specialist assessment.
- Use `worker` for one approved, implementation-ready task.
- Use `planner` when material product or architecture choices remain.

Use a prompt template for a repeatable workflow:

| Command | Behavior |
|---|---|
| `/workflow` | Gather necessary context, approve a plan, implement sequentially, and review |
| `/review` | Review a defined change and update the durable review record when available |
| `/ship` | Run proportional release checks and synthesize a GO or NO-GO decision |
| `/test` | Apply TDD and testing strategy to new or corrected behavior |
| `/code-simplify` | Perform scoped behavior-preserving simplification |
| `/webperf` | Run a browser-facing performance audit |

Use `/ship` for independent release perspectives that can run concurrently.
Use `/workflow` explicitly for substantial ordered work where planning,
approval, implementation, and review depend on previous stages. It requires
one approval of the concrete plan and proposed todos; routine approach choices
are autonomous, while material ambiguity still warrants a question. Scouting is
conditional on useful independent investigation, not a mandatory first stage.
The post-review `code-quality` pass always runs. Any proposed cleanup still
requires approval of its checklist. Handle ordinary small fixes directly with
focused validation unless the user requests the full workflow. Coordinators
consume worker validation evidence under the shared stopping rule rather than
rerunning unchanged checks.

## Shared artifacts

A task may ask a specialist to write an isolated report. Shared records require
one owner:

- In `/ship`, specialists return reports to the coordinator.
- In `/workflow`, the coordinator owns the durable review record and repair
  history.
- A reviewer writes the shared record only when the task explicitly designates
  it as record owner and supplies the path.

When `PI_SESSION_FILE` is available, coordinator prompts derive the adjacent
`*.review.md` path. Children must not independently derive or update that file.

## Adding or changing an agent

1. Create or edit `agents/<name>.md`.
2. Keep the role bounded to one deliverable.
3. Select the minimum tools needed for that role.
4. Load a skill only when it owns a distinct procedure not repeated in the
   agent body.
5. Set `available-skills` to the skills the role loads on demand, or to `none`.
   The child's system prompt then lists only those skills, the `skills` entries,
   and project skills. Omit the field to list every skill.
6. Pin a `claude-bridge` model according to the role and set an explicit
   thinking level.
7. Enable spawning only for an agent that performs substantive orchestration.
8. Run `npm test`.

Update the inventory above when adding or removing an agent. If a prompt
references the agent, verify the command still assigns ownership, approval, and
shared artifacts unambiguously.
