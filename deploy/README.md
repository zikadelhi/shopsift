# ShopSift — Server Deployment Guide

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                     Your Linux Server                           │
│                                                                 │
│  shopsift.bedem.ch (DNS A record → your server IP)             │
│       │                                                         │
│       ▼                                                         │
│  ┌──────────┐                                                   │
│  │  Caddy   │  ← HTTPS (Let's Encrypt, auto-renew)             │
│  │  :443    │                                                   │
│  └────┬─────┘                                                   │
│       │                                                         │
│       │  serves static files                                    │
│       ▼                                                         │
│  /var/www/shopsift/backoffice/dist   ← Built SPA (Vite/React)  │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│                    Supabase Cloud (EU)                          │
│                                                                 │
│  ┌──────────────┐  ┌───────────────┐  ┌────────────────────┐   │
│  │  Postgres DB  │  │ Edge Functions│  │    Auth / Storage  │   │
│  │  (500MB free) │  │  (Deno/TS)    │  │                    │   │
│  └──────────────┘  └───────────────┘  └────────────────────┘   │
│                                                                 │
│  Extension calls these directly via VITE_SUPABASE_URL           │
│  (no proxy needed on your server)                               │
└─────────────────────────────────────────────────────────────────┘
```

**What runs on your server:**
- **Caddy** — HTTPS reverse proxy + static file server
- **Backoffice SPA** — React admin dashboard (built, static files)

**What runs on Supabase cloud:**
- Postgres database, Edge Functions, Auth, Storage
- AI model proxy (cloud API via LLM_BASE_URL)

---

## Prerequisites

| Item | Requirement |
|---|---|
| Server | Linux (Debian/Ubuntu recommended), 16 GB RAM, 1 TB disk |
| Domain | `shopsift.bedem.ch` pointing to your server IP (A record) |
| SSH access | Root or sudo access to the server |
| Supabase account | Free tier (500 MB DB) is enough for MVP |

---

## Step 1: One-Time Server Setup

Run this script **once** on your server:

```bash
# SSH into your server
ssh user@your-server-ip

# Run the setup script (installs Caddy, Node.js 20, pnpm, Git, UFW)
curl -O https://raw.githubusercontent.com/<your-org>/shopsift/main/deploy/setup-server.sh
sudo bash setup-server.sh
```

Or install manually:
```bash
# Caddy
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
apt-get update && apt-get install caddy

# Node.js 20
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs

# pnpm
corepack enable

# Git
apt-get install -y git
```

---

## Step 2: Deploy the Code

```bash
# SSH into your server
ssh user@your-server-ip

# Clone the repository
git clone git@github.com:<your-org>/shopsift.git /var/www/shopsift
cd /var/www/shopsift

# Set up environment variables
cp deploy/.env.production backoffice/.env.production
# Edit backoffice/.env.production with your Supabase URLs and API keys

# Build the backoffice
cd backoffice
pnpm install --frozen-lockfile
pnpm build

# Set ownership
cd ..
chown -R www-data:www-data /var/www/shopsift
chmod -R 755 /var/www/shopsift
```

---

## Step 3: Configure Caddy

```bash
# Copy the Caddyfile
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile

# Validate
sudo caddy validate --config /etc/caddy/Caddyfile

# Restart
sudo systemctl restart caddy
```

---

## Step 4: Configure DNS

Point your domain to the server:

```
Type   Name              Value
A      shopsift          <your-server-ip>
```

Caddy will automatically request and install a Let's Encrypt SSL certificate.

---

## Step 5: Verify

```bash
# Check Caddy is running
sudo systemctl status caddy

# Check HTTPS is working
curl -I https://shopsift.bedem.ch

# Check the backoffice loads
curl -s https://shopsift.bedem.ch | head -5
```

Visit `https://shopsift.bedem.ch` in your browser.

---

## Step 6: Subsequent Deploys

```bash
# Option A: Manual deploy on the server
cd /var/www/shopsift
git pull origin main
cd backoffice
pnpm build
chown -R www-data:www-data /var/www/shopsift

# Option B: Use the deploy script
./deploy/deploy.sh   # from your local machine (needs SSH access to server)
```

---

## Maintenance

```bash
# View Caddy logs
sudo journalctl -u caddy -f

# Renew SSL manually (usually automatic)
sudo caddy reload

# Disk usage
df -h /var/www/shopsift

# Clean old builds (keep last 3)
cd /var/www/shopsift/backoffice
find dist -maxdepth 0 -type d -exec rm -rf {} + 2>/dev/null || true
```

---

## Resource Usage (ShopSift Only)

| Resource | Usage |
|---|---|
| RAM | ~50 MB (Caddy + static files) |
| CPU | Negligible (static file serving) |
| Disk | ~200 MB (code + build artifacts) |
| Network | Low bandwidth (SPA is ~2-5 MB gzipped) |

Your server has plenty of headroom for other apps.

---

## Troubleshooting

| Problem | Solution |
|---|---|
| 403 Forbidden on SPA routes | Check `root` path in Caddyfile matches `dist/` location |
| SSL certificate not issued | Check DNS A record propagates; ensure port 443 is open |
| Backoffice shows blank page | Check browser console; verify `try_files` is in Caddyfile |
| Caddy won't start | Run `sudo caddy validate` to check config syntax |
| 502 Bad Gateway | (If you add a backend proxy) Check the proxy is running |
