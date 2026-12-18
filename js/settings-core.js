/*
 * Core logic for the managed-settings.json builder.
 * Pure functions (no DOM) so it can be unit-tested with Node.
 * Schema reference:
 * https://docs.github.com/en/enterprise-cloud@latest/copilot/reference/enterprise-administrators/enterprise-managed-settings
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.EMS = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Tri-state values used for optional booleans: "" = not managed (omit), "true", "false".
  const UNSET = "";

  const RULE_SELECTORS = ["Shell", "PowerShell", "Read", "Edit", "Domain"];
  const MARKETPLACE_SOURCES = ["github", "git", "directory"];
  const STRICT_SOURCES = ["github", "git", "url", "npm", "file", "directory", "hostPattern", "pathPattern"];
  const MCP_MATCHERS = ["serverUrl", "serverCommand", "serverName"];
  const STRICT_PLUGIN_CUSTOMIZATIONS = ["skills", "agents", "hooks", "mcp", "extensions"];
  const POLICY_GUIDANCE = [
    {
      id: "models",
      name: "Model availability",
      steps: ["model"],
      settings: ["model"],
      resolution: "least-restrictive",
      note: "A managed default model does not grant model access; the selected model must also be enabled by your enterprise or organization model policies.",
      docs: "https://docs.github.com/en/enterprise-cloud@latest/copilot/concepts/enterprise/policies",
    },
    {
      id: "mcp",
      name: "MCP servers in Copilot",
      steps: ["mcp"],
      settings: ["allowedMcpServers", "deniedMcpServers"],
      resolution: "least-restrictive",
      note: "These rules only govern MCP use when this policy is enabled. If any organization licensing a user enables it, MCP servers are available for that user everywhere.",
      docs: "https://docs.github.com/en/enterprise-cloud@latest/copilot/reference/enterprise-administrators/policy-conflicts",
    },
    {
      id: "cli",
      name: "Copilot CLI",
      steps: ["permissions", "sandbox"],
      settings: ["permissions", "sandbox"],
      resolution: "least-restrictive",
      note: "Sandbox and permission settings apply to Copilot CLI and VS Code Agent Host where supported. The Copilot CLI policy controls CLI availability; if any organization licensing a user enables it, it is enabled for that user everywhere.",
      docs: "https://docs.github.com/en/enterprise-cloud@latest/copilot/reference/enterprise-administrators/policy-conflicts",
    },
    {
      id: "copilot-app",
      name: "The GitHub Copilot app",
      steps: ["permissions", "sandbox"],
      settings: ["permissions", "sandbox"],
      resolution: "least-restrictive",
      note: "Sandbox and permission settings also apply in the GitHub Copilot app where supported. If any organization licensing a user enables the app, it is enabled for that user everywhere.",
      docs: "https://docs.github.com/en/enterprise-cloud@latest/copilot/reference/enterprise-administrators/policy-conflicts",
    },
  ];

  function relatedPolicies(settings) {
    return POLICY_GUIDANCE.filter((policy) => policy.settings.some((key) => Object.prototype.hasOwnProperty.call(settings || {}, key)));
  }

  // ---------- client support ----------
  // Columns of the reference's "Client support by key" table.
  const SUPPORT_CLIENTS = [
    { id: "cli", name: "Copilot CLI", short: "CLI" },
    { id: "vscode", name: "VS Code", short: "VS Code" },
    { id: "app", name: "GitHub Copilot app", short: "Copilot app" },
    { id: "cloudSandbox", name: "Copilot in the cloud (sandbox)", short: "Cloud sandbox" },
    { id: "cloudActions", name: "Copilot in the cloud (GitHub Actions)", short: "Cloud Actions" },
    { id: "jetbrains", name: "JetBrains IDEs", short: "JetBrains" },
  ];
  // The clients most admins roll out to; a key is "limited" when any of these lacks full support.
  const CORE_CLIENTS = ["cli", "vscode", "app"];
  const AGENT_HOST_ONLY = "Applies only to VS Code sessions that use Agent Host.";

  // Single source of truth for client support, from the "Client support by key" table,
  // its footnotes (minimum versions) and per-key prose (partial support).
  // `support` flags follow SUPPORT_CLIENTS order: Y supported, P partial, N not supported, ? not documented.
  // `paths` are JSON paths in managed-settings.json; the key is in use when any path is present (defaults to `key`).
  const CLIENT_SUPPORT = [
    { key: "permissions.disableBypassPermissionsMode", support: "YYYYNY" },
    { key: "permissions.disableAssistedPermissionsMode", support: "YYYYNN" },
    { key: "permissions.defaultMode", support: "YYYNNN" },
    { key: "permissions.deny", support: "YPYYNN", notes: { vscode: AGENT_HOST_ONLY } },
    { key: "permissions.ask", support: "YPYYNN", notes: { vscode: AGENT_HOST_ONLY } },
    { key: "permissions.allow", support: "YPYYNN", notes: { vscode: AGENT_HOST_ONLY } },
    { key: "features.computerUse", support: "YNYNNN" },
    { key: "features.browserUse", support: "YYYNNY" },
    {
      key: "model",
      support: "YYYPYN",
      notes: { cloudSandbox: "Only for cloud sessions started from the GitHub website, Copilot CLI, or VS Code." },
    },
    {
      key: "fusionTier",
      support: "YYYNNY",
      min: { cli: "1.0.104-3", vscode: "1.144.0", app: "1.1.33-4", jetbrains: "1.21.0" },
      notes: { jetbrains: "Minimum is the GitHub Copilot plugin version." },
    },
    { key: "autoTier", support: "YYNNNN", min: { cli: "1.0.87-0", vscode: "1.140.0" } },
    { key: "communication.support.url", support: "YNNNNN" },
    { key: "enabledPlugins", support: "YYYNYY" },
    { key: "extraKnownMarketplaces", support: "YYYNYY" },
    { key: "strictKnownMarketplaces", support: "YYYNYY" },
    {
      key: "strictPluginOnlyCustomization",
      support: "YPY???",
      notes: { vscode: AGENT_HOST_ONLY },
    },
    { key: "telemetry", support: "YYYNNY" },
    {
      key: "telemetry.capture.identity",
      support: "YYYNNN",
      notes: { jetbrains: "Capture controls are supported only in Copilot CLI, the Copilot app and VS Code." },
    },
    {
      key: "telemetry.capture",
      label: "telemetry.capture (fine-grained)",
      paths: ["prompts", "responses", "toolArguments", "toolOutput", "policyDetail"].map((k) => `telemetry.capture.${k}`),
      support: "YPYNNN",
      notes: {
        vscode: "Agent Host sessions only. VS Code's local agent supports only capture.identity and the legacy captureContent.",
        jetbrains: "Fine-grained capture is supported only in Copilot CLI, the Copilot app and VS Code Agent Host.",
      },
    },
    { key: "telemetry.headersProvider", support: "YNNNNN" },
    { key: "remoteControl", support: "YYYNNN" },
    { key: "forceRemoteSettingsRefresh", support: "YYYNNN" },
    { key: "allowedMcpServers", support: "YYYYNY" },
    { key: "deniedMcpServers", support: "YYYYNY" },
    {
      key: "sandbox",
      support: "YPYNNN",
      min: { cli: "1.0.93", vscode: "1.141.0", app: "1.1.26" },
      notes: {
        cli: "Older clients are blocked.",
        vscode: "Applies only to Agent Host sessions using its built-in sandbox. Older clients are blocked.",
        app: "Older clients are blocked. Repository settings show enforced settings as locked, but not the complete effective managed policy.",
      },
    },
    {
      key: "sandbox.userPolicy.network.extraCaCertificates",
      support: "YNNNNN",
      min: { cli: "1.0.93" },
      notes: { cli: "Paths must exist on every device where the policy applies." },
    },
  ];

  const SUPPORT_STATUS = { Y: "supported", P: "partial", N: "unsupported", "?": "unknown" };

  // Normalized support for one key: { key, label, paths, limited, cells: [{ client, name, status, min, note }] }.
  function clientSupport(key) {
    const entry = CLIENT_SUPPORT.find((e) => e.key === key);
    if (!entry) return null;
    const cells = SUPPORT_CLIENTS.map((c, i) => ({
      client: c.id,
      name: c.name,
      short: c.short,
      status: SUPPORT_STATUS[entry.support[i]],
      min: (entry.min && entry.min[c.id]) || "",
      note: (entry.notes && entry.notes[c.id]) || (entry.support[i] === "?" ? "Not listed in the reference's client support table." : ""),
    }));
    const limited = cells.some((c) => CORE_CLIENTS.includes(c.client) && (c.status !== "supported" || c.min));
    return { key: entry.key, label: entry.label || entry.key, paths: entry.paths || [entry.key], limited, cells };
  }

  // Compares dotted versions with an optional numeric build suffix, e.g. "1.0.104-3".
  function compareVersions(a, b) {
    const pa = String(a).split(/[.-]/).map(Number);
    const pb = String(b).split(/[.-]/).map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d < 0 ? -1 : 1;
    }
    return 0;
  }

  function hasSettingPath(settings, path) {
    let cur = settings;
    for (const part of path.split(".")) {
      cur = unwrap(cur).value;
      if (!isObj(cur) || !Object.prototype.hasOwnProperty.call(cur, part)) return false;
      cur = cur[part];
    }
    return true;
  }

  // Builds the client support matrix for a managed-settings.json object.
  // rows: settings in use; clients: per-client minimum version and the keys that won't (fully) apply there.
  function supportMatrix(settings) {
    const rows = CLIENT_SUPPORT.filter((e) => (e.paths || [e.key]).some((p) => hasSettingPath(settings || {}, p))).map((e) => clientSupport(e.key));
    const clients = SUPPORT_CLIENTS.map((c, i) => {
      const cells = rows.map((r) => Object.assign({ key: r.key }, r.cells[i]));
      const min = cells.filter((c) => c.min && c.status !== "unsupported").reduce((best, c) => (!best || compareVersions(c.min, best.version) > 0 ? { version: c.min, key: c.key } : best), null);
      return {
        client: c.id,
        name: c.name,
        short: c.short,
        minVersion: min ? min.version : "",
        minVersionKey: min ? min.key : "",
        unsupported: cells.filter((c) => c.status === "unsupported").map((c) => c.key),
        partial: cells.filter((c) => c.status === "partial").map((c) => c.key),
        unknown: cells.filter((c) => c.status === "unknown").map((c) => c.key),
      };
    });
    return { rows, clients };
  }

  function defaultState() {
    return {
      model: { managed: false, value: "auto", overridable: false },
      fusionTier: { managed: false, value: "standard", overridable: false },
      autoTier: { managed: false, value: "balance", overridable: false },
      permissions: {
        disableBypassPermissionsMode: false,
        disableAssistedPermissionsMode: false,
        defaultMode: UNSET,
        deny: { managed: false, overridable: false, rules: [] },
        ask: { managed: false, overridable: false, rules: [] },
        allow: { managed: false, overridable: false, rules: [] },
      },
      features: { computerUse: UNSET, browserUse: UNSET },
      communication: { supportUrl: "" },
      forceRemoteSettingsRefresh: false,
      remoteControl: { managed: false, mode: "requireSSO", orgs: [] },
      enabledPlugins: { managed: false, items: [] }, // {key, enabled}
      extraKnownMarketplaces: { managed: false, overridable: false, items: [] }, // {name, source:{...}, autoUpdate}
      strictKnownMarketplaces: { managed: false, overridable: false, items: [] }, // source objects
      strictPluginOnlyCustomization: {
        managed: false,
        overridable: false,
        mode: "selected",
        categories: Object.fromEntries(STRICT_PLUGIN_CUSTOMIZATIONS.map((category) => [category, false])),
      },
      allowedMcpServers: { managed: false, overridable: false, items: [] }, // {type, value}
      deniedMcpServers: { managed: false, items: [] },
      sandbox: {
        managed: false,
        overridable: false,
        enabled: UNSET,
        failIfUnavailable: UNSET,
        allowBypass: UNSET,
        addCurrentWorkingDirectory: UNSET,
        sandboxMcpServers: UNSET,
        sandboxLspServers: UNSET,
        allowDevToolAccess: UNSET,
        learningModeDeny: false,
        authGit: UNSET,
        authGh: UNSET,
        filesystem: {
          readwritePaths: { managed: false, items: [] },
          readonlyPaths: { managed: false, items: [] },
          deniedPaths: { managed: false, items: [] },
        },
        network: {
          allowOutbound: UNSET,
          allowLocalNetwork: UNSET,
          proxyUrl: "",
          extraCaCertificates: [],
          extraCaCertificatesInvalid: false,
        },
        keychainAccess: UNSET,
      },
      telemetry: {
        managed: false,
        enabled: "true",
        endpoint: "",
        protocol: UNSET,
        capture: {
          identity: UNSET,
          prompts: UNSET,
          responses: UNSET,
          toolArguments: UNSET,
          toolOutput: UNSET,
          policyDetail: UNSET,
        },
        captureContent: UNSET,
        lockCaptureContent: UNSET,
        serviceName: "",
        resourceAttributes: [], // {key, value}
        headers: [], // {key, value}
        disableHeadersProvider: false,
      },
    };
  }

  // ---------- helpers ----------
  const tri = (v) => (v === "true" ? true : v === "false" ? false : undefined);
  const toTri = (v) => (v === true ? "true" : v === false ? "false" : UNSET);
  const clean = (s) => (typeof s === "string" ? s.trim() : s);
  const wrap = (value, overridable) => (overridable ? { overridable: value } : value);
  const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

  function unwrap(v) {
    if (isObj(v) && Object.keys(v).length === 1 && "overridable" in v) return { value: v.overridable, overridable: true };
    return { value: v, overridable: false };
  }

  function strictCustomizationCategories(customization) {
    const categories = customization.categories || {};
    return STRICT_PLUGIN_CUSTOMIZATIONS.filter((category) => categories[category]).concat(
      Object.keys(categories).filter((category) => !STRICT_PLUGIN_CUSTOMIZATIONS.includes(category) && categories[category])
    );
  }

  function setIf(obj, key, val) {
    if (val !== undefined && val !== "" && val !== null) obj[key] = val;
  }

  const SOURCE_FIELDS = {
    github: ["repo", "ref", "path"],
    git: ["url", "ref", "path"],
    url: ["url"],
    npm: ["package"],
    file: ["path"],
    directory: ["path"],
    hostPattern: ["hostPattern"],
    pathPattern: ["pathPattern"],
  };
  const SOURCE_REQUIRED = { github: "repo", git: "url", url: "url", npm: "package", file: "path", directory: "path", hostPattern: "hostPattern", pathPattern: "pathPattern" };

  function buildSource(src) {
    const out = { source: src.source };
    (SOURCE_FIELDS[src.source] || []).forEach((f) => setIf(out, f, clean(src[f])));
    if (src.source === "url") {
      const h = kvToObj(src.headers);
      if (Object.keys(h).length) out.headers = h;
    }
    return out;
  }

  function kvToObj(list) {
    const o = {};
    (list || []).forEach(({ key, value }) => {
      const k = clean(key);
      if (k) o[k] = value == null ? "" : value;
    });
    return o;
  }

  function objToKv(o) {
    return isObj(o) ? Object.entries(o).map(([key, value]) => ({ key, value: String(value) })) : [];
  }

  // Splits a command string into argv, honoring simple single/double quotes.
  function parseCommand(str) {
    const out = [];
    const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
    let m;
    while ((m = re.exec(str || ""))) out.push(m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]);
    return out;
  }

  function formatCommand(arr) {
    return (arr || []).map((a) => (/\s/.test(a) || a === "" ? `"${a}"` : a)).join(" ");
  }

  function buildMcp(items) {
    return items
      .filter((i) => clean(i.value))
      .map((i) => (i.type === "serverCommand" ? { serverCommand: parseCommand(i.value) } : { [i.type]: clean(i.value) }));
  }

  // ---------- build ----------
  function buildSettings(s) {
    const out = {};

    const features = {};
    setIf(features, "computerUse", tri(s.features.computerUse));
    setIf(features, "browserUse", tri(s.features.browserUse));
    if (Object.keys(features).length) out.features = features;

    if (s.model.managed && clean(s.model.value)) out.model = wrap(clean(s.model.value), s.model.overridable);
    if (s.fusionTier.managed && s.fusionTier.value) out.fusionTier = wrap(s.fusionTier.value, s.fusionTier.overridable);
    if (s.autoTier.managed && s.autoTier.value) out.autoTier = wrap(s.autoTier.value, s.autoTier.overridable);
    if (clean(s.communication.supportUrl))
      out.communication = { support: { url: clean(s.communication.supportUrl) } };

    const p = {};
    if (s.permissions.disableBypassPermissionsMode) p.disableBypassPermissionsMode = "disable";
    if (s.permissions.disableAssistedPermissionsMode) p.disableAssistedPermissionsMode = true;
    setIf(p, "defaultMode", s.permissions.defaultMode);
    ["deny", "ask", "allow"].forEach((k) => {
      const r = s.permissions[k];
      if (r.managed) p[k] = wrap(r.rules.map(clean).filter(Boolean), r.overridable);
    });
    if (Object.keys(p).length) out.permissions = p;

    if (s.enabledPlugins.managed) {
      const ep = {};
      s.enabledPlugins.items.forEach((i) => {
        if (clean(i.key)) ep[clean(i.key)] = !!i.enabled;
      });
      out.enabledPlugins = ep;
    }

    if (s.extraKnownMarketplaces.managed) {
      const m = {};
      s.extraKnownMarketplaces.items.forEach((i) => {
        if (!clean(i.name)) return;
        const entry = { source: buildSource(i.source) };
        const au = tri(i.autoUpdate);
        if (au !== undefined) entry.autoUpdate = au;
        m[clean(i.name)] = entry;
      });
      out.extraKnownMarketplaces = wrap(m, s.extraKnownMarketplaces.overridable);
    }

    if (s.strictKnownMarketplaces.managed) {
      out.strictKnownMarketplaces = wrap(s.strictKnownMarketplaces.items.map(buildSource), s.strictKnownMarketplaces.overridable);
    }

    const strictCustomizations = s.strictPluginOnlyCustomization;
    if (strictCustomizations.managed) {
      out.strictPluginOnlyCustomization = wrap(
        strictCustomizations.mode === "all"
          ? true
          : strictCustomizations.mode === "none"
            ? false
            : strictCustomizationCategories(strictCustomizations),
        strictCustomizations.overridable
      );
    }

    const t = s.telemetry;
    if (t.managed) {
      const o = {};
      setIf(o, "enabled", tri(t.enabled));
      setIf(o, "endpoint", clean(t.endpoint));
      setIf(o, "protocol", t.protocol);
      const cap = {};
      Object.keys(t.capture).forEach((k) => setIf(cap, k, tri(t.capture[k])));
      if (Object.keys(cap).length) o.capture = cap;
      setIf(o, "captureContent", tri(t.captureContent));
      setIf(o, "lockCaptureContent", tri(t.lockCaptureContent));
      setIf(o, "serviceName", clean(t.serviceName));
      const ra = kvToObj(t.resourceAttributes);
      if (Object.keys(ra).length) o.resourceAttributes = ra;
      const hd = kvToObj(t.headers);
      if (Object.keys(hd).length) o.headers = hd;
      if (t.disableHeadersProvider) o.headersProvider = false;
      out.telemetry = o;
    }

    if (s.remoteControl.managed) {
      const rc = { mode: s.remoteControl.mode };
      if (s.remoteControl.mode === "requireSSO") rc.githubDotComOrganizations = s.remoteControl.orgs.map(clean).filter(Boolean);
      out.remoteControl = rc;
    }

    if (s.forceRemoteSettingsRefresh) out.forceRemoteSettingsRefresh = true;

    if (s.allowedMcpServers.managed) out.allowedMcpServers = wrap(buildMcp(s.allowedMcpServers.items), s.allowedMcpServers.overridable);
    if (s.deniedMcpServers.managed) out.deniedMcpServers = buildMcp(s.deniedMcpServers.items);

    const sb = s.sandbox;
    if (sb.managed) {
      const o = {};
      ["enabled", "failIfUnavailable", "allowBypass", "addCurrentWorkingDirectory", "sandboxMcpServers", "sandboxLspServers", "allowDevToolAccess"].forEach((k) =>
        setIf(o, k, tri(sb[k]))
      );
      if (sb.learningModeDeny) o.learningMode = "deny";
      const auth = {};
      setIf(auth, "git", tri(sb.authGit));
      setIf(auth, "gh", tri(sb.authGh));
      if (Object.keys(auth).length) o.auth = auth;

      const up = {};
      const fs = {};
      ["readwritePaths", "readonlyPaths", "deniedPaths"].forEach((k) => {
        if (sb.filesystem[k].managed) fs[k] = sb.filesystem[k].items.map(clean).filter(Boolean);
      });
      if (Object.keys(fs).length) up.filesystem = fs;
      const net = {};
      setIf(net, "allowOutbound", tri(sb.network.allowOutbound));
      setIf(net, "allowLocalNetwork", tri(sb.network.allowLocalNetwork));
      if (clean(sb.network.proxyUrl)) net.proxy = { url: clean(sb.network.proxyUrl) };
      const caPaths = Array.isArray(sb.network.extraCaCertificates)
        ? sb.network.extraCaCertificates.filter((path) => typeof path === "string" && path.trim()).map(clean)
        : [];
      // The overridable wrapper must be sandbox's only property and can't contain CA paths, so omit them (validate flags it).
      if (caPaths.length && !sb.overridable) net.extraCaCertificates = caPaths;
      if (Object.keys(net).length) up.network = net;
      const kc = tri(sb.keychainAccess);
      if (kc !== undefined) up.seatbelt = { keychainAccess: kc };
      if (Object.keys(up).length) o.userPolicy = up;

      out.sandbox = wrap(o, sb.overridable);
    }

    return out;
  }

  function summarizeSettings(s) {
    const teamDefault = " This is a team-overridable default.";
    const code = (value) => {
      const text = String(value == null ? "" : value).replace(/[\r\n]+/g, " ");
      const runs = [...text.matchAll(/`+/g)].map((match) => match[0].length);
      const fence = "`".repeat(Math.max(1, ...runs.map((length) => length + 1)));
      const pad = /^ | $|`/.test(text) ? " " : "";
      return `${fence}${pad}${text}${pad}${fence}`;
    };
    const configured = (isManaged, text, overridable) =>
      isManaged ? `${text}${overridable ? teamDefault : ""}` : "";
    const section = (title, lines) => {
      const configuredLines = lines.filter(Boolean);
      return configuredLines.length ? `## ${title}\n${configuredLines.map((line) => `- ${line}`).join("\n")}` : "";
    };
    const tri = (value, label, on, off) =>
      value === "true" ? `${label} ${on}` : value === "false" ? `${label} ${off}` : "";
    const list = (items) => items.map(code).join(", ");
    const matcher = (item) => {
      if (item.type === "serverCommand") return `command ${code(item.value)}`;
      if (item.type === "serverUrl") return `URL ${code(item.value)}`;
      return `server name ${code(item.value)}`;
    };
    const source = (item) => {
      const details = [code(item.source), ...((SOURCE_FIELDS[item.source] || []).filter((field) => item[field]).map((field) => `${field} ${code(item[field])}`))];
      const headers = Object.keys(kvToObj(item.headers));
      if (headers.length) details.push(`headers ${headers.map(code).join(", ")}`);
      return details.join(", ");
    };
    const marketplace = (item) => {
      const update = item.autoUpdate === "true" ? "automatic updates required" : item.autoUpdate === "false" ? "automatic updates disabled" : "client update preference unchanged";
      return `${code(item.name)} from ${source(item.source)} (${update})`;
    };

    const p = s.permissions;
    const permissionLines = [
      configured(p.disableBypassPermissionsMode, p.disableBypassPermissionsMode ? "Bypass (allow-all) mode is disabled." : "", false),
      configured(p.disableAssistedPermissionsMode, p.disableAssistedPermissionsMode ? "Assisted permissions mode is disabled." : "", false),
      configured(p.defaultMode !== UNSET, p.defaultMode !== UNSET ? `New sessions default to ${code(p.defaultMode)} permission mode.` : "", false),
      ...["deny", "ask", "allow"].map((kind) => {
        const rules = p[kind];
        if (!rules.managed) return "";
        if (!rules.rules.length) {
          const sentence = kind === "allow"
            ? "An empty allow list is managed and matches no operations, so every supported operation requires approval."
            : `No ${kind} rules are listed. Because this list is managed, unmatched supported operations require approval.`;
          return `${sentence}${rules.overridable ? teamDefault : ""}`;
        }
        const sentence = kind === "deny"
          ? `Copilot blocks operations matching ${list(rules.rules)}.`
          : kind === "ask"
            ? `Copilot requires fresh approval for operations matching ${list(rules.rules)}.`
            : `Copilot lets operations matching ${list(rules.rules)} run without a prompt.`;
        return `${sentence}${rules.overridable ? teamDefault : ""}`;
      }),
    ];

    const plugins = s.enabledPlugins;
    const extra = s.extraKnownMarketplaces;
    const strict = s.strictKnownMarketplaces;
    const strictCustomizations = s.strictPluginOnlyCustomization;
    const pluginLines = [
      !plugins.managed
        ? ""
        : plugins.items.length
          ? plugins.items.map((item) => `${item.enabled ? "Requires" : "Blocks"} plugin ${code(item.key)}.`).join("\n- ")
          : "No plugins are required or blocked.",
      !extra.managed
        ? ""
        : extra.items.length
          ? `Users can access these additional marketplaces: ${extra.items.map(marketplace).join("; ")}.${extra.overridable ? teamDefault : ""}`
          : `No additional plugin marketplaces are configured.${extra.overridable ? teamDefault : ""}`,
      !strict.managed
        ? ""
        : strict.items.length
          ? `Plugin installation is restricted to these marketplaces: ${strict.items.map(source).join("; ")}.${strict.overridable ? teamDefault : ""}`
          : `Plugin installation is locked to no listed marketplaces.${strict.overridable ? teamDefault : ""}`,
      !strictCustomizations.managed
        ? ""
        : strictCustomizations.mode === "all"
          ? `Standalone customizations are restricted for all supported categories.${strictCustomizations.overridable ? teamDefault : ""}`
          : strictCustomizations.mode === "none"
            ? `This setting adds no standalone customization restrictions.${strictCustomizations.overridable ? teamDefault : ""}`
            : strictCustomizationCategories(strictCustomizations).length
              ? `Standalone customizations are restricted for these categories: ${strictCustomizationCategories(strictCustomizations).map(code).join(", ")}.${strictCustomizations.overridable ? teamDefault : ""}`
              : `No standalone customization categories are restricted.${strictCustomizations.overridable ? teamDefault : ""}`,
    ];

    const sandbox = s.sandbox;
    const sandboxLines = [];
    if (sandbox.managed) {
      sandboxLines.push(`Sandbox policy is managed.${sandbox.overridable ? teamDefault : ""}`);
      const addTri = (key, label, on, off) => {
        if (sandbox[key] !== UNSET) sandboxLines.push(tri(sandbox[key], label, on, off));
      };
      addTri("enabled", "Sandboxing", "is required by this setting.", "is not enforced by this setting.");
      if (sandbox.failIfUnavailable === "true") {
        sandboxLines.push(sandbox.enabled === "true"
          ? "If sandbox enforcement is unavailable, model and tool execution is blocked."
          : "Failing closed when sandboxing is unavailable has no effect unless sandboxing is enabled.");
      } else if (sandbox.failIfUnavailable === "false") {
        sandboxLines.push("Failing closed when sandboxing is unavailable is disabled.");
      }
      addTri("allowBypass", "Sandbox bypass", "is not blocked by this setting.", "is prohibited.");
      addTri("addCurrentWorkingDirectory", "Current working directory", "is not restricted from automatic read/write access.", "is not automatically granted read/write access.");
      addTri("sandboxMcpServers", "Local MCP servers", "must run in the sandbox.", "do not have to run in the sandbox.");
      addTri("sandboxLspServers", "Language servers", "must run in the sandbox.", "do not have to run in the sandbox.");
      addTri("allowDevToolAccess", "Automatic developer-tool access", "is not blocked by this setting.", "is blocked.");
      if (sandbox.learningModeDeny) sandboxLines.push("Windows sandbox learning mode records blocked access and enforces restrictions.");
      addTri("authGit", "Git credential injection", "is not blocked by this setting.", "is blocked.");
      addTri("authGh", "GitHub CLI credential injection", "is not blocked by this setting.", "is blocked.");
      const fs = sandbox.filesystem;
      [
        ["readwritePaths", "Read/write paths"],
        ["readonlyPaths", "Read-only paths"],
        ["deniedPaths", "Denied paths"],
      ].forEach(([key, label]) => {
        const item = fs[key];
        if (!item.managed) return;
        if (key === "readwritePaths" && !item.items.length) sandboxLines.push("User read/write grants are removed.");
        else if (key === "readonlyPaths" && !item.items.length) sandboxLines.push("User read-only grants are removed.");
        else if (key === "deniedPaths" && !item.items.length) sandboxLines.push("No additional filesystem paths are denied.");
        else if (key === "readwritePaths") sandboxLines.push(`User read/write grants are restricted to paths also listed here: ${list(item.items)}.`);
        else if (key === "readonlyPaths") sandboxLines.push(`User read-only grants are restricted to paths also listed here: ${list(item.items)}.`);
        else sandboxLines.push(`Denied paths ${list(item.items)} are added to the user's blocked filesystem paths.`);
      });
      const network = sandbox.network;
      if (network.allowOutbound !== UNSET) sandboxLines.push(tri(network.allowOutbound, "Outbound network access", "is not blocked by this setting.", "is blocked."));
      if (network.allowLocalNetwork !== UNSET) sandboxLines.push(tri(network.allowLocalNetwork, "Local network access", "is not restricted by this setting.", "is restricted."));
      if (network.proxyUrl) sandboxLines.push(`Network requests use proxy ${code(network.proxyUrl)}.`);
      if (Array.isArray(network.extraCaCertificates) && network.extraCaCertificates.length)
        sandboxLines.push(`Additional Copilot CLI CA certificates are loaded from ${list(network.extraCaCertificates)}.`);
      if (sandbox.keychainAccess !== UNSET)
        sandboxLines.push(tri(sandbox.keychainAccess, "macOS Keychain access", "is not blocked by this setting.", "is blocked."));
    }

    const telemetry = s.telemetry;
    const telemetryLines = [];
    if (telemetry.managed) {
      const t = telemetry;
      telemetryLines.push("OpenTelemetry export is managed.");
      telemetryLines.push(tri(t.enabled, "Export", "is enabled.", "is disabled."));
      if (t.endpoint) telemetryLines.push(`Collector endpoint: ${code(t.endpoint)}.`);
      if (t.protocol) telemetryLines.push(`Export protocol: ${code(t.protocol)}.`);
      if (t.serviceName) telemetryLines.push(`Service name: ${code(t.serviceName)}.`);
      Object.entries({
        identity: "account and device identity",
        prompts: "prompts and model input",
        responses: "assistant responses",
        toolArguments: "tool arguments and commands",
        toolOutput: "tool results and errors",
        policyDetail: "detailed policy data",
      }).forEach(([key, label]) => {
        telemetryLines.push(tri(t.capture[key], `Capture ${label}`, "is on.", "is off."));
      });
      telemetryLines.push(tri(t.captureContent, "Legacy content capture", "is on.", "is off."));
      telemetryLines.push(tri(t.lockCaptureContent, "Unconfigured content capture", "cannot be enabled by local settings.", "may be enabled by local settings."));
      const attributes = Object.entries(kvToObj(t.resourceAttributes));
      if (attributes.length) telemetryLines.push(`Resource attributes: ${attributes.map(([key, value]) => `${code(key)} = ${code(value)}`).join(", ")}.`);
      const headers = Object.keys(kvToObj(t.headers));
      if (headers.length) telemetryLines.push(`Custom HTTP headers are sent with each request: ${headers.map(code).join(", ")}.`);
      if (t.disableHeadersProvider) telemetryLines.push("User-configured dynamic headers are disabled.");
    }

    const modelLines = [
      configured(
        s.model.managed,
        s.model.managed
          ? s.model.value === "auto"
            ? "Copilot chooses the model for new conversations."
            : s.model.value === "unmanaged"
              ? "The enterprise model default is removed for this team; users choose."
              : `New conversations default to ${code(s.model.value)}.`
          : "",
        s.model.overridable
      ),
      configured(
        s.fusionTier.managed,
        s.fusionTier.managed
          ? s.fusionTier.value === "unmanaged"
            ? "Fusion effort tier is left to users and repositories."
            : s.fusionTier.overridable
              ? `New Fusion model selections default to the ${code(s.fusionTier.value)} effort tier.`
              : `New Fusion model selections use the ${code(s.fusionTier.value)} effort tier; users and repositories cannot override it.`
          : "",
        s.fusionTier.overridable
      ),
      configured(
        s.autoTier.managed,
        s.autoTier.managed
          ? s.autoTier.value === "unmanaged"
            ? "Auto routing tier is left to users and repositories."
            : s.autoTier.overridable
              ? `New Auto model selections default to the ${code(s.autoTier.value)} routing tier.`
              : `New Auto model selections use the ${code(s.autoTier.value)} routing tier; users and repositories cannot override it.`
          : "",
        s.autoTier.overridable
      ),
    ];
    const accessLines = [
      s.features.computerUse === "true"
        ? "Users choose whether to enable computer use."
        : s.features.computerUse === "false"
          ? "Users cannot enable computer use."
          : "",
      s.features.browserUse === "true"
        ? "Users choose whether to enable browser use."
        : s.features.browserUse === "false"
          ? "Users cannot enable browser use."
          : "",
      !s.remoteControl.managed
        ? ""
        : s.remoteControl.mode === "disabled"
          ? "Remote control is disabled."
          : s.remoteControl.mode === "enabled"
            ? "Remote control is unrestricted."
            : s.remoteControl.mode === "requireSSO"
              ? `Remote control is limited to clients with SSO authorization for ${list(s.remoteControl.orgs)}.`
              : `Remote control uses the unrecognized mode ${code(s.remoteControl.mode)}.`,
      s.forceRemoteSettingsRefresh
        ? "Clients must fetch fresh server-managed settings at startup."
        : "",
      clean(s.communication.supportUrl)
        ? `Copilot CLI can link users to the organization help page ${code(clean(s.communication.supportUrl))} when it would otherwise direct them to contact their administrator.`
        : "",
    ];
    const mcpLines = [
      !s.allowedMcpServers.managed
        ? ""
        : s.allowedMcpServers.items.length
          ? `Only MCP servers matching these entries are allowed: ${s.allowedMcpServers.items.map(matcher).join("; ")}.${s.allowedMcpServers.overridable ? teamDefault : ""}`
          : `No MCP servers are allowed except built-in defaults.${s.allowedMcpServers.overridable ? teamDefault : ""}`,
      !s.deniedMcpServers.managed
        ? ""
        : s.deniedMcpServers.items.length
          ? `Blocked MCP servers: ${s.deniedMcpServers.items.map(matcher).join("; ")}.`
          : "No additional MCP servers are blocked.",
    ];

    return [
      "# Managed settings summary",
      section("Model availability", modelLines),
      section("Permissions", permissionLines),
      section("Features & access", accessLines),
      section("Plugins & marketplaces", pluginLines),
      section("MCP servers", mcpLines),
      section("Sandbox", sandboxLines),
      section("Telemetry", telemetryLines),
    ].filter(Boolean).join("\n\n");
  }

  // ---------- rollout kit ----------
  const DOCS_BASE = "https://docs.github.com/en/enterprise-cloud@latest/copilot";
  const ROLLOUT_DOCS = {
    reference: `${DOCS_BASE}/reference/enterprise-administrators/enterprise-managed-settings`,
    getStarted: `${DOCS_BASE}/how-tos/administer-copilot/manage-for-enterprise/use-managed-settings/get-started`,
    deploy: `${DOCS_BASE}/how-tos/administer-copilot/manage-for-enterprise/use-managed-settings/deploy-managed-settings`,
    teams: `${DOCS_BASE}/how-tos/administer-copilot/manage-for-enterprise/use-managed-settings/override-settings-for-teams`,
    githubPrivate: `${DOCS_BASE}/how-tos/administer-copilot/manage-for-enterprise/manage-agents/create-github-private-repo`,
    monitor: `${DOCS_BASE}/how-tos/administer-copilot/manage-for-enterprise/manage-agents/monitor-agentic-activity`,
  };
  const ROLLOUT_DATE = "[DATE]";
  const ROLLOUT_CONTACT = "[CONTACT]";
  // JetBrains minimum versions refer to the GitHub Copilot plugin, not the IDE.
  const rolloutClientName = (c) => (c.client === "jetbrains" ? "GitHub Copilot plugin for JetBrains IDEs" : c.name);

  function rolloutDeployment(s, settings) {
    const teams = hasOverridable(s);
    const lines = [
      "## Deployment instructions",
      "",
      `Publish the file as a server-managed deployment, the default for most enterprises. See [Getting started with enterprise-managed settings](${ROLLOUT_DOCS.getStarted}).`,
      "",
      `1. Create and configure your \`.github-private\` repository and select it as your enterprise's source of client governance. See [Creating a \`.github-private\` repository](${ROLLOUT_DOCS.githubPrivate}).`,
      "2. In the repository, create or update `copilot/managed-settings.json` with the generated file.",
      teams
        ? `3. Some keys use \`{ "overridable": VALUE }\`. To specialize them for enterprise teams, add files under \`copilot/teams/\` and map them to team slugs in \`copilot/team-mappings.json\`. See [Overriding enterprise-managed settings for enterprise teams](${ROLLOUT_DOCS.teams}).`
        : null,
      `${teams ? 4 : 3}. Commit and push your changes to the default branch.`,
      `${teams ? 5 : 4}. In your enterprise, open **AI controls**, then the **Agents** tab, and fix any issues listed under "Copilot settings validation".`,
      `${teams ? 6 : 5}. Confirm that users are running a supported client. Updated settings apply automatically within about an hour; restarting the client or signing in again triggers an immediate refresh.`,
      "",
      "```sh",
      "git clone https://github.com/ORGANIZATION/.github-private.git",
      "cd .github-private",
      "mkdir -p copilot",
      "cp /path/to/managed-settings.json copilot/managed-settings.json",
      "git add copilot/managed-settings.json",
      'git commit -m "Update Copilot managed settings"',
      "git push",
      "```",
      "",
      "### Other deployment methods",
      "",
      `Mobile device management (MDM) and file-based settings apply only to local clients, but apply to users regardless of where they get their Copilot license. When sources are combined, MDM-managed settings take precedence over server-managed settings, then file-based settings, except \`sandbox\`, \`permissions\` rules and \`strictPluginOnlyCustomization\`, which combine in the most restrictive direction. See [Choosing how to deploy enterprise-managed settings to users](${ROLLOUT_DOCS.deploy}).`,
      "",
      "- **MDM:** deploy each setting as a string value under `HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\GitHubCopilot` (Windows, `REG_SZ`) or in forced managed preferences for the `com.github.copilot` domain (macOS). Use dot-separated keys for nested settings, and store booleans, arrays and objects as JSON text. Linux isn't supported. Clients check for updated policies hourly.",
      "- **File-based:** place `managed-settings.json` at `/Library/Application Support/GitHubCopilot/managed-settings.json` (macOS), `%ProgramFiles%\\GitHubCopilot\\managed-settings.json` (Windows) or `/etc/github-copilot/managed-settings.json` (Linux), then ask users to restart supported clients. For Copilot CLI on macOS and Linux, the file must be a regular file (not a symbolic link) owned by `root` and not group- or world-writable.",
      "",
      "```sh",
      "# macOS",
      'sudo mkdir -p "/Library/Application Support/GitHubCopilot"',
      'sudo install -o root -g wheel -m 644 managed-settings.json "/Library/Application Support/GitHubCopilot/managed-settings.json"',
      "# Linux",
      "sudo install -D -o root -g root -m 644 managed-settings.json /etc/github-copilot/managed-settings.json",
      "```",
      "",
      "```powershell",
      "# Windows (elevated PowerShell)",
      'New-Item -ItemType Directory -Force -Path "$env:ProgramFiles\\GitHubCopilot" | Out-Null',
      'Copy-Item managed-settings.json "$env:ProgramFiles\\GitHubCopilot\\managed-settings.json"',
      "```",
    ];
    const notes = [];
    if (teams) notes.push("`overridable` wrappers are resolved by the server, so team overrides only work in server-managed deployments.");
    if (s.forceRemoteSettingsRefresh)
      notes.push("`forceRemoteSettingsRefresh` only applies after a client has received it once from the server. Deliver it through MDM or a file to apply it from the first startup.");
    if (hasSettingPath(settings, "sandbox.userPolicy.network.extraCaCertificates"))
      notes.push("Extra CA certificate paths must exist on every device where the policy applies.");
    if (notes.length) lines.push("", "### Notes for this configuration", "", ...notes.map((n) => `- ${n}`));
    return lines.filter((l) => l !== null).join("\n");
  }

  function rolloutHeadline(s) {
    const changes = [];
    if (s.model.managed && s.model.value && s.model.value !== "unmanaged") {
      changes.push(s.model.value === "auto"
        ? "new Copilot conversations will use auto model selection by default"
        : s.model.value === "fusion"
          ? "new Copilot conversations will use Copilot Fusion by default"
          : `new Copilot conversations will default to \`${s.model.value}\``);
    }
    if (s.allowedMcpServers.managed) changes.push("Copilot can only use approved MCP servers");
    if (s.sandbox.managed && s.sandbox.enabled === "true") changes.push("sandboxing will be on by default for supported Copilot agent sessions");
    if (s.permissions.deny.managed && s.permissions.deny.rules.length) changes.push("some agent operations will be blocked");
    if (s.enabledPlugins.managed && s.enabledPlugins.items.some((i) => i.enabled)) changes.push("some plugins will be installed for you");
    if (!changes.length) return `Starting ${ROLLOUT_DATE}, GitHub Copilot will use updated enterprise settings.`;
    const joined = changes.length === 1 ? changes[0] : `${changes.slice(0, -1).join(", ")} and ${changes[changes.length - 1]}`;
    return `Starting ${ROLLOUT_DATE}, ${joined}.`;
  }

  function rolloutAnnouncement(s, matrix) {
    const summary = summarizeSettings(s)
      .replace(/^# Managed settings summary\s*/, "")
      .replace(/^## /gm, "#### ");
    const versions = matrix.clients.filter((c) => c.minVersion);
    const todo = [];
    if (versions.length) todo.push(`Update your clients: ${versions.map((c) => `${rolloutClientName(c)} ${c.minVersion} or later`).join(", ")}.`);
    if (s.sandbox.managed) todo.push("Older clients that don't support sandbox settings can't connect once these settings are active.");
    if (s.allowedMcpServers.managed) todo.push(`Need an MCP server that isn't on the approved list? Contact ${ROLLOUT_CONTACT} with the server name and how you use it.`);
    todo.push(`Questions, or something blocking your work? Contact ${ROLLOUT_CONTACT}.`);
    const help = clean(s.communication.supportUrl);
    if (help) todo.push(`More help: ${help}`);
    return [
      "## Upcoming changes to GitHub Copilot",
      "",
      rolloutHeadline(s),
      "",
      "Your enterprise is rolling out managed settings for GitHub Copilot. They apply automatically to the Copilot clients that support them. Some are enforced, while others set defaults or leave the choice to you, as described below.",
      "",
      summary ? `### What's changing\n\n${summary}` : "No settings are managed yet.",
      "",
      "### What you need to do",
      "",
      todo.map((t) => `- ${t}`).join("\n"),
    ].join("\n");
  }

  function rolloutChecklist(s, settings, matrix) {
    const policies = relatedPolicies(settings);
    const versions = matrix.clients.filter((c) => c.minVersion);
    const items = [
      "Review the configuration with your security team.",
      policies.length
        ? `Check that related Copilot policies are set: ${policies.map((p) => p.name).join(", ")}.`
        : "Check that related Copilot policies in AI controls are set as expected.",
      versions.length
        ? `Check minimum client versions${s.sandbox.managed ? " (older clients are blocked while `sandbox` is managed)" : ""}: ${versions
            .map((c) => `${rolloutClientName(c)} ${c.minVersion}+ (for \`${c.minVersionKey}\`)`)
            .join(", ")}.`
        : "Check that users are on supported clients. No minimum versions apply to this configuration.",
      "Commit the file and check \"Copilot settings validation\" on the **Agents** tab in AI controls.",
      `Send the developer announcement before ${ROLLOUT_DATE}.`,
      `Monitor the **Agent sessions** view in AI controls after rollout. See [Monitoring agentic activity in your enterprise](${ROLLOUT_DOCS.monitor}).`,
    ];
    if (s.telemetry.managed && s.telemetry.enabled === "true") items.push("Confirm your OpenTelemetry collector receives data from Copilot clients.");
    return ["## Rollout checklist", "", ...items.map((i) => `- [ ] ${i}`)].join("\n");
  }

  // Builds a rollout kit for the current configuration: deployment steps, a developer
  // announcement (managed settings only, with [DATE]/[CONTACT] placeholders) and a checklist.
  function rolloutKit(s) {
    const settings = buildSettings(s);
    const matrix = supportMatrix(settings);
    const deployment = rolloutDeployment(s, settings);
    const announcement = rolloutAnnouncement(s, matrix);
    const checklist = rolloutChecklist(s, settings, matrix);
    const markdown = ["# GitHub Copilot managed settings rollout kit", deployment, announcement, checklist].join("\n\n") + "\n";
    return { deployment, announcement, checklist, markdown, placeholders: [ROLLOUT_DATE, ROLLOUT_CONTACT], docs: ROLLOUT_DOCS };
  }

  // ---------- parse (import) ----------
  function parseSettings(json) {
    const s = defaultState();
    const src = typeof json === "string" ? JSON.parse(json) : json;
    if (!isObj(src)) throw new Error("managed-settings.json must contain a JSON object.");

    if (isObj(src.features)) {
      if ("computerUse" in src.features) s.features.computerUse = toTri(src.features.computerUse);
      if ("browserUse" in src.features) s.features.browserUse = toTri(src.features.browserUse);
    }

    // Legacy: permissions.model is read when top-level model is absent.
    let modelRaw = src.model;
    if (modelRaw === undefined && isObj(src.permissions) && src.permissions.model !== undefined) modelRaw = src.permissions.model;
    if (modelRaw !== undefined) {
      const u = unwrap(modelRaw);
      s.model = { managed: true, value: String(u.value), overridable: u.overridable };
    }
    if (src.fusionTier !== undefined) {
      const u = unwrap(src.fusionTier);
      s.fusionTier = { managed: true, value: String(u.value), overridable: u.overridable };
    }
    if (src.autoTier !== undefined) {
      const u = unwrap(src.autoTier);
      s.autoTier = { managed: true, value: String(u.value), overridable: u.overridable };
    }

    const p = isObj(src.permissions) ? src.permissions : {};
    s.permissions.disableBypassPermissionsMode = p.disableBypassPermissionsMode !== undefined;
    s.permissions.disableAssistedPermissionsMode = p.disableAssistedPermissionsMode === true;
    if (typeof p.defaultMode === "string") s.permissions.defaultMode = p.defaultMode;
    ["deny", "ask", "allow"].forEach((k) => {
      if (p[k] !== undefined) {
        const u = unwrap(p[k]);
        s.permissions[k] = { managed: true, overridable: u.overridable, rules: Array.isArray(u.value) ? u.value.map(String) : [] };
      }
    });

    if (isObj(src.enabledPlugins)) {
      s.enabledPlugins = { managed: true, items: Object.entries(src.enabledPlugins).map(([key, v]) => ({ key, enabled: v !== false })) };
    }

    if (src.extraKnownMarketplaces !== undefined) {
      const u = unwrap(src.extraKnownMarketplaces);
      s.extraKnownMarketplaces = {
        managed: true,
        overridable: u.overridable,
        items: Object.entries(isObj(u.value) ? u.value : {}).map(([name, v]) => ({
          name,
          source: parseSource(v && v.source),
          autoUpdate: toTri(v && v.autoUpdate),
        })),
      };
    }

    if (src.strictKnownMarketplaces !== undefined) {
      const u = unwrap(src.strictKnownMarketplaces);
      s.strictKnownMarketplaces = { managed: true, overridable: u.overridable, items: (Array.isArray(u.value) ? u.value : []).map(parseSource) };
    }

    if (src.strictPluginOnlyCustomization !== undefined) {
      const u = unwrap(src.strictPluginOnlyCustomization);
      const customization = s.strictPluginOnlyCustomization;
      customization.managed = true;
      customization.overridable = u.overridable;
      if (typeof u.value === "boolean") customization.mode = u.value ? "all" : "none";
      else if (Array.isArray(u.value)) {
        customization.mode = "selected";
        u.value.forEach((category) => {
          customization.categories[String(category)] = true;
        });
      } else customization.mode = "invalid";
    }

    if (isObj(src.telemetry)) {
      const t = src.telemetry;
      const d = s.telemetry;
      d.managed = true;
      d.enabled = toTri(t.enabled);
      d.endpoint = t.endpoint || "";
      d.protocol = t.protocol || UNSET;
      if (isObj(t.capture)) Object.keys(d.capture).forEach((k) => (d.capture[k] = toTri(t.capture[k])));
      d.captureContent = toTri(t.captureContent);
      d.lockCaptureContent = toTri(t.lockCaptureContent);
      d.serviceName = t.serviceName || "";
      d.resourceAttributes = objToKv(t.resourceAttributes);
      d.headers = objToKv(t.headers);
      d.disableHeadersProvider = t.headersProvider === false;
    }

    if (isObj(src.remoteControl)) {
      s.remoteControl = {
        managed: true,
        mode: src.remoteControl.mode || "requireSSO",
        orgs: Array.isArray(src.remoteControl.githubDotComOrganizations) ? src.remoteControl.githubDotComOrganizations.map(String) : [],
      };
    }

    if (isObj(src.communication) && isObj(src.communication.support) && src.communication.support.url != null)
      s.communication.supportUrl = String(src.communication.support.url);

    s.forceRemoteSettingsRefresh = src.forceRemoteSettingsRefresh === true || src.forceRemoteSettingsRefresh === "true";

    if (src.allowedMcpServers !== undefined) {
      const u = unwrap(src.allowedMcpServers);
      s.allowedMcpServers = { managed: true, overridable: u.overridable, items: parseMcp(u.value) };
    }
    if (src.deniedMcpServers !== undefined) s.deniedMcpServers = { managed: true, items: parseMcp(src.deniedMcpServers) };

    if (src.sandbox !== undefined) {
      const rawSandbox = src.sandbox;
      const wrapped = isObj(rawSandbox) && isObj(rawSandbox.overridable);
      const u = wrapped
        ? { value: rawSandbox.overridable, overridable: true }
        : unwrap(rawSandbox);
      const v = isObj(u.value) ? u.value : {};
      const sb = s.sandbox;
      sb.managed = true;
      sb.overridable = u.overridable;
      ["enabled", "failIfUnavailable", "allowBypass", "addCurrentWorkingDirectory", "sandboxMcpServers", "sandboxLspServers", "allowDevToolAccess"].forEach(
        (k) => (sb[k] = toTri(v[k]))
      );
      sb.learningModeDeny = v.learningMode === "deny";
      if (isObj(v.auth)) {
        sb.authGit = toTri(v.auth.git);
        sb.authGh = toTri(v.auth.gh);
      }
      const up = isObj(v.userPolicy) ? v.userPolicy : {};
      const fs = isObj(up.filesystem) ? up.filesystem : {};
      ["readwritePaths", "readonlyPaths", "deniedPaths"].forEach((k) => {
        if (Array.isArray(fs[k])) sb.filesystem[k] = { managed: true, items: fs[k].map(String) };
      });
      const net = isObj(up.network) ? up.network : {};
      sb.network.allowOutbound = toTri(net.allowOutbound);
      sb.network.allowLocalNetwork = toTri(net.allowLocalNetwork);
      sb.network.proxyUrl = (isObj(net.proxy) && net.proxy.url) || "";
      const directNetwork = wrapped && isObj(rawSandbox.userPolicy) && isObj(rawSandbox.userPolicy.network)
        ? rawSandbox.userPolicy.network
        : null;
      const caValue = wrapped ? directNetwork && directNetwork.extraCaCertificates : net.extraCaCertificates;
      sb.network.extraCaCertificatesInvalid = Boolean(
        (wrapped && Object.prototype.hasOwnProperty.call(net, "extraCaCertificates")) ||
        (caValue !== undefined && (!Array.isArray(caValue) || !caValue.every((path) => typeof path === "string")))
      );
      if (Array.isArray(caValue) && caValue.every((path) => typeof path === "string"))
        sb.network.extraCaCertificates = caValue;
      if (isObj(up.seatbelt)) sb.keychainAccess = toTri(up.seatbelt.keychainAccess);
    }

    return s;
  }

  function parseSource(src) {
    const o = isObj(src) ? src : {};
    return {
      source: o.source || "github",
      repo: o.repo || "",
      url: o.url || "",
      ref: o.ref || "",
      path: o.path || "",
      package: o.package || "",
      hostPattern: o.hostPattern || "",
      pathPattern: o.pathPattern || "",
      headers: objToKv(o.headers),
    };
  }

  function parseMcp(list) {
    return (Array.isArray(list) ? list : []).map((e) => {
      if (isObj(e) && Array.isArray(e.serverCommand)) return { type: "serverCommand", value: formatCommand(e.serverCommand) };
      if (isObj(e) && e.serverUrl) return { type: "serverUrl", value: String(e.serverUrl) };
      return { type: "serverName", value: String((e && e.serverName) || "") };
    });
  }

  // ---------- validate ----------
  // Returns [{level: "error"|"warning"|"info", step, message}]
  // Explains why an import would replace the builder state with nothing, or returns null when it is safe.
  // JSON and shape errors are left to parseSettings.
  const CONFIGURATOR_PLAN_SCHEMA = "github-enterprise-settings-configurator.desired-state";
  function importProblem(json) {
    let src;
    try {
      src = typeof json === "string" ? JSON.parse(json) : json;
    } catch (err) {
      return null;
    }
    if (!isObj(src) || !Object.keys(src).length) return null;
    if (isObj(src.schema) && src.schema.name === CONFIGURATOR_PLAN_SCHEMA) {
      return "This is a GitHub Enterprise Settings Configurator plan export, not a managed-settings.json file. Download the managed-settings draft from the configurator's review step and import that instead.";
    }
    let built;
    try {
      built = buildSettings(parseSettings(src));
    } catch (err) {
      return null;
    }
    if (Object.keys(built).length) return null;
    return "This file has no managed settings the builder recognizes, so importing it would clear your configuration. Check that it is a managed-settings.json file.";
  }

  function validate(s) {
    const issues = [];
    const add = (level, step, message) => issues.push({ level, step, message });

    if (s.model.managed && !clean(s.model.value)) add("error", "model", "Default model is managed but has no value.");
    if (s.fusionTier.managed && s.model.managed && clean(s.model.value) !== "fusion")
      add("info", "model", 'fusionTier only applies when the selected model is "fusion".');
    if (s.autoTier.managed && s.model.managed && clean(s.model.value) !== "auto")
      add("info", "model", 'autoTier only applies when the selected model is "auto".');

    ["deny", "ask", "allow"].forEach((k) => {
      const r = s.permissions[k];
      if (!r.managed) return;
      if (!r.rules.length) add("warning", "permissions", `permissions.${k} is managed but has no rules.`);
      r.rules.forEach((rule) => {
        if (!/^(Shell|Bash|PowerShell|Read|Edit|Write|Domain)\(.+\)$/.test(rule))
          add("error", "permissions", `Invalid ${k} rule "${rule}". Use Shell(...), Read(...), Edit(...), or Domain(...).`);
      });
    });
    if (["deny", "ask", "allow"].some((k) => s.permissions[k].managed))
      add("info", "permissions", "Managing any deny, ask, or allow list means unmatched supported operations require approval, even when the list is empty. An empty allow list matches no operations, so every supported operation requires approval.");

    if (s.remoteControl.managed && s.remoteControl.mode === "requireSSO" && !s.remoteControl.orgs.filter((o) => clean(o)).length)
      add("error", "access", 'remoteControl mode "requireSSO" requires at least one organization.');

    const supportUrl = clean(s.communication.supportUrl);
    if (supportUrl) {
      let valid = /^https?:\/\//i.test(supportUrl);
      if (valid) {
        try {
          valid = !!new URL(supportUrl).hostname;
        } catch {
          valid = false;
        }
      }
      if (!valid) add("error", "access", "Organization help page must be an absolute http or https URL.");
    }

    if (s.enabledPlugins.managed) {
      s.enabledPlugins.items.forEach((i) => {
        if (!/^[^@\s]+@[^@\s]+$/.test(clean(i.key) || "")) add("error", "plugins", `Plugin key "${i.key}" must use PLUGIN-NAME@MARKETPLACE-NAME.`);
      });
    }
    if (s.extraKnownMarketplaces.managed) {
      const names = new Set();
      s.extraKnownMarketplaces.items.forEach((i, idx) => {
        if (!clean(i.name)) add("error", "plugins", `Marketplace #${idx + 1} needs a name.`);
        else if (names.has(clean(i.name))) add("error", "plugins", `Duplicate marketplace name "${i.name}".`);
        names.add(clean(i.name));
        sourceIssues(i.source, `Marketplace "${i.name || idx + 1}"`).forEach((m) => add("error", "plugins", m));
      });
    }
    if (s.strictKnownMarketplaces.managed) {
      if (!s.strictKnownMarketplaces.items.length)
        add("warning", "plugins", "strictKnownMarketplaces is an empty array: plugin installation is completely locked down.");
      s.strictKnownMarketplaces.items.forEach((i, idx) => sourceIssues(i, `Strict marketplace #${idx + 1}`).forEach((m) => add("error", "plugins", m)));
    }
    if (s.strictPluginOnlyCustomization.managed) {
      const customization = s.strictPluginOnlyCustomization;
      if (!["all", "none", "selected"].includes(customization.mode))
        add("error", "plugins", "strictPluginOnlyCustomization must be true, false, or an array of supported categories.");
      if (customization.mode === "selected") Object.keys(customization.categories).forEach((category) => {
        if (customization.categories[category] && !STRICT_PLUGIN_CUSTOMIZATIONS.includes(category))
          add("error", "plugins", `strictPluginOnlyCustomization category "${category}" is not supported.`);
      });
    }

    const checkMcp = (list, label) =>
      list.forEach((i, idx) => {
        const v = clean(i.value);
        if (!v) return add("error", "mcp", `${label} entry #${idx + 1} is empty.`);
        if (i.type === "serverName" && !/^[A-Za-z0-9_./-]+$/.test(v))
          add("error", "mcp", `${label} serverName "${v}" may only contain letters, numbers, _ . / -`);
        if (i.type === "serverUrl" && !/^https?:\/\//i.test(v)) add("warning", "mcp", `${label} serverUrl "${v}" should start with http:// or https://`);
      });
    if (s.allowedMcpServers.managed) {
      if (!s.allowedMcpServers.items.length)
        add("warning", "mcp", "allowedMcpServers is empty: all MCP servers except built-in defaults are blocked.");
      checkMcp(s.allowedMcpServers.items, "Allowed MCP");
    }
    if (s.deniedMcpServers.managed) checkMcp(s.deniedMcpServers.items, "Denied MCP");

    const sb = s.sandbox;
    if (sb.managed) {
      add("info", "sandbox", "Adding sandbox enforces minimum client versions: VS Code 1.141.0, Copilot CLI 1.0.93, Copilot app 1.1.26.");
      if (sb.failIfUnavailable === "true" && sb.enabled !== "true") add("warning", "sandbox", "failIfUnavailable has no effect unless enabled is also true.");
      ["readwritePaths", "readonlyPaths", "deniedPaths"].forEach((k) =>
        sb.filesystem[k].items.forEach((pth) => {
          if (!/^(\/|~|[A-Za-z]:[\\/]|\$)/.test(pth)) add("warning", "sandbox", `${k} entry "${pth}" should be an absolute path.`);
        })
      );
      if (sb.network.extraCaCertificatesInvalid)
        add("warning", "sandbox", "extraCaCertificates must be an array of strings and must not be inside sandbox.overridable; malformed values are ignored.");
      if (!Array.isArray(sb.network.extraCaCertificates)) {
        add("warning", "sandbox", "extraCaCertificates must be an array of strings and malformed values are ignored.");
      } else {
        if (sb.overridable && sb.network.extraCaCertificates.some((path) => typeof path === "string" && path.trim()))
          add("error", "sandbox", "Extra CA certificates can't be combined with a team-overridable sandbox, because the overridable wrapper must be the only property inside sandbox. Turn off team override or remove the CA paths; they are omitted from the output.");
        sb.network.extraCaCertificates.forEach((path) => {
        if (typeof path !== "string" || !path.trim() || !/^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(path.trim()))
          add("error", "sandbox", `extraCaCertificates entry "${path}" must be an absolute path.`);
        });
      }
    }

    const t = s.telemetry;
    if (t.managed) {
      if (t.enabled === "true" && !clean(t.endpoint)) add("error", "telemetry", "Telemetry is enabled but no endpoint is set.");
      if (clean(t.endpoint) && !/^https?:\/\//i.test(clean(t.endpoint))) add("error", "telemetry", "Telemetry endpoint must be an http(s) URL.");
      const hasHeaders = t.headers.some((h) => clean(h.key));
      if (hasHeaders && !clean(t.endpoint)) add("error", "telemetry", "Telemetry headers require an endpoint in the same telemetry object.");
      if (hasHeaders && /^http:\/\//i.test(clean(t.endpoint))) add("warning", "telemetry", "Headers are sent in plaintext over HTTP. Use HTTPS for credentials.");
      if (hasHeaders) add("warning", "telemetry", "Header values are written into the file. Avoid committing real secrets to source control.");
      const content = ["prompts", "responses", "toolArguments", "toolOutput", "policyDetail"].some((k) => t.capture[k] === "true") || t.captureContent === "true";
      if (content) add("warning", "telemetry", "Content capture may include source code, prompts, and secrets. Only send to an approved collector.");
    }

    return issues;
  }

  function sourceIssues(src, label) {
    const req = SOURCE_REQUIRED[src.source];
    const out = [];
    if (req && !clean(src[req])) out.push(`${label}: "${req}" is required for source "${src.source}".`);
    if (src.source === "github" && clean(src.repo) && !/^[\w.-]+\/[\w.-]+$/.test(clean(src.repo))) out.push(`${label}: repo must be OWNER/REPO.`);
    return out;
  }

  function hasOverridable(s) {
    return !!(
      (s.model.managed && s.model.overridable) ||
      (s.fusionTier.managed && s.fusionTier.overridable) ||
      (s.autoTier.managed && s.autoTier.overridable) ||
      ["deny", "ask", "allow"].some((k) => s.permissions[k].managed && s.permissions[k].overridable) ||
      (s.extraKnownMarketplaces.managed && s.extraKnownMarketplaces.overridable) ||
      (s.strictKnownMarketplaces.managed && s.strictKnownMarketplaces.overridable) ||
      (s.strictPluginOnlyCustomization.managed && s.strictPluginOnlyCustomization.overridable) ||
      (s.allowedMcpServers.managed && s.allowedMcpServers.overridable) ||
      (s.sandbox.managed && s.sandbox.overridable)
    );
  }

  // ---------- presets ----------
  const BASE_DENY = ["Shell(rm -rf *)", "Read(~/.ssh/**)", "Read(~/.aws/**)", "Edit(//etc/**)"];

  function preset(name) {
    const s = defaultState();
    if (name === "starter") {
      s.model = { managed: true, value: "auto", overridable: true };
    } else if (name === "secure") {
      s.model = { managed: true, value: "auto", overridable: true };
      s.permissions.disableBypassPermissionsMode = true;
      s.permissions.deny = { managed: true, overridable: false, rules: BASE_DENY.slice() };
      s.permissions.ask = { managed: true, overridable: true, rules: ["Shell(git push *)", "Shell(curl *)"] };
      s.features.computerUse = "false";
      s.remoteControl = { managed: true, mode: "disabled", orgs: [] };
      s.deniedMcpServers = { managed: true, items: [{ type: "serverCommand", value: "npx -y @modelcontextprotocol/server-filesystem /" }] };
    } else if (name === "locked") {
      s.model = { managed: true, value: "auto", overridable: false };
      s.autoTier = { managed: true, value: "balance", overridable: false };
      s.permissions.disableBypassPermissionsMode = true;
      s.permissions.disableAssistedPermissionsMode = true;
      s.permissions.defaultMode = "manual";
      s.permissions.deny = { managed: true, overridable: false, rules: BASE_DENY.slice() };
      s.permissions.ask = { managed: true, overridable: false, rules: ["Shell(git push *)", "Shell(curl *)", "Shell(wget *)"] };
      s.features.computerUse = "false";
      s.forceRemoteSettingsRefresh = true;
      s.remoteControl = { managed: true, mode: "disabled", orgs: [] };
      s.strictKnownMarketplaces = { managed: true, overridable: false, items: [] };
      s.allowedMcpServers = { managed: true, overridable: false, items: [{ type: "serverUrl", value: "https://api.githubcopilot.com/*" }] };
      Object.assign(s.sandbox, {
        managed: true,
        enabled: "true",
        failIfUnavailable: "true",
        allowBypass: "false",
        sandboxMcpServers: "true",
        sandboxLspServers: "true",
        keychainAccess: "false",
      });
    }
    return s;
  }

  // ------------------------------------------------------------------ models
  // Copilot model IDs are the docs display names lower-cased and hyphenated,
  // e.g. "Claude Sonnet 4.6" -> "claude-sonnet-4.6", "GPT-5.3-Codex" -> "gpt-5.3-codex".
  function modelIdFromName(name) {
    let n = String(name).replace(/\[\^[^\]]*\]/g, "");
    const fast = /\(fast mode\)/i.test(n);
    n = n.replace(/\([^)]*\)/g, "").trim();
    const id = n.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "");
    return fast ? `${id}-fast` : id;
  }

  // Parses the "Supported AI models in Copilot" table from the docs markdown
  // (https://docs.github.com/api/article/body?pathname=/en/copilot/reference/ai-models/supported-models).
  function parseModelsDoc(md) {
    const lines = String(md).split(/\r?\n/);
    const start = lines.findIndex((l) => /^##\s+Supported AI models in Copilot\s*$/i.test(l));
    if (start < 0) return [];
    const out = [];
    const seen = new Set();
    let header = null;
    for (let i = start + 1; i < lines.length && !/^##\s/.test(lines[i]); i++) {
      const line = lines[i].trim();
      if (!line.startsWith("|")) continue;
      const cells = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      if (!header) {
        header = cells.map((c) => c.toLowerCase());
        continue;
      }
      if (!cells[0] || /^-+$/.test(cells[0])) continue;
      const col = (re) => cells[header.findIndex((h) => re.test(h))] || "";
      const name = cells[0].replace(/\[\^[^\]]*\]/g, "").trim();
      const id = modelIdFromName(name);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, name, provider: col(/provider/), status: col(/status/) });
    }
    return out;
  }

  // ------------------------------------------------------------------ share links
  // A share link carries managed-settings.json in the URL fragment as `#config=<token>`, so it's
  // never sent to a server. Tokens are "z." + base64url(deflate-raw(json)) when CompressionStream
  // is available, or "j." + base64url(utf-8 json) otherwise.
  const SHARE_PARAM = "config";
  const SHARE_WARN_LENGTH = 2000;
  const SHARE_MAX_BYTES = 1024 * 1024;

  function bytesToBase64Url(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function base64UrlToBytes(str) {
    if (!/^[A-Za-z0-9_-]*$/.test(str) || str.length % 4 === 1) throw new Error("The link contains characters that aren't valid base64url.");
    const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function readCapped(stream) {
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > SHARE_MAX_BYTES) {
        reader.cancel().catch(() => {});
        throw new Error("The shared configuration is too large to open.");
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let off = 0;
    chunks.forEach((c) => { out.set(c, off); off += c.length; });
    return out;
  }

  const pipeBytes = (bytes, transform) => readCapped(new Blob([bytes]).stream().pipeThrough(transform));

  // Encodes a managed-settings object (or JSON string) into a share-link token.
  async function encodeShare(settings, opts) {
    const json = typeof settings === "string" ? JSON.stringify(JSON.parse(settings)) : JSON.stringify(settings);
    const bytes = new TextEncoder().encode(json);
    if (bytes.length > SHARE_MAX_BYTES) throw new Error("The configuration is too large to share.");
    const compress = !(opts && opts.compress === false) && typeof CompressionStream === "function";
    if (compress) {
      try {
        return "z." + bytesToBase64Url(await pipeBytes(bytes, new CompressionStream("deflate-raw")));
      } catch (e) { /* fall back to plain encoding */ }
    }
    return "j." + bytesToBase64Url(bytes);
  }

  // Decodes a share-link token into a managed-settings object. Throws an Error with a
  // user-facing message when the token is malformed, truncated or tampered with.
  async function decodeShare(token) {
    const m = /^([zj])\.(.*)$/s.exec(String(token || "").trim());
    if (!m || !m[2]) throw new Error("The link doesn't contain a shared configuration.");
    let bytes = base64UrlToBytes(m[2]);
    if (m[1] === "z") {
      if (typeof DecompressionStream !== "function") throw new Error("This browser can't open compressed share links.");
      try {
        bytes = await pipeBytes(bytes, new DecompressionStream("deflate-raw"));
      } catch (e) {
        if (/too large/.test(e.message)) throw e;
        throw new Error("The link is incomplete or has been modified.");
      }
    } else if (bytes.length > SHARE_MAX_BYTES) {
      throw new Error("The shared configuration is too large to open.");
    }
    let parsed;
    try {
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch (e) {
      throw new Error("The link is incomplete or has been modified.");
    }
    if (!isObj(parsed)) throw new Error("The shared configuration isn't a JSON object.");
    return parsed;
  }

  // Returns the share token from a URL hash such as "#config=z.abc", or null when there's none.
  function shareTokenFromHash(hash) {
    const h = String(hash || "").replace(/^#/, "");
    if (!h) return null;
    for (const part of h.split("&")) {
      const i = part.indexOf("=");
      if (i > 0 && part.slice(0, i) === SHARE_PARAM) {
        try { return decodeURIComponent(part.slice(i + 1)); } catch (e) { return part.slice(i + 1); }
      }
    }
    return null;
  }

  // Builds the full share URL from the current page URL (any existing fragment is replaced).
  function shareUrl(baseHref, token) {
    return String(baseHref).split("#")[0] + "#" + SHARE_PARAM + "=" + token;
  }

  // ---------------------------------------------------------------- what's new
  const WHATS_NEW_TYPES = ["setting", "model", "fix"];
  const DAY_MS = 24 * 60 * 60 * 1000;
  const isoDay = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d || "").slice(0, 10));

  // Stable identity for an entry, so several entries on the same day are tracked separately.
  const whatsNewId = (e) => `${isoDay(e.date)}|${e.title}`;

  // Entries whose IDs aren't in `seenIds`, newest first. No seen list means a first visit: show nothing.
  function unseenEntries(entries, seenIds) {
    if (!seenIds) return [];
    const seen = new Set(seenIds);
    return (entries || []).filter((e) => !seen.has(whatsNewId(e))).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  // Steps and setting keys with an entry in the last `days` days (inclusive), used for "New" badges.
  function recentHighlights(entries, today, days = 30) {
    const now = Date.parse(isoDay(today));
    const steps = new Set();
    const keys = new Set();
    (entries || []).forEach((e) => {
      const age = now - Date.parse(isoDay(e.date));
      if (!(age >= 0 && age <= days * DAY_MS)) return;
      if (e.step) steps.add(e.step);
      if (e.key) keys.add(e.key);
    });
    return { steps: [...steps], keys: [...keys] };
  }

  // Problems with changelog entries; an empty array means the list is valid.
  function validateWhatsNew(entries) {
    const problems = [];
    (entries || []).forEach((e, i) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || "") || isNaN(Date.parse(e.date))) problems.push(`#${i}: date must be YYYY-MM-DD`);
      if (!WHATS_NEW_TYPES.includes(e.type)) problems.push(`#${i}: type must be one of ${WHATS_NEW_TYPES.join(", ")}`);
      if (!e.title || typeof e.title !== "string") problems.push(`#${i}: title is required`);
    });
    const ids = (entries || []).map(whatsNewId);
    ids.forEach((id, i) => { if (ids.indexOf(id) !== i) problems.push(`#${i}: duplicate date and title`); });
    return problems;
  }

  // ---------------------------------------------------------------- compare
  const DIFF_SECTIONS = [
    { id: "model", label: "Models", keys: ["model", "fusionTier", "autoTier"] },
    { id: "permissions", label: "Permissions", keys: ["permissions"] },
    { id: "access", label: "Features & access", keys: ["features", "remoteControl", "forceRemoteSettingsRefresh", "communication"] },
    { id: "plugins", label: "Plugins", keys: ["enabledPlugins", "extraKnownMarketplaces", "strictKnownMarketplaces", "strictPluginOnlyCustomization"] },
    { id: "mcp", label: "MCP servers", keys: ["allowedMcpServers", "deniedMcpServers"] },
    { id: "sandbox", label: "Sandbox", keys: ["sandbox"] },
    { id: "telemetry", label: "Telemetry", keys: ["telemetry"] },
  ];
  const DIFF_OTHER = { id: "other", label: "Other keys" };
  const DIFF_EFFECTS = ["tightened", "loosened", "neutral"];
  const DIFF_WRAPPABLE = ["model", "fusionTier", "autoTier", "permissions.deny", "permissions.ask", "permissions.allow", "extraKnownMarketplaces", "strictKnownMarketplaces", "strictPluginOnlyCustomization", "allowedMcpServers", "sandbox"];
  // Recursion stops at these paths so each entry is compared as a whole.
  const DIFF_UNITS = ["extraKnownMarketplaces.*"];
  // Keys the builder understands even though a parse/build round trip can drop them.
  const DIFF_KNOWN_DROPPED = ["permissions.model", "telemetry.headersProvider"];

  const T = "tightened";
  const L = "loosened";
  const N = "neutral";
  const rankFalse = (v) => (v === false ? 1 : 0);
  const rankTrue = (v) => (v === true ? 1 : 0);
  const rankPresent = (v) => (v !== undefined ? 1 : 0);
  const both = (tighten, loosen) => ({ tighten, loosen });
  const denyList = (label, added, removed) => ({ label, list: { add: T, remove: L }, added, removed });
  const allowList = (label, introduce, drop, added, removed) => ({ label, list: { add: L, remove: T, introduce: T, drop: L }, introduce, drop, added, removed });

  // Labels, restriction direction and impact notes, keyed by dotted path ("*" matches any one key).
  const DIFF_RULES = {
    model: { label: "Default model" },
    fusionTier: {
      label: "Fusion effort tier",
      rank: (v) => (v === undefined || v === "unmanaged" ? 0 : 1),
      ...both("The Fusion effort tier is now locked against user and repository overrides.", "Users and repositories can choose the Fusion effort tier again."),
    },
    autoTier: {
      label: "Auto routing tier",
      // The reference orders tiers from most to least restrictive: efficiency, balance, intelligence, unmanaged.
      rank: (v) => ({ efficiency: 3, balance: 2, intelligence: 1 })[v] || 0,
    },
    "permissions.disableBypassPermissionsMode": { label: "Bypass (allow-all) mode", rank: rankPresent, ...both("Bypass mode is now blocked.", "Bypass mode is no longer blocked.") },
    "permissions.disableAssistedPermissionsMode": { label: "Assisted permissions mode", rank: rankTrue, ...both("Assisted permissions mode is now blocked.", "Assisted permissions mode is no longer blocked.") },
    "permissions.defaultMode": { label: "Default permission mode" },
    "permissions.deny": denyList("Deny rules", (i) => `Copilot now blocks operations matching ${i}.`, (i) => `Copilot no longer blocks operations matching ${i}.`),
    "permissions.ask": denyList("Ask rules", (i) => `Copilot now asks for approval before operations matching ${i}.`, (i) => `Copilot no longer requires fresh approval for operations matching ${i}.`),
    "permissions.allow": {
      label: "Allow rules",
      list: { add: L, remove: T, introduce: (items) => (items.length ? N : T), drop: (items) => (items.length ? N : L) },
      introduce: (i) => (i ? `Operations matching ${i} run without a prompt; all other operations now require approval.` : "An empty allow list now makes every unmatched operation require approval."),
      drop: () => "The allow list is removed, so unmatched operations no longer require approval because of it.",
      added: (i) => `Operations matching ${i} now run without a prompt.`,
      removed: (i) => `Operations matching ${i} now require approval.`,
    },
    "features.computerUse": { label: "Computer use", rank: rankFalse, ...both("Developers can no longer enable computer use.", "Developers can choose whether to enable computer use again.") },
    "features.browserUse": { label: "Browser use", rank: rankFalse, ...both("Developers can no longer enable browser use.", "Developers can choose whether to enable browser use again.") },
    "remoteControl.mode": { label: "Remote control mode", rank: (v) => ({ disabled: 2, requireSSO: 1 })[v] || 0 },
    "remoteControl.githubDotComOrganizations": { label: "Remote control SSO organizations", list: { add: L, remove: T, introduce: N, drop: N } },
    forceRemoteSettingsRefresh: { label: "Force settings refresh", rank: rankTrue, ...both("Clients must now fetch fresh managed settings at startup.", "Clients no longer have to fetch fresh managed settings at startup.") },
    "communication.support.url": { label: "Organization help page" },
    "enabledPlugins.*": {
      label: (k) => `Plugin ${k}`,
      rank: rankFalse,
      text: (b, a, k) => (a === false ? `Plugin ${k} is now blocked.` : a === true ? `Plugin ${k} is now required.` : `Plugin ${k} is no longer ${b === false ? "blocked" : "required"}.`),
    },
    "extraKnownMarketplaces.*": {
      label: (k) => `Marketplace ${k}`,
      rank: (v) => (v === undefined ? 1 : 0),
      text: (b, a, k) => (b === undefined ? `Developers can now use plugins from marketplace ${k}.` : a === undefined ? `Developers can no longer use plugins from marketplace ${k}.` : `Marketplace ${k} now has a different source or update setting.`),
    },
    strictKnownMarketplaces: allowList(
      "Strict marketplace allowlist",
      (i) => (i ? `Plugins can now only be installed from ${i}.` : "Plugin installation is now completely locked down."),
      () => "Plugin installation is no longer restricted to an allowlist of marketplaces.",
      (i) => `Plugins can now also be installed from ${i}.`,
      (i) => `Plugins can no longer be installed from ${i}.`
    ),
    allowedMcpServers: allowList(
      "Allowed MCP servers",
      (i) => (i ? `Developers can no longer use MCP servers that aren't on the allowlist (${i}).` : "Developers can no longer use any MCP servers except built-in defaults."),
      () => "MCP servers are no longer restricted to an allowlist.",
      (i) => `Developers can now use MCP servers matching ${i}.`,
      (i) => `Developers can no longer use MCP servers matching ${i}.`
    ),
    strictPluginOnlyCustomization: denyList(
      "Plugin-only customizations",
      (i) => `Developers can now only add ${i} through plugins or managed settings.`,
      (i) => `Developers can add ${i} outside plugins again.`
    ),
    deniedMcpServers: denyList("Denied MCP servers", (i) => `MCP servers matching ${i} are now blocked.`, (i) => `MCP servers matching ${i} are no longer blocked.`),
    "sandbox.enabled": { label: "Sandboxing", rank: rankTrue, ...both("Sandboxing is now required.", "Sandboxing is no longer required.") },
    "sandbox.failIfUnavailable": { label: "Fail if sandbox unavailable", rank: rankTrue, ...both("Execution is now blocked when the sandbox is unavailable.", "Execution is no longer blocked when the sandbox is unavailable.") },
    "sandbox.allowBypass": { label: "Sandbox bypass", rank: rankFalse, ...both("Sandbox bypass is now prohibited.", "Sandbox bypass is no longer prohibited.") },
    "sandbox.addCurrentWorkingDirectory": { label: "Current directory access", rank: rankFalse, ...both("The current working directory no longer gets automatic read/write access.", "The current working directory can get automatic read/write access again.") },
    "sandbox.sandboxMcpServers": { label: "Sandbox MCP servers", rank: rankTrue, ...both("Local MCP servers must now run in the sandbox.", "Local MCP servers no longer have to run in the sandbox.") },
    "sandbox.sandboxLspServers": { label: "Sandbox language servers", rank: rankTrue, ...both("Language servers must now run in the sandbox.", "Language servers no longer have to run in the sandbox.") },
    "sandbox.allowDevToolAccess": { label: "Developer-tool access", rank: rankFalse, ...both("Automatic developer-tool access is now blocked.", "Automatic developer-tool access is no longer blocked.") },
    "sandbox.learningMode": { label: "Windows learning mode", rank: (v) => (v === "deny" ? 1 : 0), ...both("Windows sandbox learning mode now enforces restrictions.", "Windows sandbox learning mode no longer enforces restrictions.") },
    "sandbox.auth.git": { label: "Git credential injection", rank: rankFalse, ...both("Git credential injection is now blocked.", "Git credential injection is no longer blocked.") },
    "sandbox.auth.gh": { label: "GitHub CLI credential injection", rank: rankFalse, ...both("GitHub CLI credential injection is now blocked.", "GitHub CLI credential injection is no longer blocked.") },
    "sandbox.userPolicy.filesystem.readwritePaths": allowList(
      "Read/write paths",
      () => "User read/write grants are now restricted to the listed paths.",
      () => "User read/write grants are no longer restricted.",
      (i) => `Users can now also be granted read/write access to ${i}.`,
      (i) => `Users can no longer be granted read/write access to ${i}.`
    ),
    "sandbox.userPolicy.filesystem.readonlyPaths": allowList(
      "Read-only paths",
      () => "User read-only grants are now restricted to the listed paths.",
      () => "User read-only grants are no longer restricted.",
      (i) => `Users can now also be granted read-only access to ${i}.`,
      (i) => `Users can no longer be granted read-only access to ${i}.`
    ),
    "sandbox.userPolicy.filesystem.deniedPaths": denyList("Denied paths", (i) => `Access to ${i} is now blocked.`, (i) => `Access to ${i} is no longer blocked.`),
    "sandbox.userPolicy.network.allowOutbound": { label: "Outbound network", rank: rankFalse, ...both("Outbound network access is now blocked.", "Outbound network access is no longer blocked.") },
    "sandbox.userPolicy.network.allowLocalNetwork": { label: "Local network", rank: rankFalse, ...both("Local network access is now restricted.", "Local network access is no longer restricted.") },
    "sandbox.userPolicy.network.proxy.url": { label: "Network proxy" },
    "sandbox.userPolicy.network.extraCaCertificates": {
      label: "Extra CA certificates",
      added: (i) => `Copilot CLI now also trusts CA certificates from ${i}.`,
      removed: (i) => `Copilot CLI no longer trusts CA certificates from ${i}.`,
    },
    "sandbox.userPolicy.seatbelt.keychainAccess": { label: "macOS Keychain access", rank: rankFalse, ...both("macOS Keychain access is now blocked.", "macOS Keychain access is no longer blocked.") },
    "telemetry.enabled": { label: "Telemetry export" },
    "telemetry.endpoint": { label: "Collector endpoint" },
    "telemetry.protocol": { label: "Export protocol" },
    "telemetry.capture.*": { label: (k) => `Capture ${k}` },
    "telemetry.captureContent": { label: "Legacy content capture" },
    "telemetry.lockCaptureContent": { label: "Lock content capture" },
    "telemetry.serviceName": { label: "Service name" },
    "telemetry.resourceAttributes.*": { label: (k) => `Resource attribute ${k}` },
    "telemetry.headers.*": { label: (k) => `Header ${k}`, secret: true, text: (b, a, k) => (b === undefined ? `Header ${k} is now sent to the collector.` : a === undefined ? `Header ${k} is no longer sent to the collector.` : `Header ${k} has a new value.`) },
    "telemetry.headersProvider": { label: "Dynamic headers provider" },
    features: { label: "Features" },
    permissions: { label: "Permissions" },
    remoteControl: { label: "Remote control" },
    communication: { label: "Communication" },
    enabledPlugins: { label: "Required and blocked plugins" },
    extraKnownMarketplaces: { label: "Additional marketplaces" },
    sandbox: { label: "Sandbox policy" },
    telemetry: { label: "Telemetry" },
  };

  function canonical(v) {
    if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
    if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
    return JSON.stringify(v);
  }

  const matchPath = (pattern, path) => {
    const parts = pattern.split(".");
    return parts.length === path.length && parts.every((p, i) => p === "*" || p === path[i]);
  };
  const getAt = (obj, path) => path.reduce((o, k) => (isObj(o) && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined), obj);

  function diffRule(path) {
    const key = Object.keys(DIFF_RULES).find((pattern) => matchPath(pattern, path));
    return key ? DIFF_RULES[key] : null;
  }

  function diffLabel(path) {
    const rule = diffRule(path);
    if (!rule) return path.join(".");
    return typeof rule.label === "function" ? rule.label(path[path.length - 1]) : rule.label;
  }

  function diffSection(path) {
    return DIFF_SECTIONS.find((s) => s.keys.includes(path[0])) || DIFF_OTHER;
  }

  // Hides header values (telemetry and marketplace sources can carry credentials) in displayed values.
  function redactHeaders(v) {
    if (Array.isArray(v)) return v.map(redactHeaders);
    if (!isObj(v)) return v;
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, k === "headers" && isObj(x) ? Object.fromEntries(Object.keys(x).map((h) => [h, "(hidden)"])) : redactHeaders(x)])
    );
  }

  function describeItem(v) {
    v = redactHeaders(v);
    if (isObj(v) && Array.isArray(v.serverCommand)) return `serverCommand: ${formatCommand(v.serverCommand)}`;
    if (isObj(v) && Object.keys(v).length === 1 && typeof v[Object.keys(v)[0]] !== "object") return `${Object.keys(v)[0]}: ${v[Object.keys(v)[0]]}`;
    if (isObj(v) || Array.isArray(v)) return JSON.stringify(JSON.parse(canonical(v)));
    return String(v);
  }

  function describeValue(v) {
    if (v === undefined) return null;
    v = redactHeaders(v);
    if (Array.isArray(v)) return v.length ? v.map(describeItem).join(", ") : "[] (empty list)";
    if (isObj(v)) return Object.keys(v).length ? JSON.stringify(JSON.parse(canonical(v))) : "{} (empty)";
    return typeof v === "string" ? v : JSON.stringify(v);
  }

  // Reads one side of a comparison. Returns { value } or { error }.
  function readSide(input, name) {
    let value = input;
    if (typeof input === "string") {
      if (!input.trim()) return { error: `${name} file is empty. Paste or upload a file, or enter {} to compare against no settings.` };
      try {
        value = JSON.parse(input);
      } catch (err) {
        return { error: `${name} file is not valid JSON: ${err.message}` };
      }
    }
    if (!isObj(value)) return { error: `${name} file must contain a JSON object, like { "model": "auto" }.` };
    return { value };
  }

  // Splits overridable wrappers out of the settings so values and team-override flags are compared separately.
  function normalizeForDiff(src) {
    const out = JSON.parse(JSON.stringify(src));
    if (out.model === undefined && isObj(out.permissions) && out.permissions.model !== undefined) out.model = out.permissions.model;
    if (isObj(out.permissions)) delete out.permissions.model;
    const overridable = {};
    DIFF_WRAPPABLE.forEach((dotted) => {
      const path = dotted.split(".");
      const parent = path.length > 1 ? getAt(out, path.slice(0, -1)) : out;
      const key = path[path.length - 1];
      if (!isObj(parent) || parent[key] === undefined) return;
      const u = unwrap(parent[key]);
      parent[key] = u.value;
      overridable[dotted] = u.overridable;
    });
    // true and false mean "every category" and "no categories", so compare them as lists.
    if (typeof out.strictPluginOnlyCustomization === "boolean")
      out.strictPluginOnlyCustomization = out.strictPluginOnlyCustomization ? STRICT_PLUGIN_CUSTOMIZATIONS.slice() : [];
    return { settings: out, overridable };
  }

  function flattenForDiff(obj, path = [], out = new Map()) {
    const isUnit = DIFF_UNITS.some((pattern) => matchPath(pattern, path));
    if (path.length && (isUnit || !isObj(obj) || !Object.keys(obj).length)) {
      out.set(JSON.stringify(path), { path, value: obj });
      return out;
    }
    Object.keys(obj).forEach((k) => flattenForDiff(obj[k], path.concat(k), out));
    return out;
  }

  // Keys the builder drops on a parse/build round trip, so new settings in settings-core are recognized automatically.
  function unrecognizedKeys(raw) {
    const roundTrip = (src) => {
      try {
        return buildSettings(parseSettings(src));
      } catch (err) {
        return null;
      }
    };
    const built = roundTrip(raw);
    if (!built) return [];
    const out = [];
    // rawPath locates values (including "overridable" wrappers); shown is the path reported to users.
    const walk = (r, b, rawPath, shown) => {
      if (Array.isArray(r)) {
        r.forEach((entry, i) => {
          if (!isObj(entry)) return;
          const label = `${shown.join(".")}[${i}]`;
          // Rebuild with only this entry so dropped entries don't shift the comparison.
          const copy = JSON.parse(JSON.stringify(raw));
          const parent = rawPath.length > 1 ? getAt(copy, rawPath.slice(0, -1)) : copy;
          parent[rawPath[rawPath.length - 1]] = [entry];
          const rebuilt = getAt(roundTrip(copy), rawPath);
          if (!Array.isArray(rebuilt) || !rebuilt.length) out.push(label);
          else walk(entry, rebuilt[0], null, [label]);
        });
        return;
      }
      Object.keys(r).forEach((k) => {
        const unwrapped = k === "overridable" && DIFF_WRAPPABLE.includes(shown.join("."));
        const p = unwrapped ? shown : shown.concat(k);
        const dotted = p.join(".");
        if (DIFF_KNOWN_DROPPED.includes(dotted)) return;
        const rv = r[k];
        if (!isObj(b) || !Object.prototype.hasOwnProperty.call(b, k)) {
          if (!(isObj(rv) && !Object.keys(rv).length)) out.push(dotted);
          return;
        }
        const next = rawPath && rawPath.concat(k);
        if (isObj(rv) && isObj(b[k])) walk(rv, b[k], next, p);
        else if (Array.isArray(rv) && Array.isArray(b[k]) && next) walk(rv, b[k], next, p);
      });
    };
    walk(raw, built, [], []);
    return out;
  }

  function effectOf(spec, items) {
    return typeof spec === "function" ? spec(items) : spec;
  }

  // Semantic diff of two managed-settings files (JSON strings or objects).
  // Key order and whitespace are ignored; lists are compared as sets of items.
  function compareSettings(beforeInput, afterInput) {
    const before = readSide(beforeInput, "Before");
    const after = readSide(afterInput, "After");
    const errors = [];
    if (before.error) errors.push({ side: "before", message: before.error });
    if (after.error) errors.push({ side: "after", message: after.error });
    const counts = { added: 0, removed: 0, changed: 0, tightened: 0, loosened: 0, neutral: 0 };
    if (errors.length) return { ok: false, errors, unknown: [], changes: [], counts };

    const unknown = [
      ...unrecognizedKeys(before.value).map((path) => ({ side: "before", path })),
      ...unrecognizedKeys(after.value).map((path) => ({ side: "after", path })),
    ];
    const b = normalizeForDiff(before.value);
    const a = normalizeForDiff(after.value);
    const bFlat = flattenForDiff(b.settings);
    const aFlat = flattenForDiff(a.settings);
    const changes = [];

    const push = (path, kind, effect, impact, extra = {}) => {
      const section = diffSection(path);
      changes.push({
        path: path.join("."),
        sectionId: section.id,
        section: section.label,
        label: diffLabel(path),
        kind,
        effect,
        impact,
        before: null,
        after: null,
        added: [],
        removed: [],
        ...extra,
      });
    };

    const keys = new Set([...bFlat.keys(), ...aFlat.keys()]);
    keys.forEach((id) => {
      const path = JSON.parse(id);
      const bv = bFlat.has(id) ? bFlat.get(id).value : undefined;
      const av = aFlat.has(id) ? aFlat.get(id).value : undefined;
      if (canonical(bv) === canonical(av)) return;
      // An empty section on one side and a populated one on the other is reported through its children.
      const isEmptyObj = (v) => isObj(v) && !Object.keys(v).length;
      const populates = (flat) => [...flat.keys()].some((other) => other !== id && other.startsWith(id.slice(0, -1) + ","));
      if ((isEmptyObj(bv) && av === undefined && populates(aFlat)) || (isEmptyObj(av) && bv === undefined && populates(bFlat))) return;
      const rule = diffRule(path) || {};
      const label = diffLabel(path);
      const last = path[path.length - 1];
      const kind = bv === undefined ? "added" : av === undefined ? "removed" : "changed";
      const show = (v) => (v === undefined ? null : rule.secret ? "(hidden)" : describeValue(v));

      if (Array.isArray(bv) || Array.isArray(av)) {
        const bItems = Array.isArray(bv) ? bv : [];
        const aItems = Array.isArray(av) ? av : [];
        const bKeys = bItems.map(canonical);
        const aKeys = aItems.map(canonical);
        let added = aItems.filter((v, i) => !bKeys.includes(aKeys[i])).map(describeItem);
        let removed = bItems.filter((v, i) => !aKeys.includes(bKeys[i])).map(describeItem);
        const list = rule.list || { add: N, remove: N };
        const join = (items) => items.join(", ");
        const base = { before: show(bv), after: show(av) };
        if (kind === "added") {
          const effect = list.introduce !== undefined ? effectOf(list.introduce, aItems) : added.length ? list.add : N;
          const impact = rule.introduce ? rule.introduce(join(added)) : added.length && rule.added ? rule.added(join(added)) : `${label} is now managed${added.length ? `: ${join(added)}` : " with an empty list"}.`;
          return push(path, kind, effect, impact, { ...base, added });
        }
        if (kind === "removed") {
          const effect = list.drop !== undefined ? effectOf(list.drop, bItems) : removed.length ? list.remove : N;
          const impact = rule.drop ? rule.drop(join(removed)) : removed.length && rule.removed ? rule.removed(join(removed)) : `${label} is no longer managed.`;
          return push(path, kind, effect, impact, { ...base, removed });
        }
        if (!Array.isArray(bv) || !Array.isArray(av)) return push(path, kind, N, `${label} changes from ${show(bv)} to ${show(av)}.`, base);
        if (!added.length && !removed.length) return;
        // Entries that differ only in hidden header values look identical once redacted.
        const rotated = added.filter((d) => removed.includes(d));
        if (rotated.length) {
          added = added.filter((d) => !rotated.includes(d));
          removed = removed.filter((d) => !rotated.includes(d));
          push(path, kind, N, `${label}: header values changed for ${join(rotated)}.`, base);
          if (!added.length && !removed.length) return;
        }
        const addText = added.length ? (rule.added ? rule.added(join(added)) : `Added to ${label}: ${join(added)}.`) : "";
        const removeText = removed.length ? (rule.removed ? rule.removed(join(removed)) : `Removed from ${label}: ${join(removed)}.`) : "";
        if (added.length && removed.length && list.add !== list.remove) {
          push(path, kind, list.add, addText, { ...base, added });
          return push(path, kind, list.remove, removeText, { ...base, removed });
        }
        const effect = added.length ? list.add : list.remove;
        return push(path, kind, effect, [addText, removeText].filter(Boolean).join(" "), { ...base, added, removed });
      }

      let effect = N;
      if (rule.rank) {
        const d = rule.rank(av) - rule.rank(bv);
        effect = d > 0 ? T : d < 0 ? L : N;
      }
      let impact;
      if (rule.text) impact = rule.text(bv, av, last);
      else if (effect === T && rule.tighten) impact = rule.tighten;
      else if (effect === L && rule.loosen) impact = rule.loosen;
      else if (kind === "added") impact = `${label} is now set to ${show(av)}.`;
      else if (kind === "removed") impact = `${label} is no longer set (was ${show(bv)}); clients use their default.`;
      else impact = `${label} changes from ${show(bv)} to ${show(av)}.`;
      push(path, kind, effect, impact, { before: show(bv), after: show(av) });
    });

    DIFF_WRAPPABLE.forEach((dotted) => {
      if (!(dotted in b.overridable) || !(dotted in a.overridable)) return;
      const was = b.overridable[dotted];
      const now = a.overridable[dotted];
      if (was === now) return;
      const path = dotted.split(".");
      const label = diffLabel(path);
      push(path, "changed", now ? L : T, now ? `Teams can now override ${label}.` : `Teams can no longer override ${label}; the enterprise value is enforced.`, {
        label: `${label} (team override)`,
        before: was ? "overridable" : "enforced",
        after: now ? "overridable" : "enforced",
      });
    });

    const order = (c) => {
      const i = DIFF_SECTIONS.findIndex((s) => s.id === c.sectionId);
      return i < 0 ? DIFF_SECTIONS.length : i;
    };
    changes.sort((x, y) => order(x) - order(y) || (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
    changes.forEach((c) => {
      counts[c.kind]++;
      counts[c.effect]++;
    });
    return { ok: true, errors: [], unknown, changes, counts };
  }

  function mdCode(value) {
    const text = String(value == null ? "" : value).replace(/[\r\n]+/g, " ");
    const runs = [...text.matchAll(/`+/g)].map((m) => m[0].length);
    const fence = "`".repeat(Math.max(1, ...runs.map((n) => n + 1)));
    const pad = /^ | $|`/.test(text) ? " " : "";
    return `${fence}${pad}${text}${pad}${fence}`;
  }

  const DIFF_KIND_LABELS = { added: "Added", removed: "Removed", changed: "Changed" };
  const DIFF_EFFECT_LABELS = { tightened: "Tightened", loosened: "Loosened", neutral: "Neutral" };
  const DIFF_EFFECT_HEADINGS = { tightened: "Tightened restrictions", loosened: "Loosened restrictions", neutral: "Neutral changes" };

  // Markdown report of a compareSettings result, for pasting into a change request.
  function compareMarkdown(result, { before = "Before", after = "After" } = {}) {
    const lines = ["# Managed settings change report", "", `Comparing **${before}** with **${after}**.`, ""];
    if (!result.ok) {
      lines.push("The comparison could not run:", "", ...result.errors.map((e) => `- ${e.message}`));
      return lines.join("\n");
    }
    const c = result.counts;
    const total = result.changes.length;
    if (!total) lines.push("No differences: both files apply the same settings.");
    else lines.push(`**${total} ${total === 1 ? "change" : "changes"}:** ${c.tightened} tightened, ${c.loosened} loosened, ${c.neutral} neutral (${c.added} added, ${c.removed} removed, ${c.changed} changed).`);
    DIFF_EFFECTS.forEach((effect) => {
      const group = result.changes.filter((ch) => ch.effect === effect);
      if (!group.length) return;
      lines.push("", `## ${DIFF_EFFECT_HEADINGS[effect]} (${group.length})`, "");
      group.forEach((ch) => {
        lines.push(`- **${ch.section} › ${ch.label}** (${DIFF_KIND_LABELS[ch.kind]}, ${DIFF_EFFECT_LABELS[ch.effect]}): ${ch.impact}`);
        if (ch.added.length || ch.removed.length) {
          if (ch.added.length) lines.push(`  - Added: ${ch.added.map(mdCode).join(", ")}`);
          if (ch.removed.length) lines.push(`  - Removed: ${ch.removed.map(mdCode).join(", ")}`);
        } else {
          if (ch.before !== null) lines.push(`  - Before: ${mdCode(ch.before)}`);
          if (ch.after !== null) lines.push(`  - After: ${mdCode(ch.after)}`);
        }
      });
    });
    if (result.unknown.length) {
      lines.push("", "## Unrecognized keys", "", "These keys aren't recognized by the builder, or have values it ignores. Check them for typos:", "");
      result.unknown.forEach((u) => lines.push(`- ${u.side === "before" ? before : after}: ${mdCode(u.path)}`));
    }
    return lines.join("\n");
  }

  return {
    UNSET,
    RULE_SELECTORS,
    MARKETPLACE_SOURCES,
    STRICT_SOURCES,
    SOURCE_FIELDS,
    SOURCE_REQUIRED,
    MCP_MATCHERS,
    POLICY_GUIDANCE,
    relatedPolicies,
    SUPPORT_CLIENTS,
    CLIENT_SUPPORT,
    clientSupport,
    compareVersions,
    supportMatrix,
    defaultState,
    buildSettings,
    summarizeSettings,
    rolloutKit,
    parseSettings,
    importProblem,
    validate,
    hasOverridable,
    preset,
    parseCommand,
    formatCommand,
    parseSource,
    modelIdFromName,
    parseModelsDoc,
    SHARE_PARAM,
    SHARE_WARN_LENGTH,
    encodeShare,
    decodeShare,
    shareTokenFromHash,
    shareUrl,
    WHATS_NEW_TYPES,
    whatsNewId,
    unseenEntries,
    recentHighlights,
    validateWhatsNew,
    DIFF_EFFECTS,
    compareSettings,
    compareMarkdown,
  };
});
