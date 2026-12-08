#!/bin/sh
# Runs inside the "backup" container. It
#   - makes a full copy of the whole database on the schedule the admin chose (Settings -> Backup, kept in the database),
#   - copies every new backup to a network folder (Windows/NAS share) when one is set up,
#   - makes an extra copy on request, tests the network folder on request,
#   - restores a backup on request (always after taking a safety copy first).
# The admin console talks to this script through small files in the backups folder (.request, .nettest-request, .restore-request).
# Every copy is read back with pg_restore --list before it counts.
BACKUPS=/backups
KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
mkdir -p "$BACKUPS"

json() { printf '%s' "$1" | tr '\t' ' ' | tr -d '\r\n' | tr '"\\' "''" | cut -c1-300; }
q() { psql -tAq -c "$1" 2>/dev/null; }
cfg() { q "SELECT COALESCE(data->>'$1','') FROM settings WHERE key='backup'"; }
strip0() { printf '%s' "$1" | sed 's/^0*\([0-9]\)/\1/'; }

# ---------- network folder (SMB) ----------
net_args() { # prepares $auth and sets $host $share $dir
  host=$(cfg netHost); share=$(cfg netShare); dir=$(cfg netFolder)
  user=$(cfg netUser); pass=$(cfg netPassword); dom=$(cfg netDomain)
  auth=$(mktemp)
  printf 'username = %s\npassword = %s\n' "$user" "$pass" > "$auth"
  [ -n "$dom" ] && printf 'domain = %s\n' "$dom" >> "$auth"
  [ -n "$host" ] && [ -n "$share" ]
}
net_mkdirs() {
  [ -n "$dir" ] || return 0
  acc=""; cmds=""
  oldifs=$IFS; IFS=/
  for seg in $dir; do
    [ -n "$seg" ] || continue
    acc="${acc:+$acc/}$seg"; cmds="$cmds mkdir \"$acc\";"
  done
  IFS=$oldifs
  smbclient "//$host/$share" -A "$auth" -c "$cmds" > /dev/null 2>&1
}
net_send() { # $1 = file; prints a short result; returns 0 ok, 1 error, 2 not enabled
  [ "$(cfg netEnabled)" = "true" ] || return 2
  if ! net_args; then rm -f "$auth"; echo "network folder is not fully set up"; return 1; fi
  net_mkdirs
  name=$(basename "$1")
  out=$(smbclient "//$host/$share" -A "$auth" ${dir:+-D "$dir"} -c "put \"$1\" \"$name\"" 2>&1); rc=$?
  rm -f "$auth"
  case "$out" in *NT_STATUS*|*"failed"*) echo "$out" | tr '\n' ' ' | cut -c1-200; return 1 ;; esac
  [ $rc -eq 0 ] || { echo "$out" | tr '\n' ' ' | cut -c1-200; return 1; }
  echo "copied to //$host/$share/$dir"; return 0
}
net_test() {
  if ! net_args; then rm -f "$auth"; printf '{"result":"error","at":"%s","text":"address or share name is empty"}\n' "$(date -Iseconds)" > "$BACKUPS/.nettest.json"; return; fi
  net_mkdirs
  out=$(smbclient "//$host/$share" -A "$auth" ${dir:+-D "$dir"} -c "ls" 2>&1); rc=$?
  rm -f "$auth"
  case "$out" in *NT_STATUS*) rc=1 ;; esac
  if [ $rc -eq 0 ]; then r=ok; t="connected, the folder is reachable"; else r=error; t="$out"; fi
  printf '{"result":"%s","at":"%s","text":"%s"}\n' "$r" "$(date -Iseconds)" "$(json "$t")" > "$BACKUPS/.nettest.json"
}

