import { hasChangeReport, importMountAction } from './shouldStartItfSyncUpload';

describe('importMountAction', () => {
  it('offers a file to pick', () => {
    expect(importMountAction({ offerPtf: true })).toBe('choose');
    expect(importMountAction({ offerPtf: false })).toBe('pick');
  });

  // TT-7913 (Q11): after web catch-up the dialog only shows the report.
  it('shows a catch-up change report without opening a file picker', () => {
    expect(importMountAction({ offerPtf: false, hasReport: true })).toBe(
      'report'
    );
  });
});

describe('hasChangeReport (TT-7913)', () => {
  it('is true only for a non-empty JSON array of changes', () => {
    expect(hasChangeReport('[{"type":"passage"}]')).toBe(true);
    expect(hasChangeReport('[]')).toBe(false);
    expect(hasChangeReport('')).toBe(false);
    expect(hasChangeReport(undefined)).toBe(false);
    expect(hasChangeReport('Import Complete')).toBe(false);
    expect(hasChangeReport('{"a":1}')).toBe(false);
  });
});
