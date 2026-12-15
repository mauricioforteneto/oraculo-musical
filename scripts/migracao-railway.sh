#!/usr/bin/env bash
# Etapas da migração Supabase -> Railway, chamadas pelo workflow
# .github/workflows/migracao-railway.yml (ou à mão, com as mesmas variáveis).
# Uso: scripts/migracao-railway.sh <ca-railway|versoes|verificar|estrutura|copiar>
#
# Variáveis (segredos do ambiente "migracao-railway" no GitHub):
#   RAILWAY_ADMIN_URL   URL pública (TCP proxy) do Postgres do Railway, usuário postgres
#   RAILWAY_CA_CERT     PEM da CA do Railway (etapa ca-railway)
#   SUPABASE_ADMIN_URL  URL do Session pooler do Supabase, usuário postgres.<ref>
#   SUPABASE_CA_CERT    PEM da CA do Supabase (Database > Settings > SSL)
#   RAILWAY_WEB_PASSWORD, RAILWAY_IMPORTER_PASSWORD   senhas dos logins do runtime (estrutura)
#   BACKUP_PASSPHRASE   opcional; sem ele o backup usa senha descartável (copiar)
#   CONFIRMAR_DESTINO   host do Railway, exatamente; exigido nas etapas que escrevem
#   PG_BIN              diretório do cliente PostgreSQL (o workflow instala a versão do destino)
set -euo pipefail
umask 077
etapa="${1:-}"
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

need() {
  local missing=()
  for name in "$@"; do [[ -n "${!name:-}" ]] || missing+=("$name"); done
  if (( ${#missing[@]} )); then
    echo "Segredos ausentes nesta execução: ${missing[*]}" >&2
    echo "Cadastre-os em Settings > Environments > migracao-railway > Environment secrets" >&2
    echo "(não em Variables, Codespaces ou Dependabot), com esses nomes exatos." >&2
    exit 1
  fi
}

# confirmar_destino is a plain input, visible in the run: it must never carry a URL or password.
if [[ "${CONFIRMAR_DESTINO:-}" == *"://"* || "${CONFIRMAR_DESTINO:-}" == *"@"* || "${CONFIRMAR_DESTINO:-}" == *"/"* || "${CONFIRMAR_DESTINO:-}" == *":"* ]]; then
  echo "confirmar_destino deve ser só o host (ex.: nome.proxy.rlwy.net), sem usuário, senha, porta ou /railway." >&2
  echo "Se você colou a URL com a senha, troque a senha do postgres no Railway e atualize RAILWAY_ADMIN_URL." >&2
  exit 1
fi

case "$etapa" in
  ca-railway) need RAILWAY_ADMIN_URL ;;
  versoes|verificar|copiar) need RAILWAY_ADMIN_URL RAILWAY_CA_CERT SUPABASE_ADMIN_URL SUPABASE_CA_CERT ;;
  estrutura) need RAILWAY_ADMIN_URL RAILWAY_CA_CERT SUPABASE_ADMIN_URL SUPABASE_CA_CERT RAILWAY_WEB_PASSWORD RAILWAY_IMPORTER_PASSWORD ;;
esac
# TLS comes only from the CA secrets; sslmode in a URL could weaken it.
plain_url() {
  [[ "${!1}" != *"?"* ]] || { echo "${1} não deve ter parâmetros (?sslmode=...): o TLS é configurado pela CA." >&2; exit 1; }
}

need RAILWAY_ADMIN_URL
plain_url RAILWAY_ADMIN_URL
export DATABASE_TARGET_URL="$RAILWAY_ADMIN_URL"
if [[ "$etapa" == "ca-railway" ]]; then
  exec node scripts/db-railway-ca.mjs
fi

need RAILWAY_CA_CERT SUPABASE_ADMIN_URL SUPABASE_CA_CERT
plain_url SUPABASE_ADMIN_URL
printf '%s\n' "$RAILWAY_CA_CERT" > "$work/railway-ca.crt"
printf '%s\n' "$SUPABASE_CA_CERT" > "$work/supabase-ca.crt"
export TARGET_CA_CERT="$work/railway-ca.crt" SOURCE_CA_CERT="$work/supabase-ca.crt"
export DATABASE_SOURCE_URL="$SUPABASE_ADMIN_URL"
if [[ -n "${PG_BIN:-}" ]]; then
  export PG_DUMP_BIN="$PG_BIN/pg_dump" PG_RESTORE_BIN="$PG_BIN/pg_restore" PSQL_BIN="$PG_BIN/psql"
fi

target_host="$(node -e 'console.log(new URL(process.env.RAILWAY_ADMIN_URL).hostname)')"
confirm() {
  if [[ "${CONFIRMAR_DESTINO:-}" != "$target_host" ]]; then
    echo "Etapa recusada: confirmar_destino precisa ser exatamente o host de RAILWAY_ADMIN_URL (sem porta). Nada foi feito." >&2
    exit 1
  fi
}

case "$etapa" in
  versoes)
    node scripts/db-versions.mjs
    ;;
  verificar)
    # Read only. Differences are expected before the copy and do not fail this step.
    if ! node scripts/db-compare.mjs; then
      echo "Diferenças acima: esperadas antes de 'estrutura' e 'copiar'."
    fi
    ;;
  estrutura)
    confirm
    need RAILWAY_WEB_PASSWORD RAILWAY_IMPORTER_PASSWORD
    node scripts/db-versions.mjs
    DATABASE_MIGRATION_URL="${RAILWAY_ADMIN_URL}?sslmode=verify-full&sslrootcert=${work}/railway-ca.crt" node scripts/migrate.mjs
    RUNTIME_READ_PASSWORD="$RAILWAY_WEB_PASSWORD" RUNTIME_SYNC_PASSWORD="$RAILWAY_IMPORTER_PASSWORD" node scripts/db-runtime-roles.mjs
    ;;
  copiar)
    confirm
    backups="${BACKUP_DIR:-$work/backups}"
    if [[ -n "${BACKUP_PASSPHRASE:-}" ]]; then
      printf '%s' "$BACKUP_PASSPHRASE" > "$work/passphrase"
    else
      openssl rand -hex 32 > "$work/passphrase"
      echo "BACKUP_PASSPHRASE ausente: o backup usa uma senha descartável e só serve para esta cópia."
    fi
    chmod 600 "$work/passphrase"
    DATABASE_MIGRATION_URL="$SUPABASE_ADMIN_URL" BACKUP_CA_CERT="$work/supabase-ca.crt" \
      BACKUP_PASSPHRASE_FILE="$work/passphrase" BACKUP_OUTPUT_DIR="$backups" node scripts/backup.mjs
    # Names start with an ISO timestamp: the sorted glob ends with the newest backup.
    backups_found=("$backups"/oraculo-*.dump.gpg)
    backup_file="${backups_found[-1]}"
    [[ -f "$backup_file" ]] || { echo "Backup não encontrado." >&2; exit 1; }
    RESTORE_TARGET_CONFIRM="$CONFIRMAR_DESTINO" RESTORE_BACKUP_FILE="$backup_file" \
      BACKUP_PASSPHRASE_FILE="$work/passphrase" node scripts/db-restore.mjs
    # Must end with "Origem e destino são equivalentes." or the step fails.
    node scripts/db-compare.mjs
    ;;
  *)
    echo "Etapa desconhecida: ${etapa}. Use ca-railway, versoes, verificar, estrutura ou copiar." >&2
    exit 1
    ;;
esac
