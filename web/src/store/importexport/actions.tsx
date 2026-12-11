import Axios, { HttpStatusCode } from 'axios';
import path from 'path-browserify';
import {
  Comment,
  Project,
  Plan,
  Section,
  MediaFile,
  Passage,
  PassageStateChangeD,
  GroupMembership,
  GroupMembershipD,
  Group,
  ProjectIntegrationD,
  OfflineProject,
  VProject,
  Discussion,
  OrgWorkflowStep,
  IApiError,
  MediaFileD,
} from '../../model';
import { API_CONFIG } from '../../../api-variable';
import {
  JSONAPIDocumentSerializer,
  // ResourceDocument
} from '@orbit/jsonapi';
import { getDocSerializer } from '../../serializers/getSerializer';
import {
  EXPORT_PENDING,
  EXPORT_SUCCESS,
  EXPORT_ERROR,
  EXPORT_COMPLETE,
  IMPORT_PENDING,
  IMPORT_SUCCESS,
  IMPORT_ERROR,
  IMPORT_COMPLETE,
  COPY_PENDING,
  COPY_SUCCESS,
  COPY_ERROR,
  COPY_COMPLETE,
  FileResponse,
  ExportType,
} from './types';
import { errStatus, errorStatus } from '../AxiosStatus';
import Memory from '@orbit/memory';
import IndexedDBSource from '@orbit/indexeddb';
import { electronExport } from './electronExport';
import {
  remoteIdGuid,
  related,
  insertData,
  remoteId,
  findRecord,
  mediaArtifacts,
  IExportArtifacts,
  ArtifactTypeSlug,
  VernacularTag,
} from '../../crud';
import { DateTime } from 'luxon';
import { logError, orbitInfo, Severity } from '../../utils';
import Coordinator from '@orbit/coordinator';
import { axiosPost } from '../../utils/axios';
import { updateBackTranslationType } from '../../crud/updateBackTranslationType';
import { updateConsultantWorkflowStep } from '../../crud/updateConsultantWorkflowStep';
import { mediaReplacementsForPlans } from '../../crud/mediaReplacementsForPlans';
import {
  InitializedRecord,
  RecordKeyMap,
  RecordOperation,
  RecordTransformBuilder,
} from '@orbit/records';
import { requestedSchema } from '../../schema';
import { MainAPI } from '@model/main-api';
import { ptfMediaPath } from '../../utils/dataPath';
const ipc = window?.api as MainAPI;

const MULTIPART_THRESHOLD = 100 * 1024 * 1024; // 100 MB
const MAX_FILE_SIZE = 50 * 1024 * 1024 * 1024; // 50 GB
const PART_SIZE = 64 * 1024 * 1024; // 64 MB
const MAX_CONCURRENT_PARTS = 4;
const MAX_TOTAL_PARTS = 10000; //s3 limit

interface MultipartInitiateResponse {
  uploadId: string;
  key: string;
  filename: string;
  parts: string[];
}

interface UploadedPart {
  partNumber: number;
  etag: string;
}

export const exportComplete = () => (dispatch: any) => {
  dispatch({
    payload: undefined,
    type: EXPORT_COMPLETE,
  });
};

export interface ExPrjProps {
  exportType: ExportType;
  artifactType: string | null | undefined;
  memory: Memory;
  backup: IndexedDBSource;
  projectid: number | string;
  userid: number | string;
  numberOfMedia: number;
  token: string | null;
  errorReporter: any; //global errorReporter
  pendingmsg: string;
  nodatamsg: string;
  writingmsg: string;
  localizedArtifact: string;
  getOfflineProject: (plan: Plan | VProject | string) => OfflineProject;
  importedDate?: DateTime;
  target?: string;
  orgWorkflowSteps?: OrgWorkflowStep[];
  isCancelled?: () => boolean;
}

