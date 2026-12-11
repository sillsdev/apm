import { app, ipcMain, session, dialog, BrowserWindow, shell } from 'electron';
import { createWindow } from './index';
import { createAuthWindow, createLogoutWindow } from './auth-process.js';
import { refreshTokens, getProfile, getAccessToken } from './auth-service.js';
import { getLogingIn, setLogingIn } from './loginState.js';
import * as fs from 'fs-extra';
import StreamZip from 'node-stream-zip';
import AdmZip from 'adm-zip';
import { downloadFile, downloadStatus, downloadClose } from './downloadFile.js';
import { generateUUID } from './generateUUID.js';
import { zipExtractPath } from './zipExtractPath.js';
import convert from 'xml-js';
import { exec, fork } from 'child_process';
// execa is an ESM module so we included source to make it work
import { execa } from 'execa';
import md5File from 'md5-file';
import path from 'path';

function getBurritoToPtfScriptPath(): string {
  const candidates = [
    path.join(process.cwd(), 'migration', '05-burrito-to-ptf.js'),
    process.resourcesPath
      ? path.join(process.resourcesPath, 'migration', '05-burrito-to-ptf.js')
      : '',
    path.join(__dirname, '..', 'migration', '05-burrito-to-ptf.js'),
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return p;
    }
  }
  throw new Error('burrito migration script 05-burrito-to-ptf.js not found');
}

