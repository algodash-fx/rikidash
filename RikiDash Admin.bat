@echo off
rem RikiDash - version admin (privee) : dashboard + page Parrainage, sur ce PC uniquement.
rem Double-clique sur ce fichier, puis garde la fenetre ouverte tant que tu utilises le site.
cd /d "%~dp0"
title RikiDash Admin
python scripts/admin.py
if errorlevel 1 pause
