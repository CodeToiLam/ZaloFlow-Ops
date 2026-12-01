#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# ZALO AI AUTOMATION & MULTI-TENANT MINI-CRM PLATFORM
# One-Touch Installer for Ubuntu 22.04 / 24.04 LTS
# ==============================================================================

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info()  { echo -e "${BLUE}[INFO]${NC} $1"; }
log_ok()    { echo -e "${GREEN}[OK]${NC} $1"; }
log_warn()  { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_err()   { echo -e "${RED}[ERROR]${NC} $1"; }

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

log_info "Thư mục triển khai: $PROJECT_DIR"

# 1. Kiểm tra quyền root / sudo
if [[ "$EUID" -ne 0 ]]; then
  SUDO="sudo"
else
  SUDO=""
fi

# 2. Kiểm tra công cụ bắt buộc (curl, openssl)
for cmd in curl openssl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    log_info "Đang cài đặt $cmd..."
    $SUDO apt-get update -qq && $SUDO apt-get install -y -qq "$cmd"
  fi
done

# 3. Cài đặt Docker Engine & Docker Compose Plugin nếu chưa có
if ! command -v docker >/dev/null 2>&1; then
  log_info "Chưa phát hiện Docker. Đang cài đặt Docker chính chủ cho Ubuntu..."
  $SUDO apt-get update -qq
  $SUDO apt-get install -y -qq ca-certificates curl gnupg lsb-release
  $SUDO install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | $SUDO gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  $SUDO chmod a+r /etc/apt/keyrings/docker.gpg
  echo \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
    $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
    $SUDO tee /etc/apt/sources.list.d/docker.list > /dev/null
  $SUDO apt-get update -qq
  $SUDO apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  $SUDO systemctl enable --now docker
  log_ok "Đã cài đặt thành công Docker & Docker Compose."
else
  log_ok "Docker đã sẵn sàng: $(docker --version)"
fi

# 4. Mở cổng tường lửa UFW (nếu đang bật)
if command -v ufw >/dev/null 2>&1 && $SUDO ufw status | grep -q "Status: active"; then
  log_info "Đang mở cổng 80/443 trên UFW cho Caddy Auto HTTPS..."
  $SUDO ufw allow 80/tcp >/dev/null
  $SUDO ufw allow 443/tcp >/dev/null
  log_ok "Đã mở cổng 80 và 443."
fi

# 5. Khởi tạo file .env từ .env.example với mật khẩu & key ngẫu nhiên an toàn
if [[ ! -f ".env" ]]; then
  log_info "Đang tạo file .env và sinh khóa bảo mật ngẫu nhiên bằng openssl..."
  cp .env.example .env

  GEN_PG_PASS="$(openssl rand -hex 16)"
  GEN_REDIS_PASS="$(openssl rand -hex 16)"
  GEN_N8N_KEY="$(openssl rand -hex 16)"
  GEN_N8N_PASS="$(openssl rand -hex 12)"
  GEN_ZALO_GW_KEY="$(openssl rand -hex 16)"

  # Thay thế các giá trị mặc định trong .env
  sed -i "s|POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=${GEN_PG_PASS}|" .env
  sed -i "s|REDIS_PASSWORD=.*|REDIS_PASSWORD=${GEN_REDIS_PASS}|" .env
  sed -i "s|N8N_ENCRYPTION_KEY=.*|N8N_ENCRYPTION_KEY=${GEN_N8N_KEY}|" .env
  sed -i "s|N8N_BASIC_AUTH_PASSWORD=.*|N8N_BASIC_AUTH_PASSWORD=${GEN_N8N_PASS}|" .env
  sed -i "s|ZALO_GW_API_KEY=.*|ZALO_GW_API_KEY=${GEN_ZALO_GW_KEY}|" .env

  chmod 600 .env
  log_ok "Đã tạo file .env (quyền 600). Hãy kiểm tra N8N_DOMAIN, NOCODB_DOMAIN, ZALO_GW_DOMAIN, GEMINI_API_KEY, ADMIN_TELEGRAM_BOT_TOKEN trước khi chạy Production!"
else
  log_warn "File .env đã tồn tại — giữ nguyên cấu hình hiện tại."
fi

# 6. Đăng ký cronjob backup hàng ngày lúc 02:30 sáng (Asia/Ho_Chi_Minh)
chmod +x "$PROJECT_DIR/scripts/backup.sh"
CRON_LINE="30 2 * * * $PROJECT_DIR/scripts/backup.sh >> /var/log/zalo_platform_backup.log 2>&1"
(crontab -l 2>/dev/null | grep -vF "scripts/backup.sh"; echo "$CRON_LINE") | crontab -
log_ok "Đã cài đặt cronjob backup tự động mỗi ngày lúc 02:30 sáng."

# 7. Khởi chạy toàn bộ stack Docker Compose
MODE="${1:-prod}"
if [[ "$MODE" == "local" ]]; then
  log_info "Đang khởi chạy chế độ Local Test + Cloudflare Tunnel..."
  $SUDO docker compose -f docker-compose.local-tunnel.yml up -d --build
  log_ok "Hoàn tất! Chạy 'docker logs -f zalo_cloudflared' để lấy link HTTPS Webhook."
else
  log_info "Đang khởi chạy chế độ Production (Caddy Auto HTTPS)..."
  $SUDO docker compose up -d --build
  log_ok "Toàn bộ 6 containers đã khởi chạy thành công!"
  echo ""
  echo "Kiểm tra trạng thái dịch vụ:"
  $SUDO docker compose ps
fi
