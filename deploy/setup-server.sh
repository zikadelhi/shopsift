#!/usr/bin/env bash
# Server setup script — run ONCE on your fresh Linux server
# Run as: sudo bash setup-server.sh
#
# Installs: Caddy, Node.js 20, pnpm, Git, UFW firewall

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log()  { echo -e "${GREEN}[setup]${NC} $*"; }
warn() { echo -e "${YELLOW}[setup]${NC} $*"; }
fail() { echo -e "${RED}[setup]${NC} $*" >&2; exit 1; }

# Must be root
[ "$(id -u)" -eq 0 ] || fail "Run with sudo: sudo bash $0"

# ─── 1. Update system ───────────────────────────────────────────────────────
log "Updating system packages..."
apt-get update -y
apt-get upgrade -y

# ─── 2. Install prerequisites ───────────────────────────────────────────────
log "Installing prerequisites..."
apt-get install -y \
    curl wget git unzip socat \
    build-essential

# ─── 3. Install Caddy (latest) ──────────────────────────────────────────────
log "Installing Caddy..."
if ! command -v caddy &>/dev/null; then
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -y
    apt-get install -y caddy
    log "Caddy installed: $(caddy version)"
else
    warn "Caddy already installed: $(caddy version)"
fi

# ─── 4. Install Node.js 20 (LTS) ────────────────────────────────────────────
log "Installing Node.js 20..."
if ! command -v node &>/dev/null || node -v | grep -qv '^v20'; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
    log "Node.js installed: $(node -v)"
else
    warn "Node.js already installed: $(node -v)"
fi

# ─── 5. Install pnpm ────────────────────────────────────────────────────────
log "Installing pnpm..."
if ! command -v pnpm &>/dev/null; then
    corepack enable
    corepack prepare pnpm@latest --activate
    pnpm --version
    log "pnpm installed: $(pnpm --version)"
else
    warn "pnpm already installed: $(pnpm --version)"
fi

# ─── 6. Create app user and directory structure ─────────────────────────────
log "Creating app directory structure..."
mkdir -p /var/www/shopsift
mkdir -p /var/www/shopsift/backoffice/dist
mkdir -p /var/www/shopsift/backend

# ─── 7. Configure UFW firewall ──────────────────────────────────────────────
log "Configuring firewall..."
ufw_allow() { ufw allow "$1" >/dev/null 2>&1 || true; }

ufw_allow OpenSSH
ufw_allow 80/tcp    # HTTP
ufw_allow 443/tcp   # HTTPS

# Only enable if not already enabled
if ufw status | grep -q "inactive"; then
    warn "Firewall is inactive. Enable when ready: sudo ufw enable"
    warn "Make sure SSH is allowed first!"
else
    log "Firewall active."
fi

# ─── 8. Enable Caddy auto-start ─────────────────────────────────────────────
log "Enabling Caddy service..."
systemctl enable caddy
systemctl restart caddy

# ─── 9. Summary ─────────────────────────────────────────────────────────────
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
log "✅ Server setup complete!"
echo ""
echo "Next steps:"
echo "  1. Push your code to GitHub"
echo "  2. Clone the repo: git clone git@github.com:<org>/shopsift.git /var/www/shopsift"
echo "  3. Configure .env.production (see deploy/.env.production)"
echo "  4. Copy deploy/Caddyfile to /etc/caddy/Caddyfile"
echo "  5. Build: cd /var/www/shopsift/backoffice && pnpm build"
echo "  6. Set ownership: chown -R www-data:www-data /var/www/shopsift"
echo "  7. Point DNS: shopsift.bedem.ch → your-server-ip"
echo "  8. Visit https://shopsift.bedem.ch (Caddy auto-getificates)"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