export const exportProject =
  ({
    exportType,
    artifactType,
    memory,
    backup,
    projectid,
    userid,
    numberOfMedia,
    token,
    errorReporter,
    pendingmsg,
    nodatamsg,
    writingmsg,
    localizedArtifact,
    getOfflineProject,
    importedDate,
    target,
    orgWorkflowSteps,
    isCancelled,
  }: ExPrjProps) =>
  async (dispatch: any) => {
    const sendProgress = (pct: number | string) => {
      const msg = pendingmsg.replace(
        typeof pct === 'number' ? '{0}' : '{0}%',
        pct.toString()
      );
      dispatch({
        payload: msg,
        type: EXPORT_PENDING,
      });
    };
    dispatch({
      payload: pendingmsg.replace('{0}%', ''),
      type: EXPORT_PENDING,
    });
    const getProjRec = (projectid: number | string): Project => {
      return findRecord(
        memory,
        'project',
        typeof projectid === 'number'
          ? (remoteIdGuid(
              'project',
              projectid.toString(),
              memory?.keyMap as RecordKeyMap
            ) as string)
          : projectid
      ) as Project;
    };
    if (!token || exportType === ExportType.ITFSYNC) {
      // equivalent to offline ie isElectron and not online
      electronExport(
        exportType,
        artifactType,
        memory,
        backup,
        projectid,
        userid,
        nodatamsg,
        localizedArtifact,
        getOfflineProject,
        importedDate,
        target,
        orgWorkflowSteps,
        exportType === ExportType.ITFSYNC ? undefined : sendProgress,
        writingmsg
      )
        .then((response) => {
          dispatch({
            payload: response,
            type: EXPORT_SUCCESS,
          });
        })
        .catch((err: Error) => {
          logError(Severity.error, errorReporter, err);
          dispatch({
            payload: errorStatus(-1, err.message),
            type: EXPORT_ERROR,
          });
        });
    } else {
      const remProjectId =
        typeof projectid === 'number'
          ? projectid.toString()
          : remoteId('project', projectid, memory?.keyMap as RecordKeyMap);
      let start = 0;
      let laststart = 0;
      let laststartCount = 0;
      let gatewayTimeoutRetries = 0;
      do {
        if (isCancelled && isCancelled()) {
          dispatch({
            payload: errorStatus(-1, 'Export Cancelled'),
            type: EXPORT_ERROR,
          });
          return;
        }
        const projRec = getProjRec(projectid);
        const bodyFormData = new FormData();
        if (artifactType !== undefined) {
          const mediaList = mediaArtifacts({
            memory,
            projRec,
            artifactType,
            target,
            orgWorkflowSteps,
          } as IExportArtifacts)?.map((m) =>
            remoteId('mediafile', m.id, memory?.keyMap as RecordKeyMap)
          );
          if (mediaList && mediaList.length > 0) {
            if (artifactType)
              bodyFormData.append('artifactType', localizedArtifact);

            bodyFormData.append('ids', ',' + mediaList.join() + ',');
            if (artifactType === VernacularTag)
              bodyFormData.append('nameTemplate', '{BOOK}{REF}_{VERS}');
          } else {
            dispatch({
              payload: errorStatus(-1, nodatamsg),
              type: EXPORT_ERROR,
            });
            return;
          }
        }

        try {
          const result = (await axiosPost(
            `offlineData/project/export/${exportType}/${remProjectId}/${start}`,
            bodyFormData,
            token
          )) as { data: FileResponse };
          gatewayTimeoutRetries = 0;
          const fr = result.data as FileResponse;
          start = Number(fr.id);
          switch (start) {
            case -1:
              dispatch({
                payload: result.data,
                type: EXPORT_SUCCESS,
              });
              break;
            case -2:
              dispatch({
                payload: errorStatus(undefined, fr.message),
                type: EXPORT_ERROR,
              });
              break;
            default:
              if (start === laststart) laststartCount++;
              else {
                laststartCount = 0;
                laststart = start;
              }
              if (laststartCount > 20) {
                dispatch({
                  payload: writingmsg,
                  type: EXPORT_PENDING,
                });
              } else {
                const pct = Math.min(
                  Math.round((start / ((numberOfMedia + 15) * 1.5)) * 100),
                  90
                );
                dispatch({
                  payload: pendingmsg.replace('{0}', pct.toString()),
                  type: EXPORT_PENDING,
                });
              }
          }
        } catch (err: unknown) {
          const status = axiosErrorStatus(err);
          if (
            isGatewayTimeout(status) &&
            gatewayTimeoutRetries < GATEWAY_TIMEOUT_MAX_RETRIES
          ) {
            gatewayTimeoutRetries++;
            logError(
              Severity.retry,
              errorReporter,
              `export gateway timeout (504), retry ${gatewayTimeoutRetries}/${GATEWAY_TIMEOUT_MAX_RETRIES}`
            );
            await sleep(gatewayTimeoutDelayMs(gatewayTimeoutRetries - 1));
            continue;
          }
          logError(
            Severity.error,
            errorReporter,
            'Export Failed:' +
              (err instanceof Error ? err.message : String(err))
          );
          start = -1;
          dispatch({
            payload: Axios.isAxiosError(err)
              ? errStatus(err)
              : errorStatus(
                  -1,
                  err instanceof Error ? err.message : String(err)
                ),
            type: EXPORT_ERROR,
          });
        }
        if (start > -1) {
          await new Promise((r) => setTimeout(r, 6000));
        }
      } while (start > -1);
    }
  };
export const importComplete = () => (dispatch: any) => {
  dispatch({
    payload: undefined,
    type: IMPORT_COMPLETE,
  });
};
/**
 * Each PUT response `message` is a JSON array string. We peel one `[` / `]` pair and
 * concatenate the inner slices with commas into a valid `[...]` on the final 200.
 */
const partialMessage = (msg: string, partialMsg: string | undefined | null) => {
  const trimmed = (partialMsg ?? '').trim();
  if (trimmed.length < 2) return '';
  const inner =
    trimmed.startsWith('[') && trimmed.endsWith(']')
      ? trimmed.slice(1, -1).trim()
      : trimmed;
  if (inner.length === 0) return '';
  return (msg.length > 0 ? ',' : '') + inner;
};

/** Numeric remote id used in `/copyfromfile/{teamId}/...` after a new team is created. */
const coerceToPositiveOrgRemoteId = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.trunc(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = parseInt(trimmed, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.trunc(parsed);
      }
    }
  }
  return undefined;
};

const safeJsonParseUnknown = (raw: string | undefined | null): unknown => {
  if (raw == null || typeof raw !== 'string') return undefined;
  const t = raw.trim();
  if (t.length === 0) return undefined;
  try {
    return JSON.parse(t);
  } catch {
    return undefined;
  }
};

const getNestedRecord = (
  obj: Record<string, unknown>,
  key: string
): Record<string, unknown> | undefined => {
  const v = obj[key];
  return v && typeof v === 'object'
    ? (v as Record<string, unknown>)
    : undefined;
};

const organizationIdFromImportResource = (
  item: unknown
): number | undefined => {
  if (!item || typeof item !== 'object') return undefined;
  const rec = item as Record<string, unknown>;
  if (rec.type === 'organization' && rec.id != null) {
    return coerceToPositiveOrgRemoteId(rec.id);
  }
  const imported = rec.imported as Record<string, unknown> | undefined;
  const data = imported?.data as Record<string, unknown> | undefined;
  if (data?.type === 'organization' && data.id != null) {
    return coerceToPositiveOrgRemoteId(data.id);
  }
  if (data?.type === 'project') {
    const rel = data.relationships as Record<string, unknown> | undefined;
    const orgLink = rel?.organization as Record<string, unknown> | undefined;
    const orgData = orgLink?.data as Record<string, unknown> | undefined;
    if (orgData?.id != null) {
      return coerceToPositiveOrgRemoteId(orgData.id);
    }
  }
  return undefined;
};

const organizationIdFromParsedPayload = (
  parsed: unknown
): number | undefined => {
  if (parsed == null) return undefined;
  if (Array.isArray(parsed)) {
    for (const el of parsed) {
      const n = organizationIdFromImportResource(el);
      if (n != null) return n;
    }
    return undefined;
  }
  if (typeof parsed === 'object') {
    return organizationIdFromImportResource(parsed);
  }
  return undefined;
};

