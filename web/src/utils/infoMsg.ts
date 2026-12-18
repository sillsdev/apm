import { IApiError } from '../model';
import { ServerError } from '@orbit/jsonapi';
import { Severity } from './logErrorService';
import { IAxiosStatus } from '../store/AxiosStatus';
import { getHttpStatus } from './httpError';

export const infoMsg = (e: Error, info: string): IApiError => {
  return { ...e, name: info + e.name } as IApiError;
};

export const axiosError = (e: IAxiosStatus): Error =>
  ({
    name: e.statusMsg,
    message: `${e.errStatus}: ${e.errMsg}`,
  }) as Error;

const orbitMsg = (err: Error | IApiError | null, info: string): string => {
  if (
    err instanceof ServerError &&
    ((err.data as { errors?: { detail: string }[] } | undefined)?.errors
      ?.length ?? 0) > 0
  ) {
    return (
      info +
      ': ' +
      err.message +
      ((err.data as { errors: { detail: string }[] }).errors?.[0]?.detail || '')
    );
  }

  return info + (err ? ': ' + err.message : '');
};

export const isOrbitQueueCancelled = (ex: unknown): boolean =>
  ex instanceof Error &&
  (ex.name === 'BootstrapCancelled' ||
    /TaskQueue#clear|Processing cancelled/i.test(ex.message));

/**
 * Status for an error that never got an HTTP response (network failure, client
 * exception). Must be >= 400, because that is what opens the error dialog.
 */
export const NoHttpStatus = 999;

/** The status to show the user: blank when there was no HTTP response. */
export const httpStatusText = (status: number): string =>
  status === NoHttpStatus ? '' : status.toString();

const errorStatus = (err: unknown): number => {
  const status = getHttpStatus(err);
  return status !== undefined && status >= 400 ? status : NoHttpStatus;
};

export const orbitErr = (
  err: Error | IApiError | null,
  info: string
): IApiError =>
  ({
    ...err,
    message: orbitMsg(err, info),
    response: { status: errorStatus(err) },
  }) as IApiError;

export const orbitInfo = (err: Error | null, info: string): IApiError =>
  ({
    ...err,
    message: orbitMsg(err, info),
    response: { status: Severity.info },
  }) as IApiError;

export const orbitRetry = (err: Error | null, info: string): IApiError =>
  ({
    ...err,
    message: orbitMsg(err, info),
    response: { status: Severity.retry },
  }) as IApiError;
