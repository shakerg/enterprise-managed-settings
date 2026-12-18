// Run with `node --test tests/settings-core.test.js` or open tests/index.html in a browser.
/* global window */
const isNode = typeof window === "undefined";
const test = isNode ? require("node:test") : window.test;
const assert = isNode ? require("node:assert/strict") : window.assert;
const EMS = isNode ? require("../js/settings-core.js") : window.EMS;

// Example configuration from the GitHub docs reference page.
const DOCS_EXAMPLE = {
  features: { computerUse: false, browserUse: false },
  model: "auto",
  autoTier: "intelligence",
  communication: { support: { url: "https://example.com/copilot-help" } },
  permissions: {
    disableBypassPermissionsMode: "disable",
    deny: ["Shell(rm -rf *)", "Read(~/.ssh/**)", "Edit(//etc/**)", "Domain(*.unapproved.example)"],
    ask: ["Shell(git push *)", "Edit(/src/**)", "Domain(api.github.com)"],
    allow: ["Shell(npm test *)", "Read(/src/**)", "Domain(registry.npmjs.org)"],
  },
  enabledPlugins: { "my-plugin@agent-skills": true },
  extraKnownMarketplaces: {
    "agent-skills": { source: { source: "github", repo: "OWNER/REPO" }, autoUpdate: true },
  },
  strictKnownMarketplaces: [{ source: "github", repo: "OWNER/REPO" }],
  telemetry: {
    enabled: true,
    endpoint: "https://otel-collector.example.com",
    protocol: "http/protobuf",
    capture: { identity: true, prompts: false, responses: false, toolArguments: false, toolOutput: false, policyDetail: false },
    captureContent: false,
    lockCaptureContent: true,
    serviceName: "copilot",
    resourceAttributes: { "deployment.environment": "production" },
    headers: { Authorization: "******" },
  },
  remoteControl: { mode: "requireSSO", githubDotComOrganizations: ["ORG-NAME"] },
  allowedMcpServers: [
    { serverUrl: "https://api.githubcopilot.com/*" },
    { serverCommand: ["npx", "@playwright/mcp@latest"] },
    { serverCommand: ["cmd", "/c", "uvx", "markitdown-mcp"] },
  ],
  deniedMcpServers: [{ serverCommand: ["npx", "-y", "@modelcontextprotocol/server-filesystem", "/"] }],
  sandbox: { enabled: true, failIfUnavailable: true, allowBypass: false, sandboxMcpServers: true, sandboxLspServers: true },
};

test("default state produces an empty object", () => {
  assert.deepEqual(EMS.buildSettings(EMS.defaultState()), {});
});

test("settings summary omits areas that are not configured", () => {
  const summary = EMS.summarizeSettings(EMS.defaultState());
  assert.equal(summary, "# Managed settings summary");
});

test("settings summary includes configured empty values and omits unrelated settings", () => {
  const state = EMS.defaultState();
  state.model = { managed: true, value: "unmanaged", overridable: false };
  state.permissions.allow = { managed: true, overridable: false, rules: [] };
  const summary = EMS.summarizeSettings(state);
  assert.match(summary, /The enterprise model default is removed for this team; users choose\./);
  assert.match(summary, /An empty allow list is managed and matches no operations, so every supported operation requires approval\./);
  assert.doesNotMatch(summary, /Auto routing tier|Default permission mode|not managed/i);
});

test("managed permission lists require approval for unmatched supported operations, including empty lists", () => {
  for (const kind of ["deny", "ask", "allow"]) {
    const state = EMS.defaultState();
    state.permissions[kind] = { managed: true, overridable: true, rules: [] };
    const settings = EMS.buildSettings(state);
    assert.deepEqual(settings.permissions[kind], { overridable: [] });
    assert.deepEqual(EMS.buildSettings(EMS.parseSettings(settings)), settings);
    const info = EMS.validate(state).find((issue) => issue.level === "info" && issue.message.includes("Managing any deny"));
    assert.ok(info, `${kind} list should trigger the approval guidance`);
    assert.match(info.message, /even when the list is empty/);
    assert.match(EMS.summarizeSettings(state), /team-overridable default/);
  }
});

test("settings summary explains managed values and team-overridable defaults", () => {
  const state = EMS.defaultState();
  state.model = { managed: true, value: "claude-sonnet-4.6", overridable: true };
  state.autoTier = { managed: true, value: "intelligence", overridable: false };
  state.permissions.deny = { managed: true, overridable: true, rules: ["Shell(rm -rf *)"] };
  state.remoteControl = { managed: true, mode: "requireSSO", orgs: ["acme"] };
  state.allowedMcpServers = { managed: true, overridable: false, items: [{ type: "serverUrl", value: "https://mcp.example.com/*" }] };
  state.sandbox.managed = true;
  state.sandbox.enabled = "true";

  const summary = EMS.summarizeSettings(state);
  assert.match(summary, /New conversations default to `claude-sonnet-4\.6`\. This is a team-overridable default\./);
  assert.match(summary, /New Auto model selections use the `intelligence` routing tier; users and repositories cannot override it\./);
  assert.match(summary, /Copilot blocks operations matching `Shell\(rm -rf \*\)`\. This is a team-overridable default\./);
  assert.match(summary, /Remote control is limited to clients with SSO authorization for `acme`/);
  assert.match(summary, /Only MCP servers matching these entries are allowed: URL `https:\/\/mcp\.example\.com\/\*`\./);
  assert.match(summary, /Sandboxing is required by this setting\./);
  assert.doesNotMatch(summary, /not managed|Other sandbox controls/i);
});

