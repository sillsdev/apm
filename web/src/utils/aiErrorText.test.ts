import { describe, it, expect } from '@jest/globals';
import { AxiosError } from 'axios';
import { IWsAudioPlayerStrings } from '../model';
import { aiErrorText } from './aiErrorText';
import {
  aeroErrorCode,
  AudioAiTaskError,
  AudioAiTimeoutError,
} from './audioAiError';

const t = {
  aiErrorNoAudio: 'no audio',
  aiErrorNotFound: 'not found',
  aiErrorServer: 'server',
  aiErrorTaskFailed: 'task failed',
  aiErrorTimeout: 'timeout',
  aiErrorUnavailable: 'unavailable',
  aiErrorValidation: 'validation',
} as IWsAudioPlayerStrings;

const httpError = (status: number, data?: unknown) =>
  new AxiosError('failed', 'ERR_BAD_RESPONSE', undefined, undefined, {
    status,
    data,
  } as never);

describe('aeroErrorCode', () => {
  it('reads the code the API sends', () => {
    expect(
      aeroErrorCode(
        httpError(404, { code: 'NOT_FOUND', message: 'Task not found' })
      )
    ).toBe('NOT_FOUND');
  });

  it('treats a 503 without a code as unavailable', () => {
    expect(aeroErrorCode(httpError(503, 'busy'))).toBe('SERVICE_UNAVAILABLE');
  });

  it('knows failed tasks and timeouts', () => {
    expect(aeroErrorCode(new AudioAiTaskError('TASK_FAILED', 'x'))).toBe(
      'TASK_FAILED'
    );
    expect(aeroErrorCode(new AudioAiTimeoutError())).toBe('TIMEOUT');
  });

  it('has no code for other errors', () => {
    expect(aeroErrorCode(new Error('x'))).toBeUndefined();
    expect(aeroErrorCode(httpError(500, 'plain text'))).toBeUndefined();
  });
});

describe('aiErrorText', () => {
  it.each([
    ['NOT_FOUND', 'not found'],
    ['VALIDATION_ERROR', 'validation'],
    ['INTERNAL_ERROR', 'server'],
    ['SERVICE_UNAVAILABLE', 'unavailable'],
    ['TASK_FAILED', 'task failed'],
    ['NO_AUDIO', 'no audio'],
    ['TIMEOUT', 'timeout'],
    ['HTTP_502', 'server'],
  ])('maps %s', (code, text) => {
    expect(aiErrorText(code, t)).toBe(text);
  });

  it('has nothing to say without a code', () => {
    expect(aiErrorText(undefined, t)).toBeUndefined();
  });
});
