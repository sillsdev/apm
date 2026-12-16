import { useMemo, useRef } from 'react';
import { useGlobal } from '../context/useGlobal';
import {
  IState,
  IArtifactCategoryStrings,
  ArtifactCategory,
  ArtifactCategoryD,
  Organization,
} from '../model';
import { RecordOperation, RecordTransformBuilder } from '@orbit/records';
import localStrings from '../selector/localize';
import { useSelector, shallowEqual } from 'react-redux';
import { useLocalizedArtifactCategory } from './useLocalizedArtifactCategory';
import { related } from './related';
import { findRecords, findRecord } from './tryFindRecord';
import {
  AddRecord,
  ReplaceRelatedRecord,
  UpdateRecord,
} from '../model/baseModel';
import { cleanFileName } from '../utils/cleanFileName';
import { logError, Severity } from '../utils/logErrorService';

interface ISwitches {
  [key: string]: any;
}
export interface IArtifactCategory {
  slug: string;
  category: string;
  org: string;
  id: string;
  titleMediaId: string;
  color: string;
  specialuse: string;
}
export const SCRIPTURE_CATEGORY_SLUG = 'scripture';
export const BIBLE_STORY_CATEGORY_SLUG = 'biblestory';
export enum ArtifactCategoryType {
  Resource = 'resource',
  Discussion = 'discussion',
  Note = 'note',
}
// Created this session. Online lists hide rows until they have a remoteId;
// these stay visible so the next note can pick the category just saved (TT-7730).
const pendingCatIds = new Set<string>();
const stringSelector = (state: IState) =>
  localStrings(state as IState, { layout: 'artifactCategory' });

