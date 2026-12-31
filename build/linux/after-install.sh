#!/bin/sh
set -e

SANDBOX="/opt/KidzWeb/chrome-sandbox"
if [ -f "$SANDBOX" ]; then
  chown root:root "$SANDBOX" || true
  chmod 4755 "$SANDBOX" || true
fi

META_SRC="/opt/KidzWeb/resources/org.kidzweb.browser.metainfo.xml"
META_DST="/usr/share/metainfo/org.kidzweb.browser.metainfo.xml"
if [ -f "$META_SRC" ]; then
  mkdir -p /usr/share/metainfo
  cp "$META_SRC" "$META_DST" || true
  chmod 644 "$META_DST" || true
fi
