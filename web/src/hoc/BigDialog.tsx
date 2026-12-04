import { ReactElement } from 'react';
import { useGetGlobal, useGlobal } from '../context/useGlobal';
import { ISharedStrings } from '../model';
import { useSelector, shallowEqual } from 'react-redux';
import { sharedSelector } from '../selector';
import {
  Dialog,
  DialogProps,
  DialogContent,
  DialogActions,
  DialogTitle,
  IconButton,
  Box,
  Typography,
  TypographyProps,
  styled,
  SxProps,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { Button, GrowingSpacer, rowSx } from '../control';
import { useSnackBar } from './SnackBar';
import { BigDialogBp } from './BigDialogBp';

// moved to ./BigDialogBp

// see: https://mui.com/material-ui/customization/how-to-customize/
export interface StyledDialogProps extends DialogProps {
  bp?: BigDialogBp;
  paperOutlineColor?: string;
  mobileThickScrollbar?: boolean;
  mobileNoHorizontalScroll?: boolean;
  /** When `bp` is mobile, CSS value for both paper `maxWidth` and `width` (e.g. min(356px, calc(100vw - 4px))). */
  mobilePaperWidth?: string;
}

// TODO cleanup: better behavior when the title is too long

// so we don't run off the screen if the min width is wider than the screen:
const viewportCappedMinWidth = (width: string) =>
  `min(${width}, calc(100vw - 64px))`;

// eslint-disable-block TS2783
export const StyledDialog = styled(Dialog, {
  shouldForwardProp: (prop) =>
    prop !== 'bp' &&
    prop !== 'paperOutlineColor' &&
    prop !== 'mobileThickScrollbar' &&
    prop !== 'mobileNoHorizontalScroll' &&
    prop !== 'mobilePaperWidth',
})<StyledDialogProps>(
  ({
    bp,
    paperOutlineColor,
    mobileThickScrollbar,
    mobileNoHorizontalScroll,
    mobilePaperWidth,
    theme,
  }) => ({
    '& .MuiTable-root': {
      tableLayout: 'auto',
      paddingRight: theme.spacing(1),
    },
    '& .MuiDialogTitle-root': {
      paddingBottom: 0,
      ...(mobilePaperWidth && bp === BigDialogBp.mobile
        ? { flexShrink: 0 }
        : {}),
    },
    '& #bigClose': { alignSelf: 'flex-start' },
    ...(bp === BigDialogBp.mobile
      ? {
          '& .MuiDialog-paper': {
            ...(mobilePaperWidth
              ? {
                  maxWidth: mobilePaperWidth,
                  width: mobilePaperWidth,
                  // MUI paper defaults to 32px horizontal margin, which caps width at
                  // 100vw - 64px (e.g. 296px on a 360px viewport) regardless of maxWidth.
                  margin: `${theme.spacing(2)} 2px`,
                  display: 'flex',
                  flexDirection: 'column',
                  // Account for vertical margin so paper never exceeds viewport height.
                  maxHeight: `calc(100dvh - ${theme.spacing(4)})`,
                }
              : {
                  maxWidth: `calc(100vw - ${theme.spacing(4)})`,
                  width: '100%',
                }),
            minWidth: 0,
            minHeight: mobilePaperWidth
              ? 'min(92dvh, calc(100dvh - 24px))'
              : '50%',
            boxSizing: 'border-box',
          },
        }
      : bp === BigDialogBp.sm
        ? {
            '& .MuiDialog-paper': {
              maxWidth: '90%',
              minWidth: viewportCappedMinWidth('600px'),
              minHeight: '50%',
            },
          }
        : bp === BigDialogBp.md
          ? {
              '& .MuiDialog-paper': {
                maxWidth: '90%',
                minHeight: '80%',
                minWidth: viewportCappedMinWidth('960px'),
              },
            }
          : bp === BigDialogBp.lg
            ? {
                '& .MuiDialog-paper': {
                  maxWidth: '90%',
                  minHeight: '80%',
                  minWidth: viewportCappedMinWidth('1280px'),
                },
              }
            : bp === BigDialogBp.xl
              ? {
                  '& .MuiDialog-paper': {
                    maxWidth: '90%',
                    minHeight: '80%',
                    minWidth: viewportCappedMinWidth('1920px'),
                  },
                }
              : {
                  '& .MuiDialog-paper': {
                    maxWidth: '90%',
                    minWidth: viewportCappedMinWidth('600px'),
                    minHeight: '80%',
                  },
                }),
    ...(paperOutlineColor
      ? {
          '& .MuiDialog-paper': {
            border: '1px solid',
            borderColor: paperOutlineColor,
          },
        }
      : {}),
    ...(bp === BigDialogBp.mobile && mobileThickScrollbar
      ? {
          '& .MuiDialogContent-root': {
            scrollbarColor: '#666 #d0d0d0',
            scrollbarWidth: 'auto',
            '&::-webkit-scrollbar': {
              width: '14px',
              height: '14px',
            },
            '&::-webkit-scrollbar-thumb': {
              backgroundColor: '#666',
              borderRadius: '8px',
            },
            '&::-webkit-scrollbar-track': {
              backgroundColor: '#d0d0d0',
            },
          },
        }
      : {}),
    ...(bp === BigDialogBp.mobile && mobileNoHorizontalScroll
      ? {
          '& .MuiDialogContent-root': {
            overflowX: 'hidden',
          },
        }
      : {}),
  })
);
// eslint-enable-block

interface IProps {
  title: string;
  description?: ReactElement | undefined;
  titleStartAdornment?: ReactElement;
  titleVariant?: TypographyProps['variant'];
  showTopCloseButton?: boolean;
  showBottomCloseButton?: boolean;
  /**
   * Whether the bottom "Cancel" button is rendered when `onCancel` is set.
   * Defaults to true. Set false to keep the cancel behavior wired to the
   * top-right X (via `onCancel`) while hiding the redundant bottom button.
   */
  showBottomCancelButton?: boolean;
  bottomCloseLabel?: string;
  paperOutlineColor?: string;
  mobileThickScrollbar?: boolean;
  mobileNoHorizontalScroll?: boolean;
  mobilePaperWidth?: string;
  dialogContentSx?: SxProps;
  children: React.JSX.Element;
  isOpen: boolean;
  onOpen: (isOpen: boolean) => void;
  onCancel?: (() => void) | undefined;
  onSave?: (() => void) | undefined;
  bp?: BigDialogBp | undefined;
  setCloseRequested?: ((close: boolean) => void) | undefined;
  /** When true, clicking the backdrop does not close the dialog. */
  disableBackdropClose?: boolean | undefined;
}

export function BigDialog({
  title,
  description,
  titleStartAdornment,
  titleVariant,
  showTopCloseButton = true,
  showBottomCloseButton = false,
  showBottomCancelButton = true,
  bottomCloseLabel,
  paperOutlineColor,
  mobileThickScrollbar = false,
  mobileNoHorizontalScroll = false,
  mobilePaperWidth,
  dialogContentSx,
  children,
  isOpen,
  onOpen,
  onCancel,
  onSave,
  bp,
  setCloseRequested,
  disableBackdropClose,
}: IProps) {
  const [isExportBusy] = useGlobal('importexportBusy'); //verified this is not used in a function 2/18/25
  const [enableOffsite, setEnableOffsite] = useGlobal('enableOffsite');
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const { showMessage } = useSnackBar();
  const getGlobal = useGetGlobal();
  const handleClose = (
    _event?: object,
    reason?: 'backdropClick' | 'escapeKeyDown'
  ) => {
    if (disableBackdropClose && reason === 'backdropClick') {
      return;
    }
    if (getGlobal('importexportBusy')) {
      showMessage(ts.wait);
      return;
    }
    setCloseRequested && setCloseRequested(true);
    if (enableOffsite) setEnableOffsite(false);
    onOpen && onOpen(false);
    onCancel && onCancel();
  };

  // Which footer buttons render. `showCancel` also gates the actions row so a
  // dialog whose cancel is wired to the top X (showBottomCancelButton=false)
  // and has no save/close doesn't render an empty row.
  const showClose = showBottomCloseButton;
  const showCancel = Boolean(onCancel) && showBottomCancelButton;
  const showSave = Boolean(onSave);
  const showActions = showClose || showCancel || showSave;

  return (
    <StyledDialog
      open={isOpen}
      onClose={handleClose}
      aria-labelledby="bigDlg"
      bp={bp ?? BigDialogBp.sm}
      paperOutlineColor={paperOutlineColor}
      mobileThickScrollbar={mobileThickScrollbar}
      mobileNoHorizontalScroll={mobileNoHorizontalScroll}
      mobilePaperWidth={mobilePaperWidth}
      disableEnforceFocus
    >
      <DialogTitle id="bigDlg">
        <Box sx={{ display: 'flex', minWidth: 0 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              flex: 1,
            }}
          >
            {titleStartAdornment}
            <Box
              sx={{
                display: 'flex',
                flexDirection: 'column',
                flex: 1,
              }}
            >
              <Typography
                variant={titleVariant ?? 'h6'}
                title={title}
                sx={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {title}
              </Typography>
            </Box>
          </Box>
          <GrowingSpacer />
          {showTopCloseButton && !isExportBusy ? (
            <IconButton id="bigClose" onClick={handleClose}>
              <CloseIcon />
            </IconButton>
          ) : (
            <div />
          )}
        </Box>
        {description}
      </DialogTitle>
      <DialogContent sx={dialogContentSx}>{children}</DialogContent>
      {showActions && (
        <DialogActions sx={{ justifyContent: 'center' }}>
          <Box sx={rowSx}>
            {showClose && (
              <Button id="bigCloseBottom" onClick={handleClose}>
                {bottomCloseLabel || ts.close}
              </Button>
            )}
            {showCancel && (
              <Button
                id="bigCancel"
                sx={{ color: 'text.primary' }}
                onClick={onCancel}
              >
                {ts.cancel}
              </Button>
            )}
            {showSave && (
              <Button color="primary" onClick={onSave}>
                {ts.save}
              </Button>
            )}
          </Box>
        </DialogActions>
      )}
    </StyledDialog>
  );
}

export default BigDialog;
