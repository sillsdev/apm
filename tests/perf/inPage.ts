/**
 * Functions the harness runs inside the app page with `page.evaluate`.
 *
 * The renderer is served by the web Vite dev server (also for Electron, see
 * desktopApp.ts), so `import('/src/…')` returns the very module instances the
 * running app uses: the same Orbit coordinator, the same Upload Pending store,
 * the same ITF runner. That lets the harness make a backlog with the app's own
 * code (nextUpload, the Orbit memory source) and watch the real reconnect
 * (itfReconnect status) without adding test hooks to web/src.
 *
 * Each function is serialized by Playwright, so it must not close over
 * anything outside its own body.
 */

export type SeedMode =
  /** Web online session with no network: Upload Pending blob + local-only mediafile. */
  | 'web'
  /** Desktop online session with no network: Pending Uploads row, no Orbit record. */
  | 'desktopPending';

export interface SeedArgs {
  projectName: string;
  takes: number;
  editsPerTake: number;
  tag: string;
  wavBase64: string;
  mode: SeedMode;
}

export interface ExpectedEdit {
  type: 'passage' | 'section';
  remoteId: string;
  /** JSON:API (dasherized) attribute name. */
  attribute: string;
  value: string;
}

export interface SeedResult {
  projectId: string;
  planRemoteId: string;
  files: string[];
  edits: ExpectedEdit[];
  editCount: number;
  queueLength: number;
  seedMs: number;
}

