import { shallowEqual, useSelector } from 'react-redux';
import { IMainStrings, ISharedStrings } from '../../model';
import { mainSelector, sharedSelector } from '../../selector';
import Confirm from '../AlertDialog';

interface GoOnlineWarningProps {
  onConfirm: () => void;
  onCancel: () => void;
}

export function GoOnlineWarning({ onConfirm, onCancel }: GoOnlineWarningProps) {
  const t: IMainStrings = useSelector(mainSelector, shallowEqual);
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  return (
    <Confirm
      title={t.goOnline}
      text={t.goOnlineReplaces}
      yes={t.goOnline}
      no={ts.cancel}
      primaryButton="yes"
      yesResponse={onConfirm}
      noResponse={onCancel}
    />
  );
}
