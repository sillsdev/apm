import {
  Box,
  Dialog,
  DialogActions,
  DialogContent,
  LinearProgress,
  Paper,
  Typography,
} from '@mui/material';
import { shallowEqual, useSelector } from 'react-redux';
import { Button } from '../../control/Button';
import { importSelector, sharedSelector } from '../../selector';
import {
  canCancelItf,
  isItfRunning,
  type ItfReconnectStatus as Status,
} from '../../utils/itfReconnectRun';

interface IProps {
  status: Exclude<Status, 'idle'>;
  /** TT-7913: 0–100 when the run knows how far it is. */
  progress?: number;
  onCancel: () => void;
  onRetry: () => void;
  onClose: () => void;
}

const panelSx = {
  position: 'fixed',
  left: 16,
  bottom: 16,
  zIndex: 'snackbar',
  p: 2,
  maxWidth: 420,
} as const;

/** TT-7911: reconnect ITF progress. Modal while running, so nothing is
 * edited from the build until the pull ends (docs/offline-sync-rules.md,
 * C2); it closes only when the run does. A finished run is a small panel. */
export function ItfReconnectStatus(props: Readonly<IProps>) {
  const { status, progress, onCancel, onRetry, onClose } = props;
  const t = useSelector(importSelector, shallowEqual);
  const ts = useSelector(sharedSelector, shallowEqual);

  if (isItfRunning(status)) {
    return (
      // No onClose: neither a backdrop click nor Escape closes it.
      <Dialog
        open
        disableEscapeKeyDown
        maxWidth="xs"
        fullWidth
        aria-labelledby="itfReconnectStatusText"
      >
        <DialogContent id="itfReconnectStatus" role="status">
          <Typography id="itfReconnectStatusText">
            {status === 'applying' ? t.importPending : t.importSyncUp}
          </Typography>
          <LinearProgress
            sx={{ mt: 1 }}
            variant={progress === undefined ? 'indeterminate' : 'determinate'}
            value={progress}
          />
        </DialogContent>
        <DialogActions>
          <Button
            id="itfReconnectCancel"
            disabled={!canCancelItf(status)}
            onClick={onCancel}
          >
            {ts.cancel}
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  const message: Record<'sent' | 'cancelled' | 'failed', string> = {
    sent: t.itfReconnectSent,
    cancelled: t.itfReconnectCancelled,
    failed: t.itfReconnectFailed,
  };
  return (
    <Paper id="itfReconnectStatus" role="status" elevation={6} sx={panelSx}>
      <Typography color={status === 'failed' ? 'error' : undefined}>
        {message[status]}
      </Typography>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 1 }}>
        {status !== 'sent' && (
          <Button id="itfReconnectRetry" onClick={onRetry}>
            {t.itfReconnectRetry}
          </Button>
        )}
        <Button id="itfReconnectClose" onClick={onClose}>
          {ts.close}
        </Button>
      </Box>
    </Paper>
  );
}
