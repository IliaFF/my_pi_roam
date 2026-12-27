#!/usr/bin/env bash
# Run as the task owner, not inside the privileged scheduler.
set -eu
if [[ ${1:-} == --help ]]; then
 cat <<'HELP'
probe.sh SIGNAL file PATH             # exists
probe.sh SIGNAL change PATH           # metadata/size differs from start
probe.sh SIGNAL log PATH LITERAL      # in last 256 KiB (including existing lines)
probe.sh SIGNAL process PID           # original Linux process exited
probe.sh SIGNAL http URL              # HTTP 2xx
probe.sh SIGNAL command PROGRAM ARGS... # exit 0, e.g. test -s result.csv
Run on this VPS. INTERVAL=10 (seconds). Stops when the signal directory disappears.
HELP
 exit 0
fi
signal=${1:?}; mode=${2:?}; arg=${3:?}; shift 2
[[ $signal == "$HOME"/.local/state/pi/watchdogs/*/ready && -d ${signal%/*} ]] || exit 2
interval=${INTERVAL:-10}; [[ $interval =~ ^[1-9][0-9]{0,4}$ ]] || exit 2
stamp(){ stat -Lc '%d:%i:%s:%y:%z' -- "$arg" 2>/dev/null || echo missing; }
identity(){ local line; IFS= read -r line < "/proc/$arg/stat" || return 1; line=${line##*) }; [[ $line != Z* ]] || return 1; awk '{print $20}' <<< "$line"; }
case $mode in
 change) initial=$(stamp);;
 process) [[ $arg =~ ^[1-9][0-9]*$ ]] || exit 2; initial=$(identity 2>/dev/null || true);;
 log) : "${2:?literal required}";;
 http|command|file) ;;
 *) exit 2;;
esac
while [[ -d ${signal%/*} && ! -e $signal ]]; do
 case $mode in
  file) [[ -f $arg ]] && break;;
  change) [[ $(stamp) != "$initial" ]] && break;;
  process) [[ -z $initial || $(identity 2>/dev/null || true) != "$initial" ]] && break;;
  log) [[ -f $arg ]] && tail -c 262144 -- "$arg" | grep -qF -- "$2" && break;;
  http) code=$(curl -q --proto '=https,http' --max-time 10 -s -o /dev/null -w '%{http_code}' -- "$arg" || true); [[ $code == 2?? ]] && break;;
  command) timeout -k 2 15 "$@" </dev/null >/dev/null 2>&1 && break;;
 esac
 sleep "$interval"
done
if [[ -d ${signal%/*} ]]; then (set -C; : > "$signal"); fi
