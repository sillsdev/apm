import {
  claimUploadPending,
  isUploadPendingInFlight,
  joinUploadPending,
  releaseUploadPending,
  whenUploadPendingIdle,
} from './uploadPendingClaims';

describe('Upload Pending claims', () => {
  it('a second claim of a key in flight fails', () => {
    expect(claimUploadPending('k1')).toBe(true);
    expect(claimUploadPending('k1')).toBe(false);
    releaseUploadPending('k1');
    expect(isUploadPendingInFlight('k1')).toBe(false);
  });

  it('a joined key stays in flight until every attempt releases it (TT-7904)', () => {
    claimUploadPending('k1');
    joinUploadPending('k1');

    releaseUploadPending('k1');
    expect(isUploadPendingInFlight('k1')).toBe(true);
    expect(claimUploadPending('k1')).toBe(false);

    releaseUploadPending('k1');
    expect(isUploadPendingInFlight('k1')).toBe(false);
  });

  it('goes idle only after the last joined attempt ends', async () => {
    claimUploadPending('k1');
    joinUploadPending('k1');
    const idle = jest.fn();
    void whenUploadPendingIdle().then(idle);

    releaseUploadPending('k1');
    await Promise.resolve();
    expect(idle).not.toHaveBeenCalled();

    releaseUploadPending('k1');
    await Promise.resolve();
    expect(idle).toHaveBeenCalled();
  });
});
