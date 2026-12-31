#!/bin/bash
# RPM %post：安装/升级后刷新桌面数据库与 hicolor 图标缓存
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t /usr/share/icons/hicolor || true
elif command -v gtk4-update-icon-cache >/dev/null 2>&1; then
  gtk4-update-icon-cache -f -t /usr/share/icons/hicolor || true
fi
exit 0
