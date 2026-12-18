import { useMemo } from 'react';
import { useGlobal } from '../context/useGlobal';
import { useOrbitData } from '../hoc/useOrbitData';
import type { OrganizationD } from '../model';
import type { IFeatures } from '../components/Team/TeamSettings';
import { useJsonParams } from '../utils/useJsonParams';
import { orgDefaultFeatures } from './useOrgDefaults';

/** The current team's Experimental Features; re-renders when Team Settings saves them. */
export const useOrgFeatures = (): IFeatures | undefined => {
  const [organization] = useGlobal('organization');
  const orgs = useOrbitData<OrganizationD[]>('organization');
  const { getParam } = useJsonParams();
  return useMemo(() => {
    const org = orgs.find((o) => o.id === organization);
    if (!org) return undefined;
    return getParam(orgDefaultFeatures, org.attributes?.defaultParams) as
      IFeatures | undefined;
  }, [orgs, organization, getParam]);
};
