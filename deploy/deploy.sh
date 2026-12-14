#!/usr/bin/env bash
# ShopSift deploy script — one-command deploy to your server
#
# Usage (from your local machine, in the repo root):
#   ./deploy/deploy.sh
#
# Or copy to the server and run:
#   chmod +x deploy.sh
#   sudo ./deploy.sh
#
# Prerequisites on the server:
#   - Node.js 20+ (or 18+)
#   - pnpm
#   - Caddy (for HTTPS + reverse proxy)
#   - Git (to pull latest code)
#
# What this does:
#   1. Pulls latest main branch
#   2. Installs dependencies
#   3. Builds the backoffice SPA
#   4. Sets correct file permissions
#   5. Reloads Caddy (if Caddyfile changed)

set -euo pipefail

# ─── Configuration ──────────────────────────────────────────────────────────
REPO_DIR="/var/www/shopsift"
BACKOFFICE_DIR="$REPO_DIR/backoffice"
CADDYFILE="/etc/caddy/Caddyfile"
DOMAIN="shopsift.bedem.ch"

# ─── Colors ─────────────────────────────────────────────────────────────────
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log()  { echo -e "${GREEN}[deploy]${NC} $*"; }
warn() { echo -e "${YELLOW}[deploy]${NC} $*"; }
fail() { echo -e "${RED}[deploy]${NC} $*" >&2; exit 1; }

# ─── Pre-flight checks ─────────────────────────────────────────────────────
command -v pnpm    >/dev/null 2>&1 || fail "pnpm not found. Install: npm install -g pnpm"
command -v git     >/dev/null 2>&1 || fail "git not found"
command -v caddy   >/dev/null 2>&1 || warn "caddy not found (HTTPS won't auto-reload)"

# ─── Step 1: Pull latest code ───────────────────────────────────────────────
log "Pulling latest from main branch..."
cd "$REPO_DIR"
if [ ! -d .git ]; then
    warn "Not a git repo. Cloning from origin..."
    git clone git@github.com:<your-org>/shopsift.git "$REPO_DIR"
    cd "$REPO_DIR"
fi
git fetch origin main
git reset --hard origin/main
log "Latest code checked out."

# ─── Step 2: Install dependencies ───────────────────────────────────────────
log "Installing dependencies..."
pnpm install --frozen-lockfile
log "Dependencies installed."

# ─── Step 3: Build backoffice ───────────────────────────────────────────────
log "Building backoffice SPA..."
if [ -f "$BACKOFFICE_DIR/.env.production" ]; then
    cp "$BACKOFFICE_DIR/.env.production" "$BACKOFFICE_DIR/.env"
fi
cd "$BACKOFFICE_DIR"
pnpm build
log "Build complete → $BACKOFFICE_DIR/dist"

# ─── Step 4: Set permissions ────────────────────────────────────────────────
log "Setting file permissions..."
chown -R www-data:www-data "$REPO_DIR"
chmod -R 755 "$REPO_DIR"
chmod -R 644 "$REPO_DIR/backoffice/dist"
chmod +x "$REPO_DIR/backoffice/dist"/*.sh 2>/dev/null || true
log "Permissions set."

# ─── Step 5: Verify Caddyfile ───────────────────────────────────────────────
DEPLOY_CADDYFILE="$REPO_DIR/deploy/Caddyfile"
if [ -f "$DEPLOY_CADDYFILE" ]; then
    if ! diff -q "$DEPLOY_CADDYFILE" "$CADDYFILE" >/dev/null 2>&1; then
        warn "Caddyfile changed — deploying new config..."
        cp "$DEPLOY_CADDYFILE" "$CADDYFILE"
        if command -v caddy >/dev/null 2>&1; then
            sudo caddy validate --config "$CADDYFILE" || fail "Caddyfile validation failed"
        fi
        if command -v systemctl >/dev/null 2>&1; then
            sudo systemctl reload caddy 2>/dev/null || warn "Could not reload Caddy (may need sudo)"
        fi
        log "Caddy config updated and reloaded."
    else
        log "Caddyfile unchanged."
    fi
fi

# ─── Done ───────────────────────────────────────────────────────────────────
log "✅ Deploy complete!"
log "    Visit: https://$DOMAIN"
log "    Logs:  sudo journalctl -u caddy -f"