/**
 * Server shape varies (PascalCase vs camelCase, id on body vs inside JSON `message`).
 * Used to chain multi-file imports into the team created by the first file.
 */
const extractOrganizationRemoteIdFromImportResponse = (
  responseBody: unknown,
  assembledMessage: string,
  lastMessageFragment: string | undefined | null
): number | undefined => {
  if (responseBody && typeof responseBody === 'object') {
    const d = responseBody as Record<string, unknown>;
    const candidates: unknown[] = [
      d.Id,
      d.id,
      d.OrganizationId,
      d.organizationId,
    ];
    for (const nestKey of ['Data', 'data', 'Result', 'result']) {
      const nest = getNestedRecord(d, nestKey);
      if (nest) {
        candidates.push(
          nest.Id,
          nest.id,
          nest.OrganizationId,
          nest.organizationId
        );
      }
    }
    for (const c of candidates) {
      const n = coerceToPositiveOrgRemoteId(c);
      if (n != null) return n;
    }
  }
  for (const raw of [assembledMessage, lastMessageFragment ?? '']) {
    const parsed = safeJsonParseUnknown(raw);
    const fromPayload = organizationIdFromParsedPayload(parsed);
    if (fromPayload != null) return fromPayload;
  }
  return undefined;
};

interface ProcessImportFileParams {
  filename: string;
  file: Blob | File;
  itf: boolean;
  getProcessUrl: (filename: string, fileURL: string) => string;
  getInitialStart: () => string;
  token: string | null;
  errorReporter: any;
  pendingmsg: string;
  completemsg: string;
  dispatch: any;
  /** When true, upload/process still runs but `IMPORT_SUCCESS` is not dispatched (use for multi-file batch). */
  suppressSuccessDispatch?: boolean;
}

export interface ProcessImportFileResult {
  organizationRemoteId?: number;
}

const singlePutUpload = (
  file: Blob,
  fileURL: string,
  contentType: string
): Promise<void> => {
  return new Promise<void>((resolve, reject) => {
    let xhr = new XMLHttpRequest();
    const cleanup = () => {
      xhr.onload = null;
      xhr.onerror = null;
      xhr.onabort = null;
      // @ts-ignore allow memory release
      xhr = null;
    };
    xhr.open('PUT', fileURL, true);
    xhr.setRequestHeader('Content-Type', contentType);

    xhr.onload = () => {
      if (xhr.status < 300) {
        cleanup();
        resolve();
      } else {
        const msg = xhr.responseText;
        cleanup();
        reject(new Error(msg));
      }
    };
    xhr.onerror = () => {
      cleanup();
      reject(new Error('Upload failed'));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new Error('Upload aborted'));
    };
    xhr.send(file.slice());
  });
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const GATEWAY_TIMEOUT_MAX_RETRIES = 5;

const axiosErrorStatus = (err: unknown): number | undefined =>
  Axios.isAxiosError(err) ? err.response?.status : undefined;

const isGatewayTimeout = (status: number | undefined | null) =>
  status === HttpStatusCode.GatewayTimeout;

const gatewayTimeoutDelayMs = (attemptIndexZeroBased: number): number => {
  const base = 1000;
  const cap = 30000;
  const exp = Math.min(cap, base * 2 ** attemptIndexZeroBased);
  const jitter = Math.floor(Math.random() * 500);
  return exp + jitter;
};

const isRetryableStatus = (status: number) =>
  status === 0 || status >= 500 || status === 429;
const isExpiredUrlError = (err: unknown) => {
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('expired') ||
    msg.includes('signature') ||
    msg.includes('authorization') ||
    msg.includes('forbidden') ||
    msg.includes('403')
  );
};
const tryUploadPart = (
  file: Blob,
  partNumber: number,
  url: string
): Promise<UploadedPart> => {
  return new Promise<UploadedPart>((resolve, reject) => {
    const start = (partNumber - 1) * PART_SIZE;
    const end = Math.min(start + PART_SIZE, file.size);
    const slice = file.slice(start, end);

    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.send(slice);

    xhr.onload = () => {
      if (xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag') ?? '';
        resolve({ partNumber, etag });
      } else {
        reject(new Error(`Part ${partNumber} upload failed: ${xhr.status}`));
      }
    };
    xhr.onerror = () => {
      reject(new Error(`Part ${partNumber} upload failed`));
    };
  });
};
const getPartUrl = async (
  filename: string,
  partNumber: number,
  uploadId: string,
  token: string | null
): Promise<string> => {
  const response = await Axios.post(
    `${API_CONFIG.host}/api/s3Files/multipart/part`,
    {
      uploadId: uploadId,
      filename: filename,
      folder: 'imports',
      partNumber: partNumber,
    },
    { headers: { Authorization: 'Bearer ' + token } }
  );
  return response.data.url;
};

const uploadPart = async (
  filename: string,
  uploadId: string,
  file: Blob,
  partNumber: number,
  url: string,
  token: string | null,
  maxAttempts = 5
): Promise<UploadedPart> => {
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await tryUploadPart(file, partNumber, url);
    } catch (err: any) {
      lastError = err;

      const message = err instanceof Error ? err.message : String(err);
      const statusMatch = message.match(/:\s*(\d{3})$/);
      const status = statusMatch ? Number(statusMatch[1]) : NaN;

      if (isExpiredUrlError(err)) {
        url = await getPartUrl(filename, partNumber, uploadId, token);
      } else if (!Number.isNaN(status) && !isRetryableStatus(status)) {
        throw err;
      }

      if (attempt === maxAttempts) {
        throw lastError;
      }

      const baseDelay = 250;
      const delay = baseDelay * 2 ** (attempt - 1) + Math.random() * baseDelay;
      await sleep(delay);
    }
  }

  throw lastError;
};
const singlepartUpload = async (
  file: Blob,
  filename: string,
  token: string | null
): Promise<string> => {
  const url = `${API_CONFIG.host}/api/offlineData/project/import/${filename}`;
  const response = await Axios.get(url, {
    headers: { Authorization: 'Bearer ' + token },
  });
  await singlePutUpload(file, response.data.fileURL, response.data.contentType);
  return response.data.message; //filename
};

