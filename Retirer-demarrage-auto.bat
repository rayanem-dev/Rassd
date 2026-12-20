@echo off
chcp 65001 >nul
title Raasd - retirer le demarrage automatique
schtasks /delete /tn "Raasd" /f >nul 2>nul
echo.
echo  Demarrage automatique retire.
echo  Si Raasd tourne encore en arriere-plan, arretez-le : Gestionnaire des taches ^> processus "node.exe".
echo.
pause