test("settings summary covers sandbox and telemetry controls", () => {
  const state = EMS.defaultState();
  state.sandbox.managed = true;
  state.sandbox.allowBypass = "false";
  state.sandbox.authGit = "false";
  state.sandbox.filesystem.deniedPaths = { managed: true, items: ["~/.ssh"] };
  state.sandbox.network.allowOutbound = "false";
  state.sandbox.network.proxyUrl = "http://proxy.example.com:8080";
  state.sandbox.network.extraCaCertificates = ["/etc/ssl/corp-root-ca.pem"];
  state.sandbox.keychainAccess = "false";
  state.telemetry.managed = true;
  state.telemetry.enabled = "true";
  state.telemetry.endpoint = "https://otel.example.com";
  state.telemetry.capture.identity = "true";
  state.telemetry.capture.prompts = "false";
  state.telemetry.resourceAttributes = [{ key: "environment", value: "prod" }];
  state.telemetry.headers = [{ key: "Authorization", value: "secret-value" }];
  state.telemetry.disableHeadersProvider = true;

  const summary = EMS.summarizeSettings(state);
  assert.match(summary, /Sandbox bypass is prohibited\./);
  assert.match(summary, /Git credential injection is blocked\./);
  assert.match(summary, /Denied paths `~\/\.ssh` are added to the user's blocked filesystem paths\./);
  assert.match(summary, /Outbound network access is blocked\./);
  assert.match(summary, /Network requests use proxy `http:\/\/proxy\.example\.com:8080`\./);
  assert.match(summary, /Additional Copilot CLI CA certificates are loaded from `\/etc\/ssl\/corp-root-ca\.pem`\./);
  assert.match(summary, /macOS Keychain access is blocked\./);
  assert.match(summary, /Collector endpoint: `https:\/\/otel\.example\.com`\./);
  assert.match(summary, /Capture account and device identity is on\./);
  assert.match(summary, /Capture prompts and model input is off\./);
  assert.match(summary, /Resource attributes: `environment` = `prod`\./);
  assert.match(summary, /Custom HTTP headers are sent with each request: `Authorization`\./);
  assert.doesNotMatch(summary, /secret-value/);
  assert.match(summary, /User-configured dynamic headers are disabled\./);
  assert.doesNotMatch(summary, /not managed/i);
});

test("related policies include only dependencies of emitted settings", () => {
  const state = EMS.defaultState();
  assert.deepEqual(EMS.relatedPolicies(EMS.buildSettings(state)), []);

  state.model.managed = true;
  state.allowedMcpServers.managed = true;
  state.permissions.deny = { managed: true, overridable: false, rules: ["Shell(rm -rf *)"] };
  state.sandbox.managed = true;
  const settings = EMS.buildSettings(state);
  assert.deepEqual(EMS.relatedPolicies(settings).map((policy) => policy.id), ["models", "mcp", "cli", "copilot-app"]);
  assert.deepEqual(EMS.buildSettings(state), settings, "policy guidance must not change generated JSON");
  assert.ok(EMS.relatedPolicies(settings).every((policy) => policy.resolution === "least-restrictive"));
});

test("docs example round-trips through parse -> build", () => {
  const out = EMS.buildSettings(EMS.parseSettings(DOCS_EXAMPLE));
  assert.deepEqual(out, DOCS_EXAMPLE);
});

test("browser use and Fusion effort tier round-trip", () => {
  const src = { features: { browserUse: false }, model: "fusion", fusionTier: { overridable: "high" } };
  const state = EMS.parseSettings(src);
  assert.equal(state.features.browserUse, "false");
  assert.equal(state.fusionTier.managed, true);
  assert.equal(state.fusionTier.value, "high");
  assert.equal(state.fusionTier.overridable, true);
  assert.deepEqual(EMS.buildSettings(state), src);
  assert.deepEqual(EMS.validate(state), []);
  assert.equal(EMS.hasOverridable(EMS.parseSettings({ fusionTier: { overridable: "high" } })), true);
  assert.match(EMS.summarizeSettings(state), /New Fusion model selections default to the `high` effort tier\./);

  state.model.value = "auto";
  assert.ok(EMS.validate(state).some((issue) => issue.level === "info" && issue.step === "model" && /fusionTier only applies/.test(issue.message)));
});

test("organization help URL round-trips and validates absolute HTTP(S) URLs", () => {
  const state = EMS.parseSettings({ communication: { support: { url: "https://example.com/help" } } });
  assert.equal(state.communication.supportUrl, "https://example.com/help");
  assert.deepEqual(EMS.buildSettings(state), { communication: { support: { url: "https://example.com/help" } } });
  assert.deepEqual(EMS.validate(state), []);
  assert.match(EMS.summarizeSettings(state), /Copilot CLI can link users to the organization help page `https:\/\/example\.com\/help`/);

  for (const url of ["http://help.example.com", "https://help.example.com/path"]) {
    state.communication.supportUrl = url;
    assert.deepEqual(EMS.validate(state), [], url);
  }
  for (const url of ["help.example.com", "ftp://example.com", "https://"]) {
    state.communication.supportUrl = url;
    assert.ok(EMS.validate(state).some((issue) => issue.level === "error" && issue.step === "access"), url);
  }
});

test("overridable wrappers round-trip", () => {
  const src = {
    model: { overridable: "auto" },
    autoTier: { overridable: "balance" },
    permissions: { deny: { overridable: ["Shell(rm -rf *)"] } },
    strictKnownMarketplaces: { overridable: [{ source: "github", repo: "o/r" }] },
    extraKnownMarketplaces: { overridable: { m: { source: { source: "git", url: "https://x/y.git", ref: "main" } } } },
    allowedMcpServers: { overridable: [{ serverName: "microsoft/playwright-mcp" }] },
    sandbox: { overridable: { enabled: true, allowBypass: false } },
  };
  const state = EMS.parseSettings(src);
  assert.equal(EMS.hasOverridable(state), true);
  assert.deepEqual(EMS.buildSettings(state), src);
});

test("strictPluginOnlyCustomization round-trips booleans, category arrays, and overrides", () => {
  const examples = [
    { strictPluginOnlyCustomization: true },
    { strictPluginOnlyCustomization: false },
    { strictPluginOnlyCustomization: [] },
    { strictPluginOnlyCustomization: ["mcp", "extensions"] },
    { strictPluginOnlyCustomization: { overridable: true } },
    { strictPluginOnlyCustomization: { overridable: ["skills", "agents"] } },
  ];
  examples.forEach((src) => assert.deepEqual(EMS.buildSettings(EMS.parseSettings(src)), src));

  const state = EMS.parseSettings({ strictPluginOnlyCustomization: { overridable: ["mcp"] } });
  assert.equal(EMS.hasOverridable(state), true);
  assert.deepEqual(EMS.validate(state), []);
});

test("strictPluginOnlyCustomization summary and validation describe selected categories", () => {
  const state = EMS.parseSettings({ strictPluginOnlyCustomization: { overridable: ["mcp", "extensions"] } });
  assert.match(EMS.summarizeSettings(state), /Standalone customizations are restricted for these categories: `mcp`, `extensions`\. This is a team-overridable default\./);
  assert.deepEqual(EMS.validate(state), []);

  const invalid = EMS.parseSettings({ strictPluginOnlyCustomization: ["unknown"] });
  assert.deepEqual(EMS.buildSettings(invalid), { strictPluginOnlyCustomization: ["unknown"] });
  assert.ok(EMS.validate(invalid).some((issue) => issue.level === "error" && issue.step === "plugins"));
  invalid.strictPluginOnlyCustomization.mode = "all";
  assert.deepEqual(EMS.validate(invalid), []);
});

test("full sandbox userPolicy round-trips", () => {
  const src = {
    sandbox: {
      enabled: true,
      addCurrentWorkingDirectory: false,
      allowDevToolAccess: false,
      learningMode: "deny",
      auth: { git: false, gh: false },
      userPolicy: {
        filesystem: { readwritePaths: ["/tmp/work"], readonlyPaths: [], deniedPaths: ["~/.ssh"] },
        network: {
          allowOutbound: true,
          allowLocalNetwork: false,
          proxy: { url: "http://proxy:8080" },
          extraCaCertificates: ["/etc/ssl/corp-root-ca.pem", "C:\\certs\\proxy-ca.pem"],
        },
        seatbelt: { keychainAccess: false },
      },
    },
  };
  assert.deepEqual(EMS.buildSettings(EMS.parseSettings(src)), src);
});

test("sandbox CA certificates are never emitted with an overridable sandbox", () => {
  const wrappedOnly = EMS.parseSettings({
    sandbox: { overridable: { enabled: true, userPolicy: { network: { extraCaCertificates: ["/ignored.pem"] } } } },
  });
  assert.deepEqual(wrappedOnly.sandbox.network.extraCaCertificates, []);
  assert.deepEqual(EMS.buildSettings(wrappedOnly), { sandbox: { overridable: { enabled: true } } });
  assert.ok(EMS.validate(wrappedOnly).some((issue) => issue.level === "warning" && issue.message.includes("sandbox.overridable")));

  const sibling = EMS.parseSettings({
    sandbox: {
      overridable: { enabled: true },
      userPolicy: { network: { extraCaCertificates: ["/etc/ssl/corp-root-ca.pem"] } },
    },
  });
  assert.deepEqual(sibling.sandbox.network.extraCaCertificates, ["/etc/ssl/corp-root-ca.pem"]);
  assert.deepEqual(EMS.buildSettings(sibling), { sandbox: { overridable: { enabled: true } } });
  assert.ok(EMS.validate(sibling).some((issue) => issue.level === "error" && issue.message.includes("team-overridable sandbox")));
});

test("malformed sandbox CA certificate values are ignored with a warning", () => {
  const state = EMS.parseSettings({
    sandbox: { userPolicy: { network: { extraCaCertificates: ["/valid.pem", 3] } } },
  });

  assert.deepEqual(state.sandbox.network.extraCaCertificates, []);
  assert.ok(EMS.validate(state).some((issue) => issue.level === "warning" && issue.message.includes("extraCaCertificates")));
  assert.deepEqual(EMS.buildSettings(state), { sandbox: {} });
});

test("sandbox CA certificate paths must be absolute", () => {
  const state = EMS.parseSettings({
    sandbox: { userPolicy: { network: { extraCaCertificates: ["relative.pem", "/etc/ssl/root.pem", "C:\\certs\\root.pem"] } } },
  });

  assert.deepEqual(EMS.validate(state).filter((issue) => issue.level === "error").map((issue) => issue.message), [
    'extraCaCertificates entry "relative.pem" must be an absolute path.',
  ]);
});

test("server-managed network ignores unsupported host rules", () => {
  const parsed = EMS.parseSettings({
    sandbox: {
      userPolicy: {
        network: {
          allowOutbound: false,
          allowedHosts: ["*.example.com"],
          blockedHosts: ["blocked.example.com"],
        },
      },
    },
  });

  assert.deepEqual(Object.keys(parsed.sandbox.network).sort(), [
    "allowLocalNetwork",
    "allowOutbound",
    "extraCaCertificates",
    "extraCaCertificatesInvalid",
    "proxyUrl",
  ]);
  assert.deepEqual(EMS.buildSettings(parsed), {
    sandbox: { userPolicy: { network: { allowOutbound: false } } },
  });
});

test("legacy permissions.model is imported as top-level model", () => {
  const out = EMS.buildSettings(EMS.parseSettings({ permissions: { model: "auto" } }));
  assert.deepEqual(out, { model: "auto" });
});

test("empty strict marketplaces / allowed MCP stay as explicit empty arrays", () => {
  const src = { strictKnownMarketplaces: [], allowedMcpServers: [] };
  assert.deepEqual(EMS.buildSettings(EMS.parseSettings(src)), src);
});

test("validation catches common mistakes", () => {
  const s = EMS.defaultState();
  s.remoteControl = { managed: true, mode: "requireSSO", orgs: [] };
  s.permissions.deny = { managed: true, overridable: false, rules: ["rm -rf"] };
  s.telemetry.managed = true;
  s.telemetry.enabled = "true";
  s.enabledPlugins = { managed: true, items: [{ key: "noat", enabled: true }] };
  s.sandbox.managed = true;
  const errors = EMS.validate(s).filter((i) => i.level === "error").map((i) => i.step);
  for (const step of ["access", "permissions", "telemetry", "plugins"]) assert.ok(errors.includes(step), step);
});

test("presets are valid", () => {
  for (const name of ["starter", "secure", "locked"]) {
    const errs = EMS.validate(EMS.preset(name)).filter((i) => i.level === "error");
    assert.deepEqual(errs, [], name);
  }
});

test("command parsing honors quotes", () => {
  assert.deepEqual(EMS.parseCommand('node "my server.js" --flag'), ["node", "my server.js", "--flag"]);
  assert.equal(EMS.formatCommand(["node", "my server.js"]), 'node "my server.js"');
});

test("model IDs are derived from docs display names", () => {
  assert.equal(EMS.modelIdFromName("Claude Sonnet 4.6"), "claude-sonnet-4.6");
  assert.equal(EMS.modelIdFromName("GPT-5.3-Codex"), "gpt-5.3-codex");
  assert.equal(EMS.modelIdFromName("GPT-5.4 nano[^gpt54nano]"), "gpt-5.4-nano");
  assert.equal(EMS.modelIdFromName("MAI-Code-1.1-Flash"), "mai-code-1.1-flash");
  assert.equal(EMS.modelIdFromName("Claude Opus 4.8 (fast mode) (preview)"), "claude-opus-4.8-fast");
});

test("supported models table is parsed from docs markdown", () => {
  const md = [
    "# Supported AI models in GitHub Copilot",
    "## Supported AI models in Copilot",
    "<div>",
    "| Model name | Provider | Release status |",
    "| ---------- | -------- | -------------- |",
    "|            |          |                |",
    "| GPT-5.3-Codex | OpenAI | GA |",
    "|            |          |                |",
    "| Claude Haiku 4.5[^x] | Anthropic | Public preview |",
    "</div>",
    "## Supported AI models in Auto model selection",
    "| Model name | Provider |",
    "| --- | --- |",
    "| Not Included | Nobody |",
  ].join("\n");
  assert.deepEqual(EMS.parseModelsDoc(md), [
    { id: "gpt-5.3-codex", name: "GPT-5.3-Codex", provider: "OpenAI", status: "GA" },
    { id: "claude-haiku-4.5", name: "Claude Haiku 4.5", provider: "Anthropic", status: "Public preview" },
  ]);
  assert.deepEqual(EMS.parseModelsDoc("# nothing here"), []);
});

const ENTRIES = [
  { date: "2026-09-01", type: "fix", title: "Old fix" },
  { date: "2026-10-20", type: "setting", title: "Sandbox credentials", step: "sandbox", key: "sandbox" },
  { date: "2026-10-27", type: "model", title: "Models added", step: "model" },
];

test("what's new shows only unseen entries, newest first", () => {
  const oldOnly = [EMS.whatsNewId(ENTRIES[0])];
  assert.deepEqual(EMS.unseenEntries(ENTRIES, oldOnly).map((e) => e.title), ["Models added", "Sandbox credentials"]);
  assert.deepEqual(EMS.unseenEntries(ENTRIES, ENTRIES.map(EMS.whatsNewId)), []);
});

test("what's new still shows an entry added later on an already-seen day", () => {
  const later = { date: "2026-10-27", type: "setting", title: "New setting", step: "access" };
  const seen = ENTRIES.map(EMS.whatsNewId);
  assert.deepEqual(EMS.unseenEntries([...ENTRIES, later], seen).map((e) => e.title), ["New setting"]);
  assert.ok(EMS.validateWhatsNew([later, later]).some((p) => p.includes("duplicate")));
});

test("first-time visitors see no what's new backlog", () => {
  assert.deepEqual(EMS.unseenEntries(ENTRIES, null), []);
});

test("New badges cover entries from the last 30 days", () => {
  const r = EMS.recentHighlights(ENTRIES, "2026-11-10");
  assert.deepEqual(r.steps.sort(), ["model", "sandbox"]);
  assert.deepEqual(r.keys, ["sandbox"]);
  assert.deepEqual(EMS.recentHighlights(ENTRIES, "2026-12-01"), { steps: [], keys: [] });
  assert.deepEqual(EMS.recentHighlights(ENTRIES, "2026-10-19"), { steps: [], keys: [] }, "future entries are ignored");
});

test("js/whats-new.js entries are valid", () => {
  let entries;
  if (isNode) {
    const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "js", "whats-new.js"), "utf8");
    entries = JSON.parse(src.slice(src.indexOf("= [") + 2, src.lastIndexOf("]") + 1));
  } else {
    entries = window.EMS_WHATS_NEW;
  }
  assert.ok(Array.isArray(entries) && entries.length, "expected a non-empty array");
  assert.deepEqual(EMS.validateWhatsNew(entries), []);
  assert.deepEqual(EMS.validateWhatsNew([{ date: "10/27/2026", type: "news" }]).length, 3);
});

