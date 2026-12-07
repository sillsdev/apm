import { useState } from 'react';
import {
  Alert,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
} from '@mui/material';
import { shallowEqual, useSelector } from 'react-redux';
import { ICardsStrings, OrganizationD } from '../../model';
import { cardsSelector } from '../../selector';
import { useBible } from '../../crud/useBible';
import { useGlobal } from '../../context/useGlobal';
import { useWaitForToolSaves } from '../../context/useWaitForToolSaves';
import { logError, Severity } from '../../utils/logErrorService';
import { useSnackBar } from '../../hoc/SnackBar';
import { Button } from '../../control/Button';
import PublishExpansion, { publishToolIds } from '../PublishExpansion';
import { useBibleSettings } from './useBibleSettings';
import { useBibleRequiredText } from '../useBibleSetup';

interface IProps {
  team: OrganizationD;
  onClose: () => void;
}

/** Sets up the team's Bible when publishing needs one (TT-7924). */
export function BibleSetupDialog(props: IProps) {
  const { team, onClose } = props;
  const t: ICardsStrings = useSelector(cardsSelector, shallowEqual);
  const bibleRequired = useBibleRequiredText();
  const bibleSettings = useBibleSettings(team, true);
  // Only this dialog's recordings: it opens over pages with their own edits.
  const waitForToolSaves = useWaitForToolSaves(publishToolIds);
  const { saveBible } = useBible();
  const [errorReporter] = useGlobal('errorReporter');
  const { showMessage } = useSnackBar();
  const [saving, setSaving] = useState(false);
  const [recording, setRecording] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await waitForToolSaves();
      const { bible, bibleMediafile, isoMediafile } =
        bibleSettings.getSaveValues(team.id);
      if (bible) await saveBible(bible, bibleMediafile, isoMediafile, team.id);
      onClose();
    } catch (err) {
      logError(Severity.error, errorReporter, err as Error);
      showMessage((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={saving ? undefined : onClose}
      aria-labelledby="bibleSetupDlg"
      disableEnforceFocus
    >
      <DialogTitle id="bibleSetupDlg">{t.publishing}</DialogTitle>
      <DialogContent>
        {saving && <LinearProgress variant="indeterminate" />}
        <Alert id="bibleRequired" severity="error" sx={{ my: 1 }}>
          {bibleRequired}
        </Alert>
        <PublishExpansion
          t={t}
          team={team}
          expanded
          disabled={saving}
          setValue={bibleSettings.setValue}
          onChanged={() => {}}
          onRecording={setRecording}
          {...bibleSettings.expansionProps}
        />
      </DialogContent>
      <DialogActions>
        <Button id="bibleSetupCancel" onClick={onClose} disabled={saving}>
          {t.cancel}
        </Button>
        <Button
          id="bibleSetupSave"
          onClick={handleSave}
          disabled={
            saving ||
            recording ||
            !bibleSettings.isComplete ||
            bibleSettings.hasInvalidId
          }
        >
          {t.save}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default BibleSetupDialog;
