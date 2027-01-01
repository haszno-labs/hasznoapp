#!/bin/sh
# haszno-blue: passes a job to BLUE, the chief agent in the Haszno desktop app.
set -u
usage() { cat <<'EOF'
blue                         BLUE Code: beszélgetés BLUE-val itt, a terminálban
blue agent AZONOSÍTÓ         egy ügynök követése és üzenet neki (például tmux:default:%4)
blue "feladat"               átadja BLUE-nak (ha már dolgozik, üzenetként kapja meg)
blue plan "cél"              tervet készít, szétosztja a szabad paneleid között, és addig megy, amíg a cél megvan
blue --shop NÉV "feladat"    egy adott webshopon
blue --wait "feladat"        megvárja a végét, és kiírja az összegzést
blue test [--db] ["parancs"] teszt a saját szervereden vagy itt, egyszerre egy (--db: ideiglenes adatbázissal)
blue test local [on|off]     futhat-e teszt ezen a gépen
blue test cloud [on|off]     futhat-e teszt a Claude-felhőben, ha a szervered foglalt vagy nincs
blue status                  ki min dolgozik most
blue cloud                   hogy áll a Claude-felhő: fiókonként a keret, és ki dolgozik
blue wait                    megvárja, amíg BLUE elkészül (legfeljebb 30 perc)
blue stop                    leállítja a csapatot
blue phone                   mit tehet a telefon: a két kapcsoló állása
blue phone on                bekapcsolná mindkettőt: a telefonodon kell jóváhagynod
blue phone off               kikapcsolja mindkettőt
blue terminal                használhat-e BLUE terminált
blue terminal on             bekapcsolná: a telefonodon kell jóváhagynod
blue terminal off            kikapcsolja
blue auto                    be van-e kapcsolva az Automata mód
blue auto on                 bekapcsolná: a telefonodon kell jóváhagynod
blue auto off                kikapcsolja
blue login                   melyik böngészőfelület vár belépésre
blue login SZÁM              ügynököknek: ez a felület a tulajdonos belépésére vár (előbb: taskSpaces.handOff)
blue login SZÁM --kod        ugyanez, kétlépcsős kódra
blue login SZÁM --kesz       már nem vár
BLUE csak vázlatot ment, közzétenni nem tud. Hosszú szöveg a bemenetről: blue - < feladat.txt
EOF
}
if [ -n "${HASZNO_BLUE_SOCKET:-}" ]; then sock=$HASZNO_BLUE_SOCKET
elif [ "$(uname)" = Darwin ]; then sock="$HOME/Library/Application Support/Haszno/blue/control.sock"
else sock="${XDG_CONFIG_HOME:-$HOME/.config}/Haszno/blue/control.sock"; fi