const multipartUpload = async (
  file: Blob,
  filename: string,
  token: string | null
): Promise<string> => {
  const totalParts = Math.ceil(file.size / PART_SIZE);
  if (totalParts > MAX_TOTAL_PARTS) {
    //this is 640GB which we will never reach
    throw new Error(
      `File exceeds maximum size of ${(MAX_TOTAL_PARTS * PART_SIZE) / (1024 * 1024 * 1024)} GB`
    );
  }
  const authHeaders = { Authorization: 'Bearer ' + token };

  const initResponse = await Axios.post(
    `${API_CONFIG.host}/api/s3Files/multipart/initiate`,
    {
      filename,
      folder: 'imports',
      contentType: (file as File).type || 'application/octet-stream',
      parts: totalParts,
    },
    { headers: authHeaders }
  );
  const {
    uploadId,
    key,
    filename: uploadedFilename,
    parts,
  } = initResponse.data as MultipartInitiateResponse;
  try {
    const uploaded: UploadedPart[] = [];
    let idx = 0;
    while (idx < parts.length) {
      const batch = parts.slice(idx, idx + MAX_CONCURRENT_PARTS);
      const results = await Promise.all(
        batch.map((p, i) =>
          uploadPart(uploadedFilename, uploadId, file, idx + 1 + i, p, token)
        )
      );
      uploaded.push(...results);
      idx += MAX_CONCURRENT_PARTS;
    }

    await Axios.post(
      `${API_CONFIG.host}/api/s3Files/multipart/complete`,
      {
        uploadId,
        key,
        parts: uploaded.sort((a, b) => a.partNumber - b.partNumber),
      },
      { headers: authHeaders }
    );
    return uploadedFilename;
  } catch (err) {
    try {
      await Axios.post(
        `${API_CONFIG.host}/api/s3Files/multipart/abort`,
        { uploadId, key },
        { headers: authHeaders }
      );
    } catch {
      /* swallow abort error so it doesn't mask the original */
    }
    throw err;
  }
};

const processImportFile = async ({
  filename,
  file,
  itf,
  getProcessUrl,
  getInitialStart,
  token,
  errorReporter,
  pendingmsg,
  completemsg,
  dispatch,
  suppressSuccessDispatch = false,
}: ProcessImportFileParams): Promise<ProcessImportFileResult> => {
  if (file.size > MAX_FILE_SIZE) {
    const err = new Error(`${MAX_FILE_SIZE / (1024 * 1024 * 1024)} GB`);
    logError(Severity.error, errorReporter, err.message);
    dispatch({
      payload: errorStatus(413, err.message),
      type: IMPORT_ERROR,
    });
    return {};
  }

  let uploadedFilename: string;

  try {
    if (file.size >= MULTIPART_THRESHOLD) {
      uploadedFilename = await multipartUpload(file, filename, token);
    } else {
      uploadedFilename = await singlepartUpload(file, filename, token);
    }
  } catch (err: any) {
    logError(
      Severity.error,
      errorReporter,
      `upload ${filename}: ${err.message || err}`
    );
    dispatch({
      payload: errorStatus(-1, err.message || err.toString()),
      type: IMPORT_ERROR,
    });
    throw err;
  }

  dispatch({
    payload: pendingmsg,
    type: IMPORT_PENDING,
  });

  let start = getInitialStart();
  let msg = '';
  let mapKey = '';
  let gatewayTimeoutRetries = 0;
  while (true) {
    try {
      const processUrl = getProcessUrl(uploadedFilename, mapKey);
      const putresponse = await Axios.put(processUrl + start, null, {
        headers: {
          Authorization: 'Bearer ' + token,
        },
      });
      if (putresponse.data.status === 200) {
        gatewayTimeoutRetries = 0;
        const fullMsg =
          msg.length > 0
            ? '[' + msg + partialMessage(msg, putresponse.data.message) + ']'
            : putresponse.data.message;
        const organizationRemoteId =
          extractOrganizationRemoteIdFromImportResponse(
            putresponse.data,
            typeof fullMsg === 'string' ? fullMsg : String(fullMsg ?? ''),
            putresponse.data.message
          );
        if (!suppressSuccessDispatch) {
          dispatch({
            payload: {
              status: completemsg,
              msg: fullMsg,
            },
            type: IMPORT_SUCCESS,
          });
        }
        await cleanupCopyProject(mapKey, token);
        return { organizationRemoteId };
      } else if (putresponse.data.status === HttpStatusCode.PartialContent) {
        gatewayTimeoutRetries = 0;
        start = putresponse.data.startindex;
        mapKey = putresponse.data.fileURL;
        if (itf) msg += partialMessage(msg, putresponse.data.message);
        else
          dispatch({
            payload: pendingmsg + ' ' + putresponse.data.message,
            type: IMPORT_PENDING,
          });
      } else if (
        isGatewayTimeout(putresponse.data.status) &&
        gatewayTimeoutRetries < GATEWAY_TIMEOUT_MAX_RETRIES
      ) {
        gatewayTimeoutRetries++;
        logError(
          Severity.retry,
          errorReporter,
          `import gateway timeout (504), retry ${gatewayTimeoutRetries}/${GATEWAY_TIMEOUT_MAX_RETRIES}`
        );
        await sleep(gatewayTimeoutDelayMs(gatewayTimeoutRetries - 1));
        continue;
      } else {
        logError(
          Severity.error,
          errorReporter,
          'import error' + putresponse.data.message
        );
        dispatch({
          payload: errorStatus(
            putresponse.data.status,
            putresponse.data.message
          ),
          type: IMPORT_ERROR,
        });
        await cleanupCopyProject(mapKey, token);
        throw new Error(putresponse.data.message);
      }
    } catch (reason: any) {
      const status = axiosErrorStatus(reason);
      if (
        isGatewayTimeout(status) &&
        gatewayTimeoutRetries < GATEWAY_TIMEOUT_MAX_RETRIES
      ) {
        gatewayTimeoutRetries++;
        logError(
          Severity.retry,
          errorReporter,
          `import gateway timeout (504), retry ${gatewayTimeoutRetries}/${GATEWAY_TIMEOUT_MAX_RETRIES}`
        );
        await sleep(gatewayTimeoutDelayMs(gatewayTimeoutRetries - 1));
        continue;
      } else {
        logError(Severity.error, errorReporter, 'import error' + reason);
        dispatch({
          payload: errorStatus(-1, reason.toString()),
          type: IMPORT_ERROR,
        });
        await cleanupCopyProject(mapKey, token);
        throw reason;
      }
    }
  }
};