# ---------- cloud copy (Google Drive / OneDrive through rclone) ----------
# The admin pastes the code that "rclone authorize" prints on his own computer (Settings -> Backup). From it the rclone
# config is built here; rclone renews the login by itself and keeps the renewed one in .rclone.conf, which is only rebuilt
# when the saved code changes.
RCLONE_CONF="$BACKUPS/.rclone.conf"
cloud_ready() { # prints a short reason and returns 1 when the cloud cannot be used
  command -v rclone > /dev/null 2>&1 || { echo "rclone is not installed in the backup container (the server could not download it when the image was built)"; return 1; }
  ctype=$(cfg cloudType); token=$(cfg cloudToken)
  [ -n "$token" ] || { echo "no cloud login is saved"; return 1; }
  sum=$(printf '%s|%s' "$ctype" "$token" | md5sum | cut -d' ' -f1)
  if [ "$(cat "$BACKUPS/.rclone.sum" 2>/dev/null)" != "$sum" ] || [ ! -s "$RCLONE_CONF" ]; then
    case "$ctype" in
      onedrive)
        # OneDrive needs the id of the drive: ask Microsoft once, with the fresh code
        acc=$(printf '%s' "$token" | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')
        info=$(wget -qO- --timeout=20 --header "Authorization: Bearer $acc" https://graph.microsoft.com/v1.0/me/drive 2>/dev/null)
        did=$(printf '%s' "$info" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p' | head -1)
        dtype=$(printf '%s' "$info" | sed -n 's/.*"driveType":"\([^"]*\)".*/\1/p' | head -1)
        [ -n "$did" ] || { echo "Microsoft did not accept the code (it is valid for about an hour: run the rclone authorize command again and paste the new code)"; return 1; }
        printf '[cloud]\ntype = onedrive\ntoken = %s\ndrive_id = %s\ndrive_type = %s\n' "$token" "$did" "${dtype:-personal}" > "$RCLONE_CONF" ;;
      local) printf '[cloud]\ntype = local\n' > "$RCLONE_CONF" ;; # only used by the tests of this script
      *) printf '[cloud]\ntype = drive\nscope = drive\ntoken = %s\n' "$token" > "$RCLONE_CONF" ;;
    esac
    chmod 600 "$RCLONE_CONF"
    echo "$sum" > "$BACKUPS/.rclone.sum"
  fi
  return 0
}
cloud_folder() { f=$(cfg cloudFolder); echo "${f:-Hoormand-Backups}"; }
cloud_write() { # $1 ok|error, $2 text
  printf '{"result":"%s","at":"%s","text":"%s"}\n' "$1" "$(date -Iseconds)" "$(json "$2")" > "$BACKUPS/.cloud.json"
}
rc_run() { rclone --config "$RCLONE_CONF" --contimeout 30s --timeout 300s --retries 2 --low-level-retries 2 "$@"; }
cloud_send() { # $1 = file; returns 0 ok, 1 error, 2 not enabled
  [ "$(cfg cloudEnabled)" = "true" ] || return 2
  reason=$(cloud_ready) || { cloud_write error "$reason"; return 1; }
  folder=$(cloud_folder)
  if out=$(rc_run copy "$1" "cloud:$folder" 2>&1) && rc_run lsf "cloud:$folder" --include "$(basename "$1")" 2>/dev/null | grep -q .; then
    cloud_write ok "uploaded $(basename "$1") to $folder"
    # keep the cloud tidy too: older than KEEP_DAYS days go, but never fewer than the 5 newest
    if [ "$(rc_run lsf "cloud:$folder" --include 'hoormand-*.dump' 2>/dev/null | wc -l)" -gt 5 ]; then
      rc_run delete "cloud:$folder" --include 'hoormand-*.dump' --min-age "${KEEP_DAYS}d" > /dev/null 2>&1
    fi
    return 0
  fi
  cloud_write error "$(printf '%s' "$out" | tail -n 3 | tr '\n' ' ' | cut -c1-250)"
  return 1
}
cloud_test() {
  reason=$(cloud_ready) || { cloud_write error "$reason"; return; }
  folder=$(cloud_folder); tf=$(mktemp); echo "Hoormand backup test $(date -Iseconds)" > "$tf"
  name="hoormand-connection-test.txt"; cp "$tf" "/tmp/$name"; rm -f "$tf"
  if out=$(rc_run copy "/tmp/$name" "cloud:$folder" 2>&1); then
    rc_run deletefile "cloud:$folder/$name" > /dev/null 2>&1
    cloud_write ok "connected: a test file was written to $folder and removed again"
  else
    cloud_write error "$(printf '%s' "$out" | tail -n 3 | tr '\n' ' ' | cut -c1-250)"
  fi
  rm -f "/tmp/$name"
}

