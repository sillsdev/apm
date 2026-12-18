import { shallowEqual, useSelector } from 'react-redux';
import {
  BibleD,
  IPublishLevelStrings,
  OrganizationBibleD,
  OrganizationD,
} from '../model';
import { publishLevelSelector } from '../selector';
import { useGlobal } from '../context/useGlobal';
import { useBible } from '../crud/useBible';
import { useOrbitData } from '../hoc/useOrbitData';
import { useUserCanPublish } from '../utils/useCanPublish';
import { Akuo, ObtHelps } from '../assets/brands';

/** The warning shown wherever a destination needs the team's Bible. */
export const useBibleRequiredText = () => {
  const l: IPublishLevelStrings = useSelector(
    publishLevelSelector,
    shallowEqual
  );
  return l.bibleRequired.replace('{0}', Akuo).replace('{1}', ObtHelps);
};

/** Whether the current team has the Bible that publishing needs, and the team
 * to set it up for when this user can. */
export const useBibleSetup = (
  hasPublishing: boolean,
  sharedProject: boolean
) => {
  const [org] = useGlobal('organization');
  const { getOrgBible } = useBible();
  // Subscribed so saving the Bible re-renders and re-enables Akuo/obthelps.org.
  useOrbitData<OrganizationBibleD[]>('organizationbible');
  useOrbitData<BibleD[]>('bible');
  const teams = useOrbitData<OrganizationD[]>('organization');
  const { canUserPublish } = useUserCanPublish();
  const bible = org ? getOrgBible(org) : undefined;
  // Same rule as useBibleSettings' isComplete: both an id and a name.
  const hasBible = Boolean(
    bible?.attributes?.bibleId && bible.attributes.bibleName
  );
  // Offered destinations needing a Bible: Akuo and obthelps.org with
  // publishing rows, and the Akuo levels for a project that isn't shared.
  const needsBible = !hasBible && (hasPublishing || !sharedProject);
  const setupTeam =
    needsBible && canUserPublish ? teams.find((t) => t.id === org) : undefined;
  return { hasBible, needsBible, setupTeam };
};