export const useArtifactCategory = (teamId?: string) => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const [organization] = useGlobal('organization');
  const curOrg = teamId ?? organization;
  const [offlineOnly] = useGlobal('offlineOnly'); //will be constant here
  const [errorReporter] = useGlobal('errorReporter');
  const t: IArtifactCategoryStrings = useSelector(stringSelector, shallowEqual);
  // Rebuilt whenever the strings change: localStrings hands out a new identity
  // per language, and a map cached from the first language would answer a
  // switched-to name with itself instead of its slug (TT-7713).
  const fromLocal = useMemo(() => {
    const map: ISwitches = {};
    for (const [key, value] of Object.entries(t)) {
      map[value] = key;
    }
    return map;
  }, [t]);
  const specialNoteCategories = ['chapter', 'title'];
  // Ensure chapter/title bootstrap runs at most once per org per successful attempt.
  const specialBootstrapOrgs = useRef<Set<string>>(new Set());
  const localizedArtifactCategory = useLocalizedArtifactCategory();

  const fromLocalizedArtifactCategory = (val: string) => fromLocal[val] || val;

  const slugFromId = (id: string) => {
    let aRec = {} as ArtifactCategory;
    if (id)
      aRec = findRecord(memory, 'artifactcategory', id) as ArtifactCategory;
    return aRec?.attributes?.categoryname ?? '';
  };

  const defaultMediaName = (name: string) => {
    const orgRec = findRecord(memory, 'organization', curOrg) as Organization;
    return cleanFileName(orgRec?.attributes?.slug + 'cat' + name) ?? '';
  };

  const noteSpecialsPresent = (recs: ArtifactCategoryD[]) => {
    const present = new Set<string>();
    for (const r of recs) {
      if (!r.attributes?.note) continue;
      const su = r.attributes.specialuse ?? '';
      if (su) present.add(su);
    }
    return present;
  };

  const AddOrgNoteCategoryOps = (
    t: RecordTransformBuilder,
    orgId?: string,
    onlySpecials?: string[]
  ) => {
    if (offlineOnly) return [];
    // Add default note categories (or only the missing specialuses when bootstrapping).

    const toAdd = onlySpecials ?? specialNoteCategories;
    const opArray: RecordOperation[] = [];
    toAdd.forEach((category) => {
      const noteCategory: ArtifactCategoryD = {
        type: 'artifactcategory',
        attributes: {
          specialuse: category,
          categoryname: localizedArtifactCategory(category),
          discussion: false,
          resource: false,
          note: true,
        },
      } as ArtifactCategoryD;
      opArray.push(
        ...[
          ...AddRecord(t, noteCategory, user, memory),
          ...ReplaceRelatedRecord(
            t,
            noteCategory,
            'organization',
            'organization',
            orgId ?? curOrg
          ),
        ]
      );
    });
    return opArray;
  };

  const AddOrgNoteCategories = async (
    orgId?: string,
    onlySpecials?: string[]
  ) => {
    if (offlineOnly) return;
    // Add default note categories

    await memory.update((t) => AddOrgNoteCategoryOps(t, orgId, onlySpecials));
  };

  /** Keep one row per non-empty specialuse (prefer remoteId when both exist). */
  const dedupeNoteSpecials = (recs: ArtifactCategoryD[]) => {
    const sorted = [...recs].sort((a, b) => {
      const aR = a.keys?.remoteId ? 0 : 1;
      const bR = b.keys?.remoteId ? 0 : 1;
      return aR - bR;
    });
    const seen = new Set<string>();
    const out: ArtifactCategoryD[] = [];
    for (const r of sorted) {
      const su = r.attributes?.specialuse ?? '';
      if (su) {
        if (seen.has(su)) continue;
        seen.add(su);
      }
      out.push(r);
    }
    return out;
  };

  const getArtifactCategorys = async (type: ArtifactCategoryType) => {
    const categorys: IArtifactCategory[] = [];
    // Read from the local Orbit cache only. Waiting on the remote request
    // queue here stalled the Note Details picker for whole seconds whenever
    // any mid-session sync work was still draining (TT-7656).
    const allOrgRecs: ArtifactCategoryD[] = findRecords(
      memory,
      'artifactcategory'
    ).filter(
      (r) =>
        Boolean(r.relationships) &&
        (related(r, 'organization') === curOrg ||
          related(r, 'organization') === null)
    );
    let orgrecs: ArtifactCategoryD[] = allOrgRecs.filter(
      (r) =>
        Boolean(r.keys?.remoteId) !== offlineOnly || pendingCatIds.has(r.id)
    );
    if (!offlineOnly && type === ArtifactCategoryType.Note && curOrg) {
      // Detect specials against unfiltered cache so an unsynced local special
      // (no remoteId yet) still counts and is not created again (TT-7656).
      // Create each missing specialuse individually so chapter-only orgs still
      // get title (TT-7702).
      const present = noteSpecialsPresent(allOrgRecs);
      const missing = specialNoteCategories.filter((s) => !present.has(s));
      if (missing.length > 0 && !specialBootstrapOrgs.current.has(curOrg)) {
        specialBootstrapOrgs.current.add(curOrg);
        // Fire-and-forget: liveQuery refreshes the picker when records land,
        // and specials are filtered out of the dropdown anyway. On failure,
        // clear the marker so a later read can retry.
        void AddOrgNoteCategories(curOrg, missing).catch((err: Error) => {
          specialBootstrapOrgs.current.delete(curOrg);
          logError(Severity.error, errorReporter, err);
        });
      }
    }

    if (type === ArtifactCategoryType.Resource)
      orgrecs = orgrecs.filter((r) => r.attributes.resource);
    else if (type === ArtifactCategoryType.Discussion)
      orgrecs = orgrecs.filter((r) => r.attributes.discussion);
    else if (type === ArtifactCategoryType.Note) {
      orgrecs = dedupeNoteSpecials(orgrecs.filter((r) => r.attributes.note));
    }

    orgrecs.forEach((r) =>
      categorys.push({
        slug: r.attributes.categoryname,
        category: localizedArtifactCategory(r.attributes?.categoryname),
        org: related(r, 'organization') ?? '',
        id: r.id,
        titleMediaId: related(r, 'titleMediafile') ?? '',
        color: r.attributes?.color ?? '',
        specialuse: r.attributes?.specialuse ?? '',
      })
    );
    return categorys;
  };

  const isDuplicateCategory = async (
    newArtifactCategory: string,
    type: ArtifactCategoryType,
    id?: string
  ) => {
    //check for duplicate
    const orgrecs: ArtifactCategory[] = memory?.cache.query((q) =>
      q
        .findRecords('artifactcategory')
        .filter({ attribute: 'categoryname', value: newArtifactCategory })
    ) as any;
    let dup = false;
    orgrecs.forEach((r) => {
      const org = related(r, 'organization');
      if ((org === curOrg || !org) && r.id !== id) dup = true;
    });
    if (dup) return true;
    //now check duplicate localized
    const ac = (await getArtifactCategorys(type)).filter(
      (c) => c.category === newArtifactCategory
    );
    if (ac.length > 0 && ac[0].id !== id) return true;
    return false;
  };

  const addNewArtifactCategory = async (
    newArtifactCategory: string,
    type: ArtifactCategoryType,
    titleMedia?: string,
    color?: string
  ) => {
    const defaultColor = '#ed071d';
    if (!/^\s*$/.test(newArtifactCategory)) {
      if (await isDuplicateCategory(newArtifactCategory, type))
        return 'duplicate';

      const artifactCategory: ArtifactCategoryD = {
        type: 'artifactcategory',
        attributes: {
          categoryname: newArtifactCategory,
          resource: type === ArtifactCategoryType.Resource,
          discussion: type === ArtifactCategoryType.Discussion,
          note: type === ArtifactCategoryType.Note,
          color:
            (color ?? type === ArtifactCategoryType.Note) ? defaultColor : '',
        },
      } as any;
      const t = new RecordTransformBuilder();
      let ops = [
        ...AddRecord(t, artifactCategory, user, memory),
        ...ReplaceRelatedRecord(
          t,
          artifactCategory,
          'organization',
          'organization',
          curOrg
        ),
      ];
      if (titleMedia) {
        ops = [
          ...ops,
          ...ReplaceRelatedRecord(
            t,
            artifactCategory,
            'titleMediafile',
            'mediafile',
            titleMedia
          ),
        ];
      }
      await memory.update(ops);
      if (artifactCategory.id) pendingCatIds.add(artifactCategory.id);
      return artifactCategory.id;
    }
    return undefined;
  };
  const updateArtifactCategory = async (category: IArtifactCategory) => {
    const rec = findRecord(
      memory,
      'artifactcategory',
      category.id
    ) as ArtifactCategoryD;
    if (rec) {
      const t = new RecordTransformBuilder();
      let ops = [
        ...UpdateRecord(
          t,
          {
            ...rec,
            attributes: {
              ...rec.attributes,
              categoryname: category.category,
              color: category?.color,
            },
          } as ArtifactCategoryD,
          user
        ),
      ];
      if (category.titleMediaId) {
        ops = [
          ...ops,
          ...ReplaceRelatedRecord(
            t,
            rec,
            'titleMediafile',
            'mediafile',
            category.titleMediaId
          ),
        ];
      }
      await memory.update(ops);
    }
  };
  const scriptureTypeCategory = (cat: string) => {
    return [SCRIPTURE_CATEGORY_SLUG, BIBLE_STORY_CATEGORY_SLUG].includes(
      fromLocalizedArtifactCategory(cat)
    );
  };

  return {
    getArtifactCategorys,
    isDuplicateCategory,
    addNewArtifactCategory,
    updateArtifactCategory,
    localizedArtifactCategory,
    fromLocalizedArtifactCategory,
    scriptureTypeCategory,
    slugFromId,
    defaultMediaName,
    AddOrgNoteCategoryOps,
  };
};
