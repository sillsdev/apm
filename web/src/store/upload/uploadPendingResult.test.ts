import { classifyUploadFailure } from './uploadPendingResult';

describe('classifyUploadFailure (TT-7904)', () => {
  it.each([400, 403, 404, 409, 410, 413, 415, 422])(
    'parks a take the server refused with %i',
    (status) => expect(classifyUploadFailure(status)).toBe('permanent')
  );

  it.each([401, 408, 429, 500, 502, 503, 504, 418])(
    'retries later after %i',
    (status) => expect(classifyUploadFailure(status)).toBe('transient')
  );

  it('retries later when no response arrived', () => {
    expect(classifyUploadFailure(undefined)).toBe('transient');
  });
});
