import { useContext, useEffect, useState } from 'react';
import { TokenContext } from '../../context/TokenProvider';
import { useGlobal } from '../../context/useGlobal';
import { projDefReferenceTexts } from '../../crud/useProjectDefaults';
import { useOrbitData } from '../../hoc/useOrbitData';
import { PassageD, ProjectD } from '../../model';
import { logError, Severity } from '../../utils/logErrorService';
import { useJsonParams } from '../../utils/useJsonParams';
import {
  chaptersInRange,
  passageText,
  planPassage,
  ReferenceTextError,
} from './passageText';
import { parseReferenceTexts, ReferenceText } from './referenceText';
import { getChapters } from './referenceTextChapters';

export type ReferenceTextPassage =
  | { status: 'none' }
  | { status: 'loading'; referenceText: ReferenceText }
  | { status: 'ready'; referenceText: ReferenceText; text: string }
  | {
      status: 'error';
      referenceText: ReferenceText;
      error: ReferenceTextError;
      /** Fetches again; only for `fetchFailed` and `offline`, which a new attempt can fix. */
      retry?: () => void;
    };

/**
 * 401 means the login needs renewing; 403 means renewing will not help.
 * Offline mode has no login to renew, so there any failure is `offline`.
 */
const fetchError = (err: unknown, offline: boolean): ReferenceTextError => {
  if (offline) return 'offline';
  const status = (err as { status?: number }).status;
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  return 'fetchFailed';
};

type FetchResult = { key: string } & (
  { text: string } | { error: ReferenceTextError }
);

/** The current project's Reference Texts, Primary then Secondary (ADR 0014). */
export const useProjectReferenceTexts = (): ReferenceText[] => {
  const [projectId] = useGlobal('project');
  const projects = useOrbitData<ProjectD[]>('project');
  const { getParam } = useJsonParams();
  const project = projects.find((p) => p.id === projectId);
  return parseReferenceTexts(
    getParam(projDefReferenceTexts, project?.attributes?.defaultParams)
  );
};

/**
 * The passage's verse range read from one of the project's Reference Texts
 * (see useProjectReferenceTexts), as one string ready for text-to-speech.
 */
export const useReferenceTextPassage = (
  passage: PassageD | undefined,
  referenceText: ReferenceText | undefined
): ReferenceTextPassage => {
  const [errorReporter] = useGlobal('errorReporter');
  const [offline] = useGlobal('offline');
  const token = useContext(TokenContext).state.accessToken;
  const plan = planPassage(passage, referenceText);
  const key =
    plan.status === 'fetch'
      ? [
          plan.referenceText.id,
          plan.book,
          plan.range.startChapter,
          plan.range.startVerse,
          plan.range.endChapter,
          plan.range.endVerse,
        ].join('/')
      : '';
  const [attempt, setAttempt] = useState(0);
  const fetchKey = key && `${key}#${attempt}`;
  const [result, setResult] = useState<FetchResult>();

  useEffect(() => {
    if (plan.status !== 'fetch') return;
    let cancelled = false;
    const load = async () => {
      try {
        const chapters = await getChapters(
          plan.referenceText.id,
          plan.book,
          chaptersInRange(plan.range),
          token
        );
        if (!cancelled)
          setResult({
            key: fetchKey,
            text: passageText(chapters, plan.range),
          });
      } catch (err) {
        logError(Severity.error, errorReporter, err as Error);
        if (!cancelled)
          setResult({ key: fetchKey, error: fetchError(err, offline) });
      }
    };
    void load(); // load reports its own errors
    return () => {
      cancelled = true;
    };
    // fetchKey names everything plan holds, plus the retry attempt; plan and
    // errorReporter are new objects each render. A new token (after Renew
    // login) fetches again; chapters already loaded come from the cache.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey, token, offline]);

  if (plan.status !== 'fetch') return plan;
  const fetched = plan.referenceText;
  if (result?.key !== fetchKey)
    return { status: 'loading', referenceText: fetched };
  if ('error' in result)
    return {
      status: 'error',
      referenceText: fetched,
      error: result.error,
      retry:
        result.error === 'fetchFailed' || result.error === 'offline'
          ? () => setAttempt((a) => a + 1)
          : undefined,
    };
  if (!result.text)
    return { status: 'error', referenceText: fetched, error: 'empty' };
  return { status: 'ready', referenceText: fetched, text: result.text };
};

export { type ReferenceTextRank } from './referenceText';