# ---------- browse the network (lets the admin pick the share and folder instead of typing them) ----------
browse() {
  f="$BACKUPS/.browse-request"
  id=$(sed -n 1p "$f"); host=$(sed -n 2p "$f"); bpath=$(sed -n 3p "$f"); user=$(sed -n 4p "$f"); dom=$(sed -n 5p "$f"); pass=$(sed -n 6p "$f")
  rm -f "$f"
  auth=$(mktemp)
  printf 'username = %s\npassword = %s\n' "$user" "$pass" > "$auth"
  [ -n "$dom" ] && printf 'domain = %s\n' "$dom" >> "$auth"
  if [ -z "$bpath" ]; then
    raw=$(smbclient -L "//$host" -A "$auth" -g 2>&1); rc=$?
    items=$(printf '%s\n' "$raw" | sed -n 's/^Disk|\([^|]*\)|.*/\1/p' | grep -v '\$$')
  else
    share=${bpath%%/*}; rest=""
    case "$bpath" in */*) rest=${bpath#*/} ;; esac
    raw=$(smbclient "//$host/$share" -A "$auth" ${rest:+-D "$rest"} -c ls 2>&1); rc=$?
    items=$(printf '%s\n' "$raw" | sed -n 's/^  \(.*[^ ]\)  *\([A-Z]*D[A-Z]*\)  *[0-9][0-9]*  [A-Z][a-z][a-z] .*$/\1/p' | grep -v '^\.\.\?$')
  fi
  rm -f "$auth"
  res=ok; text=""
  case "$raw" in *NT_STATUS*|*"Connection to"*) res=error; text="$raw" ;; esac
  [ $rc -ne 0 ] && [ -z "$items" ] && { res=error; [ -n "$text" ] || text="$raw"; }
  list=""
  if [ "$res" = ok ]; then
    list=$(printf '%s\n' "$items" | sed '/^$/d' | while read -r line; do printf '"%s",' "$(json "$line")"; done)
    list=${list%,}
  fi
  printf '{"id":"%s","result":"%s","path":"%s","text":"%s","items":[%s]}\n' "$(json "$id")" "$res" "$(json "$bpath")" "$(json "$text")" "$list" > "$BACKUPS/.browse.json"
}

# ---------- backup ----------
status() { # $1 ok|error, $2 text, $3 net result, $4 net text
  printf '{"result":"%s","at":"%s","text":"%s","net":"%s","netText":"%s"}\n' "$1" "$(date -Iseconds)" "$(json "$2")" "${3:-off}" "$(json "$4")" > "$BACKUPS/.status.json"
}
take() { # $1 = auto | manual | prerestore
  name="hoormand-$(date +%Y%m%d-%H%M%S)-$1.dump"
  tmp="$BACKUPS/.tmp-$name"
  if ! pg_dump -Fc -f "$tmp" 2> "$BACKUPS/.last-error.txt"; then
    rm -f "$tmp"; status error "pg_dump failed: $(cat "$BACKUPS/.last-error.txt")"; return 1
  fi
  if ! pg_restore --list "$tmp" > /dev/null 2> "$BACKUPS/.last-error.txt"; then
    rm -f "$tmp"; status error "the new copy could not be read back"; return 1
  fi
  mv "$tmp" "$BACKUPS/$name"
  nt=$(net_send "$BACKUPS/$name"); nrc=$?
  cloud_send "$BACKUPS/$name" > /dev/null
  case $nrc in 0) status ok "$name" ok "$nt" ;; 1) status ok "$name" error "$nt" ;; *) status ok "$name" off "" ;; esac
  # keep the last KEEP_DAYS days, but never fewer than the 5 newest copies
  if [ "$(ls "$BACKUPS"/hoormand-*.dump 2>/dev/null | wc -l)" -gt 5 ]; then
    find "$BACKUPS" -name 'hoormand-*.dump' -mtime +"$KEEP_DAYS" 2>/dev/null | while read -r f; do
      [ "$(ls "$BACKUPS"/hoormand-*.dump | wc -l)" -gt 5 ] && rm -f "$f"
    done
  fi
  return 0
}

