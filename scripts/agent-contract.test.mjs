import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { validateAgentMetadata } from "./agent-contract.mjs";

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const skillNames = new Set(["code-reviewer"]);
const valid = {
  name: "reviewer",
  description: "Review code.",
  model: "claude-bridge/claude-opus-5-5",
  thinking: "high",
  tools: "read, bash, write",
  skills: "code-reviewer",
  spawning: "false",
  "auto-exit": "true",
  "system-prompt": "append",
  "session-mode": "lineage-only",
};

function issues(overrides) {
  return validateAgentMetadata({
    metadata: { ...valid, ...overrides },
    fileName: "reviewer.md",
    skillNames,
  });
}

test("accepts the runtime-controlling agent contract", () => {
  assert.deepEqual(issues({}), []);
});

test("accepts each current claude-bridge agent model", () => {
  for (const model of [
    "claude-bridge/claude-fable-5-2",
    "claude-bridge/claude-sonnet-5-5",
    "claude-bridge/claude-haiku-5-5",
  ]) {
    assert.deepEqual(issues({ model }), []);
  }
});

test("accepts source_check for evidence-focused researchers", () => {
  assert.deepEqual(issues({ tools: "read, source_check" }), []);
});

test("accepts an available-skills list of known skills or none", () => {
  assert.deepEqual(issues({ "available-skills": "code-reviewer" }), []);
  assert.deepEqual(issues({ "available-skills": "none" }), []);
});

test("completion-aware agents expose explicit finish and wait actions", () => {
  for (const file of [
    "agents/context-builder.md",
    "agents/planner.md",
    "agents/code-quality.md",
  ]) {
    const content = read(file);
    const tools = content.match(/^tools:\s*(.+)$/m)?.[1]
      .split(",")
      .map((tool) => tool.trim());

    assert.ok(tools?.includes("subagent_done"), `${file} must allow subagent_done`);
    assert.ok(tools?.includes("subagent_wait"), `${file} must allow subagent_wait`);
    assert.match(content, /subagent_done\(\{summary\}\)/, `${file} must supply the full handoff`);
    assert.match(content, /subagent_wait\(\{reason\}\)/, `${file} must mark intentional waits`);
  }
});

for (const [name, overrides, expected] of [
  ["model", { model: "claude-bridge/unknown-model" }, /model must be/],
  ["non-bridge Anthropic model", { model: "anthropic/claude-opus-5-5" }, /model must be/],
  ["older Claude model", { model: "claude-bridge/claude-opus-5" }, /model must be/],
  ["former GPT model", { model: "openai-codex/gpt-6-astra" }, /model must be/],
  ["thinking", { thinking: "definitely-invalid" }, /invalid thinking level/],
  ["unsupported minimal thinking", { thinking: "minimal" }, /invalid thinking level/],
  ["boolean", { spawning: "sometimes" }, /invalid boolean spawning/],
  ["session mode", { "session-mode": "shared" }, /invalid session-mode/],
  ["system prompt", { "system-prompt": "merge" }, /invalid system-prompt/],
  ["tool", { tools: "read, imaginary_tool" }, /unknown tools entry/],
  ["denied tool", { "deny-tools": "imaginary_tool" }, /unknown deny-tools entry/],
  ["skill", { skills: "missing-skill" }, /unknown skill/],
  [
    "available skill",
    { "available-skills": "code-reviewer, missing-skill" },
    /unknown available-skills entry: missing-skill/,
  ],
  ["field", { typo_field: "value" }, /unknown frontmatter field/],
  ["singular skill", { skill: "code-reviewer", skills: "" }, /use plural skills/],
]) {
  test(`rejects an invalid ${name}`, () => {
    assert.match(issues(overrides).join("\n"), expected);
  });
}

const completionFields = [
  "Status:",
  "Task ID:",
  "Files changed:",
  "Verification:",
  "Commit SHA:",
  "Residual risks:",
];

test("worker and repair workflows share the completion contract", () => {
  for (const file of ["agents/worker.md", "prompts/workflow.md"]) {
    const content = read(file);
    for (const field of completionFields) {
      assert.ok(content.includes(field), `${file} must include ${field}`);
    }
  }

  const workerTools = read("agents/worker.md").match(/^tools:\s*(.+)$/m)?.[1]
    .split(",")
    .map((tool) => tool.trim());
  assert.ok(workerTools?.includes("todo"), "agents/worker.md must allow the todo tool");
  assert.match(read("extensions/todos/index.ts"), /completion record/i);
});

test("review and ship workflows use the shared durable review record", () => {
  const schemaPath = "skills/code-reviewer/references/review-record.md";
  const schema = read(schemaPath);
  assert.match(
    schema,
    /explicitly\s+designates[\s\S]*record owner/,
    `${schemaPath} must require explicit record ownership`,
  );
  assert.doesNotMatch(
    schema,
    /derive the path/,
    `${schemaPath} must leave path derivation to the coordinator`,
  );

  for (const field of [
    "**Decision:**",
    "**Session:**",
    "**Plan:**",
    "**Todos:**",
    "**Scope:**",
    "**Reviewed range:**",
    "**Repair rounds:**",
    ...completionFields.map((field) => `**${field}**`),
    "## Specialist Reports",
    "## Residual Risks",
  ]) {
    assert.ok(schema.includes(field), `${schemaPath} must include ${field}`);
  }

  for (const file of [
    "agents/reviewer.md",
    "prompts/review.md",
    "prompts/ship.md",
    "skills/code-reviewer/SKILL.md",
  ]) {
    const content = read(file);
    assert.match(content, /review record/i, `${file} must reference the review record`);
    assert.doesNotMatch(
      content,
      /`skills\/code-reviewer\/references\/review-record\.md`/,
      `${file} must not resolve a global skill from the project cwd`,
    );
  }

  for (const [skillFile, reference] of [
    ["skills/code-reviewer/SKILL.md", "references/review-record.md"],
    ["skills/code-reviewer/SKILL.md", "references/strict-maintainability.md"],
    ["skills/shipping-and-launch/SKILL.md", "../code-reviewer/references/review-record.md"],
  ]) {
    assert.ok(
      fs.existsSync(path.resolve(path.dirname(path.join(root, skillFile)), reference)),
      `${skillFile} must use a valid skill-relative review record path`,
    );
  }
});

