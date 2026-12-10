import { IWsAudioPlayerStrings } from '../model';
import { AeroErrorCode } from './audioAiError';

/**
 * Localized reason for an Aero error code (see `aeroErrorCode`), or undefined
 * when there is no code. Unknown codes read as an unexpected server error.
 */
export function aiErrorText(
  code: string | undefined,
  t: IWsAudioPlayerStrings
): string | undefined {
  switch (code) {
    case undefined:
      return undefined;
    case AeroErrorCode.notFound:
      return t.aiErrorNotFound;
    case AeroErrorCode.validation:
      return t.aiErrorValidation;
    case AeroErrorCode.unavailable:
      return t.aiErrorUnavailable;
    case AeroErrorCode.taskFailed:
      return t.aiErrorTaskFailed;
    case AeroErrorCode.noAudio:
      return t.aiErrorNoAudio;
    case AeroErrorCode.timeout:
      return t.aiErrorTimeout;
    default:
      return t.aiErrorServer;
  }
}
