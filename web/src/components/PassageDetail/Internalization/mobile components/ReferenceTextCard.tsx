import { Box, SxProps, Typography } from '@mui/material';
import { InternalizeCard } from './InternalizeCard';
import { WrapTitle } from '../../../../control/WrapTitle';
import { ReferenceTextActions } from '../ReferenceTextActions';
import { ReferenceTextStatus } from '../ReferenceTextStatus';
import { ReferenceTextItemProps } from '../referenceTextItem';
import { useReferenceTextLabels } from '../useReferenceTextLabels';

interface IProps extends ReferenceTextItemProps {
  expandedId?: string | null;
  setExpandedId: (id: string | null) => void;
  sx?: SxProps;
}

// A Reference Text in the mobile Internalize list. Unlike ResourceCard it
// has no done checkbox (nowhere to keep a per-user "listened" state, ADR 0014)
// and no edit or delete, and every user sees it.
// TODO cleanup: consider combining this card with ResourceCard and InternalizeCard. We do need a different player here
// though for the browser TTS. But we could consider unifying the design, e.g. putting language in the category spot and
// putting e.g. "primary reference text" in the type badge.
export function ReferenceTextCard({
  rank,
  passage,
  speaking,
  progress,
  onPlay,
  onView,
  expandedId,
  setExpandedId,
  sx = [],
}: Readonly<IProps>) {
  const { referenceText } = passage;
  const labels = useReferenceTextLabels(referenceText, rank);

  return (
    <InternalizeCard data-cy={`reference-text-${rank}`} sx={sx}>
      <Box dir={referenceText.textDirection} sx={{ minWidth: 0 }}>
        <WrapTitle
          id={`reference-text-${rank}`}
          expandedId={expandedId}
          setExpandedId={setExpandedId}
          typographyProps={{ variant: 'h6', sx: { lineHeight: 1.25 } }}
        >
          {labels.bible}
        </WrapTitle>
      </Box>
      <Typography variant="body1" sx={{ lineHeight: 1.25 }}>
        {labels.rank} · {labels.language}
      </Typography>
      <ReferenceTextStatus passage={passage} />
      {passage.status === 'ready' && (
        <ReferenceTextActions
          rank={rank}
          speaking={speaking}
          progress={progress}
          onPlay={onPlay}
          onView={onView}
        />
      )}
    </InternalizeCard>
  );
}

export default ReferenceTextCard;
