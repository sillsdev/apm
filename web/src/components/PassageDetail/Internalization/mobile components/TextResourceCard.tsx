import { Box, Checkbox, IconButton, SxProps, Typography } from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { IRow } from '../../../../context/PassageDetailContext';
import { SectionResourceD } from '../../../../model';
import { WrapTitle } from '../../../../control/WrapTitle';
import { ResourceCardEditActions } from './ResourceCardEditActions';
import { InternalizationResourceCard } from './InternalizationResourceCard';

// This card is used for non-audio resources in the mobile list.
// It covers markdown text, URI links, PDFs, images, and other file types
// that are not routed to the audio player card.

interface IProps {
  row: IRow;
  onView: (id: string) => void;
  expandedId?: string | null;
  setExpandedId: (id: string | null) => void;
  onDone?: (id: string, res: SectionResourceD | null) => void;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  subtitle?: string;
  /** Type tag shown beside the subtitle (e.g. "Linked"). */
  badge?: string;
  sx?: SxProps;
}

export function TextResourceCard({
  row,
  onView,
  expandedId,
  setExpandedId,
  onDone,
  onEdit,
  onDelete,
  // TODO cleanup: hard-coded English default, shown when a resource has no
  // category; localize it or show nothing?
  subtitle = 'Translation Resource',
  badge,
  sx = [],
}: IProps) {
  const handleDoneToggle = () => {
    if (onDone) {
      onDone(row.id, row.resource);
    }
  };

  return (
    <InternalizationResourceCard done={row.done} sx={sx}>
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
                sx: {
                  lineHeight: 1.25,
                  fontWeight: undefined,
                },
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

        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <IconButton
            size="small"
            // Parent decides what "view" means by content type:
            // - links open externally
            // - markdown opens the text dialog
            // - pdf/images/other files open the media/file viewer
            onClick={() => onView(row.id)}
            // TODO cleanup: hard-coded English; localize?
            aria-label={`View ${row.artifactName}`}
            sx={{ px: 1.5 }}
          >
            <VisibilityIcon fontSize="medium" />
          </IconButton>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <ResourceCardEditActions
              row={row}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          </Box>
        </Box>
      </Box>
    </InternalizationResourceCard>
  );
}
export default TextResourceCard;