test("compareSettings ignores key order and whitespace", () => {
  const before = JSON.stringify(DOCS_EXAMPLE);
  const reordered = JSON.stringify(Object.fromEntries(Object.entries(DOCS_EXAMPLE).reverse()), null, 4);
  const r = EMS.compareSettings(before, reordered);
  assert.equal(r.ok, true);
  assert.deepEqual(r.changes, []);
  assert.deepEqual(r.unknown, []);
  assert.match(EMS.compareMarkdown(r), /No differences/);
});

test("compareSettings reports list items and tightened or loosened effects", () => {
  const r = EMS.compareSettings(
    { permissions: { deny: ["Shell(rm -rf *)", "Read(~/.ssh/**)"] }, features: { computerUse: false } },
    { permissions: { deny: ["Read(~/.ssh/**)", "Shell(curl *)"], disableBypassPermissionsMode: "disable" }, allowedMcpServers: [{ serverUrl: "https://mcp.example.com/*" }] }
  );
  const find = (path, effect) => r.changes.find((c) => c.path === path && c.effect === effect);
  const denyAdded = find("permissions.deny", "tightened");
  assert.deepEqual([denyAdded.kind, denyAdded.added, denyAdded.removed], ["changed", ["Shell(curl *)"], []]);
  assert.deepEqual(find("permissions.deny", "loosened").removed, ["Shell(rm -rf *)"]);
  const bypass = find("permissions.disableBypassPermissionsMode", "tightened");
  assert.equal(bypass.kind, "added");
  assert.equal(bypass.impact, "Bypass mode is now blocked.");
  const mcp = find("allowedMcpServers", "tightened");
  assert.equal(mcp.section, "MCP servers");
  assert.match(mcp.impact, /no longer use MCP servers that aren't on the allowlist/);
  const computer = find("features.computerUse", "loosened");
  assert.equal(computer.kind, "removed");
  assert.deepEqual(r.counts, { added: 2, removed: 1, changed: 2, tightened: 3, loosened: 2, neutral: 0 });
});

test("compareSettings separates overridable wrappers from values", () => {
  const r = EMS.compareSettings({ model: { overridable: "auto" }, sandbox: { enabled: true } }, { model: "auto", sandbox: { overridable: { enabled: true } } });
  assert.deepEqual(
    r.changes.map((c) => [c.path, c.effect, c.label]),
    [["model", "tightened", "Default model (team override)"], ["sandbox", "loosened", "Sandbox policy (team override)"]]
  );
});

test("compareSettings reports invalid JSON and unrecognized keys without throwing", () => {
  const bad = EMS.compareSettings("{ not json", "[]");
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.errors.map((e) => e.side), ["before", "after"]);
  assert.match(bad.errors[0].message, /not valid JSON/);
  assert.match(EMS.compareMarkdown(bad), /could not run/);
  assert.match(EMS.compareSettings("  ", {}).errors[0].message, /empty/);

  const r = EMS.compareSettings({ model: "auto" }, { model: "auto", modle: "gpt", sandbox: { enabeld: true } });
  assert.deepEqual(r.unknown, [{ side: "after", path: "modle" }, { side: "after", path: "sandbox.enabeld" }]);
  assert.ok(r.changes.some((c) => c.path === "modle" && c.section === "Other keys" && c.effect === "neutral"));
});

