// Type definitions for the API exposed in preload.js via contextBridge.exposeInMainWorld
// This file mirrors the functions added to `window.electron` in electron/preload/preload.js
import { User } from '@auth0/auth0-react';

export interface IAuthProcessStrings {
  abortLogin: string;
  back: string;
  exit: string;
  loginFailed: string;
  tokenExchangeFailed: string;
  tryAgain: string;
  workOffline: string;
}

export interface MainAPI {
  appData: () => Promise<string | undefined>;
  audacityOpen: () => Promise<string[]>;
  availSpellLangs: () => Promise<string[]>;
  customList: () => Promise<string[]>;
  customRemove: (value: string) => Promise<unknown>;
  getPath: (token: string) => Promise<string>;
  getProfile: () => Promise<User | undefined>;
  getSpellLangs: () => Promise<string[]>;
  getToken: () => Promise<string | null>;
  home: () => Promise<string>;
  login: (hasUsed: boolean, email?: string) => Promise<unknown>;
  logout: () => Promise<unknown>;
  refreshToken: () => Promise<unknown>;
  setAddToDict: (value: string) => Promise<void>;
  setAuthProcessStrings: (strings: IAuthProcessStrings) => Promise<void>;
  setSpellLangs: (codes: string[]) => Promise<unknown>;
  log: (...args: any[]) => Promise<void>;
  temp: () => Promise<string>;
  exitApp: () => Promise<unknown>;
  relaunchApp: () => Promise<unknown>;
  closeApp: () => Promise<unknown>;
  importOpen: (
    filters: { name: string; extensions: string[] }[]
  ) => Promise<string[] | undefined>;
  openDirectoryDialog: () => Promise<string[] | undefined>;
  execPath: () => Promise<string>;
  md5File: (filePath: string) => Promise<string>;
  isWindows: () => Promise<boolean>;
  isMac: () => Promise<boolean>;
  isProcessRunning: (name: string) => Promise<boolean>;
  createFolder: (folder: string) => Promise<unknown>;
  exists: (name: string) => Promise<boolean>;
  stat: (folderPath: string) => Promise<string>;
  read: (filePath: string, options?: unknown) => Promise<Uint8Array | string>;
  write: (
    filePath: string,
    data: unknown,
    options?: unknown
  ) => Promise<unknown>;
  append: (filePath: string, data: unknown) => Promise<unknown>;
  delete: (filePath: string) => Promise<unknown>;
  deleteFolder: (folder: string) => Promise<unknown>;
  copyFile: (from: string, to: string) => Promise<unknown>;
  times: (
    filePath: string,
    create?: number,
    modify?: number
  ) => Promise<unknown>;
  readDir: (folder: string) => Promise<string[]>;
  fileJson: (settings: string) => Promise<string | null>;
  shell: (cmd: string) => Promise<unknown>;
  openExternal: (item: string) => Promise<unknown>;
  openPath: (url: string) => Promise<string>;
  exec: (cmd: string, args?: string[], opts?: unknown) => Promise<unknown>;
  exeCmd: (cmd: string, opts?: unknown) => Promise<unknown>;
  zipOpen: (fullPath?: string) => Promise<string>;
  zipGetEntries: (zip: string) => Promise<string>;
  zipReadText: (zip: string, name: string) => Promise<string>;
  zipAddFile: (
    zip: string,
    name: string,
    data: string,
    comment?: string
  ) => Promise<boolean>;
  zipAddJson: (
    zip: string,
    name: string,
    data: string,
    comment?: string
  ) => Promise<boolean>;
  zipAddZip: (
    zip: string,
    name: string,
    addZip: string,
    comment?: string
  ) => Promise<boolean>;
  zipAddLocal: (
    zip: string,
    full: string,
    folder?: string,
    base?: string
  ) => Promise<boolean>;
  zipToBuffer: (zip: string) => Promise<Uint8Array>;
  zipWrite: (zip: string, where: string) => Promise<boolean>;
  zipExtract: (
    zip: string,
    folder: string,
    replace?: boolean
  ) => Promise<boolean>;
  zipClose: (zip: string) => Promise<void>;
  zipStreamExtract: (
    zip: string,
    folder: string,
    rename?: Record<string, string>
  ) => Promise<boolean>;
  zipStreamOpen: (fullPath: string) => Promise<string>;
  zipStreamEntries: (zip: string) => Promise<string>;
  zipStreamEntry: (zip: string, name: string) => Promise<string>;
  zipStreamEntryData: (zip: string, name: string) => Promise<Uint8Array>;
  zipStreamEntryText: (zip: string, name: string) => Promise<string>;
  zipStreamClose: (zip: string) => Promise<void>;
  zipFolder: (sourceDir: string, outFile: string) => Promise<void>;
  writeBuffer: (
    filePath: string,
    blob: ArrayBuffer | Uint8Array
  ) => Promise<boolean>;
  downloadFile: (url: string, localFile: string) => Promise<string>;
  downloadLaunch: (url: string, localFile: string) => Promise<string>;
  downloadStat: (token: string) => Promise<string>;
  downloadClose: (token: string) => Promise<void>;
  convertToMp3: (input: string, output: string) => Promise<unknown>;
  /** Runs `migration/05-burrito-to-ptf.js` to build a Scripture Burrito wrapper (audio) into a PTF. */
  burritoToPtf: (payload: BurritoToPtfPayload) => Promise<BurritoToPtfResult>;
}

export interface BurritoToPtfPayload {
  wrapperDirPath: string;
  /** Bible book id (e.g. RUT, LUK) matching the audio burrito scope keys. */
  bookId: string;
  /** Output directory for the generated `.ptf` file. */
  outputDir: string;
  /** Options passed to the migration script (JSON-serializable). */
  options?: BurritoToPtfOptions;
}

export interface BurritoToPtfOptions {
  include?: {
    /** Include audio mediafiles and embed `media/*`. Default true when omitted. */
    audio?: boolean;
    /** Include transcription from USFM (sister textTranslation burrito). Default true when omitted. */
    transcription?: boolean;
    /** Include Internalize resources (x-resources burrito). Default true when omitted. */
    resources?: boolean;
  };
  /**
   * Selected chapter numbers (strings) for this book; include `__other__` for non-numeric references.
   * Omit or `undefined` = all chapters; empty array = no passages.
   */
  chapters?: string[];
  sister?: {
    /** `metadata.type.flavorType.flavor.name` for the sister burrito that holds USFM text. */
    transcriptionFlavorName?: string;
  };
}

export interface BurritoToPtfResult {
  ok: boolean;
  ptfPath?: string;
  error?: string;
}
