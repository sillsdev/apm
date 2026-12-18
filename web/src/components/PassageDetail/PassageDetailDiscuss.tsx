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

const StepInstructions = ({ value }: { value: string }) => (
  <Box sx={{ maxWidth: '100%', whiteSpace: 'normal', overflow: 'auto' }}>
    <MarkDownView value={value} />
  </Box>
);

export const PassageDetailDiscuss = ({ currentStep }: IProps) => {
  const orgSteps = useOrbitData<OrgWorkflowStepD[]>('orgworkflowstep');
  const t = useSelector(discussSelector, shallowEqual) as IDiscussStrings;
  const step = orgSteps?.find((s) => s.id === currentStep);
  const markDown = stepToolMarkDown(step?.attributes?.tool);
  const tool = getTool(step?.attributes?.tool);

  if (markDown) return <StepInstructions value={markDown} />;
  switch (tool) {
    case ToolSlug.Discuss:
      return <StepInstructions value={t.howToChange} />;
    case ToolSlug.Done:
      return (
        <LightTooltip title={t.howToChange}>
          <InfoIcon
            color="info"
            role="img"
            aria-hidden={false}
            aria-label={t.howToChange}
            tabIndex={0}
            sx={{ m: 1 }}
          />
        </LightTooltip>
      );
    default:
      return null;
  }
};