test("compareMarkdown groups changes by effect and hides header values", () => {
  const r = EMS.compareSettings(
    { telemetry: { endpoint: "https://a.example.com", headers: { Authorization: "Bearer old" } } },
    { telemetry: { endpoint: "https://b.example.com", headers: { Authorization: "Bearer new" } }, permissions: { deny: ["Shell(rm *)"] } }
  );
  const md = EMS.compareMarkdown(r, { before: "Current", after: "Proposed" });
  assert.match(md, /Comparing \*\*Current\*\* with \*\*Proposed\*\*/);
  assert.match(md, /## Tightened restrictions \(1\)\n\n- \*\*Permissions › Deny rules\*\* \(Added, Tightened\)/);
  assert.match(md, /## Neutral changes \(2\)/);
  assert.match(md, /  - Added: `Shell\(rm \*\)`/);
  assert.doesNotMatch(md, /Bearer/);
  assert.doesNotMatch(md, /Loosened restrictions/);
});

test("compareSettings treats strictPluginOnlyCustomization booleans as category lists", () => {
  const r = EMS.compareSettings({ strictPluginOnlyCustomization: ["skills"] }, { strictPluginOnlyCustomization: true });
  assert.equal(r.changes.length, 1);
  assert.deepEqual([r.changes[0].section, r.changes[0].effect, r.changes[0].added], ["Plugins", "tightened", ["agents", "hooks", "mcp", "extensions"]]);
  assert.equal(EMS.compareSettings({ strictPluginOnlyCustomization: true }, { strictPluginOnlyCustomization: false }).changes[0].effect, "loosened");
});

test("compareSettings addresses review edge cases", () => {
  const order = EMS.compareSettings({ permissions: { deny: ["Read(a)", "Read(b)"] } }, { permissions: { deny: ["Read(b)", "Read(a)", "Read(a)"] } });
  assert.deepEqual(order.changes, [], "order-only and duplicate-only list edits are ignored");

  const empty = EMS.compareSettings({ sandbox: {} }, { sandbox: { enabled: true } });
  assert.deepEqual(empty.changes.map((c) => [c.label, c.kind]), [["Sandboxing", "added"]]);

  const tier = EMS.compareSettings({ autoTier: "unmanaged", fusionTier: "high" }, { autoTier: "efficiency", fusionTier: "unmanaged" });
  assert.deepEqual(tier.changes.map((c) => [c.path, c.effect]), [["autoTier", "tightened"], ["fusionTier", "loosened"]]);

  const src = (token) => ({ strictKnownMarketplaces: [{ source: "url", url: "https://plugins.example.com", headers: { Authorization: token } }] });
  const rotated = EMS.compareSettings(src("Bearer old"), src("Bearer new"));
  assert.deepEqual(rotated.changes.map((c) => c.effect), ["neutral"]);
  assert.doesNotMatch(EMS.compareMarkdown(rotated) + JSON.stringify(rotated), /Bearer/);

  const unknown = EMS.compareSettings({}, {
    allowedMcpServers: [{ serverUlr: "https://a.example.com" }, { serverUrl: "https://b.example.com", extra: 1 }],
    strictKnownMarketplaces: { overridable: [{ source: "github", repo: "o/r", foo: 1 }] },
  }).unknown.map((u) => u.path);
  assert.deepEqual(unknown, ["allowedMcpServers[0]", "allowedMcpServers[1].extra", "strictKnownMarketplaces[0].foo"]);
});

test("share links round-trip compressed and plain configurations", async () => {
  const big = { ...DOCS_EXAMPLE, permissions: { ...DOCS_EXAMPLE.permissions, deny: Array.from({ length: 200 }, (_, i) => `Shell(rm -rf /tmp/${i}/*)`) } };
  for (const settings of [DOCS_EXAMPLE, {}, { model: "auto", communication: { support: { url: "https://example.com/ü?a=1&b=2#x" } } }, big]) {
    for (const compress of [true, false]) {
      const token = await EMS.encodeShare(settings, { compress });
      assert.match(token, compress ? /^z\.[A-Za-z0-9_-]+$/ : /^j\.[A-Za-z0-9_-]*$/);
      assert.deepEqual(await EMS.decodeShare(token), settings);
      const url = EMS.shareUrl("https://example.com/app/?x=1#old", token);
      assert.equal(EMS.shareTokenFromHash(url.slice(url.indexOf("#"))), token);
    }
  }
  const state = EMS.parseSettings(DOCS_EXAMPLE);
  const restored = EMS.parseSettings(await EMS.decodeShare(await EMS.encodeShare(EMS.buildSettings(state))));
  assert.deepEqual(EMS.buildSettings(restored), EMS.buildSettings(state));
  const plain = await EMS.encodeShare(big, { compress: false });
  const packed = await EMS.encodeShare(big);
  assert.ok(packed.length < plain.length / 2, "compression shrinks repetitive configurations");
});

test("share link hashes without a config are ignored", () => {
  assert.equal(EMS.shareTokenFromHash(""), null);
  assert.equal(EMS.shareTokenFromHash("#main"), null);
  assert.equal(EMS.shareTokenFromHash("#a=1&config=j.e30"), "j.e30");
});

test("invalid or tampered share links fail with clear errors", async () => {
  const token = await EMS.encodeShare(DOCS_EXAMPLE);
  const plain = await EMS.encodeShare(DOCS_EXAMPLE, { compress: false });
  await assert.rejects(EMS.decodeShare(""), /doesn't contain/);
  await assert.rejects(EMS.decodeShare("x.abc"), /doesn't contain/);
  await assert.rejects(EMS.decodeShare("j.@@@"), /base64url/);
  await assert.rejects(EMS.decodeShare(token.slice(0, token.length - 20)), /incomplete or has been modified/);
  await assert.rejects(EMS.decodeShare("z.AAAAAAAAAAAA"), /incomplete or has been modified/);
  await assert.rejects(EMS.decodeShare(plain.slice(0, -10)), /incomplete or has been modified/);
  await assert.rejects(EMS.decodeShare(await EMS.encodeShare([1, 2])), /isn't a JSON object/);
  const huge = JSON.stringify({ pad: "x".repeat(2 * 1024 * 1024) });
  await assert.rejects(EMS.encodeShare(huge), /too large to share/);
  const b64url = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const raw = new TextEncoder().encode(huge);
  const deflated = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  await assert.rejects(EMS.decodeShare("j." + b64url(raw)), /too large/);
  await assert.rejects(EMS.decodeShare("z." + b64url(deflated)), /too large/);
});

// ---------- client support ----------
const cell = (row, client) => row.cells.find((c) => c.client === client);
const clientOf = (m, id) => m.clients.find((c) => c.client === id);

test("client support data covers the reference table's six clients", () => {
  assert.deepEqual(EMS.SUPPORT_CLIENTS.map((c) => c.id), ["cli", "vscode", "app", "cloudSandbox", "cloudActions", "jetbrains"]);
  EMS.CLIENT_SUPPORT.forEach((e) => {
    assert.match(e.support, /^[YPN?]{6}$/, `${e.key} support flags`);
    Object.keys(Object.assign({}, e.min, e.notes)).forEach((id) =>
      assert.ok(EMS.SUPPORT_CLIENTS.some((c) => c.id === id), `${e.key} references unknown client ${id}`)
    );
  });
  const fusion = EMS.clientSupport("fusionTier");
  assert.deepEqual(fusion.cells.map((c) => c.min), ["1.0.104-3", "1.144.0", "1.1.33-4", "", "", "1.21.0"]);
  assert.equal(EMS.clientSupport("permissions.disableBypassPermissionsMode").limited, false);
  assert.equal(EMS.clientSupport("permissions.deny").limited, true, "Agent Host only in VS Code");
  assert.equal(EMS.clientSupport("nope"), null);
});

test("compareVersions orders dotted versions with build suffixes", () => {
  assert.equal(EMS.compareVersions("1.0.104-3", "1.0.93"), 1);
  assert.equal(EMS.compareVersions("1.0.87-0", "1.0.93"), -1);
  assert.equal(EMS.compareVersions("1.141.0", "1.141.0"), 0);
  assert.equal(EMS.compareVersions("1.1.33-4", "1.1.33"), 1);
});

test("support matrix is empty for an empty configuration", () => {
  const m = EMS.supportMatrix({});
  assert.deepEqual(m.rows, []);
  assert.ok(m.clients.every((c) => !c.minVersion && !c.unsupported.length));
});

test("support matrix lists only managed settings and their minimum versions", () => {
  const m = EMS.supportMatrix({ model: { overridable: "auto" }, autoTier: "balance", permissions: { disableBypassPermissionsMode: "disable" } });
  assert.deepEqual(m.rows.map((r) => r.key), ["permissions.disableBypassPermissionsMode", "model", "autoTier"]);
  assert.equal(clientOf(m, "cli").minVersion, "1.0.87-0");
  assert.equal(clientOf(m, "vscode").minVersion, "1.140.0");
  assert.equal(clientOf(m, "app").minVersion, "");
  assert.deepEqual(clientOf(m, "app").unsupported, ["autoTier"]);
  assert.deepEqual(clientOf(m, "jetbrains").unsupported, ["model", "autoTier"]);
  assert.deepEqual(clientOf(m, "cloudSandbox").partial, ["model"]);
});

test("support matrix takes the highest minimum version across settings", () => {
  const m = EMS.supportMatrix({ sandbox: { overridable: { enabled: true } }, fusionTier: "high", autoTier: "balance" });
  assert.equal(clientOf(m, "cli").minVersion, "1.0.104-3");
  assert.equal(clientOf(m, "cli").minVersionKey, "fusionTier");
  assert.equal(clientOf(m, "vscode").minVersion, "1.144.0");
  assert.equal(clientOf(m, "app").minVersion, "1.1.33-4");
  assert.equal(clientOf(m, "jetbrains").minVersion, "1.21.0");
  assert.deepEqual(clientOf(m, "jetbrains").unsupported, ["autoTier", "sandbox"]);
  assert.equal(cell(m.rows.find((r) => r.key === "sandbox"), "vscode").status, "partial");
});

test("sandbox app support describes managed locks without implying the full policy is visible", () => {
  const app = cell(EMS.supportMatrix({ sandbox: { enabled: true } }).rows[0], "app");
  assert.equal(app.status, "supported");
  assert.equal(app.min, "1.1.26");
  assert.match(app.note, /Repository settings show enforced settings as locked/);
  assert.match(app.note, /not the complete effective managed policy/);
});

test("support matrix flags nested and conditional keys from the docs example", () => {
  const m = EMS.supportMatrix(DOCS_EXAMPLE);
  const keys = m.rows.map((r) => r.key);
  assert.ok(keys.includes("communication.support.url"));
  assert.ok(keys.includes("telemetry.capture"), "fine-grained capture classes are set");
  assert.ok(!keys.includes("fusionTier"));
  assert.deepEqual(clientOf(m, "vscode").partial, ["permissions.deny", "permissions.ask", "permissions.allow", "telemetry.capture", "sandbox"]);
  assert.ok(clientOf(m, "vscode").unsupported.includes("features.computerUse"));
  const identityOnly = EMS.supportMatrix({ telemetry: { capture: { identity: true } } });
  assert.deepEqual(identityOnly.rows.map((r) => r.key), ["telemetry", "telemetry.capture.identity"]);
  assert.deepEqual(clientOf(identityOnly, "vscode").partial, [], "VS Code's local agent supports capture.identity");
  assert.deepEqual(clientOf(identityOnly, "jetbrains").unsupported, ["telemetry.capture.identity"]);
  const headers = EMS.supportMatrix({ telemetry: { headersProvider: false } });
  assert.deepEqual(clientOf(headers, "vscode").unsupported, ["telemetry.headersProvider"]);
  assert.deepEqual(clientOf(headers, "cli").unsupported, []);
  const ca = EMS.supportMatrix({ sandbox: { userPolicy: { network: { extraCaCertificates: ["/etc/ca.pem"] } } } });
  assert.deepEqual(ca.rows.map((r) => r.key), ["sandbox", "sandbox.userPolicy.network.extraCaCertificates"]);
  assert.ok(clientOf(ca, "app").unsupported.includes("sandbox.userPolicy.network.extraCaCertificates"));
});

test("strictPluginOnlyCustomization is partial in VS Code and undocumented outside local clients", () => {
  const m = EMS.supportMatrix({ strictPluginOnlyCustomization: { overridable: ["mcp"] } });
  const row = m.rows[0];
  assert.equal(row.key, "strictPluginOnlyCustomization");
  assert.equal(cell(row, "vscode").status, "partial");
  assert.equal(cell(row, "cli").status, "supported");
  assert.deepEqual(clientOf(m, "jetbrains").unknown, ["strictPluginOnlyCustomization"]);
});

test("rollout kit combines deployment steps, announcement and checklist with doc links", () => {
  const kit = EMS.rolloutKit(EMS.parseSettings(JSON.stringify({ model: "auto" })));
  assert.ok(kit.markdown.startsWith("# GitHub Copilot managed settings rollout kit"));
  for (const part of [kit.deployment, kit.announcement, kit.checklist]) assert.ok(kit.markdown.includes(part));
  assert.match(kit.deployment, /copilot\/managed-settings\.json/);
  assert.match(kit.deployment, /Copilot settings validation/);
  for (const url of [kit.docs.getStarted, kit.docs.deploy, kit.docs.githubPrivate]) assert.ok(kit.deployment.includes(`(${url})`));
  assert.match(kit.deployment, /\/etc\/github-copilot\/managed-settings\.json/);
  assert.ok(!kit.deployment.includes("team-mappings.json"), "team steps only when keys are overridable");
  assert.match(kit.checklist, /Agent sessions/);
  assert.match(kit.checklist, /No minimum versions apply/);
});

test("rollout announcement includes only managed settings and has date and contact placeholders", () => {
  const state = EMS.defaultState();
  state.model.managed = true;
  state.model.value = "gpt-5";
  state.allowedMcpServers.managed = true;
  state.allowedMcpServers.items = [{ type: "serverUrl", value: "https://mcp.example.com/*" }];
  const { announcement } = EMS.rolloutKit(state);
  assert.match(announcement, /Starting \[DATE\], new Copilot conversations will default to `gpt-5` and Copilot can only use approved MCP servers\./);
  assert.match(announcement, /Contact \[CONTACT\] with the server name/);
  assert.match(announcement, /#### MCP servers/);
  assert.ok(!/Sandbox|Telemetry|Permissions/.test(announcement), "unmanaged sections are omitted");
  assert.ok(!/^## Managed settings summary/m.test(announcement));
  const empty = EMS.rolloutKit(EMS.defaultState()).announcement;
  assert.match(empty, /No settings are managed yet/);
  assert.match(empty, /Contact \[CONTACT\]/);
});

test("rollout checklist lists minimum client versions for version-gated settings", () => {
  const sandboxed = EMS.parseSettings(JSON.stringify({ sandbox: { enabled: true }, fusionTier: "high" }));
  const kit = EMS.rolloutKit(sandboxed);
  assert.match(kit.checklist, /older clients are blocked while `sandbox` is managed/);
  assert.match(kit.checklist, /Copilot CLI 1\.0\.104-3\+ \(for `fusionTier`\)/);
  assert.match(kit.checklist, /VS Code 1\.144\.0\+/);
  assert.match(kit.checklist, /GitHub Copilot plugin for JetBrains IDEs 1\.21\.0\+/);
  assert.match(kit.announcement, /GitHub Copilot plugin for JetBrains IDEs 1\.21\.0 or later/);
  assert.match(kit.announcement, /sandboxing will be on by default for supported Copilot agent sessions/);
  assert.match(kit.checklist, /related Copilot policies are set: .*Copilot CLI/, "related policies are listed");
  assert.match(kit.announcement, /Update your clients: Copilot CLI 1\.0\.104-3 or later/);
  const teams = EMS.rolloutKit(EMS.parseSettings(JSON.stringify({ model: { overridable: "auto" }, forceRemoteSettingsRefresh: true })));
  assert.ok(teams.deployment.includes(`(${teams.docs.teams})`));
  assert.match(teams.deployment, /team-mappings\.json/);
  assert.match(teams.deployment, /forceRemoteSettingsRefresh/);
});

test("importProblem rejects files that would clear the configuration", () => {
  const plan = { schema: { name: "github-enterprise-settings-configurator.desired-state", version: 2 }, plan: {} };
  assert.match(EMS.importProblem(JSON.stringify(plan)), /Configurator plan export/);
  assert.match(EMS.importProblem({ settings: { computerUse: false } }), /no managed settings the builder recognizes/);
  assert.equal(EMS.importProblem(DOCS_EXAMPLE), null);
  assert.equal(EMS.importProblem({ sandbox: { enabled: true } }), null);
  assert.equal(EMS.importProblem("{}"), null, "an empty object is a deliberate blank import");
  assert.equal(EMS.importProblem("not json"), null, "parse errors are left to parseSettings");
  assert.equal(EMS.importProblem("[]"), null, "shape errors are left to parseSettings");
});
