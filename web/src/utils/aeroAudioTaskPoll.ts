import {
  AeroProgress,
  normalizeAeroState,
  parseAeroProgress,
} from '../business/asr/aeroTranscriptionPoll';

/** Client-only state: the API was briefly unavailable and polling goes on. */
export const AI_TASK_BUSY = 'BUSY';

/**
 * Poll result for an Aero audio task (noise removal, voice conversion,
 * infilling) from `aero/{func}/s3/{taskId}`.
 */
export interface AeroAudioTaskStatus {
  /** Aero task state, upper case: PENDING, STARTED, SUCCESS..., or AI_TASK_BUSY. */
  state: string;
  progress?: AeroProgress;
  error?: string;
  /** Signed link to the result audio; set once the task succeeded. */
  url?: string;
}

/**
 * The API returns `{ taskId, state, progress, error, message }`, where
 * `message` is the link to the result. An older API returned null until the
 * task finished and then only `{ message }`: null reads as pending, and a
 * message without a state as success.
 */
export function parseAeroAudioTaskPoll(response: unknown): AeroAudioTaskStatus {
  if (!response || typeof response !== 'object') return { state: 'PENDING' };
  const raw = response as Record<string, unknown>;
  const url =
    typeof raw.message === 'string' && raw.message ? raw.message : undefined;
  const state = normalizeAeroState(raw.state) || (url ? 'SUCCESS' : 'PENDING');
  const error =
    typeof raw.error === 'string' && raw.error ? raw.error : undefined;
  return { state, progress: parseAeroProgress(raw.progress), error, url };
}
