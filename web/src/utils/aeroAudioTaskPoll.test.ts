import { describe, it, expect } from '@jest/globals';
import { parseAeroAudioTaskPoll } from './aeroAudioTaskPoll';

describe('parseAeroAudioTaskPoll', () => {
  it('keeps a started task and its progress', () => {
    expect(
      parseAeroAudioTaskPoll({
        taskId: '355689ef',
        state: 'STARTED',
        progress: { completed: 0, total: 1 },
        error: null,
        message: null,
      })
    ).toEqual({
      state: 'STARTED',
      progress: { completed: 0, total: 1 },
      error: undefined,
      url: undefined,
    });
  });

  it('returns the link once the task succeeded', () => {
    const status = parseAeroAudioTaskPoll({
      state: 'success',
      progress: { completed: 1, total: 1 },
      message: 'https://s3/x.wav?sig',
    });
    expect(status.state).toBe('SUCCESS');
    expect(status.url).toBe('https://s3/x.wav?sig');
  });

  it('reads the older API: null is pending, a bare message is success', () => {
    expect(parseAeroAudioTaskPoll(null)).toEqual({ state: 'PENDING' });
    expect(parseAeroAudioTaskPoll('')).toEqual({ state: 'PENDING' });
    expect(parseAeroAudioTaskPoll({ message: 'https://s3/x.wav' })).toEqual(
      expect.objectContaining({ state: 'SUCCESS', url: 'https://s3/x.wav' })
    );
  });

  it('keeps the error text', () => {
    expect(
      parseAeroAudioTaskPoll({ state: 'RETRY', error: 'worker restarted' })
        .error
    ).toBe('worker restarted');
  });
});
