import { ExportType, FileResponse } from './types';
import path from 'path-browserify';
import { DateTime } from 'luxon';
import {
  Organization,
  Plan,
  OfflineProject,
  VProject,
  OrgWorkflowStep,
  ProjectD,
  UserD,
  MediaFileD,
} from '../../model';
import Memory from '@orbit/memory';
import { getSerializer } from '../../serializers/getSerializer';
import {
  InitializedRecord,
  RecordIdentity,
  RecordKeyMap,
} from '@orbit/records';
import {
  related,
  remoteId,
  getMediaEaf,
  remoteIdGuid,
  fileInfo,
  updateableFiles,
  staticFiles,
  nameFromTemplate,
  VernacularTag,
  findRecord,
} from '../../crud';
import {
  dataPath,
  cleanExportFileName,
  currentDateTime,
  PathType,
  createFolder,
  createPathFolder,
} from '../../utils';
import IndexedDBSource from '@orbit/indexeddb';
import { backupToMemory } from '../../crud/syncToMemory';
import { createExportCollector } from './exportTableRecs';
import { isAttachedMediaFile } from './isAttachedMediaFile';
import { findRecords } from '../../crud/tryFindRecord';
import { chapterFile } from '../../business/referenceText/passageChapters';
import { projectsReferenceTextChapters } from '../../business/referenceText/projectsReferenceTextChapters';
import { localChapterPath } from '../../business/referenceText/referenceTextChapters';
import {
  desktopApi,
  desktopExportBackend,
  type ExportBackend,
} from './exportBackend';
import {
  archivedResource,
  syncResource,
  type SyncResource,
} from './syncResource';
import type { OfflineDelete } from '../../utils/offlineDeletes';

/** Exports the server's sync import reads (TT-7928: they carry local ids). */
const SYNC_EXPORTS = [ExportType.ITF, ExportType.ITFBACKUP, ExportType.ITFSYNC];

// If burrito export needs to work offline again, do NOT rebuild it here.
// useCreateBurrito already writes the package locally; it just takes its
// inputs (books, contents, wrapper, format) from team-level org defaults
// rather than arguments. Extract those steps into a plain
// createBurritoPackage(params),  with params built from this one project. One writer, two callers.