/** Records `takes` takes and `takes * editsPerTake` edits while the network is down. */
export async function seedBacklog(a: SeedArgs): Promise<SeedResult> {
  const t0 = performance.now();
  const imp = (p: string) => import(/* @vite-ignore */ p);
  const { coordinator } = await imp('/src/schema.tsx');
  const { AddRecord, ReplaceRelatedRecord, UpdateAttribute } = await imp(
    '/src/model/baseModel.tsx'
  );
  const { nextUpload } = await imp('/src/store/upload/actions.tsx');
  const bugsnag = (await imp('/src/auth/bugsnagClient.tsx')).default;
  const memory = coordinator.getSource('memory');
  const remote = coordinator.sourceNames.includes('remote')
    ? coordinator.getSource('remote')
    : undefined;
  const keyMap = memory.keyMap;
  const rid = (type: string, id: string) =>
    keyMap.idToKey(type, 'remoteId', id) as string | undefined;
  const rel = (r: any, name: string) => r?.relationships?.[name]?.data?.id;
  const user = localStorage.getItem('user-id') ?? '';

  const project = memory.cache
    .getRecordsSync('project')
    .find((p: any) => p.attributes?.name === a.projectName);
  if (!project) throw new Error(`project ${a.projectName} not in memory`);
  const plan = memory.cache
    .getRecordsSync('plan')
    .find((p: any) => rel(p, 'project') === project.id);
  if (!plan) throw new Error('plan not in memory');
  const sections = memory.cache
    .getRecordsSync('section')
    .filter((s: any) => rel(s, 'plan') === plan.id)
    .sort(
      (x: any, y: any) => x.attributes.sequencenum - y.attributes.sequencenum
    );
  const passages = sections
    .map((s: any) =>
      memory.cache
        .getRecordsSync('passage')
        .find((p: any) => rel(p, 'section') === s.id)
    )
    .filter(Boolean);
  if (passages.length === 0) throw new Error('no passages');

  const bytes = Uint8Array.from(atob(a.wavBase64), (c) => c.charCodeAt(0));
  const remoteUser = Number(rid('user', user));
  const planRemoteId = rid('plan', plan.id) ?? '';
  const noopDispatch = () => undefined;

  const latestVersion = (passageId: string) =>
    memory.cache
      .getRecordsSync('mediafile')
      .filter(
        (m: any) => rel(m, 'passage') === passageId && !rel(m, 'artifactType')
      )
      .reduce(
        (n: number, m: any) => Math.max(n, m.attributes?.versionNumber ?? 0),
        0
      );

  /** Same record useOfflnMediafileCreate.createMedia builds. */
  const createMedia = async (
    data: any,
    passageId: string,
    size: number,
    id?: string
  ) => {
    const rec: any = {
      ...(id ? { id } : {}),
      type: 'mediafile',
      attributes: {
        versionNumber: latestVersion(passageId) + 1,
        eafUrl: data.eafUrl || '',
        audioUrl: data.audioUrl || '',
        s3file: '',
        duration: 0,
        contentType: 'audio/wav',
        audioQuality: '',
        textQuality: '',
        transcription: '',
        originalFile: data.originalFile || '',
        filesize: size,
        position: 0,
        segments: '{}',
        languagebcp47: '',
        link: false,
        readyToShare: false,
        publishTo: '{}',
        performedBy: '',
        sourceSegments: '{}',
        sourceMediaOfflineId: '',
        transcriptionstate: '',
        topic: '',
        lastModifiedBy: -1,
        resourcePassageId: -1,
        offlineId: '',
      },
    };
    await memory.update((t: any) => [
      ...AddRecord(t, rec, user, memory),
      ...ReplaceRelatedRecord(t, rec, 'plan', 'plan', plan.id),
      ...ReplaceRelatedRecord(t, rec, 'passage', 'passage', passageId),
      ...ReplaceRelatedRecord(t, rec, 'recordedbyUser', 'user', user),
    ]);
  };

  const files: string[] = [];
  for (let i = 0; i < a.takes; i++) {
    const passage: any = passages[i % passages.length];
    const name = `${a.tag}-${String(i).padStart(3, '0')}.wav`;
    files.push(name);
    // Fresh noise for every take: identical takes would let the ITF's outer
    // zip deflate each one against the one before (they fit in its 32 KB
    // window) and so understate what an ITF sends.
    const take = bytes.slice();
    // getRandomValues fills at most 64 KB a call.
    for (let at = 44; at < take.length; at += 65_536)
      crypto.getRandomValues(
        take.subarray(at, Math.min(at + 65_536, take.length))
      );
    const file = new File([take], name, { type: 'audio/wav' });
    // The record useMediaUpload.buildRecord sends for a vernacular take.
    const record = {
      planId: Number(planRemoteId),
      versionNumber: 1,
      originalFile: name,
      contentType: 'audio/wav',
      artifactTypeId: null,
      passageId: Number(rid('passage', passage.id)),
      recordedbyUserId: remoteUser,
      userId: remoteUser,
      sourceMediaId: '',
      sourceSegments: '{}',
      performedBy: null,
      topic: '',
      languagebcp47: '',
      eafUrl: 'TT-7909',
      transcription: '',
    };
    const result: { ok: boolean; data: any } = await new Promise((resolve) => {
      nextUpload({
        record,
        files: [file],
        n: 0,
        token: '',
        offline: false,
        errorReporter: bugsnag,
        uploadType: 0, // UploadType.Media
        projectId: project.id,
        cb: (_n: number, ok: boolean, data: any) => resolve({ ok, data }),
      })(noopDispatch);
    });
    if (a.mode === 'web') {
      const key = result.data?.uploadPendingKey;
      if (!key) throw new Error(`take ${name} was not saved as Upload Pending`);
      await createMedia(result.data, passage.id, file.size, key);
    }
    // desktopPending: nextUpload already queued the Pending Uploads row and,
    // like the app, nothing goes into Orbit.
  }

  // Edit mix: per take, `editsPerTake` single-attribute edits, alternating a
  // passage title and a section name (renames), spread round robin over the
  // plan.
  const final = new Map<string, ExpectedEdit>();
  const editCount = a.takes * a.editsPerTake;
  for (let j = 0; j < editCount; j++) {
    const k = Math.floor(j / 2);
    const isPassage = j % 2 === 0;
    const rec: any = isPassage
      ? passages[k % passages.length]
      : sections[k % sections.length];
    const attribute = isPassage ? 'title' : 'name';
    const value = `${a.tag} e${j}`;
    await memory.update((t: any) =>
      UpdateAttribute(t, { type: rec.type, id: rec.id }, attribute, value, user)
    );
    final.set(`${rec.type}:${rec.id}`, {
      type: rec.type,
      remoteId: rid(rec.type, rec.id) ?? '',
      attribute,
      value,
    });
  }
  return {
    projectId: project.id,
    planRemoteId,
    files,
    edits: [...final.values()],
    editCount,
    queueLength: remote?.requestQueue?.length ?? 0,
    seedMs: Math.round(performance.now() - t0),
  };
}