dir=${sock%/*}
answers() { [ -S "$sock" ] && curl -s -o /dev/null --max-time 5 --unix-socket "$sock" http://blue/status; }
# wake: starts the app in the background, without a window, and waits until it answers.
wake() {
  app=$(sed -n 3p "$dir/app" 2>/dev/null)
  [ -n "$app" ] && [ -x "$app" ] || return 1
  # In a session of its own: closing the terminal, or Ctrl+C in it, must not end the app.
  # Over SSH there is no screen in the environment; the user's own service manager knows the one they sit at.
  if [ "$(uname)" = Darwin ]; then open -n -g -j "${app%/Contents/MacOS/*}" --args --hidden || return 1
  elif command -v systemd-run >/dev/null 2>&1 && systemctl --user show-environment 2>/dev/null | grep -Eq '^(WAYLAND_)?DISPLAY=.'; then
    # What the app leaves running when it quits goes on: the panels of the agents, and its own new start after an update.
    systemd-run --user --collect --quiet -p KillMode=process -p OOMPolicy=continue "$app" --hidden || return 1
  elif [ -z "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then return 1
  else env -u CLAUDE_CONFIG_DIR setsid "$app" --hidden </dev/null >/dev/null 2>&1 & fi
  echo 'A Haszno app indul a háttérben…'
  n=0
  while [ $n -lt 45 ]; do
    sleep 1
    answers && return 0
    n=$((n + 1))
  done
  return 1
}
# Electron does not start with all of them. The program puts them back for what it starts itself.
keep_options() {
  [ -z "${NODE_OPTIONS:-}" ] || export HASZNO_NODE_OPTIONS="$NODE_OPTIONS"
  unset NODE_OPTIONS
}
# Tests need the runtime alone, even when BLUE is asleep.
if [ "${1:-}" = test ]; then
  shift
  keep_options
  run=$(sed -n 1p "$dir/app" 2>/dev/null) js=$(sed -n 2p "$dir/app" 2>/dev/null)
  [ -f "$run" ] && [ -x "$run" ] && [ -n "$js" ] || { echo 'A blue test futtatásához nyisd meg egyszer a legújabb Haszno appot.' >&2; exit 3; }
  export ELECTRON_RUN_AS_NODE=1 HASZNO_BLUE_SOCKET="$sock"
  # Only the runtime can see inside app.asar. AppRun needs --no-sandbox at the end.
  exec "$run" -e '
    const [file, ...args] = process.argv.slice(1)
    const script = file.startsWith("/") ? file : process.resourcesPath + "/" + file
    if (!require("fs").existsSync(script)) { console.error("A blue test futtatásához frissítsd a Haszno appot."); process.exit(3) }
    require(script).start(args.slice(0, -1))
  ' -- "${js%/*}/test-run.js" "$@" --no-sandbox
fi
# Without a job, in a terminal: BLUE Code. Another program that calls it like this still gets the list of commands.
if [ "${1:-}" = agent ] && { [ $# -ne 2 ] || [ ! -t 0 ] || [ ! -t 1 ]; }; then
  echo 'Terminálban így használhatod: blue agent tmux:default:%4' >&2
  exit 2
fi
if { [ $# -eq 0 ] || [ "$1" = agent ]; } && [ -t 0 ] && [ -t 1 ]; then
  command -v curl >/dev/null 2>&1 || { echo 'A blue parancshoz a curl program kell. Telepítsd, például: sudo apt install curl' >&2; exit 3; }
  if ! answers && ! wake; then
    echo 'BLUE nem érhető el: nyisd meg a Haszno appot, és a BLUE csapata oldalon kapcsold be az „Egész gép” kapcsolót.' >&2
    exit 3
  fi
  run=$(sed -n 1p "$dir/app" 2>/dev/null) js=$(sed -n 2p "$dir/app" 2>/dev/null)
  [ -n "$run" ] && [ -n "$js" ] || { echo 'A BLUE Code-hoz újabb Haszno app kell. Addig: blue help' >&2; exit 3; }
  keep_options
  export ELECTRON_RUN_AS_NODE=1 HASZNO_BLUE_SOCKET="$sock"
  # An AppImage: a mount of its own, which stays when the app closes or updates. The last word keeps AppRun from putting --no-sandbox first, which node refuses.
  case $js in
    /*) exec "$run" "$js" "$@" ;;
    *) exec "$run" -e 'process.argv.pop(); require(process.resourcesPath + "/" + process.argv[1])' -- "$js" "$@" --no-sandbox ;;
  esac
fi

[ -S "$sock" ] || case ${1:-help} in help | -h | --help) ;; *)
  echo 'BLUE nem érhető el: nyisd meg a Haszno appot (0.7 vagy újabb), és a BLUE csapata oldalon kapcsold be az „Egész gép” kapcsolót.' >&2
  exit 3 ;;
esac

# say METHOD PATH: sends stdin, prints the answer; fails when the app refused.
say() {
  out=$(curl -sS --max-time 150 --unix-socket "$sock" -X "$1" --data-binary @- -w '%{http_code}' "http://blue$2") ||
    { echo 'A Haszno app nem válaszol.' >&2; exit 3; }
  text=${out%???}
  [ "${out#"$text"}" = 200 ] && { printf '%s' "$text"; return 0; }
  printf '%s' "$text" >&2
  exit 1
}
wait_done() {
  n=0
  while [ $n -lt 360 ]; do
    answer=$(say GET /status </dev/null) || exit $?
    case $answer in 'BLUE dolgozik'*) ;; *) printf '%s\n' "$answer"; return 0 ;; esac
    n=$((n + 1))
    sleep 5
  done
  printf '%s\n' "$answer"
  echo 'BLUE még dolgozik. Később: blue wait' >&2
  exit 4
}

case ${1:-help} in
  help | -h | --help) usage; exit 0 ;;
  status) say GET /status </dev/null; exit ;;
  # With more words it is a job that begins like this.
  cloud) [ $# -gt 1 ] || { say GET /cloud </dev/null; exit; } ;;
  wait) wait_done; exit ;;
  stop) say POST /stop </dev/null; exit ;;
  phone | terminal | auto) case ${2:-status} in
    status) say GET "/$1" </dev/null; exit ;;
    on | off) say POST "/$1?to=$2" </dev/null; exit ;;
    *) usage >&2; exit 2 ;;
  esac ;;
  login)
    [ $# -gt 1 ] || { say GET /login </dev/null; exit; }
    case $2 in *[!0-9]* | '') usage >&2; exit 2 ;; esac
    [ $# -le 3 ] || { usage >&2; exit 2; }
    case ${3:-} in '') what=login ;; --kod) what=code ;; --kesz) what=done ;; *) usage >&2; exit 2 ;; esac
    tmux=${TMUX:-}; tmux=${tmux%%,*}; pane=${TMUX_PANE:-}
    from=${tmux##*/}:${pane#%}
    case $from in *[!A-Za-z0-9._:-]*) from= ;; esac
    say POST "/login?space=$2&what=$what&from=$from" </dev/null; exit ;;
esac
shop='' wait='' plan=''
while :; do
  case ${1:-} in
    --shop) [ $# -ge 2 ] || { usage >&2; exit 2; }; shop=$2; shift 2 ;;
    --wait) wait=1; shift ;;
    plan) [ -z "$plan" ] || break; plan=1; shift ;;
    -?*) echo "Ismeretlen kapcsoló: $1" >&2; usage >&2; exit 2 ;;
    *) break ;;
  esac
done
case $shop in *[!A-Za-z0-9._-]*) echo 'Hibás webshopnév.' >&2; exit 2 ;; esac
[ $# -ge 1 ] || { usage >&2; exit 2; }
if [ -n "$plan" ]; then
  if [ "$*" = - ]; then goal=$(cat); else goal=$*; fi
  [ -n "$goal" ] || { usage >&2; exit 2; }
  printf 'Tervezd meg ezt a célt, és oszd szét a gépen futó ügynökök között (propose_plan): először a szabad, már nyitott panelek kapjanak feladatot, új panel csak akkor nyíljon, ha nincs megfelelő. Ha megálltak, nézd meg, elérték-e a célt, és ha nem, menj tovább. A cél: %s' "$goal" | say POST "/ask?shop=$shop"
elif [ "$*" = - ]; then say POST "/ask?shop=$shop"; else printf '%s' "$*" | say POST "/ask?shop=$shop"; fi || exit $?
[ -z "$wait" ] || { sleep 2; wait_done; }
