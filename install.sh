#!/usr/bin/env bash
# The one-line bootstrap runs this with bash -c, leaving standard input available.
set -euo pipefail

usage() {
  cat <<'USAGE'
Install BlackPearl on a Samsung TV
  bash install.sh [--address TV_IP] [--profile NAME | --widget FILE.wgt]
                  [--sdb PATH] [--tizen PATH] [--non-interactive]
Missing inputs are prompted for. With --non-interactive supply a private IPv4
address and either a Samsung TV profile name or an already signed BlackPearl WGT.
The SDK must be on PATH, under TIZEN_STUDIO, or supplied explicitly.
USAGE
}
fail() { printf 'BlackPearl: %s\n' "$*" >&2; exit 1; }

address='' profile='' widget='' sdb='' tizen='' unattended=false
while (($#)); do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --non-interactive) unattended=true; shift; continue ;;
    --address|--profile|--widget|--sdb|--tizen)
      [[ $# -ge 2 && -n $2 && $2 != --* ]] || fail "Missing value for $1"
      case "$1" in
        --address) address=$2 ;;
        --profile) profile=$2 ;;
        --widget) widget=$2 ;;
        --sdb) sdb=$2 ;;
        --tizen) tizen=$2 ;;
      esac
      shift 2 ;;
    *) fail "Unknown option $1. See --help." ;;
  esac
