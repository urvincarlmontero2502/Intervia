# Intervia

Intervia is a vanilla HTML/CSS/JavaScript marketplace with an Express API on Render and Supabase for Auth, PostgreSQL, and Realtime. The browser uses the Supabase anon key only for authenticated Realtime subscriptions; all database reads and writes go through the API. Never expose the Supabase service-role key in frontend code.

## Requirements

- Node.js 20 or newer
- A Supabase project
- A Render account for the API and a Vercel account for the static frontend

## Supabase setup

1. Run `supabase/schema.sql` in the Supabase SQL Editor. It creates the profile trigger for Supabase Auth, marketplace tables, database functions, row-level policies, and enables Realtime updates for orders.
2. Register `testfarmer1`, `testfarmer2`, and `testfarmer3` as farmer accounts, then run `supabase/schema.sql` again to seed the sample produce listings.
3. Email-based sign-up follows your Supabase email-confirmation setting. Username-based sign-up does not use email or SMS verification.

Apply this revised schema to a fresh database. If you already installed the earlier custom-password schema, migrate or reset it first; its accounts are not automatically converted to Supabase Auth users.

Usernames are case-insensitive and allow 3–24 letters, numbers, or underscores. Username accounts authenticate through Supabase Auth using a non-deliverable internal alias; the alias is not shown as the user's email in Intervia. There is no email/SMS password recovery for these accounts. A lost password requires an administrator reset.

### GitHub database deployments

The Supabase GitHub integration applies SQL files in `supabase/migrations/` when changes reach the configured production branch; it does not automatically run `supabase/schema.sql`. Use a timestamped migration for each future database change. Existing-project migrations add the profile photo column (`20261216140000_add_avatar_url.sql`), username authentication (`20261216140500_username_auth.sql`), and the OAuth profile-setup flag (`20261216141000_add_role_setup_required.sql`). Connect the integration from **Project Settings → Integrations → GitHub Integration**, choose this repository, set the working directory to `.`, and enable production deployments from `main`.

For an existing project, have the project owner verify its current schema and migration history before enabling production deployments. Do not turn the full bootstrap `schema.sql` into a new migration for a database that already contains these tables.

### Product image uploads

Create a Supabase Storage bucket named `product_uploads` with **Public bucket** enabled, a **5 MB** file-size limit, and MIME types limited to `image/jpeg`, `image/png`, and `image/webp`. Leave object versioning off. Images are public to read so product listings and profile photos can display them; product uploads require an authenticated farmer account, while profile-photo uploads require the authenticated user to own the profile.

The optional catalog seed at the end of `supabase/schema.sql` adds 15 sample products, five each for `testfarmer1`, `testfarmer2`, and `testfarmer3`. Register those usernames with the Farmer role before running the schema; the seed is idempotent.

### Enable Google sign-in

For an existing database, apply both migration files in timestamp order. If GitHub integration is not configured, run them in the Supabase SQL Editor. Run `supabase/schema.sql` only for a fresh database or to apply its optional catalog seed.

1. In Supabase, open **Authentication → Sign In / Providers → Google** and enable Google. Add the Google OAuth Client ID and Client Secret from Google Cloud; Supabase shows the callback URL to add under the Google OAuth client's authorized redirect URIs.
2. In Google Cloud, add your site origins (local `http://localhost:5500` and `https://intervialocal.vercel.app`) as authorized JavaScript origins.
3. In Supabase **Authentication → URL Configuration**, set the production Site URL and allow `http://localhost:5500/index.html` and `https://intervialocal.vercel.app/index.html` as redirect URLs.

Returning Google and Facebook users can sign in from the login form. New social accounts should use the sign-up form, where the selected account type and required phone number are applied during first-time profile setup.

### Enable Facebook sign-in

1. Create a Meta developer app and add the Facebook Login product. In Supabase, open **Authentication → Sign In / Providers → Facebook**, enable it, and enter the Meta App ID and App Secret.
2. Copy the callback URL shown by Supabase into the Facebook Login product's **Valid OAuth Redirect URIs**. Configure the Meta app domains and privacy policy URL as required by Meta before making the app public.
3. In Supabase **Authentication → URL Configuration**, set the production Site URL and allow `http://localhost:5500/index.html` and `https://intervialocal.vercel.app/index.html` as redirect URLs.

Facebook and Google sign-out use the app's existing **Logout** action.

## Run locally

Copy `backend/.env.example` to `backend/.env`. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and a separate random `WEBHOOK_SECRET`. Set `HAPI_APP_IDENTIFIER` to the Base64 encoding of `application-name:email-address` to enable regional food prices. The service-role key and HAPI identifier stay in the backend environment only.

Set the public values in `frontend-config.js`:

```js
window.INTERVIA_API_BASE_URL = 'http://localhost:5000/api'
window.INTERVIA_SUPABASE_URL = 'https://your-project.supabase.co'
window.INTERVIA_SUPABASE_ANON_KEY = 'your-supabase-anon-key'
```

In one terminal, start the API:

```powershell
cd backend
Copy-Item .env.example .env
npm install
npm run dev
```

In a second terminal at the repository root, serve the static frontend:

```powershell
python -m http.server 5500
```

Open `http://localhost:5500`. The API allows this local origin by default.

## Deploy

### Frontend on Vercel

Import the repository into Vercel as a static site, using the repository root as the project root and no build command. Before deploying, set `frontend-config.js` to the Render API URL (`https://<render-service>/api`), your Supabase project URL, and the Supabase anon/publishable key. These frontend values are public; do not put the service-role key here.

### API on Render

Create a Web Service from this repository:

- **Root Directory:** `backend`
- **Build Command:** `npm install`
- **Start Command:** `npm start`

Set these Render environment variables:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `WEBHOOK_SECRET` (use a long, unique random value)
- `FRONTEND_ORIGIN` (the Vercel site origin, e.g. `https://your-site.vercel.app`; comma-separate any additional allowed origins)
- `HAPI_APP_IDENTIFIER` (Base64 encoding of `application-name:email-address`; required for HDX HAPI market prices)

Render supplies `PORT`. The API health check is `GET /api/health`.

## Order status updates

For Supabase Database Webhooks, listen for `UPDATE` events on `public.orders` and send them to `POST https://<render-service>/webhooks/order-status`. Configure the request header `x-webhook-secret` with the same value as Render's `WEBHOOK_SECRET`. Internal seller status changes are logged by the database function; the webhook's unique notification key makes duplicate events safe.

Customer order updates are delivered through Supabase Realtime, not polling. The schema adds `public.orders` to the `supabase_realtime` publication and limits authenticated row visibility to the order's customer or farmer.

Each checkout has a shared `checkout_id` returned as `orderId`; its product rows remain individually manageable by their respective farmers.
