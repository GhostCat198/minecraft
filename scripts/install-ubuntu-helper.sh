#!/usr/bin/env bash
set -euo pipefail

TARGET_USER="iad"
HELPER_PATH="/usr/local/bin/minecraftctl"
SUDOERS_PATH="/etc/sudoers.d/minecraftctl-iad"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run as root: sudo ./install-ubuntu-helper.sh" >&2
  exit 1
fi

cat > "${HELPER_PATH}" <<'HELPER'
#!/usr/bin/env bash
set -euo pipefail

SERVICE="minecraft.service"
MC_DIR="/home/iad/minecraft/server"
BASE_DIR="/home/iad/minecraft"
BACKUP_DIR="$MC_DIR/backups"
PLUGIN_DIR="$MC_DIR/plugins"
MOD_DIR="$MC_DIR/mods"
PROFILES_DIR="$BASE_DIR/profiles"
CURRENT_LINK="$BASE_DIR/current"
CURRENT_JSON="$BASE_DIR/current-profile.json"
PREVIOUS_JSON="$BASE_DIR/previous-profile.json"
RUN_CURRENT="$BASE_DIR/run-current.sh"
PROFILE_DROPIN_DIR="/etc/systemd/system/minecraft.service.d"
PROFILE_DROPIN="$PROFILE_DROPIN_DIR/minecraft-local-control-profile.conf"
VERSION_BACKUP_DIR="$BASE_DIR/backups/version-switch"

safe_kind() {
  case "${1:-}" in
    plugin) echo "plugins" ;;
    mod) echo "mods" ;;
    *) echo "Invalid kind" >&2; exit 2 ;;
  esac
}

safe_file() {
  local name="${1:-}"
  if [[ ! "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,180}(\.jar|\.jar\.disabled)$ ]]; then
    echo "Invalid jar filename" >&2
    exit 2
  fi
  echo "$name"
}

safe_profile_id() {
  local id="${1:-}"
  if [[ ! "$id" =~ ^[a-z0-9][a-z0-9._-]{1,80}$ ]]; then
    echo "Invalid profile id" >&2
    exit 2
  fi
  echo "$id"
}

safe_profile_type() {
  case "${1:-}" in
    vanilla|paper|fabric|forge|neoforge|purpur|spigot) echo "$1" ;;
    *) echo "Invalid profile type" >&2; exit 2 ;;
  esac
}

safe_version_token() {
  local token="${1:-}"
  if [[ ! "$token" =~ ^[A-Za-z0-9._+-]{1,80}$ ]]; then
    echo "Invalid version token" >&2
    exit 2
  fi
  echo "$token"
}

yesno() {
  case "${1:-}" in yes|no) echo "$1" ;; *) echo "Invalid yes/no argument" >&2; exit 2 ;; esac
}

json_value() {
  local file="$1"
  local key="$2"
  python3 - "$file" "$key" <<'PY' 2>/dev/null || true
import json, sys, pathlib
p = pathlib.Path(sys.argv[1])
if not p.exists():
    raise SystemExit(0)
try:
    data = json.loads(p.read_text(encoding='utf-8'))
except Exception:
    raise SystemExit(0)
print(data.get(sys.argv[2], ''))
PY
}

service_fragment() {
  systemctl show "$SERVICE" --property=FragmentPath --value 2>/dev/null || echo "/etc/systemd/system/$SERVICE"
}

active_path() {
  if [[ -L "$CURRENT_LINK" ]]; then readlink -f "$CURRENT_LINK"; else echo "$MC_DIR"; fi
}

active_profile_id() {
  local id
  id="$(json_value "$CURRENT_JSON" id)"
  if [[ -n "$id" ]]; then echo "$id"; else echo "legacy-server"; fi
}

properties_get() {
  local key="$1"
  grep -E "^${key}=" "$MC_DIR/server.properties" 2>/dev/null | tail -n1 | cut -d= -f2- || true
}

properties_set_many() {
  local tmp
  tmp="$(mktemp)"
  cat > "$tmp"
  python3 - "$MC_DIR/server.properties" "$tmp" <<'PY'
import sys, pathlib, shutil, datetime
prop = pathlib.Path(sys.argv[1])
changes_file = pathlib.Path(sys.argv[2])
allowed = {
  'motd','max-players','view-distance','simulation-distance','online-mode','white-list',
  'enforce-whitelist','enable-status','server-port','enable-rcon','rcon.port','rcon.password'
}
changes = {}
for raw in changes_file.read_text(encoding='utf-8').splitlines():
    if not raw.strip() or '=' not in raw: continue
    k, v = raw.split('=', 1)
    k, v = k.strip(), v.strip()
    if k not in allowed:
        raise SystemExit(f'Key is not allowed: {k}')
    changes[k] = v
if not prop.exists():
    raise SystemExit('server.properties not found')
lines = prop.read_text(encoding='utf-8', errors='replace').splitlines()
out = []
seen = set()
changed = []
for line in lines:
    if '=' in line and not line.lstrip().startswith('#'):
        k = line.split('=', 1)[0].strip()
        if k in changes:
            new = f'{k}={changes[k]}'
            if line != new: changed.append(k)
            out.append(new)
            seen.add(k)
            continue
    out.append(line)
for k, v in changes.items():
    if k not in seen:
        out.append(f'{k}={v}')
        changed.append(k)
if changed:
    ts = datetime.datetime.now().strftime('%Y-%m-%d-%H%M%S')
    backup_dir = prop.parent / 'backups' / 'properties'
    backup_dir.mkdir(parents=True, exist_ok=True)
    backup = backup_dir / f'server.properties.bak-{ts}'
    shutil.copy2(prop, backup)
    prop.write_text('\n'.join(out) + '\n', encoding='utf-8')
    print(f'backup={backup}')
    print('changed=' + ','.join(changed))
else:
    print('backup=')
    print('changed=')
PY
  rm -f "$tmp"
}

