# Fillings Web POS App

A local-first modular monolith for Fillings Cafe. This delivery is a runnable shell with an empty SQLite database created on first start.

## Run locally

Use Node.js 24 or later. From this folder run `npm start` and open http://127.0.0.1:4177. No package installation or build is needed. Stop with Ctrl+C. Runtime files are private under `var/`. Use the shell only with an empty development database until owner authentication is implemented.

## Open in Antigravity

Open this entire folder as the workspace. Paste [the first instruction](FIRST-PROMPT.md) when ready. The root AGENTS.md is the workspace rule file. No global Antigravity settings are needed.

- [Current state and next action](docs/STATUS.md)
- [Module map and agreed scope](docs/MODULES.md)
- [Dashboard brief for the first discussion](docs/DASHBOARD.md)
- [Design sources](references/DESIGN.md)

## Architecture

`app/server.js` starts the single loopback HTTP listener and explicitly lists public paths. `app/shell/` holds the landing page and shared design tokens. `app/database.js` opens the only SQLite file. Build feature code under `app/modules/` as approved. Keep documents, reference images, uploads and database files outside public routes. Add versioned migrations alongside the first feature that actually needs a schema. No feature tables, sample records, auth flow or business endpoints ship in this skeleton.
