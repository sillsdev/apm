import { useMemo } from 'react';
import { Box, Checkbox, IconButton, SxProps, Typography } from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { shallowEqual, useSelector } from 'react-redux';
import { IRow } from '../../../../context/PassageDetailContext';
import { IMediaActionsStrings, SectionResourceD } from '../../../../model';
import { mediaActionsSelector } from '../../../../selector';
import MinimalAudioPlayer from '../../../MinimalAudioPlayer';
import { WrapTitle } from '../../../../control/WrapTitle';
import { resourceClip } from '../resourceClip';
import { mediaContentType } from '../../../../utils/contentType';
import { ResourceCardEditActions } from './ResourceCardEditActions';
import { InternalizeCard } from './InternalizeCard';

// A resource (not a reference text) in the Internalize list
// TODO cleanup: consider combining with ReferenceTextCard and InternalizeCard
interface IProps {
  row: IRow;
  onView?: (id: string) => void;
  expandedId?: string | null;
  setExpandedId: (id: string | null) => void;
  onDone?: (id: string, res: SectionResourceD | null) => void;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  subtitle?: string;
  badge?: string;
  sx?: SxProps;
}

export function ResourceCard({
  row,
  onView,
  expandedId,
  setExpandedId,
  onDone,
  onEdit,
  onDelete,
  subtitle,
  badge,
  sx = [],
}: IProps) {
  const tm: IMediaActionsStrings = useSelector(
    mediaActionsSelector,
    shallowEqual
  );
  // Currently, cards are either audio resources or visual resources. If we want cards to be able to have both
  // in the future, we just need a reliable way to detect the presence or absence of a visual resource to be viewed
  // (can an audio have a transcription? would we want to include or exclude that?)
  // so we know whether to show the eye icon
  const isAudio = /^audio/.test(mediaContentType(row.mediafile));
  const segments = row.mediafile?.attributes?.segments;
  const clip = useMemo(
    () => resourceClip(row.mediafile),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [segments]
  );

  const handleDoneToggle = () => {
    if (onDone) {
      onDone(row.id, row.resource);
    }
  };

  return (
    <InternalizeCard done={row.done} sx={sx}>
      <Box
        sx={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          minHeight: 0,
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 1,
          }}
        >
          <Box sx={{ minWidth: 0, overflow: 'hidden' }}>
            <WrapTitle
              id={row.id}
              expandedId={expandedId}
              setExpandedId={setExpandedId}
              typographyProps={{
                variant: 'h6',
                sx: { lineHeight: 1.25, fontWeight: undefined },
              }}
            >
              {row.artifactName}
            </WrapTitle>
          </Box>
          <Checkbox
            checked={Boolean(row.done)}
            onChange={handleDoneToggle}
            size="medium"
            sx={{ mt: -0.5, mr: -0.5 }}
            slotProps={{
              // TODO cleanup: hard-coded English; localize?
              input: { 'aria-label': `Mark ${row.artifactName} complete` },
            }}
          />
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="h6" sx={{ lineHeight: 1.25 }}>
            {subtitle}
          </Typography>
          {badge && (
            <Typography
              component="span"
              variant="body2"
              sx={{
                px: 1,
                py: 0.25,
                borderRadius: 1,
                backgroundColor: 'grey.200',
                color: 'text.secondary',
                whiteSpace: 'nowrap',
              }}
            >
              {badge}
            </Typography>
          )}
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {!isAudio && onView && (
            <IconButton
              size="small"
              // Parent decides what "view" means by content type:
              // - links open externally
              // - markdown opens the text dialog
              // - pdf/images/other files open the media/file viewer
              onClick={() => onView(row.id)}
              aria-label={`${tm.view} ${row.artifactName}`}
              sx={{ px: 1.5 }}
            >
              <VisibilityIcon fontSize="medium" />
            </IconButton>
          )}
          {isAudio && (
            <Box sx={{ flex: 1, minWidth: 0, pr: 2 }}>
              <MinimalAudioPlayer srcMediaId={row.id} clip={clip} allowSpeed />
            </Box>
          )}
          <Box sx={{ display: 'flex', alignItems: 'center', ml: 'auto' }}>
            <ResourceCardEditActions
              row={row}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          </Box>
        </Box>
      </Box>
    </InternalizeCard>
  );
}

export default ResourceCard;
