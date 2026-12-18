import { ArtifactTypeSlug } from '../../crud/artifactTypeSlug';
import { currentApprovals } from './consultantCheckApprovals';

const approved = [ArtifactTypeSlug.Vernacular, ArtifactTypeSlug.Retell];

describe('currentApprovals', () => {
  it('keeps approvals made on the latest version', () => {
    expect(currentApprovals({ approved, approvedVersion: 3 }, 3)).toEqual(
      approved
    );
  });

  it('resets approvals made on an earlier version', () => {
    expect(currentApprovals({ approved, approvedVersion: 2 }, 3)).toEqual([]);
  });

  it('treats approvals without a version as made on version 1', () => {
    expect(currentApprovals({ approved }, 1)).toEqual(approved);
    expect(currentApprovals({ approved }, 2)).toEqual([]);
  });

  it('treats a missing latest version as version 1', () => {
    expect(currentApprovals({ approved }, undefined)).toEqual(approved);
  });

  it('is empty for missing or malformed approvals', () => {
    expect(currentApprovals(undefined, 1)).toEqual([]);
    expect(currentApprovals(null, 1)).toEqual([]);
    expect(currentApprovals('approved', 1)).toEqual([]);
    expect(currentApprovals({}, 1)).toEqual([]);
    expect(currentApprovals({ approved: 'vernacular' }, 1)).toEqual([]);
    expect(currentApprovals({ approved: [] }, 1)).toEqual([]);
  });
});
