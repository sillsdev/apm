import { Alert, Link, Stack, Typography } from '@mui/material';
import { shallowEqual, useSelector } from 'react-redux';
import BigDialog from '../../../hoc/BigDialog';
import { BigDialogBp } from '../../../hoc/BigDialogBp';
import {
  canonicalLanguage,
  licenseText,
  ReferenceText,
} from '../../../business/referenceText/referenceText';
import { ReferenceTextRank } from '../../../business/referenceText/useReferenceTextPassage';
import {
  IPassageDetailArtifactsStrings,
  ISharedStrings,
  ITtsVoicesStrings,
  IVProjectStrings,
  PassageD,
} from '../../../model';
import {
  currentSpeechPlatform,
  speechInstallNote,
} from '../../../business/referenceText/speechPlatform';
import {
  passageDetailArtifactsSelector,
  sharedSelector,
  ttsVoicesSelector,
  vProjectSelector,
} from '../../../selector';
import { usePassageRef } from './usePassageRef';
import { useReferenceTextLabels } from './useReferenceTextLabels';

/** Why the text is shown instead of spoken, when Play opened it. */
export type ReferenceTextNotice = 'noVoice' | 'noVoiceOffline' | 'speakFailed';

interface IProps {
  rank: ReferenceTextRank;
  referenceText: ReferenceText;
  text: string;
  passage: PassageD;
  mobile?: boolean;
  notice?: ReferenceTextNotice;
  onClose: () => void;
}

/** A Reference Text's passage to read, with its license for attribution. */
export function ReferenceTextDialog({
  rank,
  referenceText,
  text,
  passage,
  // TODO cleanup: remove this parameter after we refactor BigDialog
  mobile,
  notice,
  onClose,
}: Readonly<IProps>) {
  const t: IVProjectStrings = useSelector(vProjectSelector, shallowEqual);
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const ta: IPassageDetailArtifactsStrings = useSelector(
    passageDetailArtifactsSelector,
    shallowEqual
  );
  const tv: ITtsVoicesStrings = useSelector(ttsVoicesSelector, shallowEqual);
  const labels = useReferenceTextLabels(referenceText, rank);
  const installNote =
    notice === 'noVoice' ? speechInstallNote(tv, currentSpeechPlatform()) : '';
  const { passageRef } = usePassageRef();
  const license = licenseText(referenceText.license, t);

  return (
    <BigDialog
      title={`${labels.bible} — ${passageRef(passage) ?? ''}`}
      isOpen
      onOpen={onClose}
      dialogContentSx={{ mt: 3 }}
      {...(mobile
        ? {
            bp: BigDialogBp.mobile,
            titleVariant: 'h6',
            showTopCloseButton: false,
            showBottomCloseButton: true,
            bottomCloseLabel: ts.close,
            mobileThickScrollbar: true,
            mobileNoHorizontalScroll: true,
          }
        : { bp: BigDialogBp.sm })}
    >
      <Stack spacing={2}>
        {notice && (
          <Alert severity="info">
            {notice === 'speakFailed'
              ? ta.referenceTextSpeakFailed
              : (notice === 'noVoice'
                  ? ta.referenceTextNoVoice
                  : ta.referenceTextNoVoiceOffline
                ).replace('{0}', labels.language)}
            {installNote && ` ${installNote}`}
          </Alert>
        )}
        <Typography
          dir={referenceText.textDirection}
          lang={canonicalLanguage(referenceText.language)}
          sx={{ whiteSpace: 'pre-wrap' }}
        >
          {text}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {referenceText.licenseUrl ? (
            <Link
              href={referenceText.licenseUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {license}
            </Link>
          ) : (
            license
          )}
        </Typography>
      </Stack>
    </BigDialog>
  );
}

export default ReferenceTextDialog;
