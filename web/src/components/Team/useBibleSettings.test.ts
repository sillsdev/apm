import { act, renderHook } from '@testing-library/react';
import type { BibleD, OrganizationD } from '../../model';

let mockOrgBible: BibleD | undefined;
let mockOwner: string | undefined;
const mockOrgs = [{ id: 'other', attributes: { name: 'Other Team' } }];

jest.mock('../../crud', () => ({
  ...jest.requireActual('../../crud/resolveBibleForSave'),
  pubDataCopyright: 'copyright',
  pubDataLangProps: 'langProps',
  pubDataNoteLabel: 'noteLabel',
  related: (_rec: unknown, key: string) => key + '-of-team-1',
  useBible: () => ({
    getBible: (id: string) =>
      mockOrgBible?.attributes.bibleId === id ? mockOrgBible : undefined,
    getBibleOwner: () => mockOwner,
    getOrgBible: () => mockOrgBible,
  }),
}));
jest.mock('../../utils', () => ({
  ...jest.requireActual('../../utils/useJsonParams'),
}));
jest.mock('../../hoc/useOrbitData', () => ({
  useOrbitData: (model: string) => (model === 'organization' ? mockOrgs : []),
}));

import { useBibleSettings } from './useBibleSettings';

const team = { id: 'team-1' } as OrganizationD;

const renderSettings = (isOpen = true) =>
  renderHook(({ open }) => useBibleSettings(team, open), {
    initialProps: { open: isOpen },
  });

describe('useBibleSettings', () => {
  beforeEach(() => {
    mockOrgBible = undefined;
    mockOwner = undefined;
  });

  it('loads the team Bible when opened', () => {
    mockOrgBible = {
      id: 'b1',
      type: 'bible',
      attributes: { bibleId: 'ENGESV', bibleName: 'English' },
    } as BibleD;
    mockOwner = 'team-1';
    const { result } = renderSettings();
    expect(result.current.isComplete).toBe(true);
    expect(result.current.expansionProps.readonly).toBe(false);
    expect(result.current.getSaveValues('team-1').bible).toMatchObject({
      id: 'b1',
      attributes: { bibleId: 'ENGESV', bibleName: 'English' },
    });
  });

  it('builds a new Bible from typed fields', () => {
    const { result } = renderSettings();
    expect(result.current.expansionProps.readonly).toBe(true);
    act(() => {
      result.current.setValue('bibleId', 'ENGNEW');
      result.current.setValue('bibleName', 'New');
    });
    expect(result.current.isComplete).toBe(true);
    expect(result.current.expansionProps.readonly).toBe(false);
    const { bible } = result.current.getSaveValues('team-1');
    expect(bible?.id).toBeUndefined();
    expect(bible?.attributes).toMatchObject({
      bibleId: 'ENGNEW',
      bibleName: 'New',
    });
  });

  it('is not complete without a Bible name', () => {
    const { result } = renderSettings();
    act(() => {
      result.current.setValue('bibleId', 'ENGNEW');
    });
    expect(result.current.isComplete).toBe(false);
  });

  it('saves no Bible while the id is invalid', () => {
    const { result } = renderSettings();
    act(() => {
      result.current.setValue('bibleId', 'EN');
      result.current.setValue('bibleIdError', 'bad id');
    });
    expect(result.current.hasInvalidId).toBe(true);
    expect(result.current.getSaveValues('team-1').bible).toBeUndefined();
  });

  it('keeps the copyright in the publishing data', () => {
    const { result } = renderSettings();
    act(() => {
      result.current.setValue('bibleId', 'ENGNEW');
      result.current.setValue('copyright', '2026');
    });
    const data =
      result.current.getSaveValues('team-1').bible?.attributes.publishingData;
    expect(JSON.parse(data ?? '{}').copyright).toBe('2026');
  });

  it('leaves fields that are not Bible fields to the caller', () => {
    const { result } = renderSettings();
    let handled = true;
    act(() => {
      handled = result.current.setValue('noNoise', 'true');
    });
    expect(handled).toBe(false);
  });

  it("is read-only for another team's Bible", () => {
    mockOrgBible = {
      id: 'b1',
      type: 'bible',
      attributes: { bibleId: 'ENGESV', bibleName: 'English' },
    } as BibleD;
    mockOwner = 'other';
    const { result } = renderSettings();
    expect(result.current.expansionProps).toMatchObject({
      readonly: true,
      foreignOwner: true,
      ownerName: 'Other Team',
    });
  });

  it('clears the draft when closed', () => {
    const { result, rerender } = renderSettings();
    act(() => {
      result.current.setValue('bibleId', 'ENGNEW');
      result.current.setValue('bibleName', 'New');
    });
    rerender({ open: false });
    expect(result.current.isComplete).toBe(false);
  });

  it("does not carry the last team's recordings to a team with no Bible", () => {
    mockOrgBible = {
      id: 'b1',
      type: 'bible',
      attributes: { bibleId: 'ENGESV', bibleName: 'English' },
    } as BibleD;
    const { result, rerender } = renderSettings();
    expect(result.current.getSaveValues('team-1').bibleMediafile).toBe(
      'bibleMediafile-of-team-1'
    );
    rerender({ open: false });
    mockOrgBible = undefined;
    rerender({ open: true });
    const values = result.current.getSaveValues('team-1');
    expect(values.bibleMediafile).toBe('');
    expect(values.isoMediafile).toBe('');
  });
});