# ---------- the folders of sent files (/files) and call recordings (/recordings) ----------
# The database copy does not hold the FILES that are sent between colleagues nor the phone system's call recordings. Each folder has its own switch and
# its own schedule in the admin console (Settings -> Backup): "files" (filesBackupEnabled / filesBackupFreq) and "recordings" (recBackupEnabled /
# recBackupFreq; the old single switch foldersEnabled still counts for both until the new ones are saved). A folder is mirrored into $BACKUPS/folders/<name>
# (only what is new or changed is copied; a file removed from the source stays in the copy), daily or weekly, and to the cloud folder when the cloud copy is on.
fld_status() { # $1 target, $2 ok|error, $3 text
  printf '{"result":"%s","at":"%s","text":"%s","size":"%s"}
' "$2" "$(date -Iseconds)" "$(json "$3")" "$(du -sh "$BACKUPS/folders/$1" 2>/dev/null | cut -f1)" > "$BACKUPS/.folders-$1.json"
}
fld_cfg() { # $1 target, $2 enabled|freq
  case "$1" in files) k=filesBackup ;; *) k=recBackup ;; esac
  if [ "$2" = enabled ]; then sfx=Enabled; else sfx=Freq; fi
  v=$(cfg "$k$sfx")
  if [ "$2" = enabled ] && [ -z "$v" ]; then v=$(cfg foldersEnabled); fi
  if [ "$2" = freq ] && [ -z "$v" ]; then v=$(cfg foldersFreq); fi
  echo "$v"
}
# fld_net sends what is new or changed in a mirrored folder to the SAME network folder the database copies go to (Settings -> Backup -> network folder).
fld_net() { # $1 = files | recordings; prints a short text; returns 0 ok, 1 error, 2 not enabled
  t="$1"
  [ "$(cfg netEnabled)" = "true" ] || return 2
  if ! net_args; then rm -f "$auth"; echo "network folder is not fully set up"; return 1; fi
  net_mkdirs
  marker="$BACKUPS/.last-net-$t"; cmds=$(mktemp); failed=0
  started=$(mktemp)
  cd "$BACKUPS/folders" || { rm -f "$auth" "$cmds" "$started"; echo "folder copy is missing"; return 1; }
  # only what is new since the last successful send (everything the first time)
  if [ -f "$marker" ]; then find "$t" -type f -newer "$marker" > "$cmds.list" 2>/dev/null; else find "$t" -type f > "$cmds.list" 2>/dev/null; fi
  : > "$cmds"
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    case "$f" in *'"'*|*';'*) continue ;; esac
    acc=""; oldifs=$IFS; IFS=/
    for seg in $(dirname "$f"); do acc="${acc:+$acc/}$seg"; printf 'mkdir "%s"
' "$acc" >> "$cmds"; done
    IFS=$oldifs
    printf 'put "%s" "%s"
