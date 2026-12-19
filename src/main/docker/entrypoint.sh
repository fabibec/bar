#!/usr/bin/env bash
set -euo pipefail

WG_ENABLED="${WG_ENABLED:-auto}"
WG_CONFIG_PATH="${WG_CONFIG_PATH:-/etc/wireguard/wg0.conf}"

log() {
  local level="$1"
  local msg="$2"
  shift 2
  local extra=""
  while (($# >= 2)); do
    local k="$1"
    local v="$2"
    v="${v//\\/\\\\}"
    v="${v//\"/\\\"}"
    extra="${extra},\"${k}\":\"${v}\""
    shift 2
  done
  printf '{"timestamp":"%s","level":"%s","component":"entrypoint","message":"%s"%s}\n' \
    "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" "$level" "$msg" "$extra" >&2
}

if (($# == 0)); then
  log "ERROR" "no application command supplied"
  exit 1
fi

case "$WG_ENABLED" in
  auto|true|false)
    ;;
  *)
    log "ERROR" "invalid WG_ENABLED value; expected auto, true, or false" "wg_enabled" "$WG_ENABLED"
    exit 1
    ;;
esac

validate_wg_path() {
  local path="$1"
  if [[ "$path" != /* ]]; then
    log "ERROR" "WG_CONFIG_PATH must be an absolute path"
    exit 1
  fi
  if [[ "$path" == *".."* ]]; then
    log "ERROR" "WG_CONFIG_PATH must not contain path traversal segments"
    exit 1
  fi
  if [[ "$path" != *.conf ]]; then
    log "ERROR" "WG_CONFIG_PATH must end with .conf"
    exit 1
  fi
  if [[ -L "$path" ]]; then
    log "ERROR" "WG_CONFIG_PATH must not be a symlink"
    exit 1
  fi
  if [[ ! -L "$path" && -e "$path" && ! -f "$path" ]]; then
    log "ERROR" "WG_CONFIG_PATH must be a regular file"
    exit 1
  fi
  local iface
  iface="$(basename "$path" .conf)"
  if [[ ! "$iface" =~ ^[a-zA-Z0-9_=+.-]{1,15}$ ]]; then
    log "ERROR" "derived WireGuard interface name is invalid"
    exit 1
  fi
}

extract_endpoint() {
  local path="$1"
  local raw
  raw="$(grep -Eim1 '^[[:space:]]*Endpoint[[:space:]]*=' "$path" || true)"
  if [[ -z "$raw" ]]; then
    printf '%s' "unset"
    return
  fi
  # Emit only the Endpoint host:port value; never inspect or log PrivateKey or PresharedKey.
  printf '%s' "$raw" | sed -E 's/^[[:space:]]*[Ee][Nn][Dd][Pp][Oo][Ii][Nn][Tt][[:space:]]*=[[:space:]]*//; s/[[:space:]]+$//'
}

WG_ACTIVE="false"
WG_IFACE="$(basename "$WG_CONFIG_PATH" .conf)"
APP_PID=""

teardown_wg() {
  if [[ "$WG_ACTIVE" == "true" ]]; then
    log "INFO" "bringing down WireGuard interface" "interface" "$WG_IFACE"
    wg-quick down "$WG_CONFIG_PATH" >/dev/null 2>&1 || \
      log "WARN" "wg-quick down returned non-zero status" "interface" "$WG_IFACE"
    WG_ACTIVE="false"
  fi
}

handle_signal() {
  local sig="$1"
  local code=143
  if [[ "$sig" == "INT" ]]; then
    code=130
  fi
  log "INFO" "received shutdown signal" "signal" "$sig"
  if [[ -n "$APP_PID" ]] && kill -0 "$APP_PID" 2>/dev/null; then
    kill -TERM "$APP_PID" 2>/dev/null || true
    wait "$APP_PID" 2>/dev/null || true
  fi
  teardown_wg
  exit "$code"
}

trap 'handle_signal TERM' TERM
trap 'handle_signal INT' INT

if [[ "$WG_ENABLED" != "false" ]]; then
  validate_wg_path "$WG_CONFIG_PATH"
  if [[ -e "$WG_CONFIG_PATH" ]]; then
    if [[ ! -f "$WG_CONFIG_PATH" ]]; then
      log "ERROR" "WG_CONFIG_PATH must be a regular file"
      exit 1
    fi
    ENDPOINT="$(extract_endpoint "$WG_CONFIG_PATH")"
    log "INFO" "starting WireGuard interface" "interface" "$WG_IFACE" "endpoint" "$ENDPOINT"
    wg-quick up "$WG_CONFIG_PATH"
    WG_ACTIVE="true"
    log "INFO" "WireGuard interface is up" "interface" "$WG_IFACE" "endpoint" "$ENDPOINT"
  elif [[ "$WG_ENABLED" == "true" ]]; then
    log "ERROR" "WG_ENABLED=true but WireGuard config file does not exist" "interface" "$WG_IFACE"
    exit 1
  else
    log "INFO" "WireGuard config absent; skipping tunnel setup (WG_ENABLED=auto)" "interface" "$WG_IFACE"
  fi
else
  log "INFO" "WireGuard disabled (WG_ENABLED=false)"
fi

"$@" &
APP_PID=$!

set +e
wait "$APP_PID"
EXIT_CODE=$?
set -e

teardown_wg
exit "$EXIT_CODE"
