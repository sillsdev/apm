import { useGlobal } from '../../../context/useGlobal';
import { MediaFile } from '../../../model';
import { UpdateAttribute } from '../../../model/baseModel';

interface IProps {
  media: MediaFile;
  segments: string;
  /** The chunk title suffix, kept in the source media's `note`. */
  suffix?: string;
}
export const useProjectSegmentSave = () => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');

  return async ({ media, segments, suffix }: IProps) => {
    await memory.update((t) => [
      ...UpdateAttribute(t, media as any, 'segments', segments, user),
      ...(suffix !== undefined && suffix !== media.attributes?.note
        ? [t.replaceAttribute(media as any, 'note', suffix).toOperation()]
        : []),
    ]);
  };
};
