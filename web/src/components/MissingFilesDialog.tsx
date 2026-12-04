import { shallowEqual, useSelector } from 'react-redux';
import {
  Box,
  DialogActions,
  DialogContent,
  List,
  ListItem,
  ListItemText,
  Typography,
} from '@mui/material';
import { RecordKeyMap } from '@orbit/records';
import { IProjectDownloadStrings, ISharedStrings, MediaFileD } from '../model';
import { projectDownloadSelector, sharedSelector } from '../selector';
import { findRecord, remoteIdGuid } from '../crud';
import { mediaFileName } from '../crud/media';
import { useGlobal } from '../context/useGlobal';
import BigDialog from '../hoc/BigDialog';
import { BigDialogBp } from '../hoc/BigDialogBp';
import { Button } from '../control';

interface IProps {
  isOpen: boolean;
  onClose: () => void;
  /** Remote ids (or local ids when there is none) of the missing media. */
  missingIds: string[];
}

/** Lists the file names of the media ProjectDownloadAlert found missing. */
export const MissingFilesDialog = ({ isOpen, onClose, missingIds }: IProps) => {
  const t: IProjectDownloadStrings = useSelector(
    projectDownloadSelector,
    shallowEqual
  );
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const [memory] = useGlobal('memory');

  return (
    <BigDialog
      title={t.missingFiles}
      isOpen={isOpen}
      onOpen={onClose}
      bp={BigDialogBp.md}
    >
      <Box>
        <DialogContent>
          {missingIds.length === 0 ? (
            <Typography>No missing files.</Typography> // This will never happen because the button is disabled when there are no missing files.
          ) : (
            <List>
              {missingIds.map((id) => {
                const localid =
                  remoteIdGuid(
                    'mediafile',
                    id,
                    memory?.keyMap as RecordKeyMap
                  ) || id;
                const mediaFile = findRecord(memory, 'mediafile', localid) as
                  MediaFileD | undefined;
                const fileName = mediaFileName(mediaFile) || id;
                return (
                  <ListItem key={id}>
                    <ListItemText primary={fileName} />
                  </ListItem>
                );
              })}
            </List>
          )}
        </DialogContent>
        <DialogActions>
          <Button color="primary" onClick={onClose}>
            {ts.close || 'Close'}
          </Button>
        </DialogActions>
      </Box>
    </BigDialog>
  );
};

export default MissingFilesDialog;