export async function electronExport(
  exportType: ExportType,
  artifactType: string | null | undefined,
  memory: Memory,
  backup: IndexedDBSource | undefined,
  projectid: number | string,
  userid: number | string,
  nodatamsg: string,
  localizedArtifact: string,
  getOfflineProject: (plan: Plan | VProject | string) => OfflineProject,
  importedDate?: DateTime | undefined,
  target?: string,
  orgWorkflowSteps?: OrgWorkflowStep[],
  sendProgress?: (progress: number | string) => void,
  writingmsg?: string,
  /** TT-7912: web passes its jszip / blob-store backend for ITFSYNC. */
  backend: ExportBackend = desktopExportBackend()
): Promise<FileResponse | null> {
  const ser = getSerializer(memory);
  const zipApi = backend.zip;
  const BuildFileResponse = (
    fullpath: string,
    fileName: string,
    buffer: Buffer | undefined,
    changedRecs: number,
    filteredRecs: number
  ): FileResponse => {
    return {
      message: fileName,
      fileURL: 'file:///' + fullpath,
      contentType: 'application/' + exportType,
      buffer: buffer,
      changes: changedRecs,
      filtered: filteredRecs,
      id: '1',
    };
  };

  const idStr = (kind: string, id: number | string) =>
    typeof id === 'number'
      ? id.toString()
      : remoteId(kind, id, memory?.keyMap as RecordKeyMap) || id.split('-')[0];

  const fileName = (
    projRec: ProjectD,
    localizedArtifactType: string,
    suffix: string,
    ext: string
  ) =>
    cleanExportFileName(
      `apm${idStr('user', userid)}_${idStr('project', projRec.id)}_${projRec.attributes.name}_${localizedArtifactType}${suffix}.${ext}`
    );

  const itfb_fileName = (projRec: ProjectD) =>
    new Date().getDate().toString() +
    new Date().getHours().toString() +
    '_' +
    fileName(projRec, '', importedDate?.toISO() ?? '', 'itf');

  const backupName =
    new Date().getDate().toString() +
    new Date().getHours().toString() +
    '_APM' +
    idStr('user', userid) +
    '_backup.' +
    exportType;

  const getProjRec = (projectid: number | string): ProjectD => {
    return findRecord(
      memory,
      'project',
      typeof projectid === 'number'
        ? (remoteIdGuid(
            'project',
            projectid.toString(),
            memory?.keyMap as RecordKeyMap
          ) ?? projectid.toString())
        : projectid
    ) as ProjectD;
  };
  const createZip = async (
    zip: string,
    projRec: ProjectD,
    expType: ExportType
  ) => {
    /** TT-7911: the records this zip writes, so a sync can tell which queued
     *  offline edits it already carries. */
    const written: RecordIdentity[] = [];
    /** TT-7904: the offline-mode deletes this zip carries as archived rows. */
    const deleted: OfflineDelete[] = [];
    const projectDeletes = backend.offlineDeletes?.(projRec.id) ?? [];
    const AddCheckEntry = async (): Promise<string> => {
      const dt = currentDateTime();
      await zipApi.zipAddFile(
        zip,
        'SILTranscriberOffline',
        dt,
        'Check Format and Date'
      );
      return dt;
    };

    const AddSourceEntry = async (dt: string): Promise<string> => {
      await zipApi.zipAddFile(zip, 'SILTranscriber', dt, 'Imported Date');
      return dt;
    };
    const AddVersionEntry = async (ver: string): Promise<string> => {
      await zipApi.zipAddFile(zip, 'Version', ver, 'IndexedDB Version');
      return ver;
    };
    const AddOfflineEntry = async (): Promise<void> => {
      await zipApi.zipAddFile(zip, 'Offline', '', 'Present if Offline project');
    };
    const AddJsonEntry = async (
      table: string,
      recs: InitializedRecord[],
      sort: string,
      archived: SyncResource[] = []
    ) => {
      //put in the remoteIds for everything, then stringify
      // const ser = projRec?.keys?.remoteId ? onlineSerlzr : offlineSrlzr;
      // TT-7928: in ITFs, offline-made records and links to them use the local
      // id (syncResource); a full export keeps server ids, as the device
      // reads ids there as server ids.
      const resources = projRec?.keys?.remoteId
        ? recs.map((r) =>
            SYNC_EXPORTS.includes(expType)
              ? syncResource(ser, r)
              : ser.serialize(r)
          )
        : recs.map((r) => {
            const ri = ser.serialize(r);
            ri.id = r.id;
            ri.relationships = r.relationships;
            return ri;
          });
      const rows = [...resources, ...archived];
      const json = ![ExportType.AUDIO, ExportType.ELAN].includes(expType)
        ? '{"data":' + JSON.stringify(rows) + '}'
        : JSON.stringify(rows, null, 2);
      await zipApi.zipAddJson(
        zip,
        'data/' + sort + '_' + table + '.json',
        JSON.stringify(json),
        table
      );
    };
    const AddStreamEntry = async (local: string, name: string) => {
      if (
        (await backend.exists(local)) &&
        path.dirname(name) !== path.basename(name)
      ) {
        await zipApi.zipAddLocal(
          zip,
          local,
          path.dirname(name),
          path.basename(name)
        );
        return true;
      } else return false;
    };
    const AddUserAvatars = async (recs: InitializedRecord[]) => {
      const avatarpath = PathType.AVATARS + '/';
      for (const u of recs) {
        const user = u as UserD;
        if (
          user?.attributes?.avatarUrl &&
          user.attributes.avatarUrl !== null &&
          user.attributes.avatarUrl !== ''
        ) {
          const dp = await dataPath(
            user.attributes.avatarUrl,
            PathType.AVATARS,
            {
              localname:
                remoteId('user', user.id, memory?.keyMap as RecordKeyMap) +
                (user.attributes?.familyName || '') +
                '.png',
            }
          );
          await AddStreamEntry(dp, avatarpath + path.basename(dp));
        }
      }
    };
    const AddOrgLogos = async (recs: InitializedRecord[]) => {
      const logopath = PathType.LOGOS + '/';
      for (const o of recs) {
        const org = o as Organization;
        if (
          org?.attributes?.logoUrl &&
          org.attributes.logoUrl !== null &&
          org.attributes.logoUrl !== ''
        ) {
          const dp = await dataPath(org.attributes.logoUrl, PathType.LOGOS, {
            localname: org.attributes.slug + '.png',
          });
          await AddStreamEntry(dp, logopath + path.basename(dp));
        }
      }
    };

    const AddMediaFiles = async (
      recs: InitializedRecord[],
      rename: boolean
    ) => {
      const mediapath = PathType.MEDIA + '/';
      let newname = '';
      for (let mx = 0; mx < recs.length; mx++) {
        const mf = recs[mx] as MediaFileD;
        if (mf.attributes?.audioUrl && isAttachedMediaFile(mf)) {
          const { local: mp, name } = await backend.mediaSource(mf);
          if (rename) newname = mediapath + nameFromTemplate(mf, memory, false);
          else newname = mediapath + name;
          await AddStreamEntry(mp, newname);
          if (sendProgress && mx % 50 === 0)
            sendProgress(Math.round((mx * 100) / recs.length));
          if (expType === ExportType.ELAN) {
            const eafCode = getMediaEaf(mf, memory, path.basename(newname));
            const name = path.basename(newname, path.extname(newname)) + '.eaf';
            await zipApi.zipAddFile(zip, mediapath + name, eafCode, 'EAF');
          }
        }
      }
    };

    const AddFonts = async () => {
      const dir = await dataPath(PathType.FONTS);
      await createFolder(dir);
      const ipc = desktopApi();
      const items = (await ipc?.readDir(dir)) ?? [];
      for (let i = 0; i < items.length; i++) {
        const fontfile = path.join(dir, items[i]);
        if (await ipc?.exists(fontfile))
          await zipApi.zipAddLocal(zip, fontfile, PathType.FONTS, items[i]);
      }
    };
    // Chapters not saved on this device are left out; they load when online
    const AddReferenceTexts = async () => {
      for (const c of projectsReferenceTextChapters(memory, [projRec.id])) {
        const file = chapterFile(c);
        await AddStreamEntry(
          await localChapterPath(file),
          `${PathType.REFERENCE_TEXT}/${file}`
        );
      }
    };
    const needsRemoteIds = Boolean(projRec?.keys?.remoteId);
    const {
      getTableRecs: GetTableRecs,
      supportingProjects,
      supportingOrgs,
    } = createExportCollector(memory, needsRemoteIds, {
      artifactType,
      target,
      orgWorkflowSteps,
      projRec,
      organizationId: related(projRec, 'organization') || undefined,
    });

    const AddChanged = async (
      info: fileInfo,
      project: ProjectD | undefined,
      needsRemoteIds: boolean
    ) => {
      const found = GetTableRecs(info, project, needsRemoteIds);
      const recs = Array.isArray(found) ? found : [];
      const gone = projectDeletes.filter((d) => d.type === info.table);
      if (recs.length > 0 || gone.length > 0) {
        const changed = recs.filter(
          (u) =>
            u.attributes &&
            DateTime.fromISO(u.attributes.dateUpdated) > imported
        );
        const entries = info.table === 'project' ? recs : changed;
        await AddJsonEntry(
          info.table + 's',
          entries,
          info.sort,
          gone.map((d) => archivedResource(ser, d))
        );
        for (const r of entries) written.push({ type: r.type, id: r.id });
        deleted.push(...gone);

        switch (info.table) {
          case 'user':
            await AddUserAvatars(changed);
            break;
          case 'mediafile':
            const newOnly = changed.filter(
              (m) =>
                m.attributes &&
                DateTime.fromISO(m.attributes.dateCreated) > imported
            );
            await AddMediaFiles(newOnly, false);
        }
        return changed.length + gone.length;
      }
      return 0;
    };
    const AddSupportingProjects = async (project: ProjectD) => {
      let recs = supportingProjects(project);
      const ret = { Added: 0, Filtered: 0 };
      if (needsRemoteIds) {
        const n = recs.length;
        recs = recs.filter((r) => Boolean(r.keys?.remoteId));
        ret.Filtered += n - recs.length;
      }
      ret.Added = recs.length;
      if (recs.length > 0) await AddJsonEntry('supportingprojects', recs, 'Z');
      let orgs = supportingOrgs(project);
      if (needsRemoteIds) {
        const n = orgs.length;
        orgs = orgs.filter((o) => Boolean(o.keys?.remoteId));
        ret.Filtered += n - orgs.length;
      }
      if (orgs.length > 0) {
        await AddJsonEntry('supportingorgs', orgs, 'Z');
        ret.Added += orgs.length;
      }
      return ret;
    };
    const AddAll = async (
      info: fileInfo,
      project: ProjectD | undefined,
      needsRemoteIds: boolean,
      excludeNew: boolean = false,
      checkRename: boolean = false
    ) => {
      let recs = GetTableRecs(info, project, needsRemoteIds);
      const len = recs?.length || 0;
      const ret = { Added: len, Filtered: 0 };
      if (len > 0) {
        if (needsRemoteIds && excludeNew) {
          recs = recs.filter((r) => Boolean(r.keys?.remoteId));
          ret.Added = recs?.length || 0;
          ret.Filtered = len - ret.Added;
        }
        await AddJsonEntry(info.table + 's', recs, info.sort);
        switch (info.table) {
          case 'organization':
            await AddOrgLogos(recs);
            break;
          case 'user':
            await AddUserAvatars(recs);
            break;
          case 'mediafile':
            await AddMediaFiles(
              recs,
              checkRename &&
                recs.length > 0 &&
                // GetTableRecs is BaseModelD. This case is the mediafile table.
                related(recs[0] as MediaFileD, 'artifactType') === VernacularTag
            );
        }
      }
      return ret;
    };

    let imported: DateTime = DateTime.utc();
    let op: OfflineProject | undefined;
    if (importedDate) {
      imported = importedDate;
    } else {
      op = getOfflineProject(projRec.id);
      // getOfflineProject (useOfflnProjRead.ts) closes over React Orbit data,
      // which can still be empty right after restoreBackup fills memory —
      // fall back to a live memory query for snapshotDate.
      if (!op?.attributes?.snapshotDate) {
        const oprecs = findRecords(memory, 'offlineproject');
        op = oprecs.find((o) => related(o, 'project') === projRec.id) ?? op;
      }
      imported = DateTime.fromISO(
        op?.attributes?.snapshotDate || '1900-01-01T00:00:00.000Z'
      );
      importedDate = imported;
    }

    await AddSourceEntry(imported.toISO() ?? '');
    await AddVersionEntry((backup?.schema.version || 12).toString());
    if (!needsRemoteIds) await AddOfflineEntry();
    let numRecs = 0;
    let numFiltered = 0;
    switch (expType) {
      case ExportType.ITF:
      case ExportType.ITFBACKUP:
      case ExportType.ITFSYNC:
        const exported = await AddCheckEntry();
        for (const info of updateableFiles) {
          numRecs += await AddChanged(info, projRec, needsRemoteIds);
        }
        if (expType !== ExportType.ITFBACKUP && backup) {
          if (!op) op = getOfflineProject(projRec.id);
          if (op && op.attributes) {
            op.attributes.exportedDate = exported;
            await backup.sync((t) => t.updateRecord(op as OfflineProject));
          }
        }
        break;
      case ExportType.AUDIO:
      case ExportType.ELAN:
        numRecs += (
          await AddAll(
            { table: 'mediafile', sort: 'H' },
            projRec,
            needsRemoteIds,
            false,
            [ExportType.AUDIO, ExportType.ELAN].includes(expType)
          )
        ).Added;
        break;
      default: {
        for (const info of updateableFiles) {
          const result = await AddAll(info, projRec, needsRemoteIds, true);
          numRecs += result.Added;
          numFiltered += result.Filtered;
        }
        for (const info of staticFiles) {
          await AddAll(info, projRec, needsRemoteIds);
        }
        await AddFonts();
        await AddReferenceTexts();
        const support = await AddSupportingProjects(projRec);
        numRecs += support.Added;
        numFiltered += support.Filtered;
        break;
      }
    }
    return { numRecs, numFiltered, written, deleted };
  };

  let projects: ProjectD[];
  let backupZip: string | undefined;
  if (
    exportType === ExportType.FULLBACKUP ||
    exportType === ExportType.ITFSYNC
  ) {
    //avoid intermittent errors where projecttype or plan is null
    if (backup) {
      await backupToMemory({ table: 'offlineproject', backup, memory });
      await backupToMemory({ table: 'project', backup, memory });
      await backupToMemory({ table: 'mediafile', backup, memory });
    }

    projects = findRecords(memory, 'project');

    // Prefer IndexedDB when present — memory may still be empty if restore
    // has not finished (Go Online race). Fall back to memory otherwise.
    let offlineprojects = (
      backup
        ? await backup.query((q) => q.findRecords('offlineproject'))
        : findRecords(memory, 'offlineproject')
    ) as OfflineProject[];
    if (!Array.isArray(offlineprojects)) offlineprojects = [offlineprojects];
    const ids = offlineprojects
      .filter((o) => o?.attributes?.offlineAvailable)
      .map((o) => related(o, 'project')) as string[];
    if (!backend.syncAllProjects)
      projects = projects.filter((p) => ids.includes(p.id));
    backupZip = await zipApi.zipOpen();
    if (exportType === ExportType.FULLBACKUP) {
      exportType = ExportType.PTF;
    } else {
      projects = projects.filter(
        (p) =>
          remoteId('project', p.id, memory?.keyMap as RecordKeyMap) !==
          undefined
      );
      exportType = ExportType.ITF;
    }
  } else {
    projects = [getProjRec(projectid)];
  }
  // Every zipOpen handle lives in a main-process map until zipClose, so each
  // one is closed in a finally — reconnect sync runs this repeatedly.
  try {
    let changedRecs = 0;
    const exportedRecords: RecordIdentity[] = [];
    const exportedDeletes: OfflineDelete[] = [];
    for (let ix: number = 0; ix < projects.length; ix++) {
      const zip = await zipApi.zipOpen();
      try {
        const { numRecs, numFiltered, written, deleted } = await createZip(
          zip,
          projects[ix],
          exportType
        );
        const filename =
          exportType === ExportType.ITFBACKUP
            ? itfb_fileName(projects[ix])
            : [ExportType.AUDIO, ExportType.ELAN].includes(exportType)
              ? fileName(
                  projects[ix],
                  `${localizedArtifact}_${exportType}`,
                  '',
                  'zip'
                )
              : exportType === ExportType.ITF
                ? fileName(
                    projects[ix],
                    localizedArtifact,
                    importedDate?.toISO() ?? '',
                    exportType
                  )
                : fileName(projects[ix], localizedArtifact, '', exportType);
        changedRecs += numRecs;
        if (backupZip) {
          if (numRecs) {
            await zipApi.zipAddZip(
              backupZip,
              filename,
              zip,
              projects[ix].attributes.name
            );
            exportedRecords.push(...written);
            exportedDeletes.push(...deleted);
          }
          if (numFiltered) {
            const itfZip = await zipApi.zipOpen();
            try {
              await createZip(itfZip, projects[ix], ExportType.ITF);
              await zipApi.zipAddZip(
                backupZip,
                fileName(
                  projects[ix],
                  localizedArtifact,
                  importedDate?.toISO() ?? '',
                  ExportType.ITF
                ),
                itfZip,
                projects[ix].attributes.name
              );
            } finally {
              if (itfZip) await zipApi.zipClose(itfZip);
            }
          }
        } else {
          if (numRecs) {
            const where = await dataPath(filename);
            await createPathFolder(where);
            if (sendProgress && writingmsg) sendProgress(writingmsg);
            await zipApi.zipWrite(zip, where);
            return BuildFileResponse(
              where,
              filename,
              undefined,
              changedRecs,
              numFiltered
            );
          } else if (nodatamsg && projects.length === 1)
            throw new Error(nodatamsg);
        }
      } finally {
        if (zip) await zipApi.zipClose(zip);
      }
    }
    const backupWhere = await dataPath(backupName);
    await createPathFolder(backupWhere);
    if (backupZip) {
      if (sendProgress && writingmsg) sendProgress(writingmsg);
      await zipApi.zipWrite(backupZip, backupWhere);
    }
    const buffer =
      exportType === ExportType.ITF && backupZip
        ? await zipApi.zipToBuffer(backupZip)
        : undefined;
    return {
      ...BuildFileResponse(
        backupWhere,
        backupName,
        buffer as Buffer,
        changedRecs,
        0
      ),
      records: exportedRecords,
      ...(exportedDeletes.length > 0 && { deletes: exportedDeletes }),
    };
  } finally {
    if (backupZip) await zipApi.zipClose(backupZip);
  }
}
