import type { IRow } from '../../context/PassageDetailContext';
import { ArtifactTypeSlug } from '../../crud/artifactTypeSlug';
import {
  completeThroughBlockedStep,
  consultantCheckItems,
  isConsultantCheckBlocked,
  isPriorVersionReview,
  priorVersionCheckItem,
  priorVersionMessage,
  reviewSourceMedia,
  stepToolSlug,
} from './consultantCheckSource';

jest.mock('../../context/useGlobal', () => ({ useGlobal: jest.fn() }));

const WBT = ArtifactTypeSlug.WholeBackTranslation;
const PBT = ArtifactTypeSlug.PhraseBackTranslation;

const vernacular = (versionNumber: number) =>
  ({
    artifactTypeSlug: 'vernacular',
    isVernacular: true,
    mediafile: { id: `v${versionNumber}`, attributes: { versionNumber } },
  }) as unknown as IRow;

const artifact = (slug: ArtifactTypeSlug, sourceVersion: number) =>
  ({
    artifactTypeSlug: slug,
    isVernacular: false,
    mediafile: {
      id: `${slug}-${sourceVersion}`,
      attributes: { versionNumber: 1 },
      relationships: {
        sourceMedia: { data: { type: 'mediafile', id: `v${sourceVersion}` } },
      },
    },
  }) as unknown as IRow;

const versions = [vernacular(3), vernacular(2), vernacular(1)];

describe('reviewSourceMedia', () => {
  it('is undefined without media', () => {
    expect(reviewSourceMedia([], WBT)).toBeUndefined();
    expect(isPriorVersionReview([], WBT)).toBe(false);
  });

  it('is the latest version when it has the back translation', () => {
    const rows = [...versions, artifact(WBT, 3), artifact(WBT, 2)];
    expect(reviewSourceMedia(rows, WBT)?.id).toBe('v3');
    expect(isPriorVersionReview(rows, WBT)).toBe(false);
  });

  it.each([WBT, PBT])('is the newest earlier version with a %s', (slug) => {
    const rows = [...versions, artifact(slug, 1), artifact(slug, 2)];
    expect(reviewSourceMedia(rows, slug)?.id).toBe('v2');
    expect(isPriorVersionReview(rows, slug)).toBe(true);
  });

  it('is the latest version when there has never been a back translation', () => {
    const rows = [...versions, artifact(PBT, 1)];
    expect(reviewSourceMedia(rows, WBT)?.id).toBe('v3');
    expect(isPriorVersionReview(rows, WBT)).toBe(false);
  });

  it('is always the latest version for other artifact types', () => {
    const rows = [...versions, artifact(ArtifactTypeSlug.Retell, 1)];
    expect(reviewSourceMedia(rows, ArtifactTypeSlug.Retell)?.id).toBe('v3');
    expect(reviewSourceMedia(rows, ArtifactTypeSlug.Vernacular)?.id).toBe('v3');
  });
});

describe('consultantCheckItems', () => {
  it('lists each reviewed artifact type once, latest step first', () => {
    expect(
      consultantCheckItems([
        'record',
        'community',
        'wholeBackTranslate',
        'record',
      ])
    ).toEqual([
      WBT,
      ArtifactTypeSlug.Retell,
      ArtifactTypeSlug.QandA,
      ArtifactTypeSlug.Vernacular,
    ]);
    expect(consultantCheckItems([])).toEqual([]);
  });
});

describe('stepToolSlug', () => {
  it('is empty for a missing or malformed tool', () => {
    expect(stepToolSlug('{"tool":"record"}')).toBe('record');
    expect(stepToolSlug(undefined)).toBe('');
    expect(stepToolSlug('{')).toBe('');
  });
});

describe('isConsultantCheckBlocked', () => {
  const step = (id: string, tool: string) => ({
    id,
    attributes: { tool: JSON.stringify({ tool }) },
  });
  const steps = [
    step('rec', 'record'),
    step('wbt', 'wholeBackTranslate'),
    step('check', 'consultantCheck'),
  ];
  const priorRows = [vernacular(2), vernacular(1), artifact(WBT, 1)];

  it('blocks the check step while a back translation is from an earlier version', () => {
    expect(isConsultantCheckBlocked('check', steps, priorRows)).toBe(true);
  });

  it('does not block once the current version has one', () => {
    const rows = [...priorRows, artifact(WBT, 2)];
    expect(isConsultantCheckBlocked('check', steps, rows)).toBe(false);
  });

  it('does not block other steps, or an unknown step', () => {
    expect(isConsultantCheckBlocked('wbt', steps, priorRows)).toBe(false);
    expect(isConsultantCheckBlocked('', steps, priorRows)).toBe(false);
  });

  it('ignores back translations the workflow does not review', () => {
    const withoutWbt = steps.filter((s) => s.id !== 'wbt');
    expect(isConsultantCheckBlocked('check', withoutWbt, priorRows)).toBe(
      false
    );
  });
});

describe('priorVersionCheckItem', () => {
  const step = (id: string, tool: string) => ({
    id,
    attributes: { tool: JSON.stringify({ tool }) },
  });
  const steps = [
    step('rec', 'record'),
    step('wbt', 'wholeBackTranslate'),
    step('check', 'consultantCheck'),
  ];

  it('is the reviewed item whose back translation is from an earlier version', () => {
    const rows = [vernacular(2), vernacular(1), artifact(WBT, 1)];
    expect(priorVersionCheckItem(steps, rows)).toBe(WBT);
  });

  it('is undefined when every item is on the current version', () => {
    const rows = [vernacular(2), artifact(WBT, 2)];
    expect(priorVersionCheckItem(steps, rows)).toBeUndefined();
    expect(priorVersionCheckItem([], [])).toBeUndefined();
  });
});

describe('completeThroughBlockedStep', () => {
  const step = (id: string, tool: string, sequencenum: number) => ({
    id,
    attributes: { tool: JSON.stringify({ tool }), sequencenum },
  });
  // Out of order on purpose: workflow order is sequencenum.
  const steps = [
    step('review', 'phraseBackTranslate', 4),
    step('rec', 'record', 1),
    step('check', 'consultantCheck', 3),
    step('wbt', 'wholeBackTranslate', 2),
  ];
  const priorRows = [vernacular(2), vernacular(1), artifact(WBT, 1)];

  it('is the blocked Consultant Check at or before the step', () => {
    expect(completeThroughBlockedStep('review', steps, priorRows)?.id).toBe(
      'check'
    );
    expect(completeThroughBlockedStep('check', steps, priorRows)?.id).toBe(
      'check'
    );
  });

  it('is undefined before the Consultant Check step', () => {
    expect(completeThroughBlockedStep('wbt', steps, priorRows)).toBeUndefined();
    expect(completeThroughBlockedStep('rec', steps, priorRows)).toBeUndefined();
  });

  it('is undefined when the check is not blocked, or the step is unknown', () => {
    const rows = [...priorRows, artifact(WBT, 2)];
    expect(completeThroughBlockedStep('review', steps, rows)).toBeUndefined();
    expect(completeThroughBlockedStep('zzz', steps, priorRows)).toBeUndefined();
    expect(completeThroughBlockedStep('review', [], priorRows)).toBeUndefined();
  });
});

describe('priorVersionMessage', () => {
  it('names the reviewed and current versions', () => {
    const rows = [...versions, artifact(WBT, 2)];
    expect(priorVersionMessage('from {0}, now {1}', rows, WBT)).toBe(
      'from 2, now 3'
    );
  });
});
