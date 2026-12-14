import { RecordTransformBuilder } from '@orbit/records';

import { useGlobal } from '../context/useGlobal';
import { recordRef, UpdateAttribute } from '../model/baseModel';

/** Clears the passage's unversioned rendering url. Its media file is kept. */
export const useDiscardUnversionedRendering = () => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');

  return async (passageId: string) => {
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
