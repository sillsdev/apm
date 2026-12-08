import { useGlobal } from '../context/useGlobal';
import { Bible, BibleD, OrganizationBibleD } from '../model';
import { RecordOperation, RecordTransformBuilder } from '@orbit/records';
import {
  AddRecord,
  ReplaceRelatedRecord,
  UpdateAttribute,
  UpdateRecord,
} from '../model/baseModel';
import related from './related';
import { findRecord, findRecords } from './tryFindRecord';
import { useJsonParams } from '../utils';

export const pubDataCopyright = 'copyright';
export const pubDataLangProps = 'langProps';
export const pubDataNoteLabel = 'noteLabel';

/** A Bible draft and its recordings, saved together. */
export interface BibleSaveValues {
  bible?: BibleD;
  bibleMediafile: string;
  isoMediafile: string;
}

export const useBible = () => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const { getParam, setParam } = useJsonParams();

  const getBible = (bibleId: string) => {
    const bibles = findRecords(memory, 'bible').filter(
      (b) => b.attributes.bibleId === bibleId
    );
    if (bibles.length > 0) return bibles[0];
    return undefined;
  };
  const getBibleOwner = (bibleid: string) => {
    const bibles = findRecords(memory, 'organizationbible').filter(
      (b) => related(b, 'bible') === bibleid && b.attributes.ownerorg
    );

    if (bibles.length > 0) return related(bibles[0], 'organization');
    return undefined;
  };
  const getOrgBible = (orgId: string) => {
    const orgbible = getOrgBibleRec(orgId);
    if (orgbible)
      return findRecord(memory, 'bible', related(orgbible, 'bible')) as BibleD;
    return undefined;
  };
  const getOrgBibleRec = (orgId: string) => {
    const bibles = findRecords(memory, 'organizationbible').filter(
      (b) => related(b, 'organization') === orgId
    );
    if (bibles.length > 0) return bibles[0];
    return undefined;
  };

  const updaterelationships = (
    ops: any[],
    t: RecordTransformBuilder,
    bible: BibleD,
    bibleMediafile: string,
    isoMediafile: string,
    ownerOrg: string,
    claimOwner: boolean
  ) => {
    ops.push(
      ...ReplaceRelatedRecord(
        t,
        bible,
        'bibleMediafile',
        'mediafile',
        bibleMediafile
      )
    );
    ops.push(
      ...ReplaceRelatedRecord(
        t,
        bible,
        'isoMediafile',
        'mediafile',
        isoMediafile
      )
    );

    //we're only allowing one at the moment
    let orgbible = getOrgBibleRec(ownerOrg) as OrganizationBibleD;
    if (!orgbible) {
      orgbible = {
        attributes: {
          ownerorg: true,
        },
        type: 'organizationbible',
      } as OrganizationBibleD;
      ops.push(...AddRecord(t, orgbible, user, memory));
      ops.push(
        ...ReplaceRelatedRecord(
          t,
          orgbible,
          'organization',
          'organization',
          ownerOrg
        )
      );
    } else if (claimOwner && !orgbible.attributes.ownerorg) {
      ops.push(...UpdateAttribute(t, orgbible, 'ownerorg', true, user));
    }
    ops.push(...ReplaceRelatedRecord(t, orgbible, 'bible', 'bible', bible.id));
  };
  const createBible = async (
    bible: BibleD,
    bibleMediafile: string,
    isoMediafile: string,
    ownerOrganization: string
  ) => {
    const t = new RecordTransformBuilder();
    const ops: RecordOperation[] = [];
    ops.push(...AddRecord(t, bible, user, memory));
    updaterelationships(
      ops,
      t,
      bible,
      bibleMediafile,
      isoMediafile,
      ownerOrganization,
      true
    );
    await memory.update(ops);
    return bible.id;
  };

  const updateBible = (
    bible: BibleD,
    bibleMediafile: string,
    isoMediafile: string,
    ownerOrganization: string
  ) => {
    const t = new RecordTransformBuilder();
    const ops = [...UpdateRecord(t, bible, user)];
    updaterelationships(
      ops,
      t,
      bible,
      bibleMediafile,
      isoMediafile,
      ownerOrganization,
      false
    );
    return memory.update(ops);
  };

  /** Saves the draft, if there is one, for the owning team. */
  const saveBible = async (
    { bible, bibleMediafile, isoMediafile }: BibleSaveValues,
    ownerOrganization: string
  ) => {
    if (!bible) return;
    if (bible.id)
      await updateBible(bible, bibleMediafile, isoMediafile, ownerOrganization);
    else
      await createBible(bible, bibleMediafile, isoMediafile, ownerOrganization);
  };

  const getPublishingData = (label: string, bible?: Bible) => {
    if (!bible) return undefined;
    return getParam(label, bible.attributes?.publishingData);
  };
  const setPublishingData = (label: string, value: any, bible: Bible) => {
    bible.attributes.publishingData =
      setParam(label, value, bible.attributes.publishingData) || '';
  };
  return {
    getBible,
    getBibleOwner,
    getOrgBible,
    getOrgBibleRec,
    createBible,
    updateBible,
    saveBible,
    getPublishingData,
    setPublishingData,
  };
};
