import {
  Backdrop,
  Box,
  CircularProgress,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import DiscussionDrawer from '../../components/Discussions/DiscussionDrawer';
import PassageDetailLayout from './PassageDetailLayout';
import MobileWorkflowSteps from './mobile/MobileWorkflowSteps';
import PassageDetailMobileFooter from './mobile/PassageDetailMobileFooter';
import usePassageDetailContext from '../../context/usePassageDetailContext';
import {
  useStepTool,
  ToolSlug,
  toolAllowsEmptyVernacularAudio,
} from '../../crud';
import { useRole } from '../../crud/useRole';
import { useStepPermissions } from '../../utils/useStepPermission';
import { ISharedStrings } from '@model/index';
import { sharedSelector } from '../../selector';

interface Props {
  recordContent: React.ReactNode;
}

const noAudioGraceMs = 5000;

export default function PassageDetailMobileDetail({ recordContent }: Props) {
  const {
    currentstep,
    section,
    mediafileId,
    promptDockedRecordButton,
    promptDockedRecordFooterVersion,
    hideOverlay,
    passage,
  } = usePassageDetailContext();
  const { tool } = useStepTool(currentstep);
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const isWaitingForAudio = useMemo(() => {
    return !mediafileId && !toolAllowsEmptyVernacularAudio(tool);
  }, [mediafileId, tool]);
  const passageId = passage?.id;
  const [graceExpired, setGraceExpired] = useState(false);

  useEffect(() => {
    setGraceExpired(false);
    const timer = setTimeout(() => setGraceExpired(true), noAudioGraceMs);
    return () => clearTimeout(timer);
  }, [passageId, tool]);

  const showLoading = isWaitingForAudio && !graceExpired;
  const doesStepSupportDiscussions =
    tool === ToolSlug.Record ||
    tool === ToolSlug.KeyTerm ||
    tool === ToolSlug.TeamCheck ||
    tool === ToolSlug.Discuss ||
    tool === ToolSlug.Verses ||
    tool === ToolSlug.Transcribe ||
    tool === ToolSlug.PhraseBackTranslate ||
    tool === ToolSlug.WholeBackTranslate ||
    tool === ToolSlug.ConsultantCheck ||
    tool === ToolSlug.CarefulSpeech ||
    tool === ToolSlug.Community;
  const { userIsAdmin } = useRole();
  const { canDoSectionStep, permissionsOn } = useStepPermissions();
  const showPromptAdmin =
    userIsAdmin || (permissionsOn && canDoSectionStep(currentstep, section));
  const promptRecordFooter =
    tool === ToolSlug.Prompt &&
    showPromptAdmin &&
    promptDockedRecordButton != null ? (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          width: '100%',
          py: 0.5,
        }}
        data-cy="prompt-docked-record"
        key={promptDockedRecordFooterVersion}
      >
        {promptDockedRecordButton}
      </Box>
    ) : undefined;

  return (
    <PassageDetailLayout
      header={hideOverlay ? null : <MobileWorkflowSteps />}
      headerSx={
        hideOverlay
          ? undefined
          : {
              px: 1.5,
              pb: 1.5,
              backgroundColor: 'custom.headerBackground',
              borderBottom: '1px solid',
              borderColor: 'divider',
            }
      }
      footer={hideOverlay ? null : <PassageDetailMobileFooter />}
      footerSx={
        hideOverlay
          ? null
          : {
              backgroundColor: 'custom.headerBackground',
              borderTop: '1px solid',
              borderColor: 'divider',
              px: 1.5,
              py: 1,
            }
      }
      footerAbove={promptRecordFooter}
      footerAboveSx={{ backgroundColor: 'background.default', px: 1, py: 0.5 }}
      contentSx={{
        backgroundColor: 'background.default',
        px: 1.5,
        pb: 1.5,
      }}
    >
      {!isWaitingForAudio ? (
        <Stack
          spacing={1}
          sx={{
            pt: hideOverlay ? 0 : 1.5,
            width: '100%',
            maxWidth: '100%',
            minWidth: 0,
            overflowX: 'clip',
          }}
        >
          <Box sx={{ minWidth: 0, width: '100%' }}>{recordContent}</Box>
          {doesStepSupportDiscussions && <DiscussionDrawer />}
        </Stack>
      ) : showLoading ? (
        <Backdrop
          open
          sx={{
            zIndex: (theme) => theme.zIndex.drawer + 1,
            position: 'absolute',
          }}
        >
          <CircularProgress color="inherit" size={50} />
        </Backdrop>
      ) : (
        <Paper sx={{ p: 4, mt: 1.5 }}>
          <Typography variant="h4" align="left">
            {ts.noAudio}
          </Typography>
          <Typography variant="h5" align="left" sx={{ py: 1 }}>
            {ts.loadError}
          </Typography>
        </Paper>
      )}
    </PassageDetailLayout>
  );
}
