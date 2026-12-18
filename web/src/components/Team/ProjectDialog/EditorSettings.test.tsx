import { cleanup, render, screen } from '@testing-library/react';

jest.mock('react-redux', () => ({
  useSelector: () => ({
    editorSettings: 'Editor Settings',
    fontSize: 'Font Size',
    preview: 'Preview',
  }),
  shallowEqual: jest.fn(),
}));

jest.mock('../../../selector', () => ({ vProjectSelector: jest.fn() }));

jest.mock('../../../utils/fontFamilyName', () => ({
  fontFamilyName: (font: string) => font,
}));

import { EditorSettings } from './EditorSettings';
import { initProjectState } from './projectDialogTypes';

const renderEditorSettings = () =>
  render(
    <EditorSettings
      state={{ ...initProjectState, fontSize: 'large' }}
      setState={jest.fn()}
    />
  );

describe('EditorSettings (TT-7807)', () => {
  afterEach(() => {
    cleanup();
  });

  it('leaves the "Editor Settings" heading to the dialog title', () => {
    renderEditorSettings();

    expect(screen.queryByText('Editor Settings')).toBeNull();
  });

  it('shows "Font Size" as plain text, not a clickable label', () => {
    renderEditorSettings();

    expect(screen.getByText('Font Size').closest('label')).toBeNull();
    expect(screen.getByRole('slider')).toBeTruthy();
  });

  it('names the slider with its visible "Font Size" caption', () => {
    renderEditorSettings();

    expect(screen.getByRole('slider', { name: 'Font Size' })).toBeTruthy();
  });
});
