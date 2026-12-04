# Feature ownership

Create the active feature folder here on its first implementation. Use the paths in [the module map](../../docs/MODULES.md). At the skeleton stage this directory holds only this index.

Keep a feature's routes, queries and views together. Extract a shared function only when a second caller actually needs it. Register real routes in app/server.js. The same Node process owns HTTP, local assets, feature code and SQLite access.
