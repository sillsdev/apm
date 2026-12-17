import { RecordTransformBuilder } from '@orbit/records';

import { useGlobal } from '../context/useGlobal';
import { recordRef, UpdateRelatedRecord } from '../model/baseModel';
import { related } from './related';
import { findRecord, findRecords } from './tryFindRecord';
import { useMediaAttach } from './useMediaAttach';

/**
 * Returns a method that makes the passage's unversioned rendering its newest
 * version, and resolves that version's id.
 */
export const useAttachRendering = (passageId: string) => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const [plan] = useGlobal('plan');
  const { attachPassage } = useMediaAttach();

  return async (renderSourceId: string, note: string, speaker: string) => {
    const passage = findRecord(memory, 'passage', passageId);
    // The passage stores only the rendering's url. Its query string can change.
    const url = passage?.attributes.unversionedRenderingUrl?.split('?')[0];
    const rendering = findRecords(memory, 'mediafile').find(
      (m) => url && m.attributes?.audioUrl?.split('?')[0] === url
    );
    if (!rendering) throw new Error('rendering not found');

    const t = new RecordTransformBuilder();
    await memory.update([
      t.replaceAttribute(rendering, 'note', note).toOperation(),
      t.replaceAttribute(rendering, 'performedBy', speaker).toOperation(),
      ...UpdateRelatedRecord(
        t,
        rendering,
        'renderSourceMedia',
        'mediafile',
        renderSourceId,
        user
      ),
      t
        .replaceAttribute(
          recordRef('passage', passageId),
          'unversionedRenderingUrl',
          null
        )
        .toOperation(),
    ]);
    const section = related(passage, 'section');
    await attachPassage(passageId, section, plan, rendering.id);
    return rendering.id;
  };
};
