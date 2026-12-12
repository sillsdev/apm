import { hasOfflineEdits } from './hasOfflineEdits';
import type { OfflineProject } from '../model/offlineProject';
import type { BaseModel } from '../model/baseModel';

const SYNC = '2026-12-01T10:00:00.000Z';
const offlineProject = (
  snapshotDate: string,
  offlineAvailable = true
): OfflineProject =>
  ({
    type: 'offlineproject',
    attributes: { snapshotDate, offlineAvailable },
  }) as OfflineProject;
const record = (dateUpdated: string): BaseModel =>
  ({ type: 'passage', attributes: { dateUpdated } }) as BaseModel;

describe('hasOfflineEdits', () => {
  const tz = process.env.TZ;
  afterEach(() => {
    process.env.TZ = tz;
  });

  it('is false with no records', () => {
    expect(hasOfflineEdits([offlineProject(SYNC)], [])).toBe(false);
  });

  it('is false with no offline projects', () => {
    expect(hasOfflineEdits([], [record('2026-12-02T00:00:00.000Z')])).toBe(
      false
    );
  });

  it('ignores projects that are not available offline', () => {
    expect(
      hasOfflineEdits(
        [offlineProject(SYNC, false)],
        [record('2026-12-02T00:00:00.000Z')]
      )
    ).toBe(false);
  });

  it('is false for a record updated exactly at the last sync', () => {
    expect(hasOfflineEdits([offlineProject(SYNC)], [record(SYNC)])).toBe(false);
  });

  it('is true for a record updated after the last sync', () => {
    expect(
      hasOfflineEdits(
        [offlineProject(SYNC)],
        [record('2026-12-01T10:00:00.001Z')]
      )
    ).toBe(true);
  });

  it('measures from the most recent sync of any offline project', () => {
    const later = '2026-12-05T00:00:00.000Z';
    expect(
      hasOfflineEdits(
        [offlineProject(SYNC), offlineProject(later)],
        [record('2026-12-03T00:00:00.000Z')]
      )
    ).toBe(false);
  });

  it('reads server timestamps without a zone as UTC', () => {
    // A local-time parse west of UTC would put this hours after the sync.
    process.env.TZ = 'America/Chicago';
    expect(
      hasOfflineEdits([offlineProject(SYNC)], [record('2026-12-01T09:59:59.9')])
    ).toBe(false);
  });

  it('ignores missing or invalid dates', () => {
    expect(hasOfflineEdits([offlineProject('')], [record('2026-12-02')])).toBe(
      false
    );
    expect(hasOfflineEdits([offlineProject(SYNC)], [record('')])).toBe(false);
  });
});
