import React, { useContext, useMemo } from 'react';
import { TokenContext } from '../context/TokenProvider';
import { useSelector } from 'react-redux';
import {
  MediaFileD,
  IProjectDownloadStrings,
  OfflineProject,
  ProjectD,
  SectionD,
  PassageD,
  ISharedStrings,
  SectionArray,
} from '../model';
import ProjectDownload from './ProjectDownload';
import { LocalKey } from '../utils';
import {
  isSuccessfulMediaFetch,
  shouldCloseMissingFilesDialog,
} from '../utils/missingDownloadCompletion';
import { checkOnDevice, hasRoomToDownload } from '../utils/mediaOnDevice';
import { logError, Severity } from '../utils/logErrorService';
import {
  related,
  useProjectPlans,
  getDownloadableMediaInPlans,
  useOrganizedBy,
  findRecord,
  useArtifactType,
  ArtifactTypeSlug,
  useFetchUrlNow,
  IPlanMedia,
} from '../crud';
import { isElectron } from '../../api-variable';
import { useOrbitData } from '../hoc/useOrbitData';
import { projectDownloadSelector, sharedSelector } from '../selector';
import { useGlobal } from '../context/useGlobal';
import FilterIcon from '@mui/icons-material/FilterList';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import BigDialog from '../hoc/BigDialog';
import { BigDialogBp } from '../hoc/BigDialogBp';
import {
  Box,
  DialogActions,
  DialogContent,
  FormControl,
  FormControlLabel,
  FormLabel,
  Grid,
  IconButton,
  LinearProgress,
  Radio,
  RadioGroup,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { Button } from '../control';
import { formatTime } from '../control/formatTime';
import {
  useProjectDefaults,
  projDefFilterParam,
  projDefSectionMap,
} from '../crud/useProjectDefaults';
import { ISTFilterState } from './Sheet/filterMenu';
import stringReplace from 'react-string-replace';
import { MarkDownType, UriLinkType } from '../utils/contentType';
import MissingFilesDialog from './MissingFilesDialog';
import ProjectDownloadDetails, { Limits, mb } from './ProjectDownloadDetails';

interface PlanProject {
  [planId: string]: string;
}

/**
 * Desktop "project" amount downloads a PTF ZIP, which adds packaging overhead
 * to the media bytes. Web downloads media blobs only.
 */
const PROJECT_PACKAGE_OVERHEAD_BYTES = isElectron ? 580000 : 0;

interface IProps {
  cb: (cancel?: boolean) => void;
  /** Limit the scan to this project (web keeps one project loaded, ADR 0017). */
  projectId?: string;
}

export const ProjectDownloadAlert = (props: IProps) => {
  const { cb, projectId: onlyProjectId } = props;
  const t: IProjectDownloadStrings = useSelector(projectDownloadSelector);
  const ts: ISharedStrings = useSelector(sharedSelector);
  const offlineProjects = useOrbitData<OfflineProject[]>('offlineproject');
  const projects = useOrbitData<ProjectD[]>('project');
  const mediafiles = useOrbitData<MediaFileD[]>('mediafile');
  const { slugFromId } = useArtifactType();
  const tokenCtx = useContext(TokenContext);
  const [hasSectionFilter, setHasSectionFilter] = React.useState(false);
  const [alert, setAlert] = React.useState(false);
  const [downloadSize, setDownloadSize] = React.useState(0);
  const sizeRef = React.useRef(0);
  const downloadingRef = React.useRef(false);
  const [downloading, setDownloadingx] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const cancelRef = React.useRef(false);
  const [needyIds, setNeedyIds] = React.useState<string[]>([]);
  const [missingIds, setMissingIds] = React.useState<string[]>([]);
  const [filteredIds, setFilteredIds] = React.useState<string[]>([]);
  const [projectMediaIds, setProjectMediaIds] = React.useState<string[]>([]);
  const [limits] = React.useState<Map<string, Limits>>(
    new Map<string, Limits>()
  );
  const [downloadOpen, setDownloadOpen] = React.useState(false);
  const [memory] = useGlobal('memory');
  const { getLocalDefault, getProjectDefault } = useProjectDefaults();
  const { getOrganizedBy } = useOrganizedBy();
  const [organizedBy, setOrganizedBy] = React.useState('');
  const [organizedByPl, setOrganizedByPl] = React.useState('');
  const [downAmt, setDownAmt] = React.useState('missing');
  const [showMissingFiles, setShowMissingFiles] = React.useState(false);
  const [downloadIncomplete, setDownloadIncomplete] = React.useState(false);
  const [notEnoughSpace, setNotEnoughSpace] = React.useState(false);
  const [errorReporter] = useGlobal('errorReporter');
  const projectPlans = useProjectPlans();
  const fetchUrl = useFetchUrlNow();

  const setDownloading = (val: boolean) => {
    setDownloadingx(val);
    downloadingRef.current = val;
  };

  const getFilterState = (proj?: ProjectD): ISTFilterState =>
    proj
      ? ((getLocalDefault(projDefFilterParam, proj.id) ??
          getProjectDefault(projDefFilterParam, proj) ??
          {}) as ISTFilterState)
      : ({} as ISTFilterState);

  const getSectionArr = (project: string) => {
    const projRec = findRecord(memory, 'project', project) as ProjectD;
    let projSectionArr: undefined | SectionArray = [];
    if (projRec) {
      projSectionArr = getProjectDefault(projDefSectionMap, projRec) as
        SectionArray | undefined;
    }
    return projSectionArr ?? [];
  };

  const getSectNum = (sectionId: number, arr: SectionArray) => {
    const sectionMap = new Map(arr);
    return sectionMap?.get(sectionId) || sectionId.toString();
  };

  const isDownloadable = (m: IPlanMedia) =>
    m.media.attributes.contentType !== MarkDownType &&
    m.media.attributes.contentType !== UriLinkType;

  const getNeedyRemoteIds = async (opts?: { force?: boolean }) => {
    if (downloadingRef.current && !opts?.force) {
      return { projectIds: [] as string[], missingIds: [] as string[] };
    }
    const ops = offlineProjects.filter(
      (op) =>
        op?.attributes?.offlineAvailable &&
        (!onlyProjectId || related(op, 'project') === onlyProjectId)
    );
    const planIds = Array<string>();
    const planProject: PlanProject = {};
    const selectedPlan = localStorage.getItem(LocalKey.plan);
    ops.forEach((offlineProjRec) => {
      const projectId = related(offlineProjRec, 'project') as string;
      const project = projects.find((pr) => pr.id === projectId);
      if (project?.keys?.remoteId) {
        projectPlans(projectId).forEach((pl) => {
          if (!selectedPlan || pl.id === selectedPlan) {
            planIds.push(pl.id as string);
            planProject[pl.id as string] = projectId;
          }
        });
      }
    });
    const mediaInfo = getDownloadableMediaInPlans(planIds, memory);
    const needyProject = new Set<string>();
    const fileNames = new Set<string>();
    limits.clear();
    const newMissingIds: string[] = [];
    const newFilteredIds: string[] = [];
    const newProjectMediaIds: string[] = [];
    let missingSize = 0;
    for (const m of mediaInfo) {
      if (
        isDownloadable(m) &&
        (related(m.media, 'artifactType') || related(m.media, 'passage'))
      ) {
        const { fileKey, missing: missingOnDevice } = await checkOnDevice(
          m,
          memory,
          errorReporter
        );
        if (fileNames.has(fileKey)) continue;
        fileNames.add(fileKey);
        const remoteOrId = m.media?.keys?.remoteId || m.media.id;
        newProjectMediaIds.push(remoteOrId);
        const fileSize = m.media?.attributes?.filesize || 5000;
        const proj = planProject[m.plan];
        const projRec = projects.find((p) => p.id === proj);
        const filterState = getFilterState(projRec);
        const newHasSectionFilter =
          (filterState.minSection || filterState.maxSection) !== undefined;
        if (hasSectionFilter !== newHasSectionFilter) {
          setHasSectionFilter(newHasSectionFilter);
        }
        const arr = getSectionArr(proj);
        if (!limits.has(proj)) {
          limits.set(proj, {
            minSec: getSectNum(filterState.minSection || 0, arr),
            maxSec: getSectNum(filterState.maxSection || -1, arr),
            filtered: 0,
            missing: 0,
            total: 0,
          });
        }
        const limit = limits.get(proj);
        if (limit) limit.total += fileSize;
        if (missingOnDevice) {
          needyProject.add(proj);
          missingSize += fileSize;
          if (limit) limit.missing += fileSize;
          newMissingIds.push(remoteOrId);
          if (!organizedBy) setOrganizedBy(getOrganizedBy(true, m.plan));
          if (!organizedByPl) setOrganizedByPl(getOrganizedBy(false, m.plan));
          const artSlug = slugFromId(
            related(m.media, 'artifactType')
          ) as ArtifactTypeSlug;
          const incSlug = [
            ArtifactTypeSlug.IntellectualProperty,
            ArtifactTypeSlug.SharedResource,
            ArtifactTypeSlug.ProjectResource,
          ].includes(artSlug);
          if (incSlug) {
            if (limit) limit.filtered += fileSize;
            newFilteredIds.push(remoteOrId);
          } else {
            const passId = related(m.media, 'passage') as string;
            const passRec = findRecord(memory, 'passage', passId) as
              PassageD | undefined;
            const secId = related(passRec, 'section') as string;
            const section = findRecord(memory, 'section', secId) as
              SectionD | undefined;
            const seq = section?.attributes?.sequencenum || 0;
            if (
              seq >= filterState.minSection &&
              (filterState.maxSection === -1 || seq <= filterState.maxSection)
            ) {
              if (limit) limit.filtered += fileSize;
              newFilteredIds.push(remoteOrId);
            }
          }
        } else if (!isElectron) {
          // Web "project" amount still lists offlineAvailable projects even
          // when every Local Media Blob is already present.
          needyProject.add(proj);
        }
        if (limit) limits.set(proj, limit);
      }
    }
    setMissingIds(newMissingIds);
    setFilteredIds(newFilteredIds);
    setProjectMediaIds(newProjectMediaIds);
    // Default radio is "missing"; seed size from missing bytes, not full project.
    if (downloadSize !== missingSize) {
      setDownloadSize(missingSize);
      sizeRef.current = missingSize;
    }

    return {
      projectIds: Array.from(needyProject),
      missingIds: newMissingIds,
    };
  };

  const handleClose = (cancel?: boolean) => () => {
    setAlert(false);
    setDownloading(false);
    setProgress(0);
    setDownloadIncomplete(false);
    cb(cancel);
  };

  const handleCancel = () => {
    cancelRef.current = true;
    handleClose(true)();
  };

  // A failed file is reported and the loop moves on; the re-scan afterwards
  // shows the user how many are still missing (TT-6932).
  const downloadIds = async (ids: string[]) => {
    let n = 0;
    for (const id of ids) {
      if (cancelRef.current) break;
      try {
        const path = await fetchUrl({
          id,
          cancelled: () => cancelRef.current,
        });
        if (!isSuccessfulMediaFetch(path, ts.expiredToken)) {
          logError(
            Severity.error,
            errorReporter,
            `missing file download failed ${id}: ${path}`
          );
        }
      } catch (e) {
        logError(
          Severity.error,
          errorReporter,
          `missing file download error ${id}: ${String(e)}`
        );
      }
      n++;
      setProgress(ids.length > 0 ? (n / ids.length) * 100 : 100);
    }
  };

  /** Re-scan disk/IDB; only close when nothing remains missing (TT-6932). */
  const finishAfterDownload = async () => {
    if (cancelRef.current) {
      handleClose(true)();
      return;
    }
    const scan = await getNeedyRemoteIds({ force: true });
    setNeedyIds(scan.projectIds);
    setDownloading(false);
    setProgress(0);
    if (shouldCloseMissingFilesDialog(scan.missingIds.length)) {
      handleClose(false)();
    } else {
      setDownloadIncomplete(true);
    }
  };

  const handleDownload = async () => {
    if (sizeMb <= 0) {
      handleClose(false)();
      return;
    }
    // A cancel from an earlier pass must not stop this one.
    cancelRef.current = false;
    setDownloadIncomplete(false);
    if (downAmt === 'project' && isElectron) {
      setDownloading(true);
      setDownloadOpen(true);
      return;
    }
    if (!(await hasRoomToDownload(downloadSize, errorReporter))) {
      setNotEnoughSpace(true);
      return;
    }
    setNotEnoughSpace(false);
    setDownloading(true);
    if (downAmt === 'project') {
      // Web: full offline prep downloads all downloadable media into IDB
      // (desktop "project" uses a PTF ZIP via ProjectDownload).
      await downloadIds(projectMediaIds);
      await finishAfterDownload();
    } else if (downAmt === 'filtered') {
      await downloadIds(filteredIds);
      handleClose()();
    } else if (downAmt === 'missing') {
      await downloadIds([...missingIds]);
      await finishAfterDownload();
    }
  };

  React.useEffect(() => {
    if (tokenCtx?.state?.accessToken && !downloadingRef.current) {
      getNeedyRemoteIds().then((scan) => {
        if (sizeRef.current === 0) {
          handleClose(false)();
        } else if (scan.projectIds.length > 0) {
          setNeedyIds(scan.projectIds);
          setAlert(true);
        } else cb();
      });
    } else cb();
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [offlineProjects, projects, mediafiles]);

  const sizeMb = useMemo(() => mb(downloadSize), [downloadSize]);

  const szOfVal = (proj: string, value: string) => {
    if (value === 'filtered' || value === 'missing')
      return limits.get(proj)?.[value] || 0;
    const total = limits.get(proj)?.total || 0;
    return total > 0 ? total + PROJECT_PACKAGE_OVERHEAD_BYTES : 0;
  };

  const handleChangeAmt = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (downloadingRef.current) return;
    const value = e.target.value;
    setDownAmt(value);
    const size = needyIds.reduce((p, c) => p + szOfVal(c, value), 0);
    setDownloadSize(size);
  };
  return (
    <div>
      {alert && (
        <BigDialog
          title={t.download}
          isOpen={alert}
          onOpen={handleClose(true)}
          bp={BigDialogBp.sm}
          description={
            <Typography sx={{ fontSize: 'small' }}>
              {stringReplace(
                t.downloadDescription
                  .replace(/\{1}/g, organizedBy)
                  .replace(/\{2}/g, organizedByPl)
                  .replace(/\{3}/g, ts.save.toUpperCase()),
                '{0}',
                () => (
                  <FilterIcon
                    key={'filterIcon1'}
                    sx={{ color: 'secondary.light', fontSize: 'medium' }}
                  />
                )
              )}
            </Typography>
          }
        >
          <Box>
            <DialogContent>
              {notEnoughSpace && (
                <Typography color="error" sx={{ mb: 1, fontSize: 'small' }}>
                  {t.notEnoughSpace.replace('{0}', `~${sizeMb}`)}
                </Typography>
              )}
              {downloadIncomplete && (
                <Typography color="error" sx={{ mb: 1, fontSize: 'small' }}>
                  {ts.mediaError} ({missingIds.length})
                </Typography>
              )}
              {progress > 0 && (
                <Stack
                  sx={{ display: 'flex', alignItems: 'center', mb: 1 }}
                  direction="row"
                >
                  <LinearProgress
                    variant="determinate"
                    value={progress}
                    sx={{ flexGrow: 1 }}
                  />
                  <Button sx={{ ml: 1, p: 0 }} onClick={handleCancel}>
                    {ts.cancel}
                  </Button>
                </Stack>
              )}
              <ProjectDownloadDetails
                needyIds={needyIds}
                limits={limits}
                organizedBy={organizedBy}
              />
              <Grid container sx={{ pt: 2 }}>
                <Grid
                  size={{ md: 6 }}
                  sx={{ display: 'flex', justifyContent: 'center' }}
                >
                  <FormControl>
                    <FormLabel id="down-radio-buttons-group-label">
                      {t.amount}
                    </FormLabel>
                    <RadioGroup
                      aria-labelledby="down-radio-buttons-group-label"
                      name="radio-buttons-group"
                      value={downAmt}
                      onChange={handleChangeAmt}
                    >
                      <FormControlLabel
                        value="filtered"
                        control={<Radio />}
                        label={t.filteredFiles}
                        disabled={!hasSectionFilter}
                      />
                      <Box sx={{ display: 'flex', alignItems: 'center' }}>
                        <FormControlLabel
                          value="missing"
                          control={<Radio />}
                          label={t.missingFiles}
                          disabled={sizeMb <= 0}
                        />
                        <Tooltip title={t.missingFileList}>
                          <IconButton
                            size="small"
                            onClick={() => setShowMissingFiles(true)}
                            disabled={sizeMb <= 0 || missingIds.length === 0}
                            sx={{ ml: 0.5, p: 0.5 }}
                          >
                            <HelpOutlineIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Box>
                      <FormControlLabel
                        value="project"
                        control={<Radio />}
                        label={t.projects}
                      />
                    </RadioGroup>
                  </FormControl>
                </Grid>
                <Grid size={{ md: 6 }}>
                  {sizeMb > 0
                    ? t.downloadMb
                        .replace('{0}', sizeMb > 0 ? `~${sizeMb}` : '0')
                        .replace(
                          '{1}',
                          sizeMb > 0
                            ? `~${formatTime(sizeMb * 0.367 + 20)}`
                            : '0:00'
                        )
                        .replace(
                          '{2}',
                          sizeMb > 0
                            ? `~${formatTime(sizeMb * 0.42 + 65.3)}`
                            : `0:00`
                        )
                    : 'No media files needed'}
                </Grid>
              </Grid>
            </DialogContent>
            <DialogActions
              sx={{ display: 'flex', justifyContent: 'space-between' }}
            >
              <Button
                disabled={downloading}
                onClick={() => handleClose(false)()}
              >
                {t.downloadLater}
              </Button>
              <Button
                color="primary"
                disabled={downloading}
                onClick={handleDownload}
              >
                {t.confirm}
              </Button>
            </DialogActions>
          </Box>
        </BigDialog>
      )}
      <ProjectDownload open={downloadOpen} projectIds={needyIds} finish={cb} />
      <MissingFilesDialog
        isOpen={showMissingFiles}
        onClose={() => setShowMissingFiles(false)}
        missingIds={missingIds}
      />
    </div>
  );
};

export default ProjectDownloadAlert;
