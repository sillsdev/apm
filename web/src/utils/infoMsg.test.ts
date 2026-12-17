// logErrorService imports the utils barrel, which fails to parse under ts-jest.
jest.mock('./logErrorService', () => ({
  Severity: { info: 0, error: 1, retry: 2 },
}));

import { ClientError, NetworkError, ServerError } from '@orbit/jsonapi';
import { httpStatusText, NoHttpStatus, orbitErr } from './infoMsg';

const withStatus = <T extends ClientError | ServerError>(
  err: T,
  status: number
): T => Object.assign(err, { response: { status } as Response });

describe('orbitErr status', () => {
  it('keeps the status of a rejected request', () => {
    const err = withStatus(new ClientError('Forbidden'), 403);
    const result = orbitErr(err, 'Unable to complete "save"');
    expect(result.response.status).toBe(403);
    expect(result.message).toContain('Forbidden');
  });

  it('keeps the status of a server failure', () => {
    const err = withStatus(new ServerError('Bad Gateway'), 502);
    expect(orbitErr(err, 'x').response.status).toBe(502);
  });

  it.each([
    ['network failure', new NetworkError('Failed to fetch')],
    ['client exception', new TypeError('x is undefined')],
    ['missing error', null],
  ])('does not claim an HTTP status for a %s', (_name, err) => {
    const { status } = orbitErr(err, 'x').response;
    expect(status).toBe(NoHttpStatus);
    // the error dialog only opens for a status of 400 or more
    expect(status).toBeGreaterThanOrEqual(400);
    expect(httpStatusText(status)).toBe('');
  });

  it('shows a real status as is', () => {
    expect(httpStatusText(403)).toBe('403');
  });
});
