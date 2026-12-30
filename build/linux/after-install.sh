#!/bin/sh
set -e

SANDBOX="/opt/KidzWeb/chrome-sandbox"
if [ -f "$SANDBOX" ]; then
  chown root:root "$SANDBOX" || true
  chmod 4755 "$SANDBOX" || true
fi
