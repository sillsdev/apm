import { HttpStatusCode, isAxiosError } from 'axios';

export enum AudioAiErrorCode {
  offline = 'offline',
  noToken = 'noToken',
  canceled = 'canceled',
}

/** `code` is how callers tell these apart. `message` is not user-facing text. */
export class AudioAiError extends Error {
  readonly code: AudioAiErrorCode;

  constructor(code: AudioAiErrorCode) {
    super('AudioAiError');
    this.name = 'AudioAiError';
    this.code = code;
  }
}

/** The result didn't arrive within the poll limit. Kept as its own class so
 * callers can record the time taken (TT-6276) while still reporting it as a
 * failure; the message stays the one users and Bugsnag already see. */
export class AudioAiTimeoutError extends Error {
  constructor() {
    super('AI result timed out');
    this.name = 'AudioAiTimeoutError';
  }
}

/** Aero reported the task itself failed (state FAILURE in the poll). */
export class AudioAiTaskError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AudioAiTaskError';
    this.code = code;
  }
}

/** Codes the API sends in `{ code, message }` for a failed Aero call, plus ours. */
export const AeroErrorCode = {
  notFound: 'NOT_FOUND',
  validation: 'VALIDATION_ERROR',
  internal: 'INTERNAL_ERROR',
  unavailable: 'SERVICE_UNAVAILABLE',
  taskFailed: 'TASK_FAILED',
  noAudio: 'NO_AUDIO',
  timeout: 'TIMEOUT',
} as const;

/** The Aero error code behind a failed AI request, if there is one. */
export function aeroErrorCode(err: unknown): string | undefined {
  if (err instanceof AudioAiTaskError) return err.code;
  if (err instanceof AudioAiTimeoutError) return AeroErrorCode.timeout;
  if (isAxiosError(err)) {
    const data = err.response?.data as { code?: unknown } | undefined;
    if (data && typeof data === 'object' && typeof data.code === 'string')
      return data.code || undefined;
    if (err.response?.status === HttpStatusCode.ServiceUnavailable)
      return AeroErrorCode.unavailable;
  }
  return undefined;
}
