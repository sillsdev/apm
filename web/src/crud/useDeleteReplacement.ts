import { useGlobal } from '../context/useGlobal';
import { recordRef } from '../model/baseModel';

/** Deletes a replacement record. */
export const useDeleteReplacement = () => {
  const [memory] = useGlobal('memory');

  return (id: string) =>
    memory.update((t) =>
      t.removeRecord(recordRef('mediareplacement', id)).toOperation()
    );
};
