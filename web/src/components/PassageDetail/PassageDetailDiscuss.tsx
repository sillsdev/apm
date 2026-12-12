import { useOrbitData } from '../../hoc/useOrbitData';
import { IDiscussStrings, OrgWorkflowStepD } from '../../model';
import { Box } from '@mui/material';
import { shallowEqual, useSelector } from 'react-redux';
import { discussSelector } from '../../selector';
import InfoIcon from '@mui/icons-material/InfoOutlined';
import { MarkDownView } from '../../control/MarkDownView';
import { LightTooltip } from '../../control/LightTooltip';
import { getTool, stepToolMarkDown, ToolSlug } from '../../crud';

interface IProps {
  currentStep?: string;
}

export const PassageDetailDiscuss = ({ currentStep }: IProps) => {
  const orgSteps = useOrbitData<OrgWorkflowStepD[]>('orgworkflowstep');
  const t = useSelector(discussSelector, shallowEqual) as IDiscussStrings;
  const step = orgSteps?.find((s) => s.id === currentStep);
  const markDown = stepToolMarkDown(step?.attributes?.tool);
  const tool = getTool(step?.attributes?.tool);
  // An empty Discuss step shows the hint as text; an empty Done step keeps the
  // page clear and only shows an info icon pointing to the workflow settings.
  const value =
    markDown || (tool === ToolSlug.Discuss ? t.howToChange : undefined);

  if (!value) {
    if (tool !== ToolSlug.Done) return null;
    return (
      <LightTooltip title={t.howToChange}>
        <InfoIcon
          color="info"
          titleAccess={t.howToChange}
          tabIndex={0}
          sx={{ m: 1 }}
        />
      </LightTooltip>
    );
  }

  return (
    <Box sx={{ maxWidth: '100%', whiteSpace: 'normal', overflow: 'auto' }}>
      <MarkDownView value={value} />
    </Box>
  );
};