export interface ImportProjectFromExternalProps {
  files: File[];
  teamId?: number;
  token: string | null;
  errorReporter: any;
  pendingmsg: string;
  /**
   * Message template used when importing multiple files.
   * Should include `{0}` for current file index (1-based) and `{1}` for total.
   */
  fileProcessingMsg: string;
  completemsg: string;
  /** Shown when creating a new team from multiple files but the first import response lacks an organization id. */
  newTeamChainFailed: string;
}
export const importFromExternal =
  ({
    files,
    teamId,
    token,
    errorReporter,
    pendingmsg,
    fileProcessingMsg,
    completemsg,
    newTeamChainFailed,
  }: ImportProjectFromExternalProps) =>
  async (dispatch: any) => {
    if (!files?.length) {
      return;
    }
    const total = files.length;
    const isNewTeam = (teamId ?? 0) === 0;
    let effectiveTeamId = teamId ?? 0;
    for (let i = 0; i < total; i++) {
      const file = files[i];
      const isLast = i === total - 1;
      const msg =
        total > 1
          ? (fileProcessingMsg || pendingmsg)
              .replace('{0}', (i + 1).toString())
              .replace('{1}', total.toString())
          : pendingmsg;
      dispatch({
        payload: msg,
        type: IMPORT_PENDING,
      });
      try {
        const result = await processImportFile({
          filename: file.name,
          file,
          itf: false,
          getProcessUrl: (filename, mapKey) => {
            const encodedFilename = encodeURIComponent(filename);
            const tid = effectiveTeamId;
            return mapKey !== ''
              ? `${API_CONFIG.host}/api/offlineData/project/copyfromfile/${tid}/${encodedFilename}/${mapKey}/`
              : `${API_CONFIG.host}/api/offlineData/project/copyfromfile/${tid}/${encodedFilename}/`;
          },
          getInitialStart: () => '',
          token,
          errorReporter,
          pendingmsg: msg,
          completemsg,
          dispatch,
          suppressSuccessDispatch: !isLast,
        });
        if (isNewTeam && i === 0 && total > 1) {
          if (result.organizationRemoteId == null) {
            logError(
              Severity.error,
              errorReporter,
              'import: could not read new team id from first import response'
            );
            dispatch({
              payload: errorStatus(-1, newTeamChainFailed),
              type: IMPORT_ERROR,
            });
            return;
          }
          effectiveTeamId = result.organizationRemoteId;
        }
      } catch {
        return;
      }
    }
  };

const importFromElectron =
  (
    filename: string,
    file: Blob,
    projectid: number,
    token: string | null,
    errorReporter: any, //global errorReporter
    pendingmsg: string,
    completemsg: string
  ) =>
  (dispatch: any) => {
    dispatch({
      payload: pendingmsg.replace('{0}', '1'),
      type: IMPORT_PENDING,
    });
    processImportFile({
      filename,
      file,
      itf: true,
      getProcessUrl: (uploadedFilename) => {
        if (projectid === 0) {
          return `${API_CONFIG.host}/api/offlineData/sync/${uploadedFilename}/`;
        }
        //import the itf into the project
        return `${API_CONFIG.host}/api/offlineData/project/import/${projectid}/${uploadedFilename}/`;
      },
      getInitialStart: () => (projectid === 0 ? '0/0' : '0'),
      token,
      errorReporter,
      pendingmsg,
      completemsg,
      dispatch,
    });
  };
export interface CopyProjectProps {
  projectid: number;
  orgid: number;
  token: string | null;
  errorReporter: any;
  pendingmsg: string;
  completemsg: string;
}
export const cleanupCopyProject = async (
  mapKey: string,
  token: string | null
) => {
  if (mapKey) {
    const url = `${API_CONFIG.host}/api/offlineData/project/copyp/${mapKey}`;
    await Axios.put(url, null, {
      headers: {
        Authorization: 'Bearer ' + token,
      },
    });
  }
};

