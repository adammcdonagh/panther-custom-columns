#!/usr/bin/env bash

set -euo pipefail

PANTHER_CORE_DIR="/workspace/panther-core"
CUSTOM_COLUMNS_DIR="/workspace/panther-custom-columns"
PANTHER_CORE_REPO="https://github.com/OpenAnswers/panther-core"

sudo install -d -m 0755 "$PANTHER_CORE_DIR"
sudo chown -R "$(id -u):$(id -g)" "$PANTHER_CORE_DIR"

if [ ! -d "$PANTHER_CORE_DIR/.git" ]; then
  git clone "$PANTHER_CORE_REPO" "$PANTHER_CORE_DIR"
else
  git -C "$PANTHER_CORE_DIR" remote set-url origin "$PANTHER_CORE_REPO"
fi


npm i -g lerna@9

cd "$PANTHER_CORE_DIR"
NODE_ENV=development npm install
lerna run install-deps
lerna run build
docker compose up -d mongodb
lerna run setup

cd "$CUSTOM_COLUMNS_DIR"
npm install
