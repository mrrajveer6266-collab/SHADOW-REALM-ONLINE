#!/usr/bin/env bash
# Copies three.js into client/vendor so the game works offline / without a CDN (needs internet once, e.g. in Termux).
set -e
cd "$(dirname "$0")/.."
mkdir -p client/vendor /tmp/three-dl && cd /tmp/three-dl
npm pack three@0.160.0 >/dev/null && tar xzf three-0.160.0.tgz
cp package/build/three.module.js "$OLDPWD/client/vendor/three.module.js"
echo "OK: client/vendor/three.module.js installed"
