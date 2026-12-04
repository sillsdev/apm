import { shallowEqual, useSelector } from 'react-redux';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Typography,
} from '@mui/material';
import { DataGrid } from '@mui/x-data-grid';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { IProjectDownloadStrings, OrganizationD, ProjectD } from '../model';
import { projectDownloadSelector } from '../selector';
import { related } from '../crud';
import { useOrbitData } from '../hoc/useOrbitData';

/** Media bytes per project: all of it, what is missing, and what the filter keeps. */
export interface Limits {
  minSec: string;
  maxSec: string;
  filtered: number;
  missing: number;
  total: number;
}

/** Bytes to whole megabytes, rounded up; 0 stays 0. */
export const mb = (bytes: number) =>
  bytes > 0 ? Math.ceil(bytes / 1024 / 1024 + 0.5) : 0;

interface IProps {
  needyIds: string[];
  limits: Map<string, Limits>;
  organizedBy: string;
}

/** ProjectDownloadAlert's per-project size table. */
export const ProjectDownloadDetails = ({
  needyIds,
  limits,
  organizedBy,
}: IProps) => {
  const t: IProjectDownloadStrings = useSelector(
    projectDownloadSelector,
    shallowEqual
  );
  const organizations = useOrbitData<OrganizationD[]>('organization');
  const projects = useOrbitData<ProjectD[]>('project');

  return (
    <Accordion>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Typography>{t.projectDetails}</Typography>
      </AccordionSummary>
      <AccordionDetails>
        <DataGrid
          rows={Array.from(needyIds).map((id) => {
            const project = projects.find((p) => p.id === id);
            const teamId = related(project, 'organization') as string;
            const team = organizations.find((o) => o.id === teamId);
            const { minSec, maxSec, filtered, missing, total } =
              limits.get(id) || {};
            return {
              id: id,
              team: team?.attributes?.name,
              name: project?.attributes?.name,
              minSec: minSec || 0,
              maxSec: maxSec !== '-1' ? maxSec || 0 : '∞',
              filtered: mb(filtered || 0),
              missing: mb(missing || 0),
              total: mb(total || 0),
            };
          })}
          columns={[
            { field: 'team', headerName: t.team, width: 150 },
            { field: 'name', headerName: t.project, width: 150 },
            {
              field: 'minSec',
              headerName: t.min.replace('{0}', organizedBy),
              width: 110,
              align: 'center',
            },
            {
              field: 'maxSec',
              headerName: t.max.replace('{0}', organizedBy),
              width: 110,
              align: 'center',
            },
            {
              field: 'filtered',
              headerName: t.filtered,
              width: 100,
              align: 'center',
            },
            {
              field: 'missing',
              headerName: t.missing,
              width: 100,
              align: 'center',
            },
            {
              field: 'total',
              headerName: t.total,
              width: 90,
              align: 'center',
            },
          ]}
          disableRowSelectionOnClick
        />
      </AccordionDetails>
    </Accordion>
  );
};

export default ProjectDownloadDetails;
