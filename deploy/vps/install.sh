#!/usr/bin/env bash
# Instala o UltraVision num servidor Linux (Ubuntu 22.04/24.04, Debian 12/13).
#
#   sudo bash install.sh --source /tmp/lunyx-upload --domain meu.dominio.com
#   sudo bash install.sh --source /tmp/lunyx-upload
#
# Sem --domain o portal atende em http://IP-DO-SERVIDOR
# Com --domain o Caddy emite HTTPS automatico.
set -euo pipefail

DOMAIN=""
SOURCE=""
APP_DIR="/opt/lunyx"
SERVICE_USER="lunyx"

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --source) SOURCE="${2:-}"; shift 2 ;;
    *) echo "argumento desconhecido: $1"; exit 1 ;;
  esac
done

if [ "$(id -u)" -ne 0 ]; then
  echo "rode como root: sudo bash install.sh ..."
  exit 1
fi

if [ -z "$SOURCE" ] || [ ! -d "$SOURCE/iptv-premium" ]; then
  echo "pasta de origem invalida: $SOURCE (precisa conter iptv-premium/ e lunyx-tv/)"
  exit 1
fi

TOTAL_RAM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$TOTAL_RAM_MB" -ge 6000 ]; then
  PORTAL_HEAP=4096
  PROVIDER_HEAP=4096
elif [ "$TOTAL_RAM_MB" -ge 3000 ]; then
  PORTAL_HEAP=2048
  PROVIDER_HEAP=1536
elif [ "$TOTAL_RAM_MB" -ge 1800 ]; then
  PORTAL_HEAP=1536
  PROVIDER_HEAP=1024
else
  PORTAL_HEAP=768
  PROVIDER_HEAP=512
fi

if [ "$TOTAL_RAM_MB" -lt 3000 ] && [ ! -f /swapfile ]; then
  echo "    criando swap de 2 GB"
  fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile 2>/dev/null || true
  grep -q '^/swapfile' /etc/fstab 2>/dev/null || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=30 >/dev/null 2>&1 || true
fi

echo
echo "  ULTRAVISION - instalando"
echo "  RAM: ${TOTAL_RAM_MB} MB | heap portal: ${PORTAL_HEAP} MB | heap provedor: ${PROVIDER_HEAP} MB"
echo

echo "1/9 pacotes base"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y -qq
apt-get install -y -qq curl ca-certificates gnupg rsync ufw tar apt-transport-https >/dev/null

echo "2/9 node 22"
node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
if ! command -v node >/dev/null 2>&1 || [ "$(node_major)" -lt 20 ]; then
  if curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null 2>&1; then
    apt-get install -y -qq nodejs >/dev/null 2>&1 || true
  fi
  if ! command -v node >/dev/null 2>&1 || [ "$(node_major)" -lt 20 ]; then
    rm -f /etc/apt/sources.list.d/nodesource.list
    apt-get update -y -qq
    apt-get install -y -qq nodejs >/dev/null
  fi
fi
echo "    node $(node --version)"

echo "3/9 caddy (proxy HTTPS)"
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y -qq
  apt-get install -y -qq caddy >/dev/null
fi

echo "4/9 usuario e pastas"
id -u "$SERVICE_USER" >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$SERVICE_USER"
mkdir -p "$APP_DIR"
rsync -a --delete \
  --exclude 'node_modules' --exclude 'build' --exclude '.git' \
  --exclude 'logs' --exclude '*.log' --exclude 'deploy/bin' \
  "$SOURCE/iptv-premium" "$SOURCE/lunyx-tv" "$APP_DIR/"
chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR"

echo "5/9 servicos systemd"
write_unit() {
  local name="$1" workdir="$2" envs="$3" exec_args="$4" desc="$5"
  cat > "/etc/systemd/system/$name.service" <<EOF
[Unit]
Description=$desc
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$SERVICE_USER
Group=$SERVICE_USER
WorkingDirectory=$workdir
Environment=NODE_ENV=production
$envs
ExecStart=/usr/bin/node $exec_args
Restart=always
RestartSec=3
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF
}

write_unit "lunyx-portal" "$APP_DIR/iptv-premium" \
  "Environment=PORT=8095
Environment=NODE_OPTIONS=--max-old-space-size=$PORTAL_HEAP" \
  "server.js" "UltraVision - portal"

write_unit "lunyx-provider" "$APP_DIR/lunyx-tv" \
  "Environment=PORT=8081
Environment=NODE_OPTIONS=--max-old-space-size=$PROVIDER_HEAP" \
  "server.js" "Lunyx TV - provedor Xtream/M3U"

write_unit "lunyx-proxy" "$APP_DIR/iptv-premium" \
  "Environment=PROXY_PORT=8098
Environment=PORTAL_PORT=8095
Environment=PROVIDER_PORT=8081" \
  "deploy/proxy.mjs" "UltraVision - proxy de entrada"

systemctl daemon-reload
systemctl enable --now lunyx-portal >/dev/null

echo "6/9 aguardando o portal carregar o catalogo"
ready=0
for _ in $(seq 1 180); do
  if curl -fsS --max-time 3 http://127.0.0.1:8095/api/health >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 2
done
if [ "$ready" -ne 1 ]; then
  echo "    portal nao respondeu; veja: journalctl -u lunyx-portal -n 50"
  exit 1
fi

echo "7/9 catalogo do provedor"
if [ ! -s "$APP_DIR/lunyx-tv/data/catalog.json" ]; then
  echo "    gerando (pode levar alguns minutos)"
  ( cd "$APP_DIR/lunyx-tv" && PORTAL_DIR="$APP_DIR/iptv-premium" node sync.js )
fi

systemctl enable --now lunyx-provider lunyx-proxy >/dev/null

echo "8/9 caddy"
if [ -n "$DOMAIN" ]; then
  cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8098 {
        flush_interval -1
    }
}
EOF
else
  cat > /etc/caddy/Caddyfile <<'EOF'
:80 {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8098 {
        flush_interval -1
    }
}
EOF
fi
systemctl enable caddy >/dev/null 2>&1 || true
systemctl restart caddy

echo "9/9 firewall"
ufw allow 22/tcp >/dev/null 2>&1 || true
ufw allow 80/tcp >/dev/null 2>&1 || true
ufw allow 443/tcp >/dev/null 2>&1 || true
ufw allow 443/udp >/dev/null 2>&1 || true
yes | ufw enable >/dev/null 2>&1 || true

IP=$(curl -fsS --max-time 5 https://api.ipify.org || echo "SEU-IP")
if [ -n "$DOMAIN" ]; then
  PORTAL_URL="https://$DOMAIN"
  PROVIDER_URL="https://$DOMAIN/tv"
  HEALTH_URL="https://$DOMAIN/api/health"
else
  PORTAL_URL="http://$IP"
  PROVIDER_URL="http://$IP/tv"
  HEALTH_URL="http://$IP/api/health"
fi
echo
echo "  pronto"
echo "  portal:   $PORTAL_URL"
echo "  provedor: $PROVIDER_URL"
echo "  health:   $HEALTH_URL"
echo
echo "  logs: journalctl -u lunyx-portal -f"
echo "        journalctl -u lunyx-provider -f"
echo
