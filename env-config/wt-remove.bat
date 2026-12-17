@echo off
setlocal
REM Removes the worktree ..\wt\<branch> without touching the main repo's node_modules.
REM Usage: wt-remove.bat <branch> [force]
REM   force  also remove when the worktree has changes outside env-config\.
REM The branch itself is kept; delete it with git branch -D if no longer needed.
REM Never use git worktree remove --force on a linked worktree: it follows the
REM node_modules junctions and deletes the main repo's node_modules.
for %%I in ("%~dp0..") do set "REPO=%%~fI"
if "%~1"=="" (
  echo Usage: wt-remove.bat ^<branch^> [force]
  exit /b 1
)
for %%I in ("%REPO%\..\wt\%~1") do set "WT=%%~fI"
cd /d "%REPO%"
if not exist "%WT%\" (
  echo No worktree at %WT%.
  git worktree prune
  exit /b 1
)
REM env-config\*.cjs always carry local changes; anything else may be unsaved work.
set "DIRTY="
for /f "delims=" %%L in ('git -C "%WT%" status --porcelain ^| findstr /V /C:"env-config/"') do set "DIRTY=1"
if defined DIRTY if /I not "%~2"=="force" (
  echo %WT% has changes outside env-config\:
  git -C "%WT%" status --short | findstr /V /C:"env-config/"
  echo Commit or discard them, or run: wt-remove.bat %~1 force
  exit /b 1
)
call :unlink "%WT%\node_modules"
if errorlevel 1 exit /b 1
call :unlink "%WT%\web\node_modules"
if errorlevel 1 exit /b 1
REM rmdir /s does not follow junctions, so any link left inside is removed, not its target.
rmdir /s /q "%WT%"
if exist "%WT%\" (
  echo Could not remove all of %WT%. Stop any dev server or editor using it, then run this again.
  exit /b 1
)
git worktree prune
echo Removed worktree %WT%.
endlocal
exit /b 0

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
