import { useContext, useEffect, useMemo, useState } from 'react';
import { useGlobal } from '../../context/useGlobal';
import { Checkbox, IconButton, Box, Typography } from '@mui/material';
import CompleteIcon from '@mui/icons-material/CheckBoxOutlined';
import NotCompleteIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import ChecklistIcon from '@mui/icons-material/Checklist';
import usePassageDetailContext from '../../context/usePassageDetailContext';
import { IPassageDetailStepCompleteStrings } from '../../model';
import { usePassageNavigate } from './usePassageNavigate';
import {
  consultantSelector,
  passageDetailStepCompleteSelector,
} from '../../selector';
import { shallowEqual, useSelector } from 'react-redux';
import { useLocation } from 'react-router-dom';
import { useStepPermissions } from '../../utils/useStepPermission';
import { isLinkedNote } from '../../crud/isLinkedNote';
import {
  ToolSlug,
  useStepTool,
  useArtifactType,
  remoteIdGuid,
} from '../../crud';
import { useMobile } from '../../utils';
import { UnsavedContext } from '../../context/UnsavedContext';
import { useToggleStepComplete } from './useToggleStepComplete';
import { showsBoldDesktopStepComplete } from './boldDesktopStepComplete';
import { RecordKeyMap } from '@orbit/records';
import { useSnackBar } from '../../hoc/SnackBar';
import {
  completeThroughBlockedStep,
  priorVersionCheckItem,
  priorVersionMessage,
} from './consultantCheckSource';

export const PassageDetailStepComplete = () => {
  const {
    currentstep,
    setStepCompleteTo,
    section,
    recording,
    isBoldWorkflow,
    mediafileId,
    isNavigationBlocked,
    passage,
    sharedResource,
    orgWorkflowSteps,
    rowData,
  } = usePassageDetailContext();
  const { tool, settings } = useStepTool(currentstep);
  const { isMobile } = useMobile();
  const [memory] = useGlobal('memory');
  const { slugFromId } = useArtifactType();
  const { canDoSectionStep, canAlwaysDoStep } = useStepPermissions();
  const { pathname } = useLocation();
  const [busy] = useGlobal('remoteBusy'); //verified this is not used in a function 2/18/25
  const [importexportBusy] = useGlobal('importexportBusy'); //verified this is not used in a function 2/18/25
  const [view, setView] = useState('');
  const t: IPassageDetailStepCompleteStrings = useSelector(
    passageDetailStepCompleteSelector,
    shallowEqual
  );
  const tc = useSelector(consultantSelector, shallowEqual);
  const { showMessage } = useSnackBar();
  const passageNavigate = usePassageNavigate(() => {
    setView('');
  }, isNavigationBlocked);
  const { isChanged } = useContext(UnsavedContext).state;
  const { blocked, complete, toggleComplete } = useToggleStepComplete();

  const hasPermission =
    canDoSectionStep(currentstep, section) &&
    !isLinkedNote(passage, sharedResource);

  const warnCheckLeftOpen = () => {
    const item = priorVersionCheckItem(orgWorkflowSteps, rowData);
    if (item) showMessage(priorVersionMessage(tc.priorVersion, rowData, item));
  };

  const handleSetCompleteTo = () => {
    // The writer leaves a blocked Consultant Check open; say why.
    if (completeThroughBlockedStep(currentstep, orgWorkflowSteps, rowData))
      warnCheckLeftOpen();
    setStepCompleteTo(currentstep).catch(() => {
      // setStepComplete already logged and showed the failure
    });
  };
  useEffect(() => {
    if (!busy && !importexportBusy && view) {
      if (pathname !== view) {
        passageNavigate(view);
      } else setView('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, busy, importexportBusy]);

  useEffect(() => {
    if (view) setView('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const artifactSlug = useMemo(() => {
    const parsed =
      typeof settings === 'string'
        ? (() => {
            try {
              return JSON.parse(settings || '{}') as {
                artifactTypeId?: string;
              };
            } catch {
              return {} as { artifactTypeId?: string };
            }
          })()
        : ((settings as { artifactTypeId?: string }) ?? {});
    const id = parsed?.artifactTypeId;
    if (!id) return null;
    const resolved =
      remoteIdGuid('artifacttype', id, memory?.keyMap as RecordKeyMap) ?? id;
    return slugFromId(resolved);
  }, [settings, memory?.keyMap, slugFromId]);

  const boldRecordCheckboxDisabled =
    isBoldWorkflow &&
    tool === ToolSlug.Record &&
    (!mediafileId || isChanged('RecordTool'));

  if (
    isBoldWorkflow &&
    (!showsBoldDesktopStepComplete(tool, isBoldWorkflow, artifactSlug) ||
      isMobile)
  ) {
    return null;
  }

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
      <Typography noWrap sx={{ minWidth: 0 }}>
        {t.title}
      </Typography>
      <Checkbox
        id="complete"
        sx={{ color: 'primary.light', flexShrink: 0 }}
        title={t.title}
        slotProps={{ input: { title: t.title, 'aria-label': t.title } }}
        checked={complete}
        onChange={toggleComplete}
        icon={<NotCompleteIcon id="step-no" />}
        checkedIcon={<CompleteIcon id="step-yes" />}
        disabled={
          !hasPermission ||
          view !== '' ||
          recording ||
          (blocked && !complete) ||
          boldRecordCheckboxDisabled
        }
      />
      <IconButton
        id="setnetxt"
        sx={{ color: 'primary.light', flexShrink: 0 }}
        title={t.setNext}
        onClick={handleSetCompleteTo}
        disabled={!canAlwaysDoStep() || view !== '' || blocked}
      >
        <ChecklistIcon id="step-next" />
      </IconButton>
    </Box>
  );
};
export default PassageDetailStepComplete;
