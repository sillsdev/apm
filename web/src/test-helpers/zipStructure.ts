import JSZip from 'jszip';

/** One zip entry as the server's importer sees it (TT-7912). */
export interface ZipEntryShape {
  name: string;
  /** 0 = stored, 8 = deflated (central directory). */
  method: number;
  comment: string;
  /** Byte length of a leaf entry. */
  size?: number;
  /** Text for JSON and marker entries, byte list for media. */
  content?: string | number[];
  /** The entries of a nested zip (a project ITF in an ITFSYNC zip). */
  nested?: ZipShape;
}

export interface ZipShape {
  entries: ZipEntryShape[];
}

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;

/**
 * Entry names and compression methods in central-directory order, which is
 * the order .NET's ZipArchive.Entries (the server importer) iterates.
 */
const centralDirectory = (buf: Uint8Array) => {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = buf.length - 22;
  while (eocd >= 0 && view.getUint32(eocd, true) !== EOCD_SIG) eocd--;
  if (eocd < 0) throw new Error('no end of central directory');
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const out: { name: string; method: number }[] = [];
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== CEN_SIG)
      throw new Error(`bad central directory entry ${n}`);
    const method = view.getUint16(at + 10, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    out.push({
      name: dec.decode(buf.subarray(at + 46, at + 46 + nameLen)),
      method,
    });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
};

const isZipName = (name: string) => /\.(itf|zip|ptf)$/i.test(name);
const isTextName = (name: string) =>
  name.endsWith('.json') ||
  ['SILTranscriber', 'SILTranscriberOffline', 'Version', 'Offline'].includes(
    name
  );

/** Reads a zip into a comparable shape, descending into nested zips. */
export async function describeZip(buf: Uint8Array): Promise<ZipShape> {
  const zip = await JSZip.loadAsync(buf);
  const describeEntry = async ({
    name,
    method,
  }: {
    name: string;
    method: number;
  }): Promise<ZipEntryShape> => {
    const file = zip.file(name);
    if (!file) throw new Error(`entry ${name} unreadable`);
    const bytes = await file.async('uint8array');
    const shape: ZipEntryShape = { name, method, comment: file.comment ?? '' };
    // A nested zip's own byte length depends on the writer's header layout,
    // not on its contents, so compare what it holds instead.
    if (isZipName(name)) return { ...shape, nested: await describeZip(bytes) };
    return {
      ...shape,
      size: bytes.length,
      content: isTextName(name)
        ? new TextDecoder().decode(bytes)
        : Array.from(bytes),
    };
  };
  return {
    entries: await Promise.all(centralDirectory(buf).map(describeEntry)),
  };
}
