#!/usr/bin/env bash
# Run only on the trusted machine holding the TV profile. Never enable tracing.
set +x
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
repo=Svovoniks/BlackPearlTizen
keys="$HOME/BlackPearlTV-keys"
author='' distributor='' ap='' dp='' prepare=false
while (($#)); do
  case "$1" in
    --prepare-keys) prepare=true; shift ;;
    --author) author=${2:?}; shift 2 ;;
    --distributor) distributor=${2:?}; shift 2 ;;
    --author-password-file) ap=${2:?}; shift 2 ;;
    --distributor-password-file) dp=${2:?}; shift 2 ;;
    --keys) keys=${2:?}; shift 2 ;;
    --help) echo 'configure-ci.sh [--prepare-keys] [--author PATH] [--distributor PATH] [--keys DIR] [--author-password-file FILE] [--distributor-password-file FILE]'; exit 0 ;;
    *) echo "Unknown option $1" >&2; exit 1 ;;
  esac
done
if "$prepare"; then
  [[ -z "$author$distributor$ap$dp" ]] || { echo 'Run --prepare-keys separately from certificate setup.' >&2; exit 1; }
else
  [[ -n "$author" ]] || read -r -p 'Samsung TV author .p12 path: ' author
  [[ -n "$distributor" ]] || read -r -p 'Samsung TV distributor .p12 path: ' distributor
  [[ -s "$author" && -s "$distributor" && ! "$author" -ef "$distributor" ]] || { echo 'Supply both profile files.' >&2; exit 1; }
  if [[ -n "$ap" ]]; then author_password=$(cat "$ap")
  else read -r -s -p 'Author password: ' author_password; echo; fi
  if [[ -n "$dp" ]]; then distributor_password=$(cat "$dp")
  else read -r -s -p 'Distributor password (Enter for same): ' distributor_password; echo; fi
  distributor_password=${distributor_password:-$author_password}
  [[ -n "$author_password" ]] || { echo 'Use password-protected Samsung certificates.' >&2; exit 1; }
fi

# Only the trusted main branch may deploy to this environment.
base="repos/$repo/environments/tv-signing"
gh api "$base" --jq '.deployment_branch_policy.custom_branch_policies' | grep -qx true ||
  { echo 'Configure the tv-signing environment to allow only the main branch.' >&2; exit 1; }
gh api "$base/deployment-branch-policies" --jq '(.total_count == 1 and .branch_policies[0].name == "main" and .branch_policies[0].type == "branch")' | grep -qx true ||
  { echo 'Expected a main-only branch policy.' >&2; exit 1; }

keys=$(node -e 'console.log(require("node:path").resolve(process.argv[1]))' "$keys")
case "$keys/" in "$PWD/"*) echo 'Keep the keys outside the checkout.' >&2; exit 1 ;; esac
bundle="$keys/BlackPearlTV-enrollment.json"
configured=$(gh secret list --env tv-signing --repo "$repo" --json name --jq '.[] | select(.name=="TV_RELEASE_PEM" or .name=="TV_FEED_KEY") | .name')
if [[ -n "$configured" && ( ! -s "$keys/release-key.pem" || ! -s "$bundle" ) ]]; then
  echo 'Restore your existing keys and enrollment bundle before updating this profile.' >&2
  exit 1
fi
if [[ ! -d "$keys" ]]; then node tools/create-keys.mjs "$keys"; fi
chmod 700 "$keys"
node --input-type=module - "$keys" "$bundle" <<'JS'
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createPrivateKey, createPublicKey, randomBytes } from 'node:crypto';
const [, , dir, path] = process.argv;
const publicKey = createPublicKey(createPrivateKey(readFileSync(dir+'/release-key.pem'))).export({type:'spki',format:'pem'});
const pinned = createPublicKey(readFileSync('tools/release-public.pem')).export({type:'spki',format:'pem'});
if (pinned !== publicKey) throw Error('Restore the original publisher key. The selected key does not match the release pin.');
const feed = 'https://github.com/Svovoniks/BlackPearlTizen/releases/latest/download/manifest.json';
const oldFeed = 'https://raw.githubusercontent.com/Svovoniks/BlackPearlTizen/tv-feed/manifest.json';
if (!existsSync(path)) writeFileSync(path, JSON.stringify({
  publicKey, feed, feedKey: randomBytes(32).toString('base64')
}), { flag: 'wx', mode: 0o600 });
const bundle = JSON.parse(readFileSync(path));
if (publicKey !== bundle.publicKey || ![oldFeed, feed].includes(bundle.feed) || Buffer.from(bundle.feedKey,'base64').length !== 32)
  throw Error('Restore the original key pair and enrollment bundle.');
if (bundle.feed === oldFeed) {
  const {renameSync} = await import('node:fs');
  writeFileSync(path+'.new', JSON.stringify({publicKey, feed, feedKey:bundle.feedKey}), { flag: 'wx', mode: 0o600 });
  renameSync(path+'.new', path);
}
JS
put() { gh secret set "$1" --env tv-signing --repo "$repo"; }
encode() { base64 | tr -d '\r\n'; }
if ! "$prepare"; then
  encode <"$author" | put TV_AUTHOR_P12
  printf '%s' "$author_password" | encode | put TV_AUTHOR_PASSWORD
  encode <"$distributor" | put TV_DISTRIBUTOR_P12
  printf '%s' "$distributor_password" | encode | put TV_DISTRIBUTOR_PASSWORD
fi
encode <"$keys/release-key.pem" | put TV_RELEASE_PEM
node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1])).feedKey)' "$bundle" | put TV_FEED_KEY
if "$prepare"; then
  echo 'Update keys prepared. Run again without --prepare-keys to configure the Samsung profile.'
else
  echo 'Signing secrets configured.'
fi
echo "Transfer only $bundle privately to the Windows host."