export const copyProject =
  ({
    projectid,
    orgid,
    token,
    errorReporter,
    pendingmsg,
    completemsg,
  }: CopyProjectProps) =>
  async (dispatch: any) => {
    let newproject = '';
    dispatch({
      payload: pendingmsg.replace('{0}', ''),
      type: COPY_PENDING,
    });
    let start = 0;
    let url = `${API_CONFIG.host}/api/offlineData/project/copydata/${orgid}/${projectid}`;

    let returnstatus = 0;
    let status = '';
    let gatewayTimeoutRetries = 0;
    while (true) {
      try {
        const response = await Axios.put(url, null, {
          headers: {
            Authorization: 'Bearer ' + token,
          },
        });
        const body = response.data as {
          status?: number;
          message?: string;
          fileURL?: string;
          id?: number;
        };
        if (
          isGatewayTimeout(body.status) &&
          gatewayTimeoutRetries < GATEWAY_TIMEOUT_MAX_RETRIES
        ) {
          gatewayTimeoutRetries++;
          logError(
            Severity.retry,
            errorReporter,
            `copy gateway timeout (504), retry ${gatewayTimeoutRetries}/${GATEWAY_TIMEOUT_MAX_RETRIES}`
          );
          await sleep(gatewayTimeoutDelayMs(gatewayTimeoutRetries - 1));
          continue;
        }
        gatewayTimeoutRetries = 0;
        start = body.id ?? start;
        returnstatus = body.status ?? returnstatus;
        status = body.message ?? '';
        if (body.fileURL) newproject = body.fileURL;

        if (returnstatus === 200 && start !== -1) {
          dispatch({
            payload: `${pendingmsg} ${status}`,
            type: COPY_PENDING,
          });
          url = `${API_CONFIG.host}/api/offlineData/project/copydata/${orgid}/${projectid}/${newproject}/${start}`;
          continue;
        }
        break;
      } catch (reason: unknown) {
        const httpStatus = axiosErrorStatus(reason);
        if (
          isGatewayTimeout(httpStatus) &&
          gatewayTimeoutRetries < GATEWAY_TIMEOUT_MAX_RETRIES
        ) {
          gatewayTimeoutRetries++;
          logError(
            Severity.retry,
            errorReporter,
            `copy gateway timeout (504), retry ${gatewayTimeoutRetries}/${GATEWAY_TIMEOUT_MAX_RETRIES}`
          );
          await sleep(gatewayTimeoutDelayMs(gatewayTimeoutRetries - 1));
          continue;
        }
        const data = Axios.isAxiosError(reason)
          ? (reason.response?.data as
              | { status?: number; message?: string; fileURL?: string }
              | undefined)
          : undefined;
        if (data?.fileURL) newproject = String(data.fileURL);
        const errNo = data?.status ?? httpStatus ?? -1;
        const errMsg =
          data?.message ??
          (reason instanceof Error ? reason.message : String(reason));
        logError(Severity.error, errorReporter, 'copy error' + errMsg);
        dispatch({
          payload: errorStatus(errNo, errMsg),
          type: COPY_ERROR,
        });
        if (newproject) {
          await cleanupCopyProject(newproject, token);
        }
        return;
      }
    }
    if (returnstatus === 200 && start === -1)
      dispatch({
        payload: {
          status: completemsg.replace('{0}', status),
          msg: status,
        },
        type: COPY_SUCCESS,
      });
    else {
      logError(Severity.error, errorReporter, 'copy error' + returnstatus);
      dispatch({
        payload: errorStatus(returnstatus, status),
        type: COPY_ERROR,
      });
    }
    //clean it up
    if (newproject) {
      await cleanupCopyProject(newproject, token);
    }
  };
export const copyComplete = () => (dispatch: any) => {
  dispatch({
    payload: undefined,
    type: COPY_COMPLETE,
  });
};
export interface ImportSyncFromElectronProps {
  filename: string;
  file: Buffer;
  token: string | null;
  errorReporter: any;
  pendingmsg: string;
  completemsg: string;
}

export const importSyncFromElectron =
  ({
    filename,
    file,
    token,
    errorReporter,
    pendingmsg,
    completemsg,
  }: ImportSyncFromElectronProps) =>
  (dispatch: any) => {
    const uint8Array = new Uint8Array(file);
    dispatch(
      importFromElectron(
        filename,
        new Blob([uint8Array]),
        0,
        token,
        errorReporter,
        pendingmsg,
        completemsg
      )
    );
  };

export interface ImportProjectITFFromElectronProps {
  files: File[];
  projectid: number;
  token: string | null;
  errorReporter: any;
  pendingmsg: string;
  completemsg: string;
}

export const importProjectITFFromElectron =
  ({
    files,
    projectid,
    token,
    errorReporter,
    pendingmsg,
    completemsg,
  }: ImportProjectITFFromElectronProps) =>
  (dispatch: any) => {
    dispatch(
      importFromElectron(
        files[0].name,
        files[0],
        projectid,
        token,
        errorReporter,
        pendingmsg,
        completemsg
      )
    );
  };

export interface ImportProjectToElectronProps {
  filepath: string;
  dataDate: string;
  version: number;
  coordinator: Coordinator;
  offlineOnly: boolean;
  AddProjectLoaded: (project: string) => void;
  reportError: (ex: IApiError) => void;
  getTypeId: (slug: string) => string | null;
  pendingmsg: string;
  completemsg: string;
  oldfilemsg: string;
  token: string | null;
  user: string;
  errorReporter: any;
  offlineSetup: () => Promise<void>;
}

