@echo off
chcp 65001 >nul
title Raasd - demarrage automatique
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe. Installez-le d'abord : https://nodejs.org
  pause
  exit /b 1
)
schtasks /create /tn "Raasd" /tr "wscript.exe \"%~dp0Demarrer-Raasd-cache.vbs\"" /sc onlogon /rl limited /f >nul
if errorlevel 1 (
  echo Impossible de creer la tache planifiee.
  pause
  exit /b 1
)
echo.
echo  Raasd demarrera automatiquement a chaque ouverture de session Windows,
echo  sans fenetre. Journal : %~dp0data\raasd.log
echo.
set /p GO=Le demarrer maintenant ? (O/N) : 
if /i "%GO%"=="O" (
  wscript.exe "%~dp0Demarrer-Raasd-cache.vbs"
  echo  Demarre. Ouvrez http://localhost:3000
)
echo.
echo  Pour que le PC serveur fonctionne sans que personne ne soit connecte,
echo  activez la connexion automatique de Windows (netplwiz) ou laissez la session ouverte.
pause
