#!/usr/bin/env bash
# KaylixSoft AuthShield — Commercial One-File macOS & Linux Setup Installer
set -euo pipefail

INSTALL_DIR="${1:-/opt/kaylixsoft/authshield}"
PORT="${PORT:-3000}"
LICENSE_TIER="${LICENSE_TIER:-Standard}"
SOURCE_DIR="$(pwd)"

echo "=============================================================="
echo "  AuthShield by KaylixSoft — Commercial One-File Setup"
echo "  Install Directory: $INSTALL_DIR | Tier: $LICENSE_TIER"
echo "=============================================================="

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js 20+ LTS is required. Please install Node.js from https://nodejs.org"
  exit 1
fi

echo "[1/5] Node.js verified: $(node -v)"
mkdir -p "$INSTALL_DIR/data"

echo "[2/5] Copying AuthShield commercial runtime files..."
for item in package.json server.ts server src index.html vite.config.ts tsconfig.json metadata.json; do
  if [ -e "$SOURCE_DIR/$item" ]; then
    cp -R "$SOURCE_DIR/$item" "$INSTALL_DIR/"
  fi
done

echo "[3/5] Generating AES-256-GCM encryption and session secrets..."
if [ ! -f "$INSTALL_DIR/.env" ]; then
  LOG_KEY="$(openssl rand -hex 32)"
  SESS_KEY="$(openssl rand -hex 32)"
  cat > "$INSTALL_DIR/.env" <<EOF
NODE_ENV=production
PORT=$PORT
LICENSE_TIER=$LICENSE_TIER
LOG_ENCRYPTION_KEY=$LOG_KEY
SESSION_SECRET=$SESS_KEY
EOF
  chmod 600 "$INSTALL_DIR/.env"
fi

echo "[4/5] Installing production dependencies and building client..."
cd "$INSTALL_DIR"
npm install --omit=dev
npm run build

echo "[5/5] Creating launcher script..."
cat > "$INSTALL_DIR/start-authshield.sh" <<EOF
#!/usr/bin/env bash
cd "$INSTALL_DIR"
export NODE_ENV=production
exec npx tsx server.ts
EOF
chmod +x "$INSTALL_DIR/start-authshield.sh"

echo ""
echo "AuthShield by KaylixSoft setup complete!"
echo "Start the server: $INSTALL_DIR/start-authshield.sh"
echo "Dashboard URL:    http://localhost:$PORT"
