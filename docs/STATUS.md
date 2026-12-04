# Current state

| Area | State |
| --- | --- |
| Foundation | GitHub `main` (`Jamesaathithyandev/Fillings-POS-WebApp`). Next.js (`src/app/`), Express (`backend/` + `api/index.ts` + `vercel.json`), pooled Postgres runtime, single-owner auth, and `001_foundation.sql` + `002_menu.sql` migrations are in repository. |
| Active feature | Menu Management (`backend/modules/menu/`, `src/app/menu/page.tsx`, `src/components/MenuClient.tsx`, `db/migrations/002_menu.sql`). **Ready for owner review.** |
| Migration status | `002_menu.sql` is ready in repo; **not yet applied** to Supabase (run `npm run migrate` with `DIRECT_URL`). |
| Next feature | Counter Billing (`sales/`) and all other features remain queued. See MODULES.md. |
| Verification | Typecheck and Next.js + Express production build verified. Browser/workflow checks for `/menu` and Preview demo isolation pending owner review. |
| Acceptance | **Dashboard** approved by owner (visual/auth/preview); real-data verification pending. **Menu Management** pending owner review. |

## Manual foundation & Menu check

- **Local**: Run `npm start` from the project root and open `http://127.0.0.1:4177` (stop with Ctrl+C).
- **Migrations**: Run `npm run migrate` with `DIRECT_URL` set locally.
- **Preview demo seed**: Set `ALLOW_DEMO_SEED=true` and `DIRECT_URL=<PREVIEW_DB_URL>`, then run `npm run seed:demo` (never run against Production).

## Resume

Wait for explicit owner acceptance of **Menu Management** before starting Counter Billing (`sales/`).
