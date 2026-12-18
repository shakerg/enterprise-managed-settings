# Managed Settings Builder

A dependency-free web UI that walks enterprise admins through creating GitHub Copilot's
[`managed-settings.json`](https://docs.github.com/en/enterprise-cloud@latest/copilot/reference/enterprise-administrators/enterprise-managed-settings).

## Use

**Live site:** https://shakerg.github.io/enterprise-managed-settings/

Or open `index.html` locally in a browser (no server or build step needed).

1. Pick a starting point (Blank, Starter, Secure baseline, Locked down) or **Import** an existing file.
2. Step through Models (including the Fusion effort tier), Permissions, Features & access (including computer and browser use controls and an optional organization help page for Copilot CLI), Plugins (including restrictions on standalone customization sources), MCP servers, Sandbox, and Telemetry. Turn on **Manage** where available; unmanaged settings are omitted, while the help page is included when populated.
   The **Default model** pick list is loaded live from the [Supported AI models](https://docs.github.com/en/copilot/reference/ai-models/supported-models) docs page (cached for 24 hours, with a bundled snapshot in `js/models-snapshot.js` as an offline fallback). A custom model ID can also be entered.
   Network host allow/block rules are not supported in server-managed `managed-settings.json`; configure those through Copilot CLI user or device-managed settings. Server-managed network policies can also add Copilot CLI CA certificate paths.
   The Copilot app's repository settings show enforced sandbox settings as locked, but not the complete effective managed policy. When policy permits bypass, users can opt out for the current session with `/sandbox off` without changing the saved policy; `allowBypass: false` prevents this.
   In Permissions, managing any `deny`, `ask`, or `allow` list—even an empty one—means unmatched supported operations require approval. An empty `allow` list matches no operations, so every supported operation requires approval.
   Each setting shows which clients apply it (Copilot CLI, VS Code, the Copilot app, Copilot in the cloud on sandboxes or GitHub Actions, and JetBrains IDEs), with minimum versions. Settings that some core clients ignore, apply only partially (for example, VS Code Agent Host sessions only) or need a minimum version get a **Limited client support** chip that links to the matrix.
3. On **Review & export**, the **Client support** matrix lists only the settings you manage, shows Supported, Partial or Not supported per client with notes, and summarizes the minimum version each client needs for the full configuration.
4. Switch the live preview between generated JSON and a plain-English summary. Copy the summary as Markdown, or review contextual policy notes and validation before downloading or copying the JSON.
5. Replacing an existing file? Use **Compare** (in the header or on the Review step) to diff the current file against the proposed one. Paste, upload, or use the builder's settings for either side. The report lists each added, removed, or changed setting by section, labels it as tightening, loosening, or neutral for developers with an impact note, flags invalid JSON and unrecognized keys, and can be copied as Markdown for a change request.
6. Use the **Rollout kit** on **Review & export** to plan the change. It's generated from your configuration and has three parts, each with its own **Copy** button, plus **Download rollout kit (.md)** for all of them in one Markdown file:
   - **Deployment instructions** for server-managed (`.github-private`), MDM and file-based delivery, with commands and links to the docs.
   - **Developer announcement** built from the plain-English summary of your managed settings, with `[DATE]` and `[CONTACT]` placeholders to fill in.
   - **Rollout checklist**: security review, related policies, minimum client versions for version-gated settings such as `sandbox`, announcement, and monitoring the **Agent sessions** view in AI controls.
7. Commit it to `copilot/managed-settings.json` in your enterprise's `.github-private` repository.

### Share links

To get a draft reviewed, use **Share link** in the header (or **Copy share link** on the Review step). The link stores the whole configuration, compressed when the browser supports `CompressionStream`, in the URL fragment (`#config=…`), so it's never sent to a server, including GitHub Pages. Opening it shows a **Loaded shared configuration** notice: choose **Keep as my draft** (you're asked before your saved draft is replaced) or **Discard and return to my draft**. Until you keep it, edits to a shared configuration aren't saved. Links longer than 2,000 characters trigger a warning, because some chat, email and ticketing tools truncate them, and invalid or modified links show an error and leave your draft loaded.

> [!WARNING]
> Share links contain the configuration in plain form. Anyone with the link can read it, so don't share configurations that include secrets such as telemetry `headers`.

Progress, theme (system / light / dark), and dismissed policy notes are saved in `localStorage`. Nothing is uploaded.

## Structure

| Path | Purpose |
| --- | --- |
| `index.html` | App shell |
| `css/styles.css` | Design tokens (black/charcoal palette, light & dark themes) and components |
| `js/settings-core.js` | Pure logic: state → JSON, JSON → state, validation, presets, model list parsing, client support data (`CLIENT_SUPPORT`) and matrix (`supportMatrix`), semantic file comparison (`compareSettings`), rollout kit (`rolloutKit`) |
| `js/models-snapshot.js` | Offline fallback list of supported models |
| `js/whats-new.js` | Changelog behind the "What's new" banner and "New" badges |
| `js/app.js` | Wizard UI |
| `tests/` | Unit tests for `settings-core.js` |

## Tests

- Browser: open `tests/index.html`.
- Node: `node --test tests/settings-core.test.js` (also runs in CI on every push and PR)

## Keeping it current

Two scheduled GitHub Actions workflows run daily:

| Workflow | What it does |
| --- | --- |
| [`update-models.yml`](.github/workflows/update-models.yml) | Regenerates `js/models-snapshot.js` from the Supported AI models docs page, commits it if the list changed, adds a "What's new" entry, and redeploys Pages. |
| [`docs-watch.yml`](.github/workflows/docs-watch.yml) | Compares the managed settings reference with `docs-baseline/enterprise-managed-settings.md`. When it changes, opens a `docs-change` issue with the diff and assigns it to the Copilot coding agent, which opens a PR. The baseline keeps the client support table's Supported/Not supported labels, so support changes appear in the diff and the issue asks Copilot to update `CLIENT_SUPPORT`. |

Both can also be run manually from the **Actions** tab.

### What's new

Returning visitors see a dismissible **What's new** banner listing changes since their last visit, and recently changed steps and settings show a **New** badge for 30 days. Entries live in [`js/whats-new.js`](js/whats-new.js): the model workflow adds them automatically, and new or changed settings should add one by hand (the docs-watch issue asks Copilot to).

To let `docs-watch.yml` assign issues to Copilot, add a repository secret named `COPILOT_ASSIGN_TOKEN` containing a fine-grained personal access token for this repository with read and write access to **Issues**, **Pull requests**, **Contents**, and **Actions**, and read access to **Metadata**. Without it, the issue is still opened and you can assign Copilot manually.

To check the token after adding or rotating it, run `gh workflow run docs-watch.yml -f check_token=true`. This confirms Copilot can be assigned without opening an issue.
