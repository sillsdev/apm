@echo off
setlocal
REM Always run from repo root so worktrees land in ..\wt\ (sibling of apm-vite).
for %%I in ("%~dp0..") do set "REPO=%%~fI"
cd /d "%REPO%"
if exist "..\wt\%1" (
  echo Worktree %1 already exists at ..\wt\%1, skipping add.
) else if exist "wt\%1" (
  echo Moving worktree from wt\%1 to ..\wt\%1 ...
  git worktree move "wt\%1" "..\wt\%1"
  if errorlevel 1 exit /b 1
) else (
  git worktree add "..\wt\%1" -b %1
  if errorlevel 1 exit /b 1
)
cd /d "..\wt\%1"
REM When the lock files match the main repo's, link its node_modules (junctions)
REM instead of running npm install. Remove such a worktree with wt-remove.bat:
REM git worktree remove --force follows the junctions and deletes the main repo's node_modules.
set "LINK=1"
if not exist "%REPO%\node_modules\" set "LINK=0"
if not exist "%REPO%\web\node_modules\" set "LINK=0"
fc /b "%REPO%\package-lock.json" "package-lock.json" >nul 2>&1 || set "LINK=0"
fc /b "%REPO%\web\package-lock.json" "web\package-lock.json" >nul 2>&1 || set "LINK=0"
if "%LINK%"=="1" goto :linkModules
call :unlink node_modules
if errorlevel 1 exit /b 1
call :unlink web\node_modules
if errorlevel 1 exit /b 1
call npm install
if errorlevel 1 exit /b 1
cd web
call npm install
if errorlevel 1 exit /b 1
cd ..
goto :modulesReady
:linkModules
call :link node_modules "%REPO%\node_modules"
if errorlevel 1 exit /b 1
call :link web\node_modules "%REPO%\web\node_modules"
if errorlevel 1 exit /b 1
REM Each worktree needs its own Vite dependency cache, not the shared node_modules\.vite.
copy /Y "%REPO%\env-config\vite.wt.config.ts.txt" "web\vite.wt.config.ts" >nul
echo Linked node_modules to %REPO%. Start Vite with: npx vite -c vite.wt.config.ts --port 518x --strictPort
:modulesReady
call npm run stamp
if errorlevel 1 exit /b 1
if not exist env-config mkdir env-config
REM * does not match leading-dot names. .* copies .env.* and .auth0-variables.*.json.
xcopy /Y /Q "%REPO%\env-config\*" "env-config\" >nul
xcopy /Y /H /Q "%REPO%\env-config\.*" "env-config\" >nul
call npm run devs
if errorlevel 1 exit /b 1
if exist "%REPO%\localization\bin" (
  xcopy "%REPO%\localization\bin" "localization\bin\" /E /I /Y /Q
) else (
  echo WARNING: %REPO%\localization\bin not found, skipping.
)
if /I not "%2"=="nocursor" cursor .
endlocal
exit /b 0

REM %1 = link path, %2 = target. Keeps an existing junction or real folder.
:link
call :isLink "%~1"
if not errorlevel 1 exit /b 0
if exist "%~1\" (
  echo %~1 is a real folder, keeping its own install.
  exit /b 0
)
mklink /J "%~1" "%~2" >nul
exit /b %errorlevel%

REM Removes %1 only if it is a junction; rmdir without /s never touches the target.
:unlink
call :isLink "%~1"
if errorlevel 1 exit /b 0
rmdir "%~1"
exit /b %errorlevel%

REM errorlevel 0 when %1 is a junction or symlink (attribute "l").
:isLink
set "ATTR="
for %%I in ("%~1") do set "ATTR=%%~aI"
if not defined ATTR exit /b 1
echo %ATTR%| findstr /C:"l" >nul
exit /b %errorlevel%