export const importProjectToElectron =
  ({
    filepath,
    dataDate,
    version,
    coordinator,
    AddProjectLoaded,
    reportError,
    getTypeId,
    pendingmsg,
    completemsg,
    oldfilemsg,
    token,
    user,
    errorReporter,
    offlineSetup,
  }: ImportProjectToElectronProps) =>
  async (dispatch: any) => {
    const tb = new RecordTransformBuilder();
    let oparray: RecordOperation[] = [];

    const memory = coordinator?.getSource('memory') as Memory;
    const backup = coordinator?.getSource('backup') as IndexedDBSource;

    const importJson = async (
      ser: JSONAPIDocumentSerializer,
      file: string,
      folder?: string
    ) => {
      if (folder) {
        file = path.join(folder, file);
      }
      const data = (await ipc?.read(file, 'utf-8')) as string;
      // return ser.deserialize(JSON.parse(data) as ResourceDocument);
      const doc = JSON.parse(data);
      const recs = doc.data as InitializedRecord[];
      if (recs.length > 0 && recs[0].id.length > 10) {
        const relates = recs.map((r) => r.relationships);
        recs.forEach((r) => delete r.relationships);
        const results = ser.deserialize(doc);
        const resultData = results.data as InitializedRecord[];
        relates.forEach((r, i) => {
          const rec = resultData[i];
          rec.relationships = r;
          if (rec?.keys?.remoteId) {
            rec.id = rec.keys.remoteId;
            delete rec.keys;
          }
        });
        return results;
      } else {
        return ser.deserialize(doc);
      }
    };

    async function getProjectFromFile(ser: JSONAPIDocumentSerializer) {
      const json = await importJson(ser, 'D_projects.json', filepath);
      let project: any;
      if (Array.isArray(json.data)) project = json.data[0];
      else project = json.data;
      let id = project.id;
      if (project.keys) {
        id = remoteIdGuid(
          project?.type,
          project.keys['remoteId'],
          memory?.keyMap as RecordKeyMap
        );
      }
      try {
        const rec = memory.cache.query((q) =>
          q.findRecord({ type: project.type, id: id })
        ) as Project;
        return rec;
      } catch {
        return undefined;
      }
    }
    async function removeProject(ser: JSONAPIDocumentSerializer) {
      const rec = await getProjectFromFile(ser);

      if (!rec) return;

      const group = memory.cache.query((q) =>
        q.findRecord({ type: 'group', id: related(rec, 'group') })
      ) as Group;
      //if this is the only project using this group, then delete the group memberships
      //if not, we'd best leave them alone just in case
      const projectsWithGroup = (
        memory.cache.query((q) => q.findRecords('project')) as (Project &
          InitializedRecord)[]
      ).filter((p) => related(p, 'group') === group.id);
      const gmids: string[] = [];
      const userids: string[] = [];
      if (projectsWithGroup.length === 1) {
        const gms = (
          memory.cache.query((q) =>
            q.findRecords('groupmembership')
          ) as GroupMembershipD[]
        ).filter((gm) => related(gm, 'group') === group.id);
        gms.forEach((gm) => {
          gmids.push(gm.id);
          const thisuser = related(gm, 'user');
          const groupsForUser = (
            memory.cache.query((q) =>
              q.findRecords('groupmembership')
            ) as GroupMembership[]
          ).filter((ugm) => related(ugm, 'user') === thisuser);
          if (groupsForUser.length === 1) userids.push(thisuser);
        });
      }
      const projintids = (
        memory.cache.query((q) =>
          q.findRecords('projectintegration')
        ) as ProjectIntegrationD[]
      )
        .filter((pl) => related(pl, 'project') === rec?.id)
        .map((pi) => pi.id);
      const planids = (
        memory.cache.query((q) => q.findRecords('plan')) as (Plan &
          InitializedRecord)[]
      )
        .filter((pl) => related(pl, 'project') === rec?.id)
        .map((pl) => pl.id);
      const sectionids = (
        memory.cache.query((q) => q.findRecords('section')) as (Section &
          InitializedRecord)[]
      )
        .filter((s) => planids.includes(related(s, 'plan')))
        .map((s) => s.id);
      const passageids = (
        memory.cache.query((q) => q.findRecords('passage')) as (Passage &
          InitializedRecord)[]
      )
        .filter((p) => sectionids.includes(related(p, 'section')))
        .map((p) => p.id);
      const pscids = (
        memory.cache.query((q) =>
          q.findRecords('passagestatechange')
        ) as PassageStateChangeD[]
      )
        .filter((psc) => passageids.includes(related(psc, 'passage')))
        .map((p) => p.id);
      const mediareplacementids = mediaReplacementsForPlans(
        memory,
        planids
      ).map((m) => m.id);
      const mediaids = (
        memory.cache.query((q) => q.findRecords('mediafile')) as (MediaFile &
          InitializedRecord)[]
      )
        .filter(
          (m) =>
            planids.includes(related(m, 'plan')) &&
            related(m, 'artifacttype') !==
              getTypeId(ArtifactTypeSlug.IntellectualProperty)
        )
        .map((m) => m.id);
      const discussionids = (
        memory.cache.query((q) => q.findRecords('discussion')) as (Discussion &
          InitializedRecord)[]
      )
        .filter((d) => mediaids.includes(related(d, 'mediafile')))
        .map((d) => d.id);
      const commentids = (
        memory.cache.query((q) => q.findRecords('comment')) as (Comment &
          InitializedRecord)[]
      )
        .filter((c) => discussionids.includes(related(c, 'discussion')))
        .map((c) => c.id);

      dispatch({
        payload: pendingmsg.replace('{0}', '5'),
        type: IMPORT_PENDING,
      });

      const delOpArray: RecordOperation[] = [];
      commentids.forEach((id) =>
        delOpArray.push(
          tb.removeRecord({ type: 'comment', id: id }).toOperation()
        )
      );
      discussionids.forEach((id) =>
        delOpArray.push(
          tb.removeRecord({ type: 'discussion', id: id }).toOperation()
        )
      );
      mediareplacementids.forEach((id) =>
        delOpArray.push(
          tb.removeRecord({ type: 'mediareplacement', id: id }).toOperation()
        )
      );
      mediaids.forEach((id) =>
        delOpArray.push(
          tb.removeRecord({ type: 'mediafile', id: id }).toOperation()
        )
      );
      pscids.forEach((id) =>
        delOpArray.push(
          tb.removeRecord({ type: 'passagestatechange', id: id }).toOperation()
        )
      );
      passageids.forEach((id) =>
        delOpArray.push(
          tb.removeRecord({ type: 'passage', id: id }).toOperation()
        )
      );
      sectionids.forEach((id) =>
        delOpArray.push(
          tb.removeRecord({ type: 'section', id: id }).toOperation()
        )
      );
      planids.forEach((id) =>
        delOpArray.push(tb.removeRecord({ type: 'plan', id: id }).toOperation())
      );
      projintids.forEach((id) =>
        delOpArray.push(
          tb.removeRecord({ type: 'projectintegration', id: id }).toOperation()
        )
      );
      gmids.forEach((id) =>
        delOpArray.push(
          tb.removeRecord({ type: 'groupmembership', id: id }).toOperation()
        )
      );
      userids.forEach((id) =>
        delOpArray.push(tb.removeRecord({ type: 'user', id: id }).toOperation())
      );
      dispatch({
        payload: pendingmsg.replace('{0}', '10'),
        type: IMPORT_PENDING,
      });
      await saveToMemory(delOpArray, 'remove project');
      await saveToBackup(delOpArray, 'remove project from backup');
      dispatch({
        payload: pendingmsg.replace('{0}', '15'),
        type: IMPORT_PENDING,
      });
    }
    async function saveToMemory(oparray: RecordOperation[], title: string) {
      try {
        return await memory.update(oparray);
      } catch (err: unknown) {
        reportError(orbitInfo(err as Error, title));
        throw err;
      }
    }
    async function saveToBackup(oparray: RecordOperation[], title: string) {
      if (!coordinator.activated) {
        try {
          return await backup.sync(() => oparray);
        } catch (err: unknown) {
          reportError(orbitInfo(err as Error, title));
          throw err;
        }
      }
      return null;
    }
    async function syncPassageState(
      project: Project,
      tb: RecordTransformBuilder,
      oparray: RecordOperation[]
    ) {
      const plans = memory.cache.query((q) => q.findRecords('plan')) as Plan[];
      const planids = plans
        .filter((p) => related(p, 'project') === project.id)
        .map((p) => p.id);

      const media = (
        memory.cache.query((q) => q.findRecords('mediafile')) as MediaFileD[]
      ).filter(
        (m) => planids.includes(related(m, 'plan')) && related(m, 'passage')
      );

      media.forEach((m) => {
        const passage = findRecord(
          memory,
          'passage',
          related(m, 'passage')
        ) as Passage;
        if (passage?.attributes?.state) {
          m.attributes.transcriptionstate = passage.attributes.state;
          oparray.push(tb.updateRecord(m).toOperation());
        }
      });
    }

    // extractPtf gave the media files their plan slug: point the records at them
    function slugMediaPaths(
      project: Project,
      tb: RecordTransformBuilder,
      oparray: RecordOperation[]
    ) {
      const planids = (
        memory.cache.query((q) => q.findRecords('plan')) as Plan[]
      )
        .filter((p) => related(p, 'project') === project.id)
        .map((p) => p.id);
      (memory.cache.query((q) => q.findRecords('mediafile')) as MediaFileD[])
        .filter((m) => planids.includes(related(m, 'plan')))
        .forEach((m) => {
          const audioUrl = m.attributes?.audioUrl ?? '';
          const local = ptfMediaPath(audioUrl, m.attributes?.s3file);
          if (local !== audioUrl)
            oparray.push(
              tb
                .updateRecord({
                  ...m,
                  attributes: { ...m.attributes, audioUrl: local },
                })
                .toOperation()
            );
        });
    }

    async function processFile(
      file: string,
      ser: JSONAPIDocumentSerializer,
      dataDate: string
    ) {
      const json = await importJson(ser, file);
      let project: Project | undefined = undefined;
      if (!json?.data) return project;
      if (!Array.isArray(json.data)) json.data = [json.data];
      for (let n = 0; n < json.data.length; n += 1) {
        const item = json.data[n];
        project =
          (await insertData(
            item,
            memory,
            backup,
            tb,
            oparray,
            reportError,
            true,
            true,
            file.includes('D_projects.json'), //not z_supportingprojects
            dataDate
          )) || project;
      }

      return project;
    }

    if (await ipc?.exists(path.join(filepath, 'H_passagesections.json'))) {
      dispatch({
        payload: errorStatus(-1, oldfilemsg),
        type: IMPORT_ERROR,
      });
      return;
    }
    dispatch({
      payload: pendingmsg.replace('{0}', '1'),
      type: IMPORT_PENDING,
    });
    const result = (await ipc?.readDir(filepath)) as
      string[] | NodeJS.ErrnoException;
    const err = !Array.isArray(result) ? result : undefined;
    if (err) {
      dispatch({
        payload: errorStatus(err.errno, err.message),
        type: IMPORT_ERROR,
      });
    } else {
      const files = result as string[];
      const ser = getDocSerializer(memory);
      try {
        //remove all project data
        await removeProject(ser);
        dispatch({
          payload: pendingmsg.replace('{0}', '20'),
          type: IMPORT_PENDING,
        });
        let project: Project | undefined = undefined;
        for (let index = 0; index < files.length; index++) {
          project =
            (await processFile(
              path.join(filepath, files[index]),
              ser,
              dataDate
            )) || project;
        }
        dispatch({
          payload: pendingmsg.replace('{0}', '25'),
          type: IMPORT_PENDING,
        });
        await saveToMemory(oparray, 'import project to memory');
        await saveToBackup(oparray, 'import project to backup');
        dispatch({
          payload: pendingmsg.replace('{0}', '80'),
          type: IMPORT_PENDING,
        });
        //remove records with no attributes...i.e. groups created from user's groupmemberships that we didn't import
        oparray = [];
        let allrecs = (await backup.query((q) =>
          q.findRecords()
        )) as InitializedRecord[];
        if (!Array.isArray(allrecs)) allrecs = [allrecs];
        allrecs.forEach((r: InitializedRecord) => {
          if (r.attributes === undefined) {
            oparray.push(tb.removeRecord(r).toOperation());
          }
        });
        if (version < 4 && project) {
          syncPassageState(project, tb, oparray);
        }
        if (project) slugMediaPaths(project, tb, oparray);
        dispatch({
          payload: pendingmsg.replace('{0}', '90'),
          type: IMPORT_PENDING,
        });
        if (oparray.length > 0) {
          await saveToMemory(oparray, 'remove extra records');
          await saveToBackup(oparray, 'remove extra records from backup');
        }
        if (requestedSchema > 4) {
          await updateBackTranslationType(
            memory,
            token,
            user,
            errorReporter,
            offlineSetup
          );
        }
        if (requestedSchema > 5) {
          await updateConsultantWorkflowStep(token, memory, user);
        }
        AddProjectLoaded(project?.id || '');
        dispatch({
          payload: { status: completemsg, msg: '' },
          type: IMPORT_SUCCESS,
        });
      } catch (errResult: unknown) {
        const err = errResult as { message: string };
        dispatch({
          payload: errorStatus(undefined, err.message),
          type: IMPORT_ERROR,
        });
      }
    }
  };
