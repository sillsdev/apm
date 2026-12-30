import { RecordTransformBuilder } from '@orbit/records';

import { useGlobal } from '../context/useGlobal';
import { recordRef, UpdateAttribute } from '../model/baseModel';
import { unversionedRenderingUrl } from './unversionedRendering';

/** Clears the passage's unversioned rendering url. Its media file is kept. */
export const useDiscardUnversionedRendering = () => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');

  return async (passageId: string) => {
    if (!unversionedRenderingUrl(memory, passageId)) return;
    await memory.update(
      UpdateAttribute(
        new RecordTransformBuilder(),
        recordRef('passage', passageId),
        'unversionedRenderingUrl',
        null,
        user
      )
    );
  };
};
