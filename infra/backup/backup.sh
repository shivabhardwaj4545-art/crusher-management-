#!/bin/sh
set -eu

export TZ="${TZ:-Asia/Kolkata}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
PGHOST="${PGHOST:-postgres}"
PGPORT="${PGPORT:-5432}"
PGUSER="${POSTGRES_USER:-migration_owner}"
PGDATABASE="${POSTGRES_DB:-aikodx_erp}"
export PGPASSWORD="${POSTGRES_PASSWORD:-${PGPASSWORD:-}}"

run_backup() {
  mkdir -p "${BACKUP_DIR}"
  chmod 755 "${BACKUP_DIR}" 2>/dev/null || true

  STAMP="$(date +%Y-%m-%d_%H%M%S)"
  TARGET_FILE="${BACKUP_DIR}/jadumoni_erp_${STAMP}.sql.gz"
  TMP_FILE="${TARGET_FILE}.tmp"

  echo "[db_backup] Starting pg_dump for ${PGDATABASE} at $(date)..."
  if pg_dump -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${PGDATABASE}" \
      --clean --if-exists --no-owner --no-privileges \
      | gzip -9 > "${TMP_FILE}"; then
    if gzip -t "${TMP_FILE}"; then
      mv "${TMP_FILE}" "${TARGET_FILE}"
      chmod 644 "${TARGET_FILE}"
      echo "[db_backup] Saved verified backup: ${TARGET_FILE}"
    else
      rm -f "${TMP_FILE}"
      echo "[db_backup] ERROR: Backup archive failed gzip integrity test!" >&2
      return 1
    fi
  else
    rm -f "${TMP_FILE}"
    echo "[db_backup] ERROR: pg_dump failed!" >&2
    return 1
  fi

  # Prune old backups beyond retention window
  find "${BACKUP_DIR}" -maxdepth 1 -type f -name "jadumoni_erp_*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete 2>/dev/null || true
}

if [ "${1:-}" = "--once" ]; then
  run_backup
  exit 0
fi

echo "[db_backup] Waiting for PostgreSQL (${PGHOST}:${PGPORT})..."
until pg_isready -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${PGDATABASE}" >/dev/null 2>&1; do
  sleep 3
done

# Ensure today's backup exists immediately on fresh deploy/restart
TODAY_PREFIX="jadumoni_erp_$(date +%Y-%m-%d)_"
mkdir -p "${BACKUP_DIR}"
if ! ls "${BACKUP_DIR}/${TODAY_PREFIX}"*.sql.gz >/dev/null 2>&1; then
  run_backup || echo "[db_backup] Initial startup backup failed; cron will retry at 02:00 IST."
fi

# Schedule automated daily backup at 02:00 AM IST
CRON_FILE="/etc/crontabs/root"
echo "0 2 * * * /usr/local/bin/backup.sh --once >> /proc/1/fd/1 2>> /proc/1/fd/2" > "${CRON_FILE}"
echo "[db_backup] Automated daily backup scheduled at 02:00 AM (${TZ}), retention ${RETENTION_DAYS} days."

exec crond -f -l 8
