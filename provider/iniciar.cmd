@echo off
chcp 65001 >nul
title Lunyx TV
cd /d "%~dp0"
if not exist "data\catalog.json" (
  echo Gerando catalogo do provedor...
  node sync.js
)
node server.js
pause
