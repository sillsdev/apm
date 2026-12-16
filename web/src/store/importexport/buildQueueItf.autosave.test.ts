/**
 * @jest-environment node
 */
// TT-7904 with TT-7923: Save makes an autosave permanent by renaming it. For a
// take recorded offline on web, both sync paths must send the new name: the
// per-item path by holding the rename for the take, the catch-up ITF by naming
// the take and its audio from the local record.
import 'fake-indexeddb/auto';

jest.mock('../../auth/bugsnagClient', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../utils/logErrorService', () => ({
  __esModule: true,
  default: jest.fn(),
  logError: jest.fn(),
  Severity: { info: 0, error: 1, retry: 2 },
}));
jest.mock('../../utils/evictMediaCache', () => ({
  evictMediaCache: jest.fn(),
}));
// Desktop path helpers read window.api at load; this suite has no window.
jest.mock('../../utils/dataPath', () => ({
  PathType: { MEDIA: 'media' },
  dataPath: async (rel: string) => rel,
}));
// The app's schema module opens the backup on window at load; use the fixtures'.
jest.mock('../../schema', () => ({
  schema: jest.requireActual('../../test-helpers/queueItfFixtures').schema,
}));
// The passage's latest version; its lookup needs the browser-only crud barrel.
const mockLatest = jest.fn();
jest.mock('../../crud/media', () => ({
  getAllMediaRecs: jest.fn(),
  getVernacularMediaRec: () => mockLatest(),
}));
jest.mock('../../crud/useArtifactType', () => ({ VernacularTag: null }));

import type { RecordTransform } from '@orbit/records';
import { promoteAutosave } from '../../crud/autosaveMedia';
import { splitLocalOnlyOps } from '../../crud/localOnlyMedia';
import {
  clearLocalMediaDb,
  localTake,
  open,
  putTake,
  queue,
  setup,
  SOURCE_DATE,
} from '../../test-helpers/queueItfFixtures';
import { buildQueueItf } from './buildQueueItf';

afterEach(clearLocalMediaDb);

const promoted = async () => {
  const memory = await setup([localTake('take-key', 'take_autosave.webm')]);
  await putTake('take-key', 'uploadPending');
  mockLatest.mockReturnValue(
    memory.cache.getRecordSync({ type: 'mediafile', id: 'take-key' })
  );
  let transform: RecordTransform | undefined;
  memory.on('beforeUpdate', (t: RecordTransform) => {
    transform = t;
  });
  await promoteAutosave(memory, 'p1', 'u1');
  if (!transform) throw new Error('expected a rename');
  return { memory, transform };
};

it('holds the rename of an offline autosave until its take is uploaded', async () => {
  const { memory, transform } = await promoted();

  const { held, toSend } = splitLocalOnlyOps(memory, transform);

  expect(toSend).toBeUndefined();
  expect(held).toContainEqual({
    take: 'take-key',
    op: expect.objectContaining({
      op: 'replaceAttribute',
      attribute: 'originalFile',
      value: 'take.webm',
    }),
  });
});

it('sends a renamed offline autosave under its new name in the catch-up ITF', async () => {
  const { memory } = await promoted();

  const itf = await buildQueueItf({
    memory,
    remote: queue(),
    sourceDate: SOURCE_DATE,
  });

  if (!itf) throw new Error('expected an ITF');
  const { names, table } = await open(itf);
  const [take] = await table('data/H_mediafiles.json');
  expect(take?.attributes?.['original-file']).toBe('take.webm');
  expect(names).toContain('media/take.webm');
});
