#!/usr/bin/env bash
# Runs src/<name>.mjs with the tool versions pinned in mise.toml.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
name=$1
shift

# Git clients often start hooks without the shell's PATH.
mise=$(command -v mise || true)
if [[ -z $mise && -x ${HOME:-}/.local/bin/mise ]]; then
  mise=$HOME/.local/bin/mise
fi
if [[ -z $mise ]]; then
  echo "nextjs-guardrails needs mise, which is not installed. See https://mise.jdx.dev" >&2
  exit 1
fi

export MISE_TRUSTED_CONFIG_PATHS=$root MISE_LOCKED=1 MISE_YES=1
exec "$mise" -C "$root" exec -- node "$root/src/$name.mjs" "$@"