export interface LocalState {
  queue: number;
  uploadPending: number;
  desktopPending: number;
  localOnly: number;
  itfStatus: string;
}

/** What is still waiting on this device. */
export async function localState(projectId: string): Promise<LocalState> {
  const imp = (p: string) => import(/* @vite-ignore */ p);
  const { coordinator } = await imp('/src/schema.tsx');
  const { listLocalMediaBlobsByStatus } = await imp(
    '/src/utils/localMediaBlobStore.ts'
  );
  const { loadPendingMediaUploads } = await imp(
    '/src/store/upload/pendingMediaUploads.ts'
  );
  const { isLocalOnlyMediafile } = await imp('/src/crud/localOnlyMedia.ts');
  const { getItfReconnectStatus } = await imp('/src/utils/itfReconnectRun.ts');
  const memory = coordinator.getSource('memory');
  const remote = coordinator.sourceNames.includes('remote')
    ? coordinator.getSource('remote')
    : undefined;
  const pending = (await listLocalMediaBlobsByStatus('uploadPending')).filter(
    (r: any) => r.projectId === projectId
  );
  const localOnly = memory.cache
    .getRecordsSync('mediafile')
    .filter((m: any) => isLocalOnlyMediafile(memory, m.id)).length;
  return {
    queue: remote?.requestQueue?.length ?? 0,
    uploadPending: pending.length,
    desktopPending: loadPendingMediaUploads().length,
    localOnly,
    itfStatus: getItfReconnectStatus(),
  };
}

/**
 * Records the reconnect runner's status changes (exporting, uploading,
 * applying, sent, failed …) with their time, for the results.
 */
export async function recordItfPhases(): Promise<void> {
  const imp = (p: string) => import(/* @vite-ignore */ p);
  const itf = await imp('/src/utils/itfReconnectRun.ts');
  const w = window as unknown as {
    __tt7909Phases?: { status: string; at: number }[];
    __tt7909Unsub?: () => void;
  };
  w.__tt7909Unsub?.();
  // A finished run from the last measurement shows until dismissed.
  itf.dismissItfReconnect();
  const phases: { status: string; at: number }[] = [];
  w.__tt7909Phases = phases;
  w.__tt7909Unsub = itf.subscribeItfReconnect(() =>
    phases.push({ status: itf.getItfReconnectStatus(), at: Date.now() })
  );
}

export async function itfPhases(): Promise<{ status: string; at: number }[]> {
  return (
    (window as unknown as { __tt7909Phases?: { status: string; at: number }[] })
      .__tt7909Phases ?? []
  );
}

export interface ServerCheck {
  found: number;
  lost: string[];
  duplicated: string[];
  /** Rows with no s3file: the record arrived without its audio. */
  missingAudio: string[];
  sampleRow: string;
  /** Server ids of the first few takes, for the audio download check. */
  sampleIds: string[];
  editsOk: number;
  editsWrong: string[];
}

