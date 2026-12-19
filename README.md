<p align="center"><a href="https://www.cybermindcli.info/"><img src="frontend/public/codic/logo.svg" width="80" alt="Codic"></a></p>

<h1 align="center">Codeva &amp; Codic</h1>
<p align="center">Compare answers on the web. Review changes in a local project. Bring sources and writing tools into Chrome.</p>

<p align="center">
  <a href="https://github.com/codevaaa/cybercli-chat/actions/workflows/codic-desktop.yml"><img alt="Latest desktop checks on main" src="https://github.com/codevaaa/cybercli-chat/actions/workflows/codic-desktop.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/codevaaa/cybercli-chat/commits/main"><img alt="Latest commit" src="https://img.shields.io/github/last-commit/codevaaa/cybercli-chat/main?color=e4875e"></a>
  <a href="https://www.cybermindcli.info/chrome-extension"><img alt="Chrome extension version" src="https://img.shields.io/github/package-json/v/codevaaa/cybercli-chat?filename=chrome-extension%2Fpackage.json&amp;label=Chrome&amp;color=e4875e"></a>
</p>

<p align="center"><a href="https://www.cybermindcli.info/">Website</a> · <a href="https://www.cybermindcli.info/codic">Codic desktop</a> · <a href="https://www.cybermindcli.info/docs">Documentation</a> · <a href="https://www.cybermindcli.info/status">Service status</a> · <a href="https://www.cybermindcli.info/help">Help</a></p>

[![Interactive Codeva homepage with a retro computer and Chat, Code and Browse modes](docs/codic/home.png)](https://www.cybermindcli.info/)

## Choose a workspace

| Product | What to try | Source |
| --- | --- | --- |
| [Codeva Chat](https://www.cybermindcli.info/chat) | Compare perspectives in Council Mode, keep project conversations together and continue by voice. | [React web app](frontend/) |
| [Codic desktop](https://www.cybermindcli.info/codic) | Open a local folder, ask for a plan, inspect file changes and review agent approvals. | [Electron workbench](codic/desktop/) |
| [Codic for Chrome](https://www.cybermindcli.info/chrome-extension) | Compare selected sources or edit a passage with a reviewed diff and undo. | [Manifest V3 extension](chrome-extension/) |
| [Developer playground](https://www.cybermindcli.info/playground) | Select a model, test a prompt and inspect the result. Available models depend on server configuration and account access. | [API and model routing](backend/) |
| MrCodevaa Studio | Draft requirements, review a task list and hand a selected task to an editor project. | [Code-OSS integration](editors/) |

**Codic 0.2.9 Public Preview** · [Choose your platform](https://www.cybermindcli.info/codic#codic-preview) · [GitHub downloads](https://github.com/codevaaa/cybercli-chat/releases/tag/codic-preview-0.2.9) · [Checksums and recovery](docs/codic/releases.md) · [Release checklist and 60 improvements](docs/codic/upgrade-roadmap.md)

Windows x64, Mac Intel and Apple silicon, and Linux x64 builds are available for testing. Preview installers are unsigned. Mac images are not notarized. Keep operating system protections enabled. Signed automatic updates are still on hold.

## Start locally

Use Node.js 24, npm, Git and a MongoDB instance. The web account flow also uses Supabase. Use a test project for local development. Start in the repository root with [Codic.code-workspace](Codic.code-workspace) or your preferred editor.

```sh
git clone https://github.com/codevaaa/cybercli-chat.git
cd cybercli-chat
git submodule update --init -- cybercoder
npm ci --prefix backend
npm ci --prefix frontend
npm ci --prefix codic/desktop
npm ci --prefix chrome-extension
```

1. Copy [the server example](backend/.env.example) to `backend/.env` only if the file is absent. Configure the database, Supabase, allowed origins and at least one provider that your account can access.
2. Set the web API URL and public Supabase configuration using [the web example](frontend/.env.example) and [the desktop example](codic/desktop/.env.example). Keep service credentials, model keys and signing material out of client bundles. Anything prefixed with `VITE_` may be exposed to users.
3. Run each desired client in a separate terminal. The desktop prebuild applies the checked-in runtime patch to the pinned CyberCoder checkout.

| Process | Run from the repository root |
| --- | --- |
| Express API | `npm run dev --prefix backend` |
| Web development server | `npm run dev --prefix frontend` |
| Electron desktop | `npm run dev --prefix codic/desktop` |
| Browser extension | `npm run build --prefix chrome-extension`, then load the folder in Chrome developer mode |

The browser extension targets the hosted service by default. [Manual install and permissions](chrome-extension/README.md) · [Account handoff and revocation](docs/codic/device-sessions.md) · [Computer use on Windows](docs/codic/computer-use.md)

## Verify a change

<details open>
<summary>Web and API</summary>

```sh
npm run build --prefix backend
npm test --prefix frontend -- --maxWorkers=2
npm run build --prefix frontend
cd backend
node --experimental-test-module-mocks --test --test-concurrency=1 scripts/verify-codic-stack.test.js src/routes/codic.routes.test.js
```

The API integration tests use a temporary MongoDB instance. The public page test runs from `frontend` with `node scripts/verify-public-pages.mjs` and requires the desktop Playwright dependency and a supported browser.

</details>

<details>
<summary>Desktop and browser</summary>

```sh
npm run typecheck --prefix codic/desktop
npm test --prefix codic/desktop -- --maxWorkers=2
npm run build --prefix codic/desktop
npm test --prefix chrome-extension
npm run test:browser --prefix chrome-extension
npm run test:auth --prefix chrome-extension
```

Run `node scripts/verify-auth-resume.mjs` from `codic/desktop` for the local Electron sign-in walkthrough. This uses a test identity service. For browser packaging, `npm run package --prefix chrome-extension` needs Python 3 and generates a ZIP and SHA-256 file.

</details>

## Deployment and support

The website deploys through Vercel and the [API configuration](backend/render.yaml) targets Render. Check the [service page](https://www.cybermindcli.info/status) and verify an actual request before enabling automatic model selection. A catalog response alone does not establish inference availability.

Use [responsible disclosure](https://www.cybermindcli.info/responsible-disclosure-policy) for security reports. Remove passwords, session tokens, customer data and private project paths from diagnostics.

## License

MIT for original repository code. Bundled components and external projects retain their own licenses and notices.