done
[[ -z $widget || -z $profile ]] || fail 'Choose --profile or --widget, not both.'
ask() {
  local answer
  printf '%s: ' "$1" >&2
  IFS= read -r answer || fail 'No input. Run from a terminal or supply all options with --non-interactive.'
  [[ -n $answer ]] || fail "$1 is required."
  printf '%s' "$answer"
}
find_tool() {
  local name=$1 path=$2 relative=$3 root
  if [[ -z $path ]]; then
    path=$(type -P "$name" || true)
    for root in "${TIZEN_STUDIO:-}" "$HOME/tizen-studio" /opt/tizen-studio; do
      if [[ -z $path && -n $root && -x $root/$relative ]]; then path=$root/$relative; fi
    done
  fi
  if [[ -z $path ]]; then
    echo "Install Tizen Studio with Web CLI, Samsung TV Extension and Samsung Certificate Extension or supply --$name." >&2
    $unattended && fail "Missing $name."
    path=$(ask "Full path to $name")
  fi
  path=$(type -P "$path") || fail "Cannot execute $name. Check --$name."
  [[ -f $path && -x $path ]] || fail "Cannot execute $name."
  [[ $path == /* ]] || path=$PWD/$path
  printf '%s' "$path"
}

echo 'BlackPearl for Samsung TV'
if [[ -z $address ]]; then
  $unattended && fail 'Missing --address.'
  echo 'On the TV, open Apps > App Settings and enter 12345. Enable Developer Mode.'
  echo 'Enter this computer’s LAN IP in the TV dialog, then restart the TV.'
  echo 'Find the TV’s own IP in Network Status > IP Settings.'
  address=$(ask 'TV IPv4 address')
fi
[[ $address =~ ^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.) && $address =~ ^[0-9]+(\.[0-9]+){3}$ ]] ||
  fail 'Use the TV’s private IPv4 address.'
IFS=. read -ra octets <<< "$address"
for octet in "${octets[@]}"; do
  [[ $octet =~ ^(0|[1-9][0-9]{0,2})$ && $octet -le 255 ]] || fail 'Invalid TV IPv4 address.'
done
if [[ -n $widget ]]; then
  [[ -f $widget && $widget == *.wgt ]] || fail 'Supply an existing signed .wgt file.'
else
  if $unattended && [[ -z $profile ]]; then fail 'Missing --profile or --widget.'; fi
  command -v npm >/dev/null && node -e 'process.exit(+process.versions.node.split(".")[0] < 22 ? 1 : 0)' ||
    fail 'Install Node.js 22 or newer with npm from https://nodejs.org/ or supply --widget.'
fi
command -v unzip >/dev/null || fail 'Install unzip to inspect the widget.'
sdb=$(find_tool sdb "$sdb" tools/sdb)
tizen=$(find_tool tizen "$tizen" tools/ide/bin/tizen)
serial=$address:26101
echo "Connecting to $serial. Accept any connection request on the TV."
"$sdb" connect "$serial" || fail 'Connection failed. Check Developer Mode and the computer address.'
devices=$("$sdb" devices) || fail 'Cannot read the SDK device list.'
awk -v serial="$serial" '$1==serial && $2=="device" {found=1} END {exit !found}' <<< "$devices" ||
  fail 'The selected TV is offline. Check Developer Mode, restart the TV and try again.'

temp=$(mktemp -d "${TMPDIR:-/tmp}/BlackPearlTV.XXXXXXXX")
trap 'rm -rf -- "$temp"' EXIT
if [[ -z $widget ]]; then
  if [[ -z $profile ]]; then
    echo 'In Tizen Studio > Certificate Manager, create a Samsung TV profile with this TV’s DUID.'
    echo 'In Device Manager, permit installation on the TV. Keep your author certificate for updates.'
    profile=$(ask 'Signing profile name (not a password)')
  fi
  source_dir=''
  if [[ -n ${BASH_SOURCE[0]:-} ]]; then
    source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
  fi
  mkdir "$temp/app"
  if [[ -n $source_dir && -f $source_dir/public/config.xml && -f $source_dir/tools/bundle.mjs ]]; then
    (cd "$source_dir" && cp -R src public tools package.json package-lock.json tsconfig.json vite.config.ts "$temp/app/")
  else
    command -v curl >/dev/null && command -v tar >/dev/null || fail 'Install curl and tar to download the TV source.'
    echo 'Downloading BlackPearl TV source from GitHub...'
    curl -fsSL https://codeload.github.com/Svovoniks/BlackPearlTizen/tar.gz/refs/heads/main -o "$temp/source.tar.gz"
    tar -xzf "$temp/source.tar.gz" -C "$temp/app" --strip-components=1
  fi
  (cd "$temp/app" && npm ci --ignore-scripts --include=dev --no-audit --no-fund && npm run build) ||
    fail 'TV build failed. Check Node.js, npm and the internet connection.'
  "$tizen" package -t wgt -s "$profile" -- "$temp/app/dist" || fail 'Signing failed. Check the Samsung TV profile.'
  shopt -s nullglob
  packages=("$temp/app/dist/"*.wgt)
  [[ ${#packages[@]} == 1 ]] || fail 'Expected one signed widget. Check the profile in Certificate Manager.'
  widget=${packages[0]}
fi

cp -- "$widget" "$temp/BlackPearl.wgt"
widget=$temp/BlackPearl.wgt
xml=$(unzip -p "$widget" config.xml) || fail 'Missing widget config.xml.'
[[ $xml == *'id="BPearlTV01.BlackPearl"'* && $xml == *'package="BPearlTV01"'* ]] ||
  fail 'This is not a BlackPearl TV widget.'
for signature in author-signature.xml signature1.xml; do
  [[ -n $(unzip -p "$widget" "$signature" 2>/dev/null) ]] || fail 'A Samsung-signed widget is required.'
done
echo "Installing BlackPearl on $address..."
result=$("$tizen" install -s "$serial" -n BlackPearl.wgt -- "$temp" 2>&1) || {
  echo "$result" >&2
  fail 'Installation failed. Check the TV DUID, installation permission and author certificate.'
}
echo "$result"
if grep -Eiq 'failed|failure|unsuccessful|install error|not (successfully |yet )?(install|completed)|could not install' <<< "$result" ||
   ! grep -Eiq '(^|[^[:alnum:]_])(successfully installed|install(ed)? successfully|install(ation)? (is )?completed)([^[:alnum:]_]|$)' <<< "$result"; then
  fail 'The SDK did not confirm installation. Check the certificate and TV permission in Device Manager.'
fi
echo 'Installed. Open BlackPearl in TV Apps. Enter the PC address and port from Settings > Profile > Phone remote, then pair the code.'