' "$f" "$f" >> "$cmds"
  done < "$cmds.list"
  # the commands are sent in pieces of 300 lines (each piece is one smbclient session)
  split -l 300 "$cmds" "$cmds.part"
  for part in "$cmds".part*; do
    [ -f "$part" ] || continue
    out=$(smbclient "//$host/$share" -A "$auth" ${dir:+-D "$dir"} -c "$(tr '
' ';' < "$part")" 2>&1)
    echo "$out" | grep NT_STATUS | grep -v "OBJECT_NAME_COLLISION" | grep -q . && failed=1
    rm -f "$part"
  done
  rm -f "$auth" "$cmds" "$cmds.list"
  if [ $failed -ne 0 ]; then rm -f "$started"; echo "some files could not be copied to //$host/$share/$dir"; return 1; fi
  mv "$started" "$marker"
  echo "copied to //$host/$share/$dir"; return 0
}
# fld_mirror copies one folder into another (new or changed files only when rsync is there); $3 = a path inside the source that is left out
fld_mirror() { # $1 source, $2 destination, $3 exclude (optional)
  mkdir -p "$2"
  if command -v rsync > /dev/null 2>&1; then
    rsync -a ${3:+--exclude="$3"} "$1/" "$2/" 2>> "$BACKUPS/.folders-error.txt"
  else
    ( cd "$1" && tar -cf - ${3:+--exclude="./$3"} . ) | ( cd "$2" && tar -xf - ) 2>> "$BACKUPS/.folders-error.txt"
  fi
}
# The call recordings the phone system PUSHES to Hoormand are kept inside the files folder (/files/voip). They belong to the RECORDINGS copy, not to
# the colleagues' files: "files" leaves /files/voip out and "recordings" takes it (as folders/recordings/voip-uploaded) together with the folder the
# phone system's recordings are mounted from (/recordings).
fld_run() { # $1 = files | recordings
  t="$1"
  [ -f "$BACKUPS/.folders-$t.running" ] && return 0
  : > "$BACKUPS/.folders-$t.running"
  : > "$BACKUPS/.folders-error.txt"
  mkdir -p "$BACKUPS/folders/$t"
  msg=""; bad=0
  if [ "$t" = files ]; then
    if [ ! -d /files ]; then bad=1; msg="/files is not mounted"; else fld_mirror /files "$BACKUPS/folders/files" voip || { bad=1; msg="$(tail -c 150 "$BACKUPS/.folders-error.txt" | tr '
' ' ')"; }; fi
  else
    got=0
    if [ -d /recordings ]; then got=1; fld_mirror /recordings "$BACKUPS/folders/recordings" || { bad=1; msg="$(tail -c 150 "$BACKUPS/.folders-error.txt" | tr '
' ' ')"; }; fi
    if [ -d /files/voip ]; then
      got=1
      # an older copy kept these inside folders/files/voip: move it over instead of keeping it twice
      if [ -d "$BACKUPS/folders/files/voip" ] && [ ! -d "$BACKUPS/folders/recordings/voip-uploaded" ]; then mv "$BACKUPS/folders/files/voip" "$BACKUPS/folders/recordings/voip-uploaded"; fi
      fld_mirror /files/voip "$BACKUPS/folders/recordings/voip-uploaded" || { bad=1; msg="$msg $(tail -c 150 "$BACKUPS/.folders-error.txt" | tr '
' ' ')"; }
    fi
    [ $got -eq 1 ] || { bad=1; msg="no recordings folder found (/recordings or /files/voip)"; }
  fi
  if [ $bad -eq 0 ] && [ "$(cfg cloudEnabled)" = "true" ] && reason=$(cloud_ready); then
    rc_run copy "$BACKUPS/folders/$t" "cloud:$(cloud_folder)/$t" > /dev/null 2>&1 || { bad=1; msg="cloud copy failed"; }
  fi
  netmsg=""
  if [ $bad -eq 0 ]; then
    netmsg=$(fld_net "$t"); nrc=$?
    [ $nrc -eq 1 ] && { bad=1; msg="network folder: $netmsg"; }
  fi
  rm -f "$BACKUPS/.folders-$t.running"
  if [ $bad -eq 0 ]; then fld_status "$t" ok "copied${netmsg:+ · $netmsg}"; else fld_status "$t" error "$msg"; fi
}
# a copy of folders must never starve the database and the web server: lowest CPU and disk priority for this process and everything it starts
low_priority() { me=$(sh -c 'echo $PPID'); renice -n 19 -p "$me" > /dev/null 2>&1; ionice -c 3 -p "$me" > /dev/null 2>&1; return 0; }
fld_due() { # $1 = files | recordings
  t="$1"
  [ "$(fld_cfg "$t" enabled)" = "true" ] || return 1
  [ -f "$BACKUPS/.folders-$t.running" ] && return 1
  days=7; [ "$(fld_cfg "$t" freq)" = daily ] && days=1
  last=$(cat "$BACKUPS/.last-folders-$t" 2>/dev/null || echo 0)
  [ $(( $(date +%s) - last )) -ge $(( days * 86400 - 3600 )) ] || return 1
  # automatic folder copies run only at night (03:00 - 07:00): they read many gigabytes and slow the whole server while people work
  h=$(strip0 "$(date +%H)"); [ "$h" -ge 3 ] && [ "$h" -lt 7 ]
}

# ---------- schedule ----------
due() {
  [ "$(cfg scheduleEnabled)" = "false" ] && return 1
  mode=$(cfg scheduleMode)
  now=$(date +%s)
  if [ "$mode" = window ]; then
    days=$(q "SELECT COALESCE(array_to_string(ARRAY(SELECT jsonb_array_elements_text(data->'scheduleDays')),','),'') FROM settings WHERE key='backup'")
    [ -n "$days" ] || days=0,1,2,3,4,5,6
    case ",$days," in *",$(date +%w),"*) ;; *) return 1 ;; esac
    from=$(cfg scheduleFrom); to=$(cfg scheduleTo); ev=$(cfg scheduleEveryMinutes)
    [ -n "$from" ] || from=08:00; [ -n "$to" ] || to=18:00; [ -n "$ev" ] || ev=60
    fm=$(( $(strip0 "$(echo "$from" | cut -d: -f1)") * 60 + $(strip0 "$(echo "$from" | cut -d: -f2)") ))
    tm=$(( $(strip0 "$(echo "$to" | cut -d: -f1)") * 60 + $(strip0 "$(echo "$to" | cut -d: -f2)") ))
    nm=$(( $(strip0 "$(date +%H)") * 60 + $(strip0 "$(date +%M)") ))
    { [ $nm -ge $fm ] && [ $nm -le $tm ]; } || return 1
    last=$(cat "$BACKUPS/.last-auto-epoch" 2>/dev/null || echo 0)
    [ $((now - last)) -ge $((ev * 60)) ]
    return $?
  fi
  if [ "$mode" = interval ]; then
    n=$(cfg scheduleEveryHours); [ -n "$n" ] || n=6
    last=$(cat "$BACKUPS/.last-auto-epoch" 2>/dev/null || echo 0)
    [ $((now - last)) -ge $((n * 3600)) ]
    return $?
  fi
  t=$(cfg scheduleTime); [ -n "$t" ] || t=02:00
  days=$(q "SELECT COALESCE(array_to_string(ARRAY(SELECT jsonb_array_elements_text(data->'scheduleDays')),','),'') FROM settings WHERE key='backup'")
  [ -n "$days" ] || days=0,1,2,3,4,5,6
  case ",$days," in *",$(date +%w),"*) ;; *) return 1 ;; esac
  [ "$(cat "$BACKUPS/.last-auto-date" 2>/dev/null)" = "$(date +%Y%m%d)" ] && return 1
  hh=$(strip0 "$(echo "$t" | cut -d: -f1)"); mm=$(strip0 "$(echo "$t" | cut -d: -f2)")
  nh=$(strip0 "$(date +%H)"); nm=$(strip0 "$(date +%M)")
  [ $((nh * 60 + nm)) -ge $((hh * 60 + mm)) ]
}

