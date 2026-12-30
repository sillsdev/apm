import { useGlobal, useGetGlobal } from '../context/useGlobal';

import logError, { Severity } from './logErrorService';
import { axiosDelete, axiosGet, axiosPost } from './axios';
import { AxiosResponse, HttpStatusCode } from 'axios';
import { uploadFile } from '../store/upload/actions';
import { useContext, useRef } from 'react';
import { TokenContext } from '../context/TokenProvider';
import { isRetryableError } from './httpError';
import { loadBlobAsync } from './loadBlob';
import { toError } from './toError';
import { MediaFileAttributes } from '../model/mediafile';
import { runWithUploadRetries } from '../store/upload/uploadRetry';
import {
  AudioAiError,
  AudioAiErrorCode,
  AudioAiTimeoutError,
} from './audioAiError';

interface fileTask {
  taskId: string;
  cb: IRequestAudio['cb'];
  cancelRef: React.RefObject<boolean>;
  emptyResultPolls: number;
  pollStartedAt: number;
  /** GET poll in flight — skip until it returns. */
  polling?: boolean;
  /** Poll returned a URL; hold off further ticks until loadBlobAsync finishes. */
  validating?: boolean;
}
const timerDelay = 10000; //10 seconds
/** S3 URL returned but body still empty — stop after this many poll ticks. */
const MAX_EMPTY_S3_RESULT_POLLS = 3;
export const S3_POLL_MAX_WAIT_MS = 10 * 60 * 1000;

export enum AudioAiFunc {
  noiseRemoval = 'noiseremoval',
  voiceConversion = 'voiceconversion',
  infillingReplace = 'infilling',
}
export interface IRequestAudio {
  func: AudioAiFunc;
  cancelRef: React.RefObject<boolean>;
  file: File;
  /** Body posted to `aero/{func}/fromfile`; the upload is stored as `file.name`. */
  payload: Record<string, unknown>;
  cb: (file: File | Error) => void;
  /** Called with the job's id once the server accepts the job. If it rejects, `cb` gets the error. */
  onStarted?: (taskId: string) => void | Promise<void>;
}

/** A job running on the server, and when it started. */
export interface AiTask {
  taskId: string;
  startedAt: number;
}

export type IResumeAudio = Pick<IRequestAudio, 'func' | 'cancelRef' | 'cb'> &
  AiTask;

interface AudioAIResult {
  requestAudioAi: (p: IRequestAudio) => Promise<void>;
  /** Checks on a job started earlier until its result arrives. */
  resumeAudioAi: (p: IResumeAudio) => void;
}

