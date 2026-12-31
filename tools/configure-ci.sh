#!/usr/bin/env bash
# Run only on the trusted machine holding the release key. Never enable tracing.
set +x
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
repo=Svovoniks/BlackPearlTizen
keys="$HOME/BlackPearlTV-keys"
while (($#)); do
  case "$1" in
    --keys) keys=${2:?}; shift 2 ;;
    --help) echo 'configure-ci.sh [--keys DIR]'; exit 0 ;;
    *) echo "Unknown option $1" >&2; exit 1 ;;
  esac
done

# Only the trusted main branch may deploy to this environment.
base="repos/$repo/environments/tv-signing"
gh api "$base" --jq '.deployment_branch_policy.custom_branch_policies' | grep -qx true ||
  { echo 'Configure the tv-signing environment to allow only the main branch.' >&2; exit 1; }
gh api "$base/deployment-branch-policies" --jq '(.total_count == 1 and .branch_policies[0].name == "main" and .branch_policies[0].type == "branch")' | grep -qx true ||
  { echo 'Expected a main-only branch policy.' >&2; exit 1; }

keys=$(node -e 'console.log(require("node:path").resolve(process.argv[1]))' "$keys")
case "$keys/" in "$PWD/"*) echo 'Keep the keys outside the checkout.' >&2; exit 1 ;; esac
[[ -s "$keys/release-key.pem" ]] || { echo 'Restore the original publisher key.' >&2; exit 1; }
node --input-type=module - "$keys" <<'JS'
import { readFileSync } from 'node:fs';
import { createPrivateKey, createPublicKey } from 'node:crypto';
const key = createPrivateKey(readFileSync(process.argv[2] + '/release-key.pem'));
const publicKey = createPublicKey(key).export({type:'spki',format:'pem'});
const pinned = createPublicKey(readFileSync('tools/release-public.pem')).export({type:'spki',format:'pem'});
if (pinned !== publicKey) throw Error('Restore the original publisher key. The selected key does not match the release pin.');
JS
base64 <"$keys/release-key.pem" | tr -d '\r\n' | gh secret set TV_RELEASE_PEM --env tv-signing --repo "$repo"
echo 'Publisher key configured.'
