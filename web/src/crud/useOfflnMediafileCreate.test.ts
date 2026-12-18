import { renderHook } from '@testing-library/react';
import type { RecordOperation } from '@orbit/records';
import type { MediaFileAttributes } from '../model';
import { localMediaPath } from '../utils/localMediaPath';
import { useOfflnMediafileCreate } from './useOfflnMediafileCreate';

const mockUpdate = jest.fn(async (_ops: RecordOperation[]) => undefined);
const mockMemory = {
  cache: { getRecordSync: () => undefined },
  update: mockUpdate,
};
jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: string) => [
    { memory: mockMemory, plan: 'pl1', user: 'u1' }[key],
    jest.fn(),
  ],
}));
jest.mock('../model/baseModel', () => ({
  AddRecord: () => [],
  ReplaceRelatedRecord: () => [],
}));

const create = async (audioUrl: string, id?: string) => {
  const { result } = renderHook(() => useOfflnMediafileCreate());
  const data = {
    planId: 'pl1',
    originalFile: 'carefulspeech1.wav',
    contentType: 'audio/wav',
    audioUrl,
  } as MediaFileAttributes & { planId: string };
  return result.current.createMedia({
    data,
    version: 1,
    size: 10,
    passageId: 'ps1',
    artifactTypeId: null,
    sourceMediaId: '',
    recordedbyUserId: 'u1',
    id,
  });
};

describe('useOfflnMediafileCreate originalFile', () => {
  // TT-7904: a catch-up ITF names the take's audio by originalFile, and the
  // server found no audio for a take named `local-media:<key>`.
  it('keeps the file name of a web take saved on this device', async () => {
    const media = await create(localMediaPath('take-key'), 'take-key');
    expect(media.attributes.originalFile).toBe('carefulspeech1.wav');
    expect(media.attributes.audioUrl).toBe(localMediaPath('take-key'));
  });

  it('takes the versioned name desktop saved the file under', async () => {
    const media = await create('media/carefulspeech1_v2.wav');
    expect(media.attributes.originalFile).toBe('carefulspeech1_v2.wav');
  });
});