diagnostics() {
  echo "HOSTNAME=$(hostname 2>/dev/null || true)"
  echo "USER=$(whoami 2>/dev/null || true)"
  echo "PWD=$(pwd 2>/dev/null || true)"
  [[ -d "$MC_DIR" ]] && echo "MC_DIR=ok:$MC_DIR" || echo "MC_DIR=missing:$MC_DIR"
  systemctl status "$SERVICE" --no-pager >/dev/null 2>&1 && echo "SERVICE=ok:$SERVICE" || echo "SERVICE=failed-or-missing:$SERVICE"
  [[ -f "$MC_DIR/server.properties" ]] && echo "PROPERTIES=ok" || echo "PROPERTIES=missing"
  [[ -f "$MC_DIR/logs/latest.log" ]] && echo "LATEST_LOG=ok" || echo "LATEST_LOG=missing"
  [[ -x /usr/local/bin/minecraftctl ]] && echo "HELPER=ok" || echo "HELPER=missing"
}

status_show() {
  systemctl show "$SERVICE" --property=ActiveState,SubState,MainPID,ExecMainStatus,NRestarts --no-pager 2>/dev/null || true
}

logs() {
  local lines="${1:-300}"
  case "$lines" in 40|80|100|120|200|300|500) ;; *) lines=300 ;; esac
  if [[ -f "$MC_DIR/logs/latest.log" ]]; then tail -n "$lines" "$MC_DIR/logs/latest.log" || true; else journalctl -u "$SERVICE" -n "$lines" --no-pager || true; fi
}

listen_mc() {
  ss -ltnp 2>/dev/null | grep ':25565' || true
}

last_error() {
  journalctl -u "$SERVICE" -n 80 --no-pager 2>/dev/null | grep -Ei 'error|exception|failed|crash' | tail -n 20 || true
}

backup_quick() {
  mkdir -p "$BACKUP_DIR"
  local ts out
  ts="$(date +%F-%H%M%S)"
  out="$BACKUP_DIR/world-$ts.tar.gz"
  tar -czf "$out" -C "$MC_DIR" --exclude='backups' world world_nether world_the_end server.properties eula.txt ops.json whitelist.json banned-players.json banned-ips.json 2>/dev/null || \
    tar -czf "$out" -C "$MC_DIR" --exclude='backups' world server.properties eula.txt 2>/dev/null || true
  chown iad:iad "$out" 2>/dev/null || true
  echo "$out"
}

backup_full() {
  mkdir -p "$BACKUP_DIR"
  local ts out
  ts="$(date +%F-%H%M%S)"
  out="$BACKUP_DIR/full-server-$ts.tar.gz"
  tar -czf "$out" -C "$MC_DIR" --exclude='./backups' .
  chown iad:iad "$out" 2>/dev/null || true
  echo "$out"
}

backups_list() {
  mkdir -p "$BACKUP_DIR"
  find "$BACKUP_DIR" -type f -name '*.tar.gz' -printf '%TY-%Tm-%Td %TH:%TM:%TS\t%s\t%p\n' 2>/dev/null | sort -r || true
}

version_detect() {
  grep -h -m1 -E 'Starting minecraft server version' "$MC_DIR/logs/latest.log" 2>/dev/null || true
}

java_version() {
  java -version 2>&1 | head -n 1 || true
}

