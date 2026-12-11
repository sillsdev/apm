import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import SpeakerName, {
  findSpeaker,
  getOptionLabel,
  normalizedSpeakerName,
} from './SpeakerName';

jest.mock('../context/useGlobal', () => ({
  useGlobal: (key: string) => {
    if (key === 'organization') return ['org1', jest.fn()];
    if (key === 'memory') return [{}, jest.fn()];
    return [undefined, jest.fn()];
  },
}));

jest.mock('../hoc/useOrbitData', () => ({
  useOrbitData: () => [{ attributes: { rightsHolder: 'Alice' } }],
}));

jest.mock('../hoc/SnackBar', () => ({
  useSnackBar: () => ({ showMessage: jest.fn() }),
}));

jest.mock('../crud', () => ({
  ArtifactTypeSlug: { IntellectualProperty: 'intellectualproperty' },
  findRecord: jest.fn(),
  related: () => 'org1',
}));

jest.mock('react-redux', () => ({
  useSelector: () => ({
    selectSpeaker: 'Select Speaker',
    addSpeaker: 'Add {0}',
    speaker: 'Speaker',
    noVoiceCreation: 'No voice creation',
    voiceRights: 'Voice rights',
    releaseRights: 'Release rights',
    cancel: 'Cancel',
  }),
  shallowEqual: (a: unknown, b: unknown) => a === b,
}));

jest.mock('./ProvideRights', () => {
  const MockProvideRights = (props: { onRights: () => void }) => (
    <button onClick={props.onRights}>Provide rights</button>
  );
  MockProvideRights.displayName = 'MockProvideRights';
  return MockProvideRights;
});

const theme = createTheme();

/** Same rights-gate MediaUploadContent uses for the upload-audio speaker field. */
function UploadSpeakerField() {
  const [speaker, setSpeaker] = useState('');
  const [hasRights, setHasRights] = useState(false);
  return (
    <SpeakerName
      name={hasRights ? speaker || '' : ''}
      onRights={setHasRights}
      onChange={setSpeaker}
      team="org1"
      aiip={false}
    />
  );
}

function renderUploadSpeaker() {
  return render(
    <ThemeProvider theme={theme}>
      <UploadSpeakerField />
    </ThemeProvider>
  );
}

describe('SpeakerName upload dialog (mobile)', () => {
  it('shows the chosen existing speaker after select (rights-gated name)', async () => {
    renderUploadSpeaker();

    fireEvent.click(screen.getByRole('button', { name: 'Select Speaker...' }));

    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'Alice' }));

    expect(
      await screen.findByRole('button', { name: 'Alice' })
    ).toBeInTheDocument();
  });

  it('keeps the original speaker when the dialog is cancelled after picking a new one', async () => {
    renderUploadSpeaker();

    fireEvent.click(screen.getByRole('button', { name: 'Select Speaker...' }));
    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'Alice' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alice' }));

    // Start adding a new speaker (awaits rights), then cancel.
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'Bob' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Add Bob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(
      await screen.findByRole('button', { name: 'Alice' })
    ).toBeInTheDocument();
  });

  it('makes a new speaker the speaker once rights are provided', async () => {
    renderUploadSpeaker();

    fireEvent.click(screen.getByRole('button', { name: 'Select Speaker...' }));
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'Bob' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Add Bob' }));
    fireEvent.click(screen.getByRole('button', { name: 'Provide rights' }));

    expect(
      await screen.findByRole('button', { name: 'Bob' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the original speaker when the field is cleared and the dialog cancelled', async () => {
    renderUploadSpeaker();

    fireEvent.click(screen.getByRole('button', { name: 'Select Speaker...' }));
    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'Alice' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alice' }));

    // MUI shows the clear button on hover only.
    fireEvent.click(screen.getByTitle('Clear'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(
      await screen.findByRole('button', { name: 'Alice' })
    ).toBeInTheDocument();
  });

  it('keeps the original speaker when the dialog is cancelled with Escape', async () => {
    renderUploadSpeaker();

    fireEvent.click(screen.getByRole('button', { name: 'Select Speaker...' }));
    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'Alice' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Alice' }));

    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'Bob' },
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Add Bob' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(
      await screen.findByRole('button', { name: 'Alice' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Bob', hidden: true })
    ).not.toBeInTheDocument();
  });

  it('matches an existing speaker regardless of case', async () => {
    renderUploadSpeaker();

    fireEvent.click(screen.getByRole('button', { name: 'Select Speaker...' }));
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'alice' },
    });

    expect(
      screen.queryByRole('option', { name: 'Add alice' })
    ).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('option', { name: 'Alice' }));
    expect(
      await screen.findByRole('button', { name: 'Alice' })
    ).toBeInTheDocument();
  });

  describe('backdrop click', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('keeps dialog open when no selection is ready to go', () => {
      renderUploadSpeaker();

      fireEvent.click(
        screen.getByRole('button', { name: 'Select Speaker...' })
      );
      // MUI treats a click on the area around the dialog as a backdrop click.
      const outside = screen.getByRole('dialog').parentElement as Element;
      fireEvent.mouseDown(outside);
      fireEvent.click(outside);
      // Run any close transition to its end.
      act(() => jest.runOnlyPendingTimers());

      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });
});

describe('normalizedSpeakerName', () => {
  it('trims the name', () => {
    expect(normalizedSpeakerName('  Bob ')).toBe('Bob');
  });

  it.each([undefined, null, '', '   '])('returns null for %p', (raw) => {
    expect(normalizedSpeakerName(raw)).toBeNull();
  });
});

describe('findSpeaker', () => {
  const speakers = [{ name: 'Alice' }, { name: ' Bob ' }];

  it('matches ignoring case and outer spaces', () => {
    expect(findSpeaker(speakers, ' alice')).toBe(speakers[0]);
    expect(findSpeaker(speakers, 'BOB')).toBe(speakers[1]);
  });

  it('returns undefined for an empty name or no match', () => {
    expect(findSpeaker(speakers, '  ')).toBeUndefined();
    expect(findSpeaker(speakers, 'Carol')).toBeUndefined();
    expect(findSpeaker([], 'Alice')).toBeUndefined();
  });
});

describe('getOptionLabel', () => {
  it('returns typed text as is', () => {
    expect(getOptionLabel('Bob')).toBe('Bob');
  });

  it('returns the typed name for an "Add" option', () => {
    expect(getOptionLabel({ inputValue: 'Bob', name: 'Add Bob' })).toBe('Bob');
  });

  it('returns the name for a speaker option', () => {
    expect(getOptionLabel({ name: 'Alice' })).toBe('Alice');
  });
});
