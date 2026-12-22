import { shallowEqual, useSelector } from 'react-redux';
import { useSaveOfflineReferenceTexts } from '../business/referenceText/useSaveOfflineReferenceTexts';
import UploadProgress from '../control/UploadProgress';
import { IProjectDownloadStrings } from '../model';
import { projectDownloadSelector } from '../selector';

interface IProps {
  onDone: () => void;
}

/** Saves the offline projects' Reference Text passages while going offline. */
export function ReferenceTextDownload({ onDone }: IProps) {
  const t: IProjectDownloadStrings = useSelector(
    projectDownloadSelector,
    shallowEqual
  );
  const { total, tried, cancel } = useSaveOfflineReferenceTexts(onDone);

  return (
    <UploadProgress
      open={total > 0}
      title={t.savingReferenceTexts}
      progress={total ? (tried * 100) / total : 0}
      action={cancel}
      allowCancel
    />
  );
}

export default ReferenceTextDownload;