detect_core() {
  local launch core version java_version_text lower
  launch="$(systemctl show "$SERVICE" --property=ExecStart --value 2>/dev/null || true)"
  version="$(grep -h -m1 -E 'Starting minecraft server version' "$MC_DIR/logs/latest.log" 2>/dev/null | sed -E 's/.*Starting minecraft server version[[:space:]]+//g' || true)"
  java_version_text="$(java_version)"
  lower="$(printf '%s\n%s\n' "$launch" "$(tail -n 300 "$MC_DIR/logs/latest.log" 2>/dev/null || true)" | tr '[:upper:]' '[:lower:]')"
  core="unknown"
  shopt -s nullglob nocaseglob
  local paper=("$MC_DIR"/paper*.jar "$MC_DIR"/paper.jar)
  local purpur=("$MC_DIR"/purpur*.jar)
  local spigot=("$MC_DIR"/spigot*.jar)
  local fabric=("$MC_DIR"/fabric-server*.jar "$MC_DIR"/fabric*.jar)
  local forge=("$MC_DIR"/forge*.jar)
  local neoforge=("$MC_DIR"/neoforge*.jar)
  shopt -u nocaseglob
  if (( ${#purpur[@]} > 0 )) || grep -q 'purpur' <<< "$lower"; then core="purpur"
  elif (( ${#paper[@]} > 0 )) || grep -q 'paper' <<< "$lower"; then core="paper"
  elif (( ${#spigot[@]} > 0 )) || grep -q 'spigot' <<< "$lower"; then core="spigot"
  elif (( ${#fabric[@]} > 0 )) || grep -q 'fabric' <<< "$lower"; then core="fabric"
  elif (( ${#neoforge[@]} > 0 )) || grep -q 'neoforge' <<< "$lower"; then core="neoforge"
  elif (( ${#forge[@]} > 0 )) || grep -q 'forge' <<< "$lower"; then core="forge"
  elif [[ -f "$MC_DIR/server.jar" ]] || grep -q 'vanilla\|minecraft server' <<< "$lower"; then core="vanilla"
  fi
  echo "CORE=$core"
  echo "MINECRAFT_VERSION=${version:-unknown}"
  echo "JAVA_VERSION=$java_version_text"
  echo "SERVICE_STATUS=$(systemctl is-active "$SERVICE" 2>/dev/null || true)"
  echo "SERVER_PATH=$MC_DIR"
  echo "LAUNCH_COMMAND=$launch"
}

backup_file() {
  local kind="$1" filename="$2" dir src ts dest_dir
  dir="$(safe_kind "$kind")"
  filename="$(safe_file "$filename")"
  src="$MC_DIR/$dir/$filename"
  [[ -f "$src" ]] || { echo "File not found: $filename" >&2; exit 3; }
  ts="$(date +%F-%H%M%S)"
  dest_dir="$BACKUP_DIR/$dir/$ts"
  mkdir -p "$dest_dir"
  cp -p "$src" "$dest_dir/$filename"
  chown -R iad:iad "$BACKUP_DIR/$dir" 2>/dev/null || true
  echo "$dest_dir/$filename"
}

list_extensions() {
  local kind="$1" dir_name dir
  dir_name="$(safe_kind "$kind")"
  dir="$MC_DIR/$dir_name"
  mkdir -p "$dir"
  chown iad:iad "$dir" 2>/dev/null || true
  find "$dir" -maxdepth 1 -type f \( -name '*.jar' -o -name '*.jar.disabled' \) -print0 2>/dev/null | while IFS= read -r -d '' file; do
    local base status modified size hash
    base="$(basename "$file")"
    status="enabled"; [[ "$base" == *.disabled ]] && status="disabled"
    modified="$(date -r "$file" '+%F %T' 2>/dev/null || echo unknown)"
    size="$(stat -c '%s' "$file" 2>/dev/null || echo 0)"
    hash="$(sha256sum "$file" 2>/dev/null | awk '{print $1}' || echo unknown)"
    printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$base" "$status" "$modified" "$size" "$hash" "$file"
  done | sort
}

restore_file() {
  local kind="$1" filename="$2" backup_path="$3" dir dest
  dir="$(safe_kind "$kind")"
  filename="$(safe_file "$filename")"
  [[ "$backup_path" =~ ^/home/iad/minecraft/server/backups/(plugins|mods)/[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{6}/[A-Za-z0-9][A-Za-z0-9._-]{0,180}(\.jar|\.jar\.disabled)$ ]] || { echo "Invalid backup path" >&2; exit 2; }
  [[ -f "$backup_path" ]] || { echo "Backup file not found" >&2; exit 3; }
  dest="$MC_DIR/$dir/$filename"
  cp -p "$backup_path" "$dest"
  chown iad:iad "$dest" 2>/dev/null || true
  chmod 644 "$dest"
  echo "$dest"
}

write_profile_files() {
  local dir="$1" id="$2" type="$3" version="$4" loader="$5" build="$6" source="$7" run
  run="java -Xms2G -Xmx4G -jar server.jar nogui"
  [[ "$type" == "fabric" ]] && run="java -Xms2G -Xmx4G -jar fabric-server-launch.jar nogui"
  [[ "$type" == "forge" || "$type" == "neoforge" ]] && run="./run.sh nogui"
  cat > "$dir/.minecraft-profile.env" <<EOFENV
PROFILE_ID="$id"
PROFILE_TYPE="$type"
MINECRAFT_VERSION="$version"
LOADER_VERSION="$loader"
BUILD_VERSION="$build"
RUN_COMMAND="$run"
EOFENV
  python3 - "$dir/.minecraft-profile.json" "$id" "$type" "$version" "$loader" "$build" "$source" "$run" <<'PY'
import json, sys, datetime
path, id_, type_, version, loader, build, source, run = sys.argv[1:]
data = {"id": id_, "type": type_, "minecraftVersion": version, "loaderVersion": loader, "build": build, "source": source, "runCommand": run, "createdAt": datetime.datetime.now().isoformat(timespec='seconds')}
open(path, 'w', encoding='utf-8').write(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
PY
}

profile_metadata_line() {
  local dir="$1"
  python3 - "$dir" <<'PY' 2>/dev/null || true
import json, sys, pathlib
p = pathlib.Path(sys.argv[1]); meta = p / '.minecraft-profile.json'
if not meta.exists():
    print('\t'.join([p.name, 'vanilla', 'unknown', '-', '-', '', 'legacy/manual', 'java -Xms2G -Xmx4G -jar server.jar nogui']))
    raise SystemExit(0)
data = json.loads(meta.read_text(encoding='utf-8'))
print('\t'.join(str(data.get(k, '')) for k in ['id','type','minecraftVersion','loaderVersion','build','createdAt','source','runCommand']))
PY
}

profiles_detect() {
  local mode="legacy" wrapper="no" apath world last_start launch core version
  [[ -L "$CURRENT_LINK" || -f "$CURRENT_JSON" ]] && mode="partial"
  [[ -x "$RUN_CURRENT" && -f "$PROFILE_DROPIN" && -L "$CURRENT_LINK" ]] && mode="profile-wrapper" && wrapper="yes"
  apath="$(active_path)"
  world="$(grep -E '^level-name=' "$apath/server.properties" 2>/dev/null | head -n1 | cut -d= -f2- || true)"
  last_start="$(grep -h 'Done' "$apath/logs/latest.log" 2>/dev/null | tail -n1 || true)"
  launch="$(systemctl show "$SERVICE" --property=ExecStart --value 2>/dev/null || true)"
  core="$(detect_core | grep '^CORE=' | cut -d= -f2- || echo unknown)"
  version="$(detect_core | grep '^MINECRAFT_VERSION=' | cut -d= -f2- || echo unknown)"
  echo "MODE=$mode"; echo "WRAPPER_READY=$wrapper"; echo "LEGACY_PATH=$MC_DIR"; echo "ACTIVE_PATH=$apath"; echo "ACTIVE_PROFILE=$(active_profile_id)"; echo "PREVIOUS_PROFILE=$(json_value "$PREVIOUS_JSON" id)"; echo "CORE=$core"; echo "MINECRAFT_VERSION=${version:-unknown}"; echo "WORLD_NAME=${world:-world}"
  [[ -d "$apath/plugins" ]] && echo "PLUGINS_PRESENT=yes" || echo "PLUGINS_PRESENT=no"
  [[ -d "$apath/mods" ]] && echo "MODS_PRESENT=yes" || echo "MODS_PRESENT=no"
  [[ -d "$apath/world/datapacks" ]] && echo "DATAPACKS_PRESENT=yes" || echo "DATAPACKS_PRESENT=no"
  echo "LAST_SUCCESSFUL_START=${last_start:-Не удалось определить}"; echo "LAUNCH_COMMAND=${launch:-Не удалось определить}"
}

profiles_list() {
  mkdir -p "$PROFILES_DIR"
  find "$PROFILES_DIR" -mindepth 1 -maxdepth 1 -type d -print 2>/dev/null | sort | while read -r dir; do profile_metadata_line "$dir"; done
}

profiles_install_wrapper() {
  mkdir -p "$BASE_DIR" "$PROFILES_DIR" "$VERSION_BACKUP_DIR/systemd" "$PROFILE_DROPIN_DIR"
  local ts fragment backup
  ts="$(date +%F-%H%M%S)"; fragment="$(service_fragment)"
  if [[ -f "$fragment" ]]; then backup="$VERSION_BACKUP_DIR/systemd/minecraft.service.$ts.bak"; cp -p "$fragment" "$backup"; fi
  ln -sfn "$MC_DIR" "$CURRENT_LINK"
  python3 - "$CURRENT_JSON" <<'PY'
import json, sys, datetime
open(sys.argv[1], 'w', encoding='utf-8').write(json.dumps({"id":"legacy-server","path":"/home/iad/minecraft/server","type":"legacy","createdAt":datetime.datetime.now().isoformat(timespec='seconds')}, ensure_ascii=False, indent=2)+'\n')
PY
  cat > "$RUN_CURRENT" <<'RUNNER'
#!/usr/bin/env bash
set -euo pipefail
ACTIVE="$(readlink -f /home/iad/minecraft/current || echo /home/iad/minecraft/server)"
cd "$ACTIVE"
PROFILE_TYPE="vanilla"
if [[ -f ".minecraft-profile.env" ]]; then source ".minecraft-profile.env"; fi
case "${PROFILE_TYPE:-vanilla}" in
  fabric) exec java -Xms2G -Xmx4G -jar fabric-server-launch.jar nogui ;;
  forge|neoforge) if [[ -x ./run.sh ]]; then exec ./run.sh nogui; fi; exec bash ./run.sh nogui ;;
  *) exec java -Xms2G -Xmx4G -jar server.jar nogui ;;
esac
RUNNER
  chmod 755 "$RUN_CURRENT"
  chown -R iad:iad "$BASE_DIR" 2>/dev/null || true
  cat > "$PROFILE_DROPIN" <<EOF_DROPIN
[Service]
WorkingDirectory=$CURRENT_LINK
ExecStart=
ExecStart=$RUN_CURRENT
EOF_DROPIN
  systemctl daemon-reload
  echo "wrapper=$RUN_CURRENT"; [[ -n "${backup:-}" ]] && echo "serviceBackup=$backup"
}

profile_prepare() {
  local id type version copy_world copy_settings copy_lists copy_extensions accept_eula dir
  id="$(safe_profile_id "${1:-}")"; type="$(safe_profile_type "${2:-}")"; version="$(safe_version_token "${3:-}")"
  copy_world="$(yesno "${4:-no}")"; copy_settings="$(yesno "${5:-no}")"; copy_lists="$(yesno "${6:-no}")"; copy_extensions="$(yesno "${7:-no}")"; accept_eula="$(yesno "${8:-no}")"
  dir="$PROFILES_DIR/$id"; [[ ! -e "$dir" ]] || { echo "Profile already exists" >&2; exit 3; }
  mkdir -p "$dir" "$dir/logs"
  [[ "$copy_world" == "yes" ]] && for w in world world_nether world_the_end; do [[ -e "$MC_DIR/$w" ]] && cp -a "$MC_DIR/$w" "$dir/"; done
  [[ "$copy_settings" == "yes" && -f "$MC_DIR/server.properties" ]] && cp -p "$MC_DIR/server.properties" "$dir/"
  if [[ "$copy_lists" == "yes" ]]; then for f in whitelist.json ops.json banned-players.json banned-ips.json usercache.json; do [[ -f "$MC_DIR/$f" ]] && cp -p "$MC_DIR/$f" "$dir/"; done; fi
  [[ "$copy_extensions" == "yes" && -d "$MC_DIR/plugins" ]] && cp -a "$MC_DIR/plugins" "$dir/" || true
  [[ "$copy_extensions" == "yes" && -d "$MC_DIR/mods" ]] && cp -a "$MC_DIR/mods" "$dir/" || true
  if [[ ! -f "$dir/server.properties" ]]; then cat > "$dir/server.properties" <<EOF_PROPS
server-port=25565
server-ip=
level-name=world
online-mode=true
motd=Minecraft Local Control profile $id
max-players=5
view-distance=6
simulation-distance=4
enable-status=true
EOF_PROPS
  else sed -i 's/^server-ip=.*/server-ip=/' "$dir/server.properties" || true; fi
  [[ "$accept_eula" == "yes" ]] && echo "eula=true" > "$dir/eula.txt"
  write_profile_files "$dir" "$id" "$type" "$version" "-" "-" "prepared"
  chown -R iad:iad "$dir" 2>/dev/null || true
  echo "$dir"
}

profile_set_meta() {
  local id type version loader build dir
  id="$(safe_profile_id "${1:-}")"; type="$(safe_profile_type "${2:-}")"; version="$(safe_version_token "${3:-}")"; loader="${4:--}"; build="${5:--}"; dir="$PROFILES_DIR/$id"
  [[ -d "$dir" ]] || { echo "Profile not found" >&2; exit 3; }
  write_profile_files "$dir" "$id" "$type" "$version" "$loader" "$build" "official"
  echo "$dir/.minecraft-profile.json"
}

profile_backup_current() {
  mkdir -p "$VERSION_BACKUP_DIR"
  local ts out apath
  ts="$(date +%F-%H%M%S)"; out="$VERSION_BACKUP_DIR/$ts"; apath="$(active_path)"; mkdir -p "$out"
  for item in world world_nether world_the_end server.properties eula.txt whitelist.json ops.json banned-players.json banned-ips.json plugins mods .minecraft-profile.json; do [[ -e "$apath/$item" ]] && cp -a "$apath/$item" "$out/"; done
  [[ -f "$(service_fragment)" ]] && cp -p "$(service_fragment)" "$out/minecraft.service.copy" || true
  [[ -f "$RUN_CURRENT" ]] && cp -p "$RUN_CURRENT" "$out/run-current.sh.copy" || true
  chown -R iad:iad "$out" 2>/dev/null || true
  echo "$out"
}

profile_preflight() {
  local id dir current_version target_version
  id="$(safe_profile_id "${1:-}")"; dir="$PROFILES_DIR/$id"; [[ -d "$dir" ]] || { echo "Profile not found" >&2; exit 3; }
  current_version="$(detect_core | grep '^MINECRAFT_VERSION=' | cut -d= -f2- || echo unknown)"; target_version="$(json_value "$dir/.minecraft-profile.json" minecraftVersion)"
  echo "TARGET=$id"; echo "TARGET_PATH=$dir"; echo "CURRENT_VERSION=$current_version"; echo "TARGET_VERSION=$target_version"; echo "BACKUP_REQUIRED=yes"; echo "STAGED_TEST_AVAILABLE=yes"
  if [[ "$current_version" != "unknown" && "$target_version" < "$current_version" ]]; then echo "ALLOWED=no"; echo "BLOCKED_REASON=Downgrade is blocked by default"; else echo "ALLOWED=yes"; echo "BLOCKED_REASON="; fi
}

profile_test() {
  local id dir
  id="$(safe_profile_id "${1:-}")"; dir="$PROFILES_DIR/$id"; [[ -d "$dir" ]] || { echo "Profile not found" >&2; exit 3; }
  [[ -f "$dir/server.jar" || -f "$dir/fabric-server-launch.jar" || -x "$dir/run.sh" ]] || { echo "No runnable artifact in profile" >&2; exit 4; }
  echo "STAGED_TEST=skipped-safe-manual"; echo "Profile has runnable artifact. Full launch test is performed during switch verification."
}

profile_switch() {
  local id dir backup current_id current_path
  id="$(safe_profile_id "${1:-}")"; dir="$PROFILES_DIR/$id"; [[ -d "$dir" ]] || { echo "Profile not found" >&2; exit 3; }
  profile_preflight "$id" | grep -q '^ALLOWED=yes' || { profile_preflight "$id"; exit 4; }
  current_id="$(active_profile_id)"; current_path="$(active_path)"; backup="$(profile_backup_current)"
  systemctl stop "$SERVICE" || true
  python3 - "$PREVIOUS_JSON" "$current_id" "$current_path" <<'PY'
import json, sys, datetime
open(sys.argv[1], 'w', encoding='utf-8').write(json.dumps({"id":sys.argv[2],"path":sys.argv[3],"savedAt":datetime.datetime.now().isoformat(timespec='seconds')}, ensure_ascii=False, indent=2)+'\n')
PY
  python3 - "$CURRENT_JSON" "$id" "$dir" <<'PY'
import json, sys, datetime
open(sys.argv[1], 'w', encoding='utf-8').write(json.dumps({"id":sys.argv[2],"path":sys.argv[3],"savedAt":datetime.datetime.now().isoformat(timespec='seconds')}, ensure_ascii=False, indent=2)+'\n')
PY
  ln -sfn "$dir" "$CURRENT_LINK"; chown -h iad:iad "$CURRENT_LINK" 2>/dev/null || true
  systemctl start "$SERVICE"
  sleep 3
  echo "backup=$backup"; echo "current=$id"; systemctl is-active "$SERVICE" || true; logs 100 | tail -n 80
}

profile_rollback() {
  local id path current_id current_path
  id="$(json_value "$PREVIOUS_JSON" id)"; [[ -n "$id" ]] || { echo "No previous profile" >&2; exit 4; }
  current_id="$(active_profile_id)"; current_path="$(active_path)"
  [[ "$id" == "legacy-server" ]] && path="$MC_DIR" || path="$PROFILES_DIR/$id"
  [[ -d "$path" ]] || { echo "Previous profile path missing" >&2; exit 4; }
  systemctl stop "$SERVICE" || true
  python3 - "$PREVIOUS_JSON" "$current_id" "$current_path" <<'PY'
import json, sys, datetime
open(sys.argv[1], 'w', encoding='utf-8').write(json.dumps({"id":sys.argv[2],"path":sys.argv[3],"savedAt":datetime.datetime.now().isoformat(timespec='seconds')}, ensure_ascii=False, indent=2)+'\n')
PY
  python3 - "$CURRENT_JSON" "$id" "$path" <<'PY'
import json, sys, datetime
open(sys.argv[1], 'w', encoding='utf-8').write(json.dumps({"id":sys.argv[2],"path":sys.argv[3],"savedAt":datetime.datetime.now().isoformat(timespec='seconds')}, ensure_ascii=False, indent=2)+'\n')
PY
  ln -sfn "$path" "$CURRENT_LINK"; systemctl start "$SERVICE"; sleep 3; echo "current=$id"; systemctl is-active "$SERVICE" || true; logs 100 | tail -n 80
}

profile_tail_log() {
  local id dir
  id="$(safe_profile_id "${1:-}")"; dir="$PROFILES_DIR/$id"
  [[ -f "$dir/logs/latest.log" ]] && tail -n 200 "$dir/logs/latest.log" || tail -n 200 "$dir/logs/staged-test.log" 2>/dev/null || true
}

rcon_password_generate() {
  python3 - <<'PYGEN'
import secrets, string
alphabet = string.ascii_letters + string.digits
print(''.join(secrets.choice(alphabet) for _ in range(28)))
PYGEN
}

rcon_python() {
  local command="$1"
  local port password
  port="$(properties_get rcon.port)"; [[ -n "$port" ]] || port="25575"
  password="$(properties_get rcon.password)"
  [[ -n "$password" ]] || { echo "RCON password is empty" >&2; exit 5; }
  python3 - "$port" "$password" "$command" <<'PY'
import socket, struct, sys, itertools
port = int(sys.argv[1]); password = sys.argv[2]; command = sys.argv[3]
_counter = itertools.count(10)
def packet(req_id, typ, body):
    payload = struct.pack('<ii', req_id, typ) + body.encode('utf-8') + b'\x00\x00'
    return struct.pack('<i', len(payload)) + payload
def recv(sock):
    header = sock.recv(4)
    if len(header) < 4: raise RuntimeError('RCON empty response')
    size = struct.unpack('<i', header)[0]
    data = b''
    while len(data) < size:
        chunk = sock.recv(size - len(data))
        if not chunk: break
        data += chunk
    if len(data) < 10: raise RuntimeError('RCON invalid response')
    req_id, typ = struct.unpack('<ii', data[:8])
    body = data[8:-2].decode('utf-8', errors='replace')
    return req_id, typ, body
try:
    with socket.create_connection(('127.0.0.1', port), timeout=5) as sock:
        auth_id = next(_counter)
        sock.sendall(packet(auth_id, 3, password))
        resp_id, _, _ = recv(sock)
        if resp_id == -1:
            raise RuntimeError('RCON auth failed')
        cmd_id = next(_counter)
        sock.sendall(packet(cmd_id, 2, command))
        parts=[]
        sock.settimeout(2)
        while True:
            try:
                rid, _, body = recv(sock)
                parts.append(body)
                if rid == cmd_id: break
            except socket.timeout:
                break
        print('\n'.join(p for p in parts if p))
except Exception as exc:
    print(str(exc), file=sys.stderr)
    raise SystemExit(10)
PY
}

rcon_preflight() {
  local service_active enable port pass port_listen auth list_result warning
  service_active="no"; systemctl is-active --quiet "$SERVICE" && service_active="yes"
  [[ -f "$MC_DIR/server.properties" ]] && echo "SERVER_PROPERTIES_FOUND=yes" || echo "SERVER_PROPERTIES_FOUND=no"
  echo "SERVICE_ACTIVE=$service_active"
  enable="$(properties_get enable-rcon)"; port="$(properties_get rcon.port)"; pass="$(properties_get rcon.password)"; [[ -n "$port" ]] || port="25575"
  echo "ENABLE_RCON=${enable:-false}"; echo "RCON_PORT=$port"; [[ -n "$pass" ]] && echo "RCON_PASSWORD_SET=yes" || echo "RCON_PASSWORD_SET=no"
  port_listen="no"; ss -ltnp 2>/dev/null | grep -q "127.0.0.1:$port\|:$port" && port_listen="yes"; echo "LOCAL_PORT_LISTENING=$port_listen"
  auth="no"; list_result=""; warning=""
  if [[ "$service_active" == "yes" && "${enable,,}" == "true" && "$port_listen" == "yes" && -n "$pass" ]]; then
    if list_result="$(rcon_python list 2>/tmp/minecraftctl-rcon.err)"; then auth="yes"; else warning="$(cat /tmp/minecraftctl-rcon.err 2>/dev/null || true)"; fi
  fi
  echo "RCON_AUTH_OK=$auth"; echo "LIST_RESULT=$list_result"; echo "WARNING=${warning:-}"
}

rcon_enable() {
  mkdir -p "$BACKUP_DIR/rcon"
  local ts backup password
  ts="$(date +%F-%H%M%S)"; backup="$BACKUP_DIR/rcon/$ts/server.properties"; mkdir -p "$(dirname "$backup")"
  [[ -f "$MC_DIR/server.properties" ]] || { echo "server.properties not found" >&2; exit 3; }
  cp -p "$MC_DIR/server.properties" "$backup"
  password="$(properties_get rcon.password)"; [[ -n "$password" ]] || password="$(rcon_password_generate)"
  printf 'enable-rcon=true\nrcon.port=25575\nrcon.password=%s\n' "$password" | properties_set_many >/dev/null
  chown -R iad:iad "$BACKUP_DIR/rcon" 2>/dev/null || true
  echo "BACKUP_PATH=$backup"; echo "RCON_PORT=25575"; echo "RCON_PASSWORD=$password"; echo "RESTART_REQUIRED=yes"
}

player_json_files() {
  echo -n "WHITELIST_JSON="; [[ -f "$MC_DIR/whitelist.json" ]] && python3 -c 'import json,sys; print(json.dumps(json.load(open(sys.argv[1])), ensure_ascii=False))' "$MC_DIR/whitelist.json" || echo '[]'
  echo -n "OPS_JSON="; [[ -f "$MC_DIR/ops.json" ]] && python3 -c 'import json,sys; print(json.dumps(json.load(open(sys.argv[1])), ensure_ascii=False))' "$MC_DIR/ops.json" || echo '[]'
  echo -n "BANNED_PLAYERS_JSON="; [[ -f "$MC_DIR/banned-players.json" ]] && python3 -c 'import json,sys; print(json.dumps(json.load(open(sys.argv[1])), ensure_ascii=False))' "$MC_DIR/banned-players.json" || echo '[]'
  echo -n "BANNED_IPS_JSON="; [[ -f "$MC_DIR/banned-ips.json" ]] && python3 -c 'import json,sys; print(json.dumps(json.load(open(sys.argv[1])), ensure_ascii=False))' "$MC_DIR/banned-ips.json" || echo '[]'
}

player_name() {
  local p="${1:-}"
  [[ "$p" =~ ^[A-Za-z0-9_]{3,16}$ ]] || { echo "Invalid player name" >&2; exit 2; }
  echo "$p"
}

reason_text() {
  local r="${1:-}"
  r="${r//$'\n'/ }"; r="${r//$'\r'/ }"
  [[ ${#r} -le 120 ]] || { echo "Reason too long" >&2; exit 2; }
  echo "$r"
}

case "${1:-}" in
  diagnostics) diagnostics ;;
  status) systemctl is-active "$SERVICE" || true ;;
  status-full) systemctl status "$SERVICE" --no-pager || true ;;
  status-show) status_show ;;
  is-enabled) systemctl is-enabled "$SERVICE" 2>/dev/null || true ;;
  last-error) last_error ;;
  start) systemctl start "$SERVICE" ;;
  stop) systemctl stop "$SERVICE" ;;
  restart) systemctl restart "$SERVICE" ;;
  logs) logs "${2:-300}" ;;
  listen) listen_mc ;;
  properties-read) cat "$MC_DIR/server.properties" ;;
  properties-write-safe) properties_set_many ;;
  backup|backup-quick) backup_quick ;;
  backup-full) backup_full ;;
  backups-list) backups_list ;;
  version) version_detect ;;
  java-version) java_version ;;
  core-detect) detect_core ;;
  extensions-list) list_extensions "${2:-}" ;;
  extension-backup) backup_file "${2:-}" "${3:-}" ;;
  extension-disable)
    DIR_NAME="$(safe_kind "${2:-}")"; FILE="$(safe_file "${3:-}")"; SRC="$MC_DIR/$DIR_NAME/$FILE"; [[ -f "$SRC" ]] || { echo "File not found" >&2; exit 3; }; [[ "$FILE" == *.disabled ]] && { echo "Already disabled"; exit 0; }; mv "$SRC" "$SRC.disabled"; chown iad:iad "$SRC.disabled" 2>/dev/null || true; echo "$SRC.disabled" ;;
  extension-enable)
    DIR_NAME="$(safe_kind "${2:-}")"; FILE="$(safe_file "${3:-}")"; SRC="$MC_DIR/$DIR_NAME/$FILE"; [[ -f "$SRC" ]] || { echo "File not found" >&2; exit 3; }; [[ "$FILE" == *.disabled ]] || { echo "Already enabled"; exit 0; }; DEST="$MC_DIR/$DIR_NAME/${FILE%.disabled}"; mv "$SRC" "$DEST"; chown iad:iad "$DEST" 2>/dev/null || true; chmod 644 "$DEST"; echo "$DEST" ;;
  extension-delete)
    DIR_NAME="$(safe_kind "${2:-}")"; FILE="$(safe_file "${3:-}")"; SRC="$MC_DIR/$DIR_NAME/$FILE"; [[ -f "$SRC" ]] || { echo "File not found" >&2; exit 3; }; rm -f "$SRC"; echo "deleted=$SRC" ;;
  extension-restore) restore_file "${2:-}" "${3:-}" "${4:-}" ;;
  profiles-detect) profiles_detect ;;
  profiles-list) profiles_list ;;
  profiles-install-wrapper) profiles_install_wrapper ;;
  profile-prepare) profile_prepare "${2:-}" "${3:-}" "${4:-}" "${5:-no}" "${6:-no}" "${7:-no}" "${8:-no}" "${9:-no}" ;;
  profile-set-meta) profile_set_meta "${2:-}" "${3:-}" "${4:-}" "${5:--}" "${6:--}" ;;
  profile-backup-current) profile_backup_current ;;
  profile-preflight) profile_preflight "${2:-}" ;;
  profile-test) profile_test "${2:-}" ;;
  profile-switch) profile_switch "${2:-}" ;;
  profile-rollback) profile_rollback ;;
  profile-tail-log) profile_tail_log "${2:-}" ;;
  rcon-preflight) rcon_preflight ;;
  rcon-enable) rcon_enable ;;
  rcon-test|rcon-list) rcon_python list ;;
  rcon-say) msg="${2:-}"; msg="${msg//$'\n'/ }"; msg="${msg//$'\r'/ }"; [[ -n "$msg" && ${#msg} -le 200 ]] || { echo "Invalid message" >&2; exit 2; }; rcon_python "say $msg" ;;
  rcon-save-all) rcon_python "save-all" ;;
  rcon-whitelist-on) rcon_python "whitelist on" ;;
  rcon-whitelist-off) rcon_python "whitelist off" ;;
  rcon-whitelist-list) rcon_python "whitelist list" ;;
  rcon-whitelist-add) rcon_python "whitelist add $(player_name "${2:-}")" ;;
  rcon-whitelist-remove) rcon_python "whitelist remove $(player_name "${2:-}")" ;;
  rcon-whitelist-reload) rcon_python "whitelist reload" ;;
  rcon-op) rcon_python "op $(player_name "${2:-}")" ;;
  rcon-deop) rcon_python "deop $(player_name "${2:-}")" ;;
  rcon-kick) p="$(player_name "${2:-}")"; r="$(reason_text "${3:-}")"; [[ -n "$r" ]] && rcon_python "kick $p $r" || rcon_python "kick $p" ;;
  rcon-ban) p="$(player_name "${2:-}")"; r="$(reason_text "${3:-}")"; [[ -n "$r" ]] && rcon_python "ban $p $r" || rcon_python "ban $p" ;;
  rcon-pardon) rcon_python "pardon $(player_name "${2:-}")" ;;
  rcon-player-files) player_json_files ;;
  *)
    echo "Allowed actions: diagnostics, status, status-full, status-show, is-enabled, last-error, start, stop, restart, logs, listen, properties-read, properties-write-safe, backup-quick, backup-full, backups-list, version, java-version, core-detect, extensions-list, extension-backup, extension-disable, extension-enable, extension-delete, extension-restore, profiles-detect, profiles-list, profiles-install-wrapper, profile-prepare, profile-set-meta, profile-backup-current, profile-preflight, profile-test, profile-switch, profile-rollback, profile-tail-log, rcon-preflight, rcon-enable, rcon-list, rcon-say, rcon-save-all, rcon-whitelist-on/off/list/add/remove/reload, rcon-op/deop, rcon-kick/ban/pardon, rcon-player-files" >&2
    exit 1 ;;
esac
HELPER

chown root:root "${HELPER_PATH}"
chmod 755 "${HELPER_PATH}"

cat > "${SUDOERS_PATH}" <<EOF2
${TARGET_USER} ALL=(root) NOPASSWD: ${HELPER_PATH} *
EOF2
chmod 440 "${SUDOERS_PATH}"
visudo -c >/dev/null

echo "minecraftctl helper installed: ${HELPER_PATH}"
echo "sudoers installed: ${SUDOERS_PATH}"
echo "Test: sudo -n /usr/local/bin/minecraftctl diagnostics"
