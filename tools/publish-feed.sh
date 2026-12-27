#!/usr/bin/env bash
# The feed branch is an independent history of signed metadata and encrypted packages.
set -euo pipefail
dir=${1:?Supply the signed feed directory}
export GIT_INDEX_FILE
GIT_INDEX_FILE=$(mktemp)
trap 'rm -f "$GIT_INDEX_FILE"' EXIT
git read-tree --empty
parents=()
previous=''
if [[ -n "$(git ls-remote --heads origin refs/heads/tv-feed)" ]]; then
  git fetch --no-tags origin refs/heads/tv-feed
  previous=$(git show FETCH_HEAD:manifest.json)
  parents=(-p FETCH_HEAD)
  git read-tree FETCH_HEAD
fi

package=$(node --input-type=module - "$dir" "$previous" <<'JS'
import { readFileSync } from 'node:fs';
const [, , directory, previous] = process.argv;
function decode(input) {
  const {payload, signature} = JSON.parse(input);
  const offer = JSON.parse(Buffer.from(payload,'base64'));
  if (!signature || offer.appId !== 'BPearlTV01.BlackPearl' || offer.channel !== 'private' ||
      !offer.encrypted || !/^\d+\.\d+\.\d+$/.test(offer.version) ||
      offer.package !== 'BlackPearl-' + offer.version + '.wgt.enc') throw Error('Expected a private TV release.');
  return offer;
}
const current = decode(readFileSync(directory + '/manifest.json'));
if (previous) {
  const before = decode(previous).version.split('.').map(Number);
  const after = current.version.split('.').map(Number);
  const i = before.findIndex((n,i) => n !== after[i]);
  if (i < 0 || before[i] >= after[i]) throw Error('Bump the TV version before publishing.');
}
const file = readFileSync(directory + '/' + current.package);
if (file.length <= 28 || file.subarray(0,4).equals(Buffer.from('504b0304','hex')))
  throw Error('Unexpected package format.');
console.log(current.package);
JS
)
for filename in manifest.json "$package"; do
  blob=$(git hash-object -w -- "$dir/$filename")
  git update-index --add --cacheinfo "100644,$blob,$filename"
done
commit=$(git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
  commit-tree "$(git write-tree)" "${parents[@]}" -m "Publish $package")
git push origin "$commit:refs/heads/tv-feed"