test("setup and README treat settings.json as the package source of truth", () => {
  const setup = read("setup.sh");
  assert.doesNotMatch(setup, /Creating settings\.json/);
  assert.match(setup, /pi update --extensions/);

  const settings = JSON.parse(read("settings.json"));
  const readme = read("README.md");
  for (const entry of settings.packages) {
    const source = typeof entry === "string" ? entry : entry.source;
    assert.ok(readme.includes(`\`${source}\``), `README.md must list ${source}`);
  }
});

const askUserConfig = "config/rpiv-ask-user-question/config.json";

// A checkout as setup.sh expects it, in a throwaway HOME with a stub `pi`.
function createSetupHome(context, reposDirName) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pi-config-setup-"));
  context.after(() => fs.rmSync(home, { recursive: true, force: true }));

  const agentDir = path.join(home, ".pi", "agent");
  const binDir = path.join(home, "bin");
  const packageSource = path.join(home, reposDirName, "pi-interactive-subagents");
  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(binDir);
  fs.mkdirSync(packageSource, { recursive: true });
  fs.cpSync(path.join(root, "setup.sh"), path.join(agentDir, "setup.sh"));
  fs.cpSync(path.join(root, "config"), path.join(agentDir, "config"), { recursive: true });
  fs.writeFileSync(path.join(agentDir, "settings.json"), read("settings.json"));
  fs.writeFileSync(path.join(binDir, "pi"), "#!/usr/bin/env bash\n", { mode: 0o755 });

  return {
    home,
    agentDir,
    binDir,
    packageSource,
    env: { ...process.env, HOME: home, PATH: `${binDir}:${process.env.PATH}` },
  };
}

for (const [platform, reposName] of [
  ["Darwin", "Repos"],
  ["Linux", "repos"],
]) {
  test(`setup bridges ${reposName} on ${platform} to the stable package path`, (context) => {
    const { home, agentDir, binDir, packageSource, env } = createSetupHome(context, reposName);
    const callsPath = path.join(home, "pi-calls.txt");
    const packageLink = path.join(home, ".pi", "local-packages", "pi-interactive-subagents");
    fs.writeFileSync(path.join(binDir, "uname"), `#!/usr/bin/env bash\necho ${platform}\n`, {
      mode: 0o755,
    });
    fs.writeFileSync(
      path.join(binDir, "pi"),
      `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${callsPath}"\n`,
      { mode: 0o755 },
    );

    execFileSync("bash", [path.join(agentDir, "setup.sh")], { cwd: agentDir, env });

    assert.equal(fs.realpathSync(packageLink), fs.realpathSync(packageSource));
    assert.equal(fs.readFileSync(callsPath, "utf8").trim(), "update --extensions");
  });
}

test("setup accepts a custom repository directory", (context) => {
  const { home, agentDir, packageSource, env } = createSetupHome(context, "code");
  const packageLink = path.join(home, ".pi", "local-packages", "pi-interactive-subagents");

  execFileSync("bash", [path.join(agentDir, "setup.sh")], {
    cwd: agentDir,
    env: { ...env, PI_REPOS_DIR: path.join(home, "code") },
  });

  assert.equal(fs.realpathSync(packageLink), fs.realpathSync(packageSource));
});

test("the tracked ask_user_question config overrides the prompt guidelines", () => {
  const guidelines = JSON.parse(read(askUserConfig)).guidance?.promptGuidelines;

  assert.ok(
    Array.isArray(guidelines) &&
      guidelines.length > 0 &&
      guidelines.every((guideline) => typeof guideline === "string" && guideline.length > 0),
    `${askUserConfig} must list non-empty guideline strings; the package silently uses its built-in guidelines otherwise`,
  );
});

test("setup links the tracked ask_user_question config into ~/.config", (context) => {
  const { home, agentDir, env } = createSetupHome(context, "code");

  execFileSync("bash", [path.join(agentDir, "setup.sh")], {
    cwd: agentDir,
    env: { ...env, PI_REPOS_DIR: path.join(home, "code") },
  });

  assert.equal(
    fs.realpathSync(path.join(home, ".config", "rpiv-ask-user-question", "config.json")),
    fs.realpathSync(path.join(agentDir, askUserConfig)),
  );
});

test("setup does not replace an existing ask_user_question config file", (context) => {
  const { home, agentDir, env } = createSetupHome(context, "code");
  const existing = path.join(home, ".config", "rpiv-ask-user-question", "config.json");
  fs.mkdirSync(path.dirname(existing), { recursive: true });
  fs.writeFileSync(existing, '{"collapseKey":"alt+o"}\n');

  assert.throws(
    () =>
      execFileSync("bash", [path.join(agentDir, "setup.sh")], {
        cwd: agentDir,
        env: { ...env, PI_REPOS_DIR: path.join(home, "code") },
        stdio: "pipe",
      }),
    (error) => /not a symlink/.test(String(error.stderr)),
  );
  assert.equal(fs.readFileSync(existing, "utf8"), '{"collapseKey":"alt+o"}\n');
});
