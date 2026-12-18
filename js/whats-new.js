/* Changelog for the "What's new" banner and "New" badges.
   Each entry: { date: "YYYY-MM-DD", type: "setting" | "model" | "fix", title, step?, key? }
   - step: wizard step id (welcome, model, permissions, access, plugins, mcp, sandbox, telemetry, review)
   - key: the setting key shown on the card (for example "sandbox" or "permissions.deny")
   Entries are tracked by date + title, so editing either shows the entry again to returning visitors.
   scripts/update-models.js appends model entries automatically. Keep the JSON array valid. */
window.EMS_WHATS_NEW = [
  {
    "date": "2026-12-18",
    "type": "setting",
    "title": "Clarify sandbox session opt-outs and managed locks in the Copilot app",
    "step": "sandbox",
    "key": "sandbox"
  },
  {
    "date": "2026-12-17",
    "type": "setting",
    "title": "Clarify how empty deny lists affect unmatched operations",
    "step": "permissions",
    "key": "permissions.deny"
  },
  {
    "date": "2026-12-17",
    "type": "setting",
    "title": "Clarify how empty ask lists affect unmatched operations",
    "step": "permissions",
    "key": "permissions.ask"
  },
  {
    "date": "2026-12-17",
    "type": "setting",
    "title": "Clarify how empty allow lists affect unmatched operations",
    "step": "permissions",
    "key": "permissions.allow"
  },
  {
    "date": "2026-12-16",
    "type": "model",
    "title": "1 model added: kimi-k3.1-pro; 4 removed: claude-fable-5, gemini-3.8-flash, gemini-4-argon and 1 more",
    "step": "model"
  },
  {
    "date": "2026-12-14",
    "type": "setting",
    "title": "Generate a rollout kit with deployment steps, a developer announcement and a checklist",
    "step": "review"
  },
  {
    "date": "2026-12-14",
    "type": "setting",
    "title": "Compare two settings files before rollout",
    "step": "review"
  },
  {
    "date": "2026-12-14",
    "type": "setting",
    "title": "Share a draft configuration with a link",
    "step": "review"
  },
  {
    "date": "2026-12-14",
    "type": "setting",
    "title": "See which clients and versions support your settings",
    "step": "review"
  },
  {
    "date": "2026-12-14",
    "type": "setting",
    "title": "Configure extra CA certificates for Copilot CLI sandbox networking",
    "step": "sandbox",
    "key": "sandbox"
  },
  {
    "date": "2026-12-14",
    "type": "setting",
    "title": "Restrict standalone customization categories to plugins or managed settings",
    "step": "plugins",
    "key": "strictPluginOnlyCustomization"
  },
  {
    "date": "2026-12-14",
    "type": "setting",
    "title": "Set the default Fusion effort tier",
    "step": "model",
    "key": "fusionTier"
  },
  {
    "date": "2026-12-14",
    "type": "setting",
    "title": "Control browser use",
    "step": "access",
    "key": "features.browserUse"
  },
  {
    "date": "2026-12-12",
    "type": "model",
    "title": "1 model added: gpt-6.3-astra",
    "step": "model"
  },
  {
    "date": "2026-12-02",
    "type": "model",
    "title": "1 removed: claude-opus-4.8-fast",
    "step": "model"
  },
  {
    "date": "2026-11-19",
    "type": "model",
    "title": "1 model added: gemini-4-neon",
    "step": "model"
  },
  {
    "date": "2026-11-18",
    "type": "model",
    "title": "4 models added: gpt-6.2-astra, gpt-6.2-sol, mai-code-2 and 1 more",
    "step": "model"
  },
  {
    "date": "2026-11-17",
    "type": "model",
    "title": "2 removed: gpt-5.6-terra, claude-opus-5",
    "step": "model"
  },
  {
    "date": "2026-11-14",
    "type": "model",
    "title": "1 model added: gemini-4-hydrogen",
    "step": "model"
  },
  {
    "date": "2026-11-13",
    "type": "setting",
    "title": "Network host rules are no longer configurable in server-managed settings",
    "step": "sandbox",
    "key": "sandbox"
  },
  {
    "date": "2026-11-12",
    "type": "setting",
    "title": "Clarified sandbox language server behavior in Copilot CLI",
    "step": "sandbox",
    "key": "sandboxLspServers"
  },
  {
    "date": "2026-11-11",
    "type": "model",
    "title": "1 model added: gemini-4-carbon",
    "step": "model"
  },
  {
    "date": "2026-11-10",
    "type": "model",
    "title": "1 model added: claude-fable-5.2",
    "step": "model"
  },
  {
    "date": "2026-11-03",
    "type": "setting",
    "title": "Configure an organization help page for Copilot CLI",
    "step": "access",
    "key": "communication.support.url"
  },
  {
    "date": "2026-10-29",
    "type": "setting",
    "title": "Client support updated for allowed MCP servers",
    "step": "mcp",
    "key": "allowedMcpServers"
  },
  {
    "date": "2026-10-29",
    "type": "setting",
    "title": "Client support updated for denied MCP servers",
    "step": "mcp",
    "key": "deniedMcpServers"
  },
  {
    "date": "2026-10-29",
    "type": "setting",
    "title": "Client support updated for strict marketplaces",
    "step": "plugins",
    "key": "strictKnownMarketplaces"
  },
  {
    "date": "2026-10-29",
    "type": "setting",
    "title": "Client support updated for extra marketplaces",
    "step": "plugins",
    "key": "extraKnownMarketplaces"
  },
  {
    "date": "2026-10-29",
    "type": "setting",
    "title": "Client support updated for enabled plugins",
    "step": "plugins",
    "key": "enabledPlugins"
  },
  {
    "date": "2026-10-29",
    "type": "setting",
    "title": "Client support updated for allowed operations",
    "step": "permissions",
    "key": "permissions.allow"
  },
  {
    "date": "2026-10-29",
    "type": "setting",
    "title": "Client support updated for operations requiring approval",
    "step": "permissions",
    "key": "permissions.ask"
  },
  {
    "date": "2026-10-29",
    "type": "setting",
    "title": "Client support updated for blocked operations",
    "step": "permissions",
    "key": "permissions.deny"
  },
  {
    "date": "2026-10-29",
    "type": "setting",
    "title": "Client support updated for the default permission mode",
    "step": "permissions",
    "key": "permissions.defaultMode"
  },
  {
    "date": "2026-10-29",
    "type": "setting",
    "title": "Client support updated for assisted permissions",
    "step": "permissions",
    "key": "permissions.disableAssistedPermissionsMode"
  },
  {
    "date": "2026-10-29",
    "type": "setting",
    "title": "Client support updated for bypass mode",
    "step": "permissions",
    "key": "permissions.disableBypassPermissionsMode"
  },
  {
    "date": "2026-10-27",
    "type": "model",
    "title": "Default model is now a pick list of supported models, refreshed daily from GitHub Docs",
    "step": "model",
    "key": "model"
  }
];
