# Production Foundation & Storage Policy

## Deployment & Routing (One Repo, One Origin)

- **Frontend**: Next.js App Router (`src/app/`) built by Vercel.
- **Backend**: Express TypeScript app (`app/expressApp.ts`), exposed on Vercel via `api/index.ts` and rewritten from `/api/:path*` in `vercel.json`. Unmatched `/api/*` routes return JSON `404` and cannot fall through to Next.js pages.
- **Local launch**: `npm start` (or `npm run dev`) runs both Express and Next.js in one Node.js process on `http://127.0.0.1:4177`.

## Supabase Postgres & Owner Access

- **Runtime (`DATABASE_URL`)**: Restricted Postgres runtime role (`fillings_runtime`) over Supabase’s transaction pooler (`:6543`, SSL).
- **Migrations (`DIRECT_URL`)**: Privileged direct connection (`:5432`, SSL) used only by `npm run migrate` (`scripts/migrate.ts`), omitted from deployed Vercel runtime variables.
- **RLS & Role Setup**: `db/migrations/001_foundation.sql` creates `fillings_runtime` (without password), grants only `USAGE` on `public`, `SELECT/INSERT/UPDATE/DELETE` on `auth_login_attempts`, and `SELECT` on `storage_objects`, enables RLS on all tables, revokes `anon`/`authenticated` access, and adds explicit `TO fillings_runtime` RLS policies. Activate login with a rotated password directly in Supabase SQL Editor:
  ```sql
  ALTER ROLE fillings_runtime WITH LOGIN PASSWORD 'YOUR_ROTATED_RUNTIME_PASSWORD';
  ```
- **Verify RLS & Role Access (in Supabase SQL Editor)**:
  ```sql
  SET ROLE fillings_runtime;
  SELECT COUNT(*) FROM auth_login_attempts;
  SELECT COUNT(*) FROM storage_objects;
  RESET ROLE;
  ```
- **Owner Auth**: Single-owner login (`POST /api/auth/login`), logout (`POST /api/auth/logout`), `HttpOnly` HMAC-signed expiring cookies (`12h`), Next.js middleware (`src/middleware.ts`), Express `requireOwner` guard on `/api/dashboard` (both live and preview), and cross-instance rate limiting in `auth_login_attempts`.

## Supabase Free-Tier Storage & Retention

- **Verified quotas**: **500 MB** Postgres database per active project (2 GB disk allocation; read-only at 95% disk) and **1 GB** private Supabase Storage (**50 MB** max per file).
- **Capacity estimate & assumptions**:
  - At ~100 orders/day (~3,000 bills and ~9,000 item lines/month), compact integer-paise rows + indexes grow **~2–4 MB/month** (~25–50 MB/year), staying well below 500 MB.
  - Raw PDFs, scanned receipts, and menu/expense photos stay out of Postgres in private Supabase Storage; at ~30–70 MB/month, 1 GB fills in ~14–30 months if unpruned.
- **Monitoring & retention**:
  - Dashboard measures `pg_database_size(current_database())` vs 500 MB and sums tracked `storage_objects.byte_size` vs 1 GB (labeled as an estimate), alerting in **Items Needing Attention** at **75%** and **90%**.
  - Financial records remain in Postgres indefinitely. Original file archival/deletion requires an explicit owner decision; upload and retention automation belong to their own future feature.
