import { sheetSaveMode } from './sheetSaveMode';

describe('sheetSaveMode', () => {
  it('saves an offline change on this device for the remote queue to send later', () => {
    expect(
      sheetSaveMode({ online: false, offlineOnly: false, numChanges: 3 })
    ).toBe('local');
  });

  it('sends more than 10 changes as one server save when online', () => {
    expect(
      sheetSaveMode({ online: true, offlineOnly: false, numChanges: 11 })
    ).toBe('online');
    expect(
      sheetSaveMode({ online: true, offlineOnly: false, numChanges: 10 })
    ).toBe('local');
  });

  it('keeps an offline-only project on this device', () => {
    expect(
      sheetSaveMode({ online: true, offlineOnly: true, numChanges: 50 })
    ).toBe('local');
  });
});