# ---------- restore ----------
restore() {
  mv "$BACKUPS/.restore-request" "$BACKUPS/.restoring"
  file=$(sed -n 1p "$BACKUPS/.restoring"); by=$(sed -n 2p "$BACKUPS/.restoring"); ip=$(sed -n 3p "$BACKUPS/.restoring"); stamp=$(sed -n 4p "$BACKUPS/.restoring")
  res() { printf '{"result":"%s","at":"%s","text":"%s"}\n' "$1" "$(date -Iseconds)" "$(json "$2")" > "$BACKUPS/.restore.json"; rm -f "$BACKUPS/.restoring"; }
  f="$BACKUPS/$file"
  [ -f "$f" ] || { res error "backup file not found"; return; }
  pg_restore --list "$f" > /dev/null 2>&1 || { res error "the chosen backup is damaged and cannot be read"; return; }
  take prerestore || { res error "could not make the safety copy, nothing was changed"; return; }
  q "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()" > /dev/null
  # one transaction: wipe the old tables and load the backup; if anything fails the current data stays untouched
  if { echo 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'; pg_restore --no-owner -f - "$f"; } | psql -q -1 -v ON_ERROR_STOP=1 > "$BACKUPS/.last-error.txt" 2>&1; then
    id="aud-restore-$(date +%s)"
    psql -q -v id="$id" -v by="$by" -v ip="$ip" -v stamp="$stamp" -v file="$file" > /dev/null 2>&1 <<'SQL'
INSERT INTO audit_logs (id, data) VALUES (:'id', jsonb_build_object('id', :'id', 'timestamp', :'stamp', 'userName', :'by', 'userEmail', '', 'action', 'SECURITY_EVENT', 'severity', 'CRITICAL', 'ipAddress', :'ip', 'details', 'بازگردانی پشتیبان: اطلاعات کل سامانه به نسخهٔ ' || :'file' || ' برگردانده شد.'));
SQL
    res ok "restored $file"
  else
    res error "restore failed, nothing was changed: $(tail -c 200 "$BACKUPS/.last-error.txt")"
  fi
}

echo "backup service started (schedule is read from the admin console settings)"
tick=0
while true; do
  [ -f "$BACKUPS/.restore-request" ] && restore
  [ -f "$BACKUPS/.request" ] && { rm -f "$BACKUPS/.request"; take manual; }
  [ -f "$BACKUPS/.browse-request" ] && browse
  [ -f "$BACKUPS/.nettest-request" ] && { rm -f "$BACKUPS/.nettest-request"; net_test; }
  [ -f "$BACKUPS/.cloudtest-request" ] && { rm -f "$BACKUPS/.cloudtest-request"; cloud_test; }
  if [ $((tick % 30)) -eq 0 ] && due; then
    date +%Y%m%d > "$BACKUPS/.last-auto-date"; date +%s > "$BACKUPS/.last-auto-epoch"
    take auto
  fi
  if [ -f "$BACKUPS/.folders-request" ]; then
    want=$(cat "$BACKUPS/.folders-request"); rm -f "$BACKUPS/.folders-request"
    case "$want" in files|all) ( low_priority; fld_run files ) & ;; esac
    case "$want" in recordings|all) ( low_priority; fld_run recordings ) & ;; esac
  fi
  if [ $((tick % 30)) -eq 0 ]; then
    for t in files recordings; do
      if fld_due "$t"; then date +%s > "$BACKUPS/.last-folders-$t"; ( low_priority; fld_run "$t" ) & fi
    done
  fi
  tick=$((tick + 1))
  sleep 1
done
