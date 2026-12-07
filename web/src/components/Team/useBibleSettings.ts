import { useEffect, useRef, useState } from 'react';
import { BibleD, OrganizationD } from '../../model';
import {
  pubDataCopyright,
  pubDataLangProps,
  pubDataNoteLabel,
  related,
  resolveBibleForSave,
  useBible,
} from '../../crud';
import { useJsonParams } from '../../utils';
import { useOrbitData } from '../../hoc/useOrbitData';
import type { ITeamDialog } from './TeamDialog';

export type BibleSaveValues = Pick<
  ITeamDialog,
  'bible' | 'bibleMediafile' | 'isoMediafile'
>;

/** Draft of a team's Bible publishing settings, edited with PublishExpansion. */
export const useBibleSettings = (
  team: OrganizationD | undefined,
  isOpen: boolean
) => {
  const bibles = useOrbitData<BibleD[]>('bible');
  const organizations = useOrbitData<OrganizationD[]>('organization');
  const [bible, setBible] = useState<BibleD>();
  const [bibleId, setBibleId] = useState('');
  const [bibleIdError, setBibleIdError] = useState('');
  const [bibleName, setBibleName] = useState('');
  const [description, setDescription] = useState('');
  const [iso, setIso] = useState('');
  const [publishingData, setPublishingData] = useState('{}');
  const [owner, setOwner] = useState('');
  const bibleMediafileRef = useRef('');
  const isoMediafileRef = useRef('');
  const { getBible, getBibleOwner, getOrgBible } = useBible();
  const { setParam } = useJsonParams();
  const foreignOwner = Boolean(owner && owner !== team?.id);

  const setBibleMediafile = (value: string) => {
    bibleMediafileRef.current = value;
  };
  const setIsoMediafile = (value: string) => {
    isoMediafileRef.current = value;
  };

  useEffect(() => {
    if (isOpen && team) {
      setBible(getOrgBible(team.id));
    } else {
      setBible(undefined);
      setBibleId('');
      setBibleIdError('');
      setBibleName('');
      setDescription('');
      setIso('');
      setPublishingData('');
      setOwner('');
      setBibleMediafile('');
      setIsoMediafile('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- getOrgBible is new every render; load only when the dialog opens or the team changes
  }, [isOpen, team?.id]);

  useEffect(() => {
    if (isOpen && bibleId.length > 5) {
      const existing = getBible(bibleId);
      if (existing) {
        if (bible !== existing) setBible(existing);
      } else if (foreignOwner) {
        setBible({
          type: 'bible',
          attributes: { bibleId, bibleName, description, iso, publishingData },
        } as BibleD);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- look up a typed Bible Id only when the id changes, not on each keystroke elsewhere
  }, [bibleId]);

  useEffect(() => {
    if (bible) {
      setBibleId(bible.attributes?.bibleId || '');
      setIso(bible.attributes?.iso || '');
      setBibleName(bible.attributes?.bibleName || '');
      setDescription(bible.attributes?.description || '');
      setIsoMediafile(related(bible, 'isoMediafile') as string);
      setBibleMediafile(related(bible, 'bibleMediafile') as string);
      setPublishingData(bible.attributes?.publishingData || '{}');
      setOwner(bible.id ? (getBibleOwner(bible.id) ?? '') : '');
    } else setOwner('');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- getBibleOwner is new every render; reload the draft only when the Bible record changes
  }, [bible]);

  /** Applies a PublishExpansion field; returns false if it isn't a Bible field. */
  const setValue = (what: string, value: string) => {
    switch (what) {
      case 'iso':
        setIso(value);
        break;
      case 'bibleId':
        setBibleId(value);
        break;
      case 'bibleIdError':
        setBibleIdError(value);
        break;
      case 'bibleName':
        setBibleName(value);
        break;
      case 'description':
        setDescription(value);
        break;
      case 'bibleMediafile':
        setBibleMediafile(value);
        break;
      case 'isoMediafile':
        setIsoMediafile(value);
        break;
      case pubDataCopyright:
      case pubDataNoteLabel:
      case pubDataLangProps:
        setPublishingData(setParam(what, value, publishingData) || '');
        break;
      default:
        return false;
    }
    return true;
  };

  const getSaveValues = (teamId: string): BibleSaveValues => {
    const base =
      bibleId && !bibleIdError
        ? resolveBibleForSave(bibleId, getBible(bibleId), bible, owner, teamId)
        : undefined;
    return {
      // base may be a new record with only a type; the attributes complete it
      bible:
        base &&
        ({
          ...base,
          attributes: {
            ...base.attributes,
            bibleId,
            bibleName,
            description,
            iso,
            publishingData,
          },
        } as BibleD),
      bibleMediafile: bibleMediafileRef.current,
      isoMediafile: isoMediafileRef.current,
    };
  };

  return {
    setValue,
    getSaveValues,
    // Akuo and obthelps.org need both, as useBibleSetup's hasBible checks.
    isComplete: bibleId.length > 0 && bibleName.trim() !== '',
    hasInvalidId: bibleId.length > 0 && bibleIdError !== '',
    expansionProps: {
      bible,
      bibles,
      foreignOwner,
      readonly: foreignOwner || bibleId.length === 0,
      ownerName: foreignOwner
        ? organizations.find((o) => o.id === owner)?.attributes?.name
        : undefined,
    },
  };
};
