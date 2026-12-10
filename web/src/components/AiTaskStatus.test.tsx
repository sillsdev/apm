import { describe, it, expect } from '@jest/globals';
import { IWsAudioPlayerStrings } from '../model';
import { aiTaskStateLabel } from './AiTaskStatus';

const t = {
  aiTaskBusy: 'busy',
  aiTaskPending: 'waiting',
  aiTaskStarted: 'processing',
  aiTaskSuccess: 'getting result',
} as IWsAudioPlayerStrings;

describe('aiTaskStateLabel', () => {
  it.each([
    ['PENDING', 'waiting'],
    ['started', 'processing'],
    ['SUCCESS', 'getting result'],
    ['BUSY', 'busy'],
    ['RETRY', 'waiting'],
    [undefined, 'waiting'],
  ])('labels %s', (state, label) => {
    expect(aiTaskStateLabel(state, t)).toBe(label);
  });
});
