import path from 'path';

/**
 * Where to extract a zip entry under root. A rename comes from the archive's
 * own data, so it may only change the file name: same folder, one plain name.
 * Throws for anything that would land outside root.
 */
export const zipExtractPath = (
  root: string,
  entryName: string,
  rename?: string
) => {
  if (rename !== undefined) {
    const base = path.posix.basename(rename);
    if (
      path.posix.dirname(rename) !== path.posix.dirname(entryName) ||
      /[\\/:]/.test(base) ||
      base === '.' ||
      base === '..'
    )
      throw new Error(`Invalid rename for zip entry ${entryName}`);
  }
  const rootDir = path.resolve(root);
  const outFile = path.resolve(rootDir, rename ?? entryName);
  if (!outFile.startsWith(rootDir + path.sep))
    throw new Error(`Zip entry outside extraction folder: ${entryName}`);
  return outFile;
};
