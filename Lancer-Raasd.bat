@echo off
chcp 65001 >nul
title Raasd
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js n'est pas installe.
  echo  Telechargez la version LTS sur https://nodejs.org puis relancez ce fichier.
  echo.
  start https://nodejs.org
  pause
  exit /b 1
)

for /f %%v in ('node -p "process.versions.node.split('.')[0]*1000+Number(process.versions.node.split('.')[1])"') do set NV=%%v
if %NV% LSS 22013 (
  echo.
  echo  Votre version de Node.js est trop ancienne : Raasd demande la version 22.13 ou plus recente.
  echo  Installez la version LTS actuelle sur https://nodejs.org puis relancez ce fichier.
  echo.
  start https://nodejs.org
  pause
  exit /b 1
)

if not defined PORT set PORT=3000

echo.
echo  ================= RAASD =================
echo   Sur ce PC          : http://localhost:%PORT%
echo   Depuis les autres PC du reseau, utilisez l'une de ces adresses :
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /C:"IPv4"') do for /f "tokens=*" %%b in ("%%a") do echo      http://%%b:%PORT%
echo.
echo   Laissez cette fenetre ouverte : la fermer arrete Raasd.
echo   Si Windows demande l'acces reseau, cochez "Reseaux prives" et autorisez.
echo  =========================================
echo.

start "" http://localhost:%PORT%
node --disable-warning=ExperimentalWarning server\index.js

echo.
echo  Raasd s'est arrete.
pause
