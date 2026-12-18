import { useGlobal } from '../context/useGlobal';
import { VProject, Project, Plan } from '../model';
import { related, useTypeId, useOfflnProjCreate } from '.';
import {
  useProjectsLoaded,
  localeDefault,
  currentDateTime,
  cleanFileName,
} from '../utils';
import JSONAPISource from '@orbit/jsonapi';
import { AddRecord, ReplaceRelatedRecord } from '../model/baseModel';
import { recToMemory } from './syncToMemory';
import { findRecords } from './tryFindRecord';

export const useVProjectCreate = () => {
  const [memory] = useGlobal('memory');
  const [coordinator] = useGlobal('coordinator');
  const [user] = useGlobal('user');
  const [isDeveloper] = useGlobal('developer');
  const [offlineOnly] = useGlobal('offlineOnly'); //will be constant here

  const offlineProjectCreate = useOfflnProjCreate();

  const AddProjectLoaded = useProjectsLoaded();
  const getTypeId = useTypeId();

  const getGroupId = (teamId: string) => {
    const grpRecs = findRecords(memory, 'group');
    const selected = grpRecs.filter(
      (g) => g?.attributes?.allUsers && related(g, 'owner') === teamId
    );
    return selected.length > 0 ? selected[0].id : '';
  };

  return async (vProject: VProject, teamId: string) => {
    const {
      name,
      description,
      type,
      language,
      languageName,
      isPublic,
      spellCheck,
      defaultFont,
      defaultFontSize,
      rtl,
      flat,
      tags,
      organizedBy,
      defaultParams,
      sheetUser,
      sheetGroup,
      publishUser,
      publishGroup,
    } = vProject.attributes;

    const project: Project = {
      type: 'project',
      attributes: {
        name,
        description,
        uilanguagebcp47: localeDefault(isDeveloper),
        language,
        languageName,
        isPublic,
        spellCheck,
        defaultFont,
        defaultFontSize,
        rtl,
        allowClaim: true,
        dateCreated: currentDateTime(),
        dateUpdated: currentDateTime(),
        defaultParams,
      },
    } as Project;
    await memory.update((t) => [
      ...AddRecord(t, project, user, memory),
      // We use the plan type and not the project type
      ...ReplaceRelatedRecord(
        t,
        project,
        'projecttype',
        'projecttype',
        getTypeId(
          type.toLowerCase() === 'scripture' ? type : 'generic',
          'project'
        )
      ),
      ...ReplaceRelatedRecord(t, project, 'group', 'group', getGroupId(teamId)),
      ...ReplaceRelatedRecord(
        t,
        project,
        'organization',
        'organization',
        teamId
      ),
      ...ReplaceRelatedRecord(t, project, 'owner', 'user', user),
      ...ReplaceRelatedRecord(t, project, 'editsheetuser', 'user', sheetUser),
      ...ReplaceRelatedRecord(
        t,
        project,
        'editsheetgroup',
        'group',
        sheetGroup
      ),
      ...ReplaceRelatedRecord(t, project, 'publishuser', 'user', publishUser),
      ...ReplaceRelatedRecord(
        t,
        project,
        'publishgroup',
        'group',
        publishGroup
      ),
    ]);
    await offlineProjectCreate(project);
    AddProjectLoaded(project.id as string);
    //online, the server makes the slug
    let slug: string | undefined;
    if (offlineOnly) {
      const base = cleanFileName(name).substring(0, 6);
      const used = new Set(
        findRecords(memory, 'plan').map((p) => p.attributes?.slug)
      );
      slug = base;
      for (let n = 1; used.has(slug); n++) slug = base + n;
    }
    const plan: Plan = {
      type: 'plan',
      attributes: {
        name,
        flat,
        tags: JSON.stringify(tags),
        organizedBy,
        slug: slug,
      },
    } as any;
    await memory.update((t) => [
      ...AddRecord(t, plan, user, memory),
      ...ReplaceRelatedRecord(
        t,
        plan,
        'plantype',
        'plantype',
        getTypeId(type, 'plan')
      ),
      ...ReplaceRelatedRecord(t, plan, 'project', 'project', project.id),
    ]);
    //fetch the slug from the server
    if (!offlineOnly) {
      const remote = coordinator?.getSource('remote') as JSONAPISource;
      await recToMemory({
        recId: { type: 'plan', id: plan.id as string },
        memory,
        remote,
      });
    }
    return plan.id as string;
  };
};
