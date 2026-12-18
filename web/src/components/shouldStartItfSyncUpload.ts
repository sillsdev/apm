/** Mount action for ImportTab. 'report' shows the change report of an import
 *  already done (TT-7913 web catch-up); otherwise the user picks a file. */
export type ImportMountAction = 'choose' | 'pick' | 'report';

export function importMountAction({
  offerPtf,
  hasReport = false,
}: {
  offerPtf: boolean;
  hasReport?: boolean;
}): ImportMountAction {
  if (hasReport) return 'report';
  return offerPtf ? 'choose' : 'pick';
}

/** True when an import's change report lists at least one change. */
export function hasChangeReport(report: string | undefined): boolean {
  if (!report) return false;
  try {
    const parsed: unknown = JSON.parse(report);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
}
