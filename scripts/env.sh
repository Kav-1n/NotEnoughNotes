# Source from the repo root: `. scripts/env.sh` — puts the Node version in .node-version on PATH via nvm.
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
nvm use "$(tr -d '[:space:]' < "$(dirname "${BASH_SOURCE[0]:-$0}")/../.node-version")" > /dev/null
