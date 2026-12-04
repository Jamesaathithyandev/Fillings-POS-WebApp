# Current state

| Area | State |
| --- | --- |
| Foundation | Migrated to GitHub/Vercel/Supabase Postgres foundation: Next.js UI (`src/app/`), Express API (`api/index.ts` on Vercel, `app/server.ts` locally), pooled Postgres runtime (`DATABASE_URL`), privileged migration script (`DIRECT_URL` + `db/migrations/001_foundation.sql`), and single-owner auth + cross-instance rate limiting. |
| Active feature | Dashboard (`app/modules/dashboard/`, `src/app/page.tsx`, `src/components/DashboardClient.tsx`). **Ready for owner review.** |
| Next feature | Queued. Wait for explicit owner acceptance of Dashboard before starting another module. |
| All other features | Queued. See MODULES.md. |
| Verification | Typecheck and Next.js + Express production build verified. Browser, login, and live Postgres checks pending owner review. |
| Acceptance | Dashboard pending owner review. No business feature accepted. |

## Manual foundation & Dashboard check

- **Local**: Run `npm start` from the project root and open `http://127.0.0.1:4177` (stop with Ctrl+C).
- **Production**: Deploy to Vercel with `DATABASE_URL`, `OWNER_EMAIL`, `OWNER_PASSWORD_HASH`, and `SESSION_SECRET` configured; run `npm run migrate` once with `DIRECT_URL` set locally/CI.

## Resume

Dashboard stays at **Ready for owner review**. Record owner acceptance only after explicit owner approval.
