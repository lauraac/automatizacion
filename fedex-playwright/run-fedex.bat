@echo off
setlocal enabledelayedexpansion

cd /d "C:\Users\laura\Desktop\automatizacion\fedex-playwright"

:menu
cls
echo ============================
echo   FedEx - Descarga y Export
echo ============================
echo 1) U1
echo 2) U2
echo 3) U3
echo 4) Salir
echo.
set /p opt=Selecciona usuario (1-4): 

set ACCOUNT=
if "%opt%"=="1" set ACCOUNT=U1
if "%opt%"=="2" set ACCOUNT=U2
if "%opt%"=="3" set ACCOUNT=U3
if "%opt%"=="4" goto end

if not defined ACCOUNT (
  echo Opcion invalida...
  pause
  goto menu
)

echo.
echo === Descargando Excel %ACCOUNT% ===
node open-fedex.mjs %ACCOUNT%
if errorlevel 1 goto error

echo === Convirtiendo Excel %ACCOUNT% a CSV/JSON (latest) ===
node tools\convert-latest-xlsx.mjs %ACCOUNT%
if errorlevel 1 goto error

echo === Listo. Abriendo exports/%ACCOUNT% ===
start "" "%cd%\exports\%ACCOUNT%"
pause
goto menu

:error
echo.
echo Ocurrio un error con %ACCOUNT%.
pause
goto menu

:end
exit /b 0