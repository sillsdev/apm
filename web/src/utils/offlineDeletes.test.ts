import {
  forgetOfflineDeletes,
  listOfflineDeletes,
  offlineDeletesFor,
  recordOfflineDelete,
} from './offlineDeletes';
import { LocalKey } from './localUserKey';

const sec = { project: 'p1', type: 'section', remoteId: '11' };
const psg = { project: 'p1', type: 'passage', remoteId: '21' };
const other = { project: 'p2', type: 'passage', remoteId: '31' };

describe('offlineDeletes (TT-7904)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('is empty until a delete is recorded', () => {
    expect(listOfflineDeletes()).toEqual([]);
    expect(offlineDeletesFor('p1')).toEqual([]);
  });

  it('keeps recorded deletes across a reload (localStorage)', () => {
    recordOfflineDelete(sec);
    recordOfflineDelete(psg);
    expect(
      JSON.parse(localStorage.getItem(LocalKey.offlineDeletes) ?? '')
    ).toEqual([sec, psg]);
    expect(listOfflineDeletes()).toEqual([sec, psg]);
  });

  it('records a row once', () => {
    recordOfflineDelete(sec);
    recordOfflineDelete({ ...sec });
    expect(listOfflineDeletes()).toEqual([sec]);
  });

  it('lists the deletes of one project', () => {
    recordOfflineDelete(sec);
    recordOfflineDelete(other);
    expect(offlineDeletesFor('p2')).toEqual([other]);
  });

  it('forgets only the deletes that were sent', () => {
    recordOfflineDelete(sec);
    recordOfflineDelete(psg);
    forgetOfflineDeletes([{ ...sec }]);
    expect(listOfflineDeletes()).toEqual([psg]);
  });

  it('removes the key once nothing is left', () => {
    recordOfflineDelete(sec);
    forgetOfflineDeletes([sec]);
    expect(localStorage.getItem(LocalKey.offlineDeletes)).toBeNull();
  });

  it('does nothing when nothing was sent', () => {
    recordOfflineDelete(sec);
    forgetOfflineDeletes(undefined);
    forgetOfflineDeletes([]);
    expect(listOfflineDeletes()).toEqual([sec]);
  });

  it('ignores stored values of the wrong shape', () => {
    localStorage.setItem(
      LocalKey.offlineDeletes,
      JSON.stringify([sec, { type: 'passage' }, 'x', null])
    );
    expect(listOfflineDeletes()).toEqual([sec]);
    localStorage.setItem(LocalKey.offlineDeletes, '{not json');
    expect(listOfflineDeletes()).toEqual([]);
    localStorage.setItem(LocalKey.offlineDeletes, '{"a":1}');
    expect(listOfflineDeletes()).toEqual([]);
  });
});
