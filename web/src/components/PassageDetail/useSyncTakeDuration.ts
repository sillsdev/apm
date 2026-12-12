import { useGlobal } from '../../context/useGlobal';
import { getVernacularMediaRec } from '../../crud/media';
import { updateStoredDuration } from '../../crud/updateStoredDuration';

interface IProps {
  passageId: string;
  recording: boolean;
  /** Audio in the player. */
  currentBlob: Blob | null | undefined;
  /** Audio of the passage's latest stored version. */
  savedBlob: Blob | undefined;
}

/**
 * Returns the handler for a length the player decoded. It writes the length
 * to the stored version's mediafile, which repairs versions saved with a
 * missing or zero duration (TT-6545).
 */
export const useSyncTakeDuration = ({
  passageId,
  recording,
  currentBlob,
  savedBlob,
}: IProps) => {
  const [memory] = useGlobal('memory');
  const [reporter] = useGlobal('errorReporter');

  return (seconds: number) => {
    // While recording, the length is the growing take's, not a version's.
    if (recording) return;
    if (!currentBlob || currentBlob !== savedBlob) return;
    const mediaFile = getVernacularMediaRec(passageId, memory);
    if (mediaFile)
      void updateStoredDuration(memory, mediaFile, seconds, reporter);
  };
};
