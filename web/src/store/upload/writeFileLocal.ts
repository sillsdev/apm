import path from 'path-browserify';
import {
  dataPath,
  PathType,
  createPathFolder,
  removeExtension,
} from '../../utils';
import { MainAPI } from '../../model/main-api';

const ipc = window?.api as MainAPI;

export interface WriteFileLocalResult {
  relativeMediaPath: string;
  absolutePath: string;
}

const nextVersion = (fileName: string): string => {
  const { name, ext } = removeExtension(fileName);
  const { name: origName, ext: version } = removeExtension(name);
  if (version && version.length > 3 && version.startsWith('ver')) {
    const ver = Number(version.substring(3)) + 1;
    return `${origName}.ver${ver.toString().padStart(2, '0')}.${ext}`;
  }
  return `${name}.ver02.${ext}`;
};

let writeName = ''; // used for message if copy fails

export const writeFileLocal = async (
  file: File,
  remoteName?: string
): Promise<WriteFileLocalResult> => {
  const local = { localname: '' };
  const filePath = (file as any)?.path || '';
  await dataPath(
    remoteName ? remoteName : `http://${filePath}`,
    PathType.MEDIA,
    local
  );
  writeName = local.localname;
  if (!remoteName && filePath === '') writeName += path.sep + file.name;
  await createPathFolder(writeName);
  while (await ipc?.exists(writeName)) {
    writeName = nextVersion(writeName);
  }
  if (filePath) {
    await ipc?.copyFile(filePath, writeName);
  } else {
    // Modern replacement for deprecated readAsBinaryString
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    await ipc?.write(writeName, bytes, {
      encoding: 'binary',
      flag: 'wx', // write - fail if file exists
    });
  }
  const outName = writeName.split(path.sep).pop() || writeName;
  return {
    relativeMediaPath: path.join(PathType.MEDIA, outName),
    absolutePath: writeName,
  };
};

/**
 * Desktop: make sure the file is on disk before the online upload, so a
 * failed upload can be retried from the Pending Uploads queue. Returns the
 * file to PUT, read back from that copy when one was written.
 */
export const stageFileForOnlineUpload = async (
  file: File
): Promise<{ absolutePath: string; fileForUpload: File }> => {
  const fromDisk = (file as File & { path?: string }).path;
  if (fromDisk && ipc && (await ipc.exists(fromDisk))) {
    return { absolutePath: fromDisk, fileForUpload: file };
  }
  if (!ipc?.read || !ipc?.write) {
    return { absolutePath: fromDisk || '', fileForUpload: file };
  }
  const w = await writeFileLocal(file);
  const buf = await ipc.read(w.absolutePath);
  if (!(buf instanceof Uint8Array)) {
    throw new Error('Could not read staged media file');
  }
  const bytes = Uint8Array.from(buf);
  return {
    absolutePath: w.absolutePath,
    fileForUpload: new File([bytes], file.name, { type: file.type }),
  };
};