export const useAudioAi = (): AudioAIResult => {
  const [errorReporter] = useGlobal('errorReporter');
  const returnAsS3List = useRef<fileTask[]>([]);
  const taskTimer = useRef<NodeJS.Timeout | undefined>(undefined);
  const token = useContext(TokenContext)?.state?.accessToken ?? null;
  const getGlobal = useGetGlobal();
  const cancelled = new AudioAiError(AudioAiErrorCode.canceled);

  const cleanupTimer = (): void => {
    if (returnAsS3List.current.length === 0 && taskTimer.current) {
      clearInterval(taskTimer.current);
      taskTimer.current = undefined;
    }
  };

  const cleanupS3 = (job: fileTask): void => {
    const i = returnAsS3List.current.indexOf(job);
    if (i >= 0) returnAsS3List.current.splice(i, 1);
    cleanupTimer();
  };

  const noteEmptyS3Result = (task: fileTask): void => {
    task.emptyResultPolls += 1;
    if (task.emptyResultPolls >= MAX_EMPTY_S3_RESULT_POLLS)
      throw new Error('AI result file empty ' + task.taskId);
  };

  const pastTimeLimit = (task: fileTask): boolean =>
    Date.now() - task.pollStartedAt > S3_POLL_MAX_WAIT_MS;

  const checkAsS3 = async (
    func: AudioAiFunc,
    task: fileTask
  ): Promise<File | undefined> => {
    task.polling = true;
    let result: unknown;
    try {
      result = await axiosGet(`aero/${func}/s3/${task.taskId}`);
    } finally {
      task.polling = false;
    }
    const response = result as unknown as { message: string };
    if (response?.message) {
      task.validating = true;
      try {
        const b = await loadBlobAsync(response.message);
        if (!b?.size) {
          noteEmptyS3Result(task);
          return undefined;
        }
        cleanupS3(task);
        const audioBase = response.message.split('?')[0] as string;
        deleteS3File(audioBase.split('/').pop() as string);
        return new File([b], task.taskId + '.wav', { type: 'audio/wav' });
      } finally {
        if (returnAsS3List.current.indexOf(task) >= 0) task.validating = false;
      }
    }
    // Checked after asking: the job may have finished while the page was closed.
    if (pastTimeLimit(task)) throw new AudioAiTimeoutError();
    return undefined;
  };

  const checkTasks = (func: AudioAiFunc): void => {
    returnAsS3List.current.forEach(async (filetask) => {
      if (filetask.polling || filetask.validating) return;
      try {
        if (!filetask.cancelRef.current) {
          const file = await checkAsS3(func, filetask);
          if (file) {
            filetask.cb(file);
          }
        } else {
          filetask.cb(cancelled);
          cleanupS3(filetask);
        }
      } catch (err: unknown) {
        const error = toError(err);
        // A dropped connection doesn't stop the job, so check again next tick.
        if (isRetryableError(error) && !pastTimeLimit(filetask)) return;
        logError(Severity.error, errorReporter, error);
        filetask.cb(error);
        cleanupS3(filetask);
      }
    });
  };

  const launchTimer = (func: AudioAiFunc): void => {
    taskTimer.current = setInterval(() => {
      checkTasks(func);
    }, timerDelay);
  };

  /** Check on `task` every tick until its result arrives. */
  const track = (
    func: AudioAiFunc,
    cb: IRequestAudio['cb'],
    cancelRef: React.RefObject<boolean>,
    { taskId, startedAt }: AiTask
  ): void => {
    returnAsS3List.current.push({
      taskId,
      cb,
      cancelRef,
      emptyResultPolls: 0,
      pollStartedAt: startedAt,
    });
    if (!taskTimer.current) launchTimer(func);
  };

  const deleteS3File = (filename: string): void => {
    if (token)
      axiosDelete(`S3Files/AI/${filename}`, token).catch((err) =>
        logError(Severity.error, errorReporter, err)
      );
  };

  const requestAudioAi = async ({
    func,
    cancelRef,
    file,
    payload,
    cb,
    onStarted,
  }: IRequestAudio): Promise<void> => {
    if (getGlobal('offline') || !getGlobal('connected')) {
      cb(new AudioAiError(AudioAiErrorCode.offline));
      return;
    }
    if (!token) {
      cb(new AudioAiError(AudioAiErrorCode.noToken));
      return;
    }
    // The audio goes to S3 first: the service doesn't take it in the request.
    let putUrl: string;
    try {
      putUrl = (await axiosGet(
        `S3Files/put/AI/${file.name}/wav`,
        undefined,
        token
      )) as string;
    } catch (err) {
      cb(err as Error);
      return;
    }
    runWithUploadRetries(async () => {
      const status = await uploadFile(
        {
          id: 0,
          audioUrl: putUrl,
          contentType: 'audio/wav',
        } as MediaFileAttributes & { id: number },
        file,
        errorReporter
      );
      if (status.statusNum !== 0) {
        throw new Error(status.statusText || 'upload failed');
      }
    })
      .then(() => {
        if (!cancelRef.current)
          axiosPost(`aero/${func}/fromfile`, payload)
            .then(async (nrresponse) => {
              const response = nrresponse as AxiosResponse;
              if (response.status === HttpStatusCode.Ok) {
                const taskId = response.data ?? '';
                await onStarted?.(taskId);
                track(func, cb, cancelRef, { taskId, startedAt: Date.now() });
              } else cb(new Error(response.statusText));
            })
            .catch((err) => {
              logError(Severity.error, errorReporter, err);
              cb(err as Error);
            });
        else deleteS3File(file.name);
      })
      .catch((err: unknown) => {
        const rej = err as { statusText?: string };
        const error = new Error(rej.statusText ?? 'upload failed');
        logError(Severity.error, errorReporter, error);
        cb(error);
      });
  };

  const resumeAudioAi = ({
    func,
    cancelRef,
    cb,
    ...task
  }: IResumeAudio): void => {
    if (getGlobal('offline') || !getGlobal('connected')) {
      cb(new AudioAiError(AudioAiErrorCode.offline));
      return;
    }
    // startedAt keeps the time limit counting from when the job began.
    track(func, cb, cancelRef, task);
    // Check right away: the job may have finished while the page was closed.
    checkTasks(func);
  };

  return { requestAudioAi, resumeAudioAi };
};
