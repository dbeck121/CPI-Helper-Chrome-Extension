#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
exec node .github/scripts/build-extension.mjs