/** Reads the plan's mediafiles and the edited records back from the server. */
export async function checkServer(a: {
  host: string;
  token: string;
  planRemoteId: string;
  files: string[];
  edits: ExpectedEdit[];
}): Promise<ServerCheck> {
  // The marker keeps these reads out of the harness's request counts.
  const get = async (url: string) => {
    url += `${url.includes('?') ? '&' : '?'}tt7909check=1`;
    const r = await fetch(url, {
      headers: { Authorization: `Bearer ${a.token}` },
      cache: 'no-store',
    });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.json();
  };
  const counts = new Map<string, number>();
  const noAudio = new Set<string>();
  const sizes = new Map<string, number>();
  const ids = new Map<string, string>();
  const rows = new Map<string, string[]>();
  let url: string | undefined =
    `${a.host}/api/mediafiles?filter[plan-id]=${a.planRemoteId}`;
  while (url) {
    const page: any = await get(url);
    url = undefined;
    for (const m of page.data ?? []) {
      const name = m.attributes?.['original-file'] as string;
      counts.set(name, (counts.get(name) ?? 0) + 1);
      if (!m.attributes?.['s3file']) noAudio.add(name);
      sizes.set(name, Number(m.attributes?.['filesize'] ?? 0));
      ids.set(name, String(m.id));
      rows.set(name, [
        ...(rows.get(name) ?? []),
        `${m.id}/${m.attributes?.['offline-id'] ?? ''}/${m.attributes?.['date-created'] ?? ''}`,
      ]);
    }
    const next = page.links?.next as string | undefined;
    if (next) url = next.startsWith('http') ? next : `${a.host}${next}`;
  }
  const lost = a.files.filter((f) => !counts.get(f));
  // "id/offline-id/date-created" of each copy, to show how it was made.
  const duplicated = a.files
    .filter((f) => (counts.get(f) ?? 0) > 1)
    .map((f) => `${f}: ${(rows.get(f) ?? []).join(' | ')}`);
  const editsWrong: string[] = [];
  for (const e of a.edits) {
    const rec: any = await get(`${a.host}/api/${e.type}s/${e.remoteId}`);
    const v = rec.data?.attributes?.[e.attribute];
    // A JSON attribute can come back with its keys reordered.
    const norm = (x: unknown) => {
      try {
        const o = JSON.parse(String(x));
        return typeof o === 'object' && o !== null
          ? JSON.stringify(o, Object.keys(o).sort())
          : String(x);
      } catch {
        return String(x);
      }
    };
    if (norm(v) !== norm(e.value))
      editsWrong.push(`${e.type} ${e.remoteId}: ${v} != ${e.value}`);
  }
  return {
    found: a.files.length - lost.length,
    lost,
    duplicated,
    missingAudio: a.files.filter((f) => noAudio.has(f)),
    sampleRow: JSON.stringify([...sizes.entries()].slice(0, 2)),
    sampleIds: a.files
      .slice(0, 3)
      .map((f) => ids.get(f) ?? '')
      .filter(Boolean),
    editsOk: a.edits.length - editsWrong.length,
    editsWrong,
  };
}

/** Adds `count` sections, one passage each, through Orbit (online). */
export async function addSections(a: {
  projectName: string;
  count: number;
}): Promise<number> {
  const imp = (p: string) => import(/* @vite-ignore */ p);
  const { coordinator } = await imp('/src/schema.tsx');
  const { AddRecord, ReplaceRelatedRecord } = await imp(
    '/src/model/baseModel.tsx'
  );
  const memory = coordinator.getSource('memory');
  const rel = (r: any, name: string) => r?.relationships?.[name]?.data?.id;
  const user = localStorage.getItem('user-id') ?? '';
  const project = memory.cache
    .getRecordsSync('project')
    .find((p: any) => p.attributes?.name === a.projectName);
  const plan = memory.cache
    .getRecordsSync('plan')
    .find((p: any) => rel(p, 'project') === project.id);
  const existing = memory.cache
    .getRecordsSync('section')
    .filter((s: any) => rel(s, 'plan') === plan.id).length;
  for (let i = 0; i < a.count; i++) {
    const seq = existing + i + 1;
    const sec: any = {
      type: 'section',
      attributes: { sequencenum: seq, name: `Section ${seq}` },
    };
    await memory.update((t: any) => [
      ...AddRecord(t, sec, user, memory),
      ...ReplaceRelatedRecord(t, sec, 'plan', 'plan', plan.id),
    ]);
    const psg: any = {
      type: 'passage',
      attributes: {
        sequencenum: 1,
        book: 'GEN',
        reference: `${seq}:1`,
        title: '',
        state: 'noMedia',
      },
    };
    await memory.update((t: any) => [
      ...AddRecord(t, psg, user, memory),
      ...ReplaceRelatedRecord(t, psg, 'section', 'section', sec.id),
    ]);
  }
  return existing + a.count;
}
