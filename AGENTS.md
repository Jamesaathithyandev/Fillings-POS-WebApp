# Fillings Cafe workspace rules

- Resume from docs/STATUS.md. Use docs/MODULES.md to locate only the named feature. Read that feature's brief and relevant source. Skip broad scans, old projects, generated files and historical chats.
- Work on one named feature per instruction. A roadmap entry does not authorise implementation. Finish at owner review, record outstanding gaps and wait for explicit acceptance before moving on. Carry feedback into the same feature.
- Keep one locally served web app, one Node process and one SQLite database. Use a single owner role. Exclude QR menus and external service APIs. Local files, locally bundled assets and local parsing are the integration paths.
- Treat missing requirements, samples and business data as unknown. Use an explicit unavailable state or ask one focused question if the gap blocks the current task. Preserve unrelated work and the old POS.
- Prefer the smallest change that completes the requested behaviour. Skip unrelated cleanup, generated scaffolds, new dependencies, extra planning documents, agent delegation and whole-repo reviews by default.
- Leave every manually checkable behaviour for the owner. Do not run or add automatic tests for those behaviours, browser checks, screenshot loops, test suites or CI. Only use a narrow automated test when essential and the owner cannot verify that condition manually at all. Explain the exact condition and why manual checking is impossible. Missing data or convenience never qualifies.
- End with changed files, a short manual check, unresolved dependencies and the single next action. Update STATUS only when the state changes. Record owner acceptance only after the owner gives it.