export function ipcMethods(): void {
  ipcMain.handle('availSpellLangs', async () => {
    return session.defaultSession.availableSpellCheckerLanguages;
  });

  ipcMain.handle('getSpellLangs', async () => {
    return session.defaultSession.getSpellCheckerLanguages();
  });

  ipcMain.handle('setSpellLangs', async (_event, langs) => {
    session.defaultSession.setSpellCheckerLanguages(langs);
  });

  ipcMain.handle('customList', async () => {
    return session.defaultSession.listWordsInSpellCheckerDictionary();
  });

  ipcMain.handle('customRemove', async (_event, word) => {
    session.defaultSession.removeWordFromSpellCheckerDictionary(word);
  });

  ipcMain.handle('customAdd', async (_event, word) => {
    session.defaultSession.addWordToSpellCheckerDictionary(word);
  });

  ipcMain.handle('md5File', async (_event, file) => {
    return md5File.sync(file);
  });

  ipcMain.handle('isWindows', async () => {
    return process.platform === 'win32';
  });

  ipcMain.handle('isMac', async () => {
    return process.platform === 'darwin';
  });

  ipcMain.handle('isProcessRunning', async (_event, name) => {
    const platformMap = new Map([
      ['win32', 'tasklist'],
      ['darwin', `ps -ax | grep ${name}`],
      ['linux', `ps -A`],
    ]);
    const cmd = platformMap.get(process.platform);
    return new Promise((resolve, reject) => {
      if (!cmd) reject(new Error('Command not found'));
      exec(cmd as string, (err, stdout) => {
        if (err) reject(err);

        resolve(stdout.toLowerCase().indexOf(name.toLowerCase()) > -1);
      });
    });
  });

  ipcMain.handle('log', async (_event, ...args) => {
    console.log(...args);
  });

  ipcMain.handle('temp', async () => {
    return app.getPath('temp').replace(/\\/g, '/');
  });

  ipcMain.handle('execPath', async () => {
    return (process as any).helperExecPath.replace(/\\/g, '/');
  });

  ipcMain.handle('home', async () => {
    return app.getPath('home').replace(/\\/g, '/');
  });

  ipcMain.handle('getPath', async (_event, name) => {
    return app.getPath(name).replace(/\\/g, '/');
  });

  ipcMain.handle('exitApp', async () => {
    app.exit();
  });

  ipcMain.handle('relaunchApp', async () => {
    // app.relaunch() only arms a relaunch for whenever the app next exits —
    // it does not exit by itself, so without this the renderer's "Go
    // Offline" flow (which calls this expecting an actual restart) would
    // just leave the current instance running.
    app.relaunch();
    app.exit();
  });

  ipcMain.handle('closeApp', async () => {
    for (const w of BrowserWindow.getAllWindows()) {
      w.close();
    }
  });

  ipcMain.handle('appData', async () => {
    return process.env.AppData;
  });

  ipcMain.handle('createFolder', async (_event, folder) => {
    try {
      fs.statSync(folder);
    } catch (errResult) {
      const err = errResult as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') fs.mkdirSync(folder, { recursive: true });
    }
  });

  ipcMain.handle('exists', async (_event, name) => {
    return fs.existsSync(name);
  });

  ipcMain.handle('stat', async (_event, filePath) => {
    try {
      const stats = fs.statSync(filePath);
      return JSON.stringify(stats);
    } catch (err) {
      return JSON.stringify(err);
    }
  });

  ipcMain.handle('read', async (_event, filePath, options) => {
    return fs.readFileSync(filePath, options);
  });

  ipcMain.handle('write', async (_event, filePath, data, options) => {
    return fs.writeFileSync(filePath, data, { encoding: 'utf-8', ...options });
  });

  ipcMain.handle('append', async (_event, filePath, data) => {
    return fs.open(filePath, 'a', (err, fd) => {
      if (err) throw err;
      fs.writeFile(fd, data, (err) => {
        fs.close(fd, (err) => {
          if (err) throw err;
        });
        if (err) throw err;
      });
    });
  });

  ipcMain.handle('delete', async (_event, filePath) => {
    return await fs.unlink(filePath);
  });

  ipcMain.handle('deleteFolder', async (_event, folder) => {
    if (fs.existsSync(folder)) return await fs.rm(folder, { recursive: true });
  });

  ipcMain.handle('copyFile', async (_event, from, to) => {
    return await fs.copyFile(from, to);
  });

  ipcMain.handle('times', async (_event, filePath, create, update) => {
    return await fs.utimes(filePath, create, update);
  });

  ipcMain.handle('readDir', async (_event, folder) => {
    try {
      return fs.readdirSync(folder);
    } catch (err) {
      return JSON.stringify(err);
    }
  });

  ipcMain.handle('fileJson', async (_event, settings) => {
    if (fs.existsSync(settings)) {
      const data = fs.readFileSync(settings, 'utf-8');
      return convert.xml2json(data, { compact: true, spaces: 2 });
    }
    return null;
  });

  ipcMain.handle('importOpen', async (_event, filters) => {
    const options = {
      filters,
      properties: ['openFile'],
    };
    return dialog.showOpenDialogSync(options as any);
  });

  ipcMain.handle('openDirectoryDialog', async () => {
    return dialog.showOpenDialogSync({
      properties: ['openDirectory'],
    });
  });

  ipcMain.handle('audacityOpen', async () => {
    return dialog.showOpenDialogSync({
      filters: [{ name: 'Audacity', extensions: ['aup3'] }],
      properties: ['openFile'],
    });
  });

  ipcMain.handle('openExternal', async (_event, cmd) => {
    return await shell.openExternal(cmd);
  });

  ipcMain.handle('openPath', async (_event, cmd) => {
    return await shell.openPath(cmd);
  });

  ipcMain.handle('exec', async (_event, cmd, args, opts) => {
    return JSON.stringify(await execa(cmd, args, opts));
  });

  ipcMain.handle('exeCmd', async (_event, cmd, opts) => {
    return JSON.stringify(await execa.call(cmd, opts));
  });

  const admZip = new Map();
  ipcMain.handle('zipOpen', async (_event, fullPath) => {
    const index = generateUUID();
    admZip.set(index, fullPath ? new AdmZip(fullPath) : new AdmZip());
    return index;
  });

  ipcMain.handle('zipGetEntries', async (_event, zip) => {
    return JSON.stringify(admZip.get(zip).getEntries());
  });

  ipcMain.handle('zipReadText', async (_event, zip, name) => {
    return admZip.get(zip).readAsText(name);
  });

  ipcMain.handle('zipAddFile', async (_event, zip, name, data, comment) => {
    admZip.get(zip).addFile(name, Buffer.alloc(data.length, data), comment);
    return true;
  });

  ipcMain.handle('zipAddJson', async (_event, zip, name, data, comment) => {
    admZip.get(zip).addFile(name, Buffer.from(JSON.parse(data)), comment);
    return true;
  });

  ipcMain.handle('zipAddZip', async (_event, zip, name, addZip, comment) => {
    admZip.get(zip).addFile(name, admZip.get(addZip).toBuffer(), comment);
    return true;
  });

  ipcMain.handle('zipAddLocal', async (_event, zip, full, folder, base) => {
    admZip.get(zip).addLocalFile(full, folder, base);
    return true;
  });

  ipcMain.handle('zipToBuffer', async (_event, zip) => {
    return admZip.get(zip).toBuffer();
  });

  ipcMain.handle('zipWrite', async (_event, zip, where) => {
    admZip.get(zip).writeZip(where);
    return true;
  });

  ipcMain.handle('zipExtract', async (_event, zip, folder, replace) => {
    admZip.get(zip).extractAllTo(folder, replace);
    return true;
  });

  ipcMain.handle('zipClose', async (_event, zip) => {
    admZip.delete(zip);
  });

  // rename maps an entry name to the name to extract it as
  ipcMain.handle('zipStreamExtract', async (_event, zip, folder, rename) => {
    const zipStrm = new StreamZip.async({ file: zip });
    try {
      if (!rename || Object.keys(rename).length === 0) {
        const count = await zipStrm.extract(null, folder);
        console.log(`Extracted ${count} entries`);
      } else {
        // check every destination before writing any
        const files = Object.values(await zipStrm.entries())
          .filter((entry) => !entry.isDirectory)
          .map((entry) => ({
            name: entry.name,
            outFile: zipExtractPath(
              folder,
              entry.name,
              Object.hasOwn(rename, entry.name) ? rename[entry.name] : undefined
            ),
          }));
        for (const { name, outFile } of files) {
          await fs.ensureDir(path.dirname(outFile));
          await zipStrm.extract(name, outFile);
        }
      }
    } finally {
      await zipStrm.close();
    }
    return true;
  });

  const zipStr = new Map();
  ipcMain.handle('zipStreamOpen', async (_event, fullPath) => {
    const index = generateUUID();
    zipStr.set(
      index,
      new StreamZip.async({ file: fullPath, nameEncoding: 'utf8' })
    );
    return index;
  });

  ipcMain.handle('zipStreamEntries', async (_event, zip) => {
    return JSON.stringify(await zipStr.get(zip).entries());
  });

  ipcMain.handle('zipStreamEntry', async (_event, zip, name) => {
    return JSON.stringify(await zipStr.get(zip).entry(name));
  });

  ipcMain.handle('zipStreamEntryData', async (_event, zip, name) => {
    return await zipStr.get(zip).entryData(name);
  });

  ipcMain.handle('zipStreamEntryText', async (_event, zip, name) => {
    const data = (await zipStr.get(zip).entryData(name)) as Uint8Array;
    return String.fromCharCode(...Array.from(data));
  });

  ipcMain.handle('zipStreamClose', async (_event, zip) => {
    if (zipStr.has(zip)) {
      await zipStr.get(zip).close();
      zipStr.delete(zip);
    }
  });

  ipcMain.handle('zipFolder', async (_event, sourceDir, outFile) => {
    if (!fs.existsSync(sourceDir)) {
      throw new Error('Source directory does not exist');
    }

    const zip = new AdmZip();
    zip.addLocalFolder(sourceDir);
    zip.writeZip(outFile);
  });

  ipcMain.handle('writeBuffer', async (_event, filePath, arrayBuffer) => {
    if (process.platform === 'win32') {
      filePath = filePath.replace(/\//g, '\\');
    }
    try {
      const buffer = Buffer.from(arrayBuffer);
      fs.writeFileSync(filePath, buffer);
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  });

  let isLogOut = false;

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !getLogingIn()) {
      app.quit();
    }
  });

  ipcMain.handle('login', async (_event, hasUsed, email) => {
    setLogingIn(true);
    isLogOut = false;
    try {
      await refreshTokens();
      createWindow();
    } catch {
      createAuthWindow(hasUsed, email);
    } finally {
      // Stay true until createWindow()/createAuthWindow() has actually
      // closed the old window(s) and opened the replacement — resetting
      // this before that finishes is what let window-all-closed's app.quit()
      // fire mid-handoff (e.g. re-authenticating after "Go Offline").
      setLogingIn(false);
    }
  });

  ipcMain.handle('get-profile', async () => {
    if (isLogOut) return null;
    return getProfile();
  });

  ipcMain.handle('get-token', async () => {
    if (isLogOut) return null;
    return getAccessToken();
  });

  ipcMain.handle('refresh-token', async () => {
    if (isLogOut) return null;
    return refreshTokens();
  });

  ipcMain.handle('logout', async () => {
    setLogingIn(false);
    isLogOut = true;
    createLogoutWindow();
  });

  ipcMain.handle('downloadFile', async (_event, url, localFile) => {
    if (process.platform === 'win32')
      localFile = localFile.replace(/\//g, '\\');
    try {
      // the renderer builds the name from data: never write above its folder
      if (localFile.split(/[\\/]/).includes('..'))
        throw new Error(`Invalid download path: ${localFile}`);
      await downloadFile(url, localFile);
      return;
    } catch (err) {
      const e = err as Error & { code?: string };
      return JSON.stringify({
        message: e?.message ?? String(err),
        ...(e?.code ? { code: e.code } : {}),
      });
    }
  });

  ipcMain.handle('downloadLaunch', async (_event, url, localFile) => {
    if (process.platform === 'win32')
      localFile = localFile.replace(/\//g, '\\');
    const token = generateUUID();
    await downloadFile(url, localFile, token);
    return token;
  });

  ipcMain.handle('downloadStat', async (_event, token) => {
    return downloadStatus(token);
  });

  ipcMain.handle('downloadClose', async (_event, token) => {
    downloadClose(token);
    return;
  });

  ipcMain.handle('normalize', async (_event, input, output) => {
    if (process.platform === 'win32') {
      input = input.replace(/\//g, '\\');
      output = output.replace(/\//g, '\\');
    }
    const { normalize } = await import('./normalizer');
    try {
      // see: https://github.com/peterforgacs/ffmpeg-normalize/blob/master/src/normalizer.ts
      // see: https://www.electronjs.org/docs/latest/tutorial/asar-archives#executing-binaries-inside-asar-archive
      // we modified the code from ffmpeg-normalize to our style requirements
      await normalize({
        input,
        output,
        loudness: {
          normalization: 'ebuR128',
          target: {
            input_i: -23,
            input_lra: 7.0,
            input_tp: -2.0,
          },
        },
        verbose: true,
      });
      return;
    } catch (error) {
      console.error(error);
      return JSON.stringify(error);
    }
  });

  ipcMain.handle('burritoToPtf', async (_event, payload) => {
    try {
      const scriptPath = getBurritoToPtfScriptPath();
      const migrationDir = path.dirname(scriptPath);
      const optionsJson = JSON.stringify(payload.options ?? {});
      const args = [
        '--input',
        payload.wrapperDirPath,
        '--output',
        payload.outputDir,
        '--book',
        payload.bookId,
        '--options',
        optionsJson,
        '--json-result',
      ];
      const result = await new Promise<{
        stdout: string;
        stderr: string;
        code: number | null;
      }>((resolve, reject) => {
        const appNodeModules = path.join(app.getAppPath(), 'node_modules');
        const nodePath = process.env.NODE_PATH
          ? `${appNodeModules}${path.delimiter}${process.env.NODE_PATH}`
          : appNodeModules;
        const child = fork(scriptPath, args, {
          cwd: migrationDir,
          silent: true,
          // fork defaults to process.execPath (Electron); run the script as Node, not a second GUI app
          // Migration lives in extraResources (outside app.asar); NODE_PATH lets require() see app deps.
          env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: '1',
            NODE_PATH: nodePath,
          },
        });
        let stdout = '';
        let stderr = '';
        child.stdout?.on('data', (d: Buffer) => {
          stdout += d.toString();
        });
        child.stderr?.on('data', (d: Buffer) => {
          stderr += d.toString();
        });
        child.on('error', reject);
        child.on('exit', (code) => {
          resolve({ stdout, stderr, code });
        });
      });
      if (result.code !== 0) {
        return {
          ok: false,
          error:
            result.stderr ||
            result.stdout ||
            `burrito-to-ptf exited with code ${result.code}`,
        };
      }
      const lines = result.stdout.trim().split('\n');
      const jsonLine = [...lines]
        .reverse()
        .find((l) => l.startsWith('JSON_RESULT:'));
      if (!jsonLine) {
        return {
          ok: false,
          error: `No JSON_RESULT in migration output: ${result.stdout.slice(-500)}`,
        };
      }
      const parsed = JSON.parse(jsonLine.slice('JSON_RESULT:'.length)) as {
        ptfPath?: string;
      };
      return { ok: true, ptfPath: parsed.ptfPath };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, error: message };
    }
  });
  ipcMain.handle('convertToMp3', async (_event, input, output) => {
    if (process.platform === 'win32') {
      input = input.replace(/\//g, '\\');
      output = output.replace(/\//g, '\\');
    }
    const { convertToMp3 } = await import('./audioToMp3');
    try {
      await convertToMp3(input, output);
      return;
    } catch (error) {
      console.error(error);
      return JSON.stringify(error);
    }
  });
}
