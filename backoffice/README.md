# ShopSift Backoffice Portal

Admin dashboard for monitoring ShopSift extension metrics, parse health, and alerts.

## Features

- **Dashboard**: Overview of key metrics (parse success rate, active stores, search volume, alerts)
- **Parse Health**: Parse success rates and duration percentiles (p50/p90/p99) by store
- **Store Stats**: Daily active users, panel opens, and search volume by store
- **Alerts**: Active and historical alerts with acknowledge functionality
- **Settings**: Dashboard configuration and environment info

## Setup

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```

2. Update environment variables:
   - `VITE_SUPABASE_URL`: Your Supabase project URL
   - `VITE_SUPABASE_ANON_KEY`: Supabase anon key (for auth)
   - `VITE_BACKOFFICE_ADMIN_SECRET`: Secret for dashboard API auth

3. Install dependencies:
   ```bash
   pnpm install
   ```

4. Start development server:
   ```bash
   pnpm dev
   ```

5. Open http://localhost:3001 in your browser

## Build for Production

```bash
pnpm build
```

Output will be in `dist/` directory.

## Deployment to gajba

1. Build the project:
   ```bash
   pnpm build
   ```

2. Copy dist to nginx root:
   ```bash
   sudo cp -r dist/* /var/www/backoffice/
   ```

3. Configure nginx (see `nginx.conf`)

4. Restart nginx:
   ```bash
   sudo systemctl restart nginx
   ```

5. Set up Let's Encrypt SSL:
   ```bash
   sudo certbot --nginx -d backoffice.shopsift.local
   ```

## Dashboard API

The backoffice communicates with the Supabase Edge Function at `/functions/v1/dashboard/`.

### Endpoints

- `GET /parse-health` — Parse health data (last 90 days)
- `GET /store-stats` — Store usage stats (last 90 days)
- `GET /alerts` — Active and recent alerts
- `POST /alerts/ack` — Acknowledge an alert
- `GET /config` — Dashboard configuration

### Authentication

Include `x-admin-secret` header with the value from `VITE_BACKOFFICE_ADMIN_SECRET`.

## Architecture

- **Frontend**: React 18 + Vite + Tailwind CSS + Recharts
- **Auth**: Supabase Auth (admin users)
- **Data**: Supabase REST API → Materialized views
- **Deployment**: Nginx static file serving
