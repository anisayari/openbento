# Optional Supabase analytics

Analytics is disabled by default. Opening Settings, previewing a bento or opening the exported HTML from disk sends no analytics events.

## Set up the database

1. Install the PostgreSQL client (`psql`) and start OpenBento with `npm run dev` on your computer.
2. Select your bento and open **Settings → Analytics**. Enter the HTTPS project URL, database password and public key for your Supabase project. Use a publishable key (`sb_publishable_…`) or a legacy JWT with the `anon` role.
3. Choose **Set up or update database**. The local development server applies the SQL migrations and enables anonymous inserts for static exports. Existing page views and clicks are retained.
4. Check **Enable Analytics on Export**, then download and deploy a fresh ZIP. For an already configured project, **Save Config** updates the URL and public key without applying migrations.

Only public settings belong in the site. Never paste an administrator token, service role key or database password into a public key field. The local server saves project configuration in the ignored `.supabase-config.json` file. The database password stays in memory during the operation. A public insert policy permits fabricated events, so keep reads private and monitor Supabase usage.

## Upgrade an existing site

Run **Set up or update database** again, then re-export the site. The upgrade
applies `supabase/migrations/20261212000000_openbento_session_events.sql` to
support session metrics. Earlier events retain their original fields and
have no session metadata. The separate `supabase/analytics-exports.sql` grants
the `anon` role INSERT and adds the row-level insert policy. Both are required
on projects without automatic table grants. This setup adds no read, update
or delete policy. Check any custom policies separately.

The CLI migrations alone leave direct writes disabled on new installations.
Running them again on an existing site does not remove earlier grants or policies.

## View results

Open **Analytics** in the local development server, verify the project URL and submit your database password. The dashboard reads only the active bento’s site ID. Importing a JSON backup creates a different ID. Select the original bento to view traffic for an older deployment.

The dashboard accepts 1–365 days and reports when totals cover only the newest 10,000 events. Shorten the period when the limit is reached. The dashboard keeps your password in memory until you leave the page.

## Visitor data

On an HTTP or HTTPS site with tracking enabled, the exported page sends page views, clicks and session summaries to the Supabase REST API. It records a visitor ID in local storage when available. It also collects campaign parameters, screen and browser information, referrer origin, destination path, time on page and scroll depth. General URL queries and fragments are omitted. Account for local privacy, consent and retention requirements before enabling tracking.

## Optional Edge Functions

Developers using the separate track and admin Edge Function APIs can run `npm run analytics:supabase:init` with the Supabase CLI authenticated and `SUPABASE_PROJECT_REF` and `OPENBENTO_ANALYTICS_ADMIN_TOKEN` set in a private environment. This applies migrations and deploys both functions. Supabase supplies their built-in service role key. The admin function requires the `x-openbento-admin-token` header.

Static ZIP exports use direct REST inserts. The optional CLI installer alone leaves anonymous writes disabled. Use the local setup above to enable them.

## Test the database locally

On an empty, disposable local PostgreSQL cluster with pgcrypto available,
run `psql -X -f tests/analytics.sql` from the repository root as the local
administrator. The test creates a temporary role named `anon`, checks upgrades
and anonymous permissions, and rolls back. It requires a cluster without that
role. Never point it at a hosted project or a database containing real data.
