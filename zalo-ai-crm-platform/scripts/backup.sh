#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# ZALO AI PLATFORM - DAILY BACKUP SCRIPT
# Sao lưu PostgreSQL (.sql.gz) + Workflows n8n và tự động xóa bản cũ > 14 ngày
# ==============================================================================

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$PROJECT_DIR/backups}"
RETENTION_DAYS=14
TIMESTAMP="$(date +"%Y%m%d_%H%M%S")"

mkdir -p "$BACKUP_DIR/db" "$BACKUP_DIR/workflows"

# Nạp biến môi trường từ .env
if [[ -f "$PROJECT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$PROJECT_DIR/.env"
  set +a
else
  echo "[ERROR] Không tìm thấy file $PROJECT_DIR/.env" >&2
  exit 1
fi

PG_CONTAINER="${PG_CONTAINER:-zalo_postgres}"
N8N_CONTAINER="${N8N_CONTAINER:-zalo_n8n}"
DB_BACKUP_FILE="$BACKUP_DIR/db/${POSTGRES_DB}_${TIMESTAMP}.sql.gz"
WF_BACKUP_FILE="$BACKUP_DIR/workflows/n8n_workflows_${TIMESTAMP}.json.gz"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Bắt đầu sao lưu hệ thống Zalo AI Platform..."

# 1. Dump toàn bộ PostgreSQL (gồm public + schema n8n) và nén gzip
docker exec -t "$PG_CONTAINER" pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists | gzip > "$DB_BACKUP_FILE"

if [[ ! -s "$DB_BACKUP_FILE" ]]; then
  echo "[ERROR] File backup PostgreSQL bị rỗng!" >&2
  exit 1
fi
DB_SIZE="$(du -h "$DB_BACKUP_FILE" | cut -f1)"
echo "[OK] Đã sao lưu PostgreSQL: $DB_BACKUP_FILE ($DB_SIZE)"

# 2. Export toàn bộ n8n workflows dạng JSON nén (bỏ qua nếu container chưa chạy)
if docker ps --format '{{.Names}}' | grep -q "^${N8N_CONTAINER}$"; then
  docker exec -u node "$N8N_CONTAINER" n8n export:workflow --all --output=/tmp/all_workflows.json >/dev/null 2>&1 || true
  if docker exec -u node "$N8N_CONTAINER" test -f /tmp/all_workflows.json; then
    docker exec -u node "$N8N_CONTAINER" cat /tmp/all_workflows.json | gzip > "$WF_BACKUP_FILE"
    docker exec -u node "$N8N_CONTAINER" rm -f /tmp/all_workflows.json
    WF_SIZE="$(du -h "$WF_BACKUP_FILE" | cut -f1)"
    echo "[OK] Đã sao lưu n8n Workflows: $WF_BACKUP_FILE ($WF_SIZE)"
  fi
fi

# 3. Tự động dọn dẹp các bản backup cũ hơn 14 ngày
DELETED_DB=$(find "$BACKUP_DIR/db" -type f -name "*.sql.gz" -mtime +"$RETENTION_DAYS" -print -delete | wc -l)
DELETED_WF=$(find "$BACKUP_DIR/workflows" -type f -name "*.json.gz" -mtime +"$RETENTION_DAYS" -print -delete | wc -l)
echo "[OK] Đã dọn bản cũ > ${RETENTION_DAYS} ngày: ${DELETED_DB} file DB, ${DELETED_WF} file Workflow."

# 4. Gửi thông báo nhẹ về Telegram Admin nếu đã cấu hình
if [[ -n "${ADMIN_TELEGRAM_BOT_TOKEN:-}" && -n "${ADMIN_TELEGRAM_CHAT_ID:-}" ]]; then
  MSG="✅ Backup Zalo AI Platform thành công (${TIMESTAMP})%0A- PostgreSQL: ${DB_SIZE}%0A- Giữ lại tối đa: ${RETENTION_DAYS} ngày"
  curl -fsS -X POST "https://api.telegram.org/bot${ADMIN_TELEGRAM_BOT_TOKEN}/sendMessage" \
    -d "chat_id=${ADMIN_TELEGRAM_CHAT_ID}" \
    -d "text=${MSG}" >/dev/null || echo "[WARN] Không gửi được thông báo Telegram."
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Hoàn tất quy trình sao lưu."
