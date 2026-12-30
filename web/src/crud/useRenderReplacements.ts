import type { RefObject } from 'react';

import { useGlobal } from '../context/useGlobal';
import { MediaFileD } from '../model';
import { Replacement } from '../model/replacement';
import { blobToBase64 } from '../utils';
import { toWav } from '../utils/audioUtils';
import { extensionFromAudioContentType } from '../utils/mimeTypes';
import {
  AudioAiFunc,
  type AiTask,
  type IRequestAudio,
  useAudioAi,
} from '../utils/useAudioAi';
import { storedInfillingTask, useInfillingTaskSave } from './infillingTask';
import { findRecord } from './tryFindRecord';

interface IRequestRendering {
  /** The audio the replacements go into. */
  source: Blob;
  replacements: Replacement[];
  /** Runs once the server accepts the job. */
  onAccepted: () => Promise<void>;
}

/** The replacements as the rendering job takes them. */
const buildReplacementPayloads = (reps: Replacement[]) =>
  Promise.all(
    reps.map(async (r) => {
      const format = extensionFromAudioContentType(r.audio.type) ?? 'wav';
      const dataUrl = (await blobToBase64(r.audio)) as string;
      return {
        start: r.selection.start,
        end: r.selection.end,
        audio_format: format,
        audio_base64: dataUrl.split(',')[1],
      };
    })
  );

const settle =
  (
    resolve: (rendering: File) => void,
    reject: (err: Error) => void
  ): IRequestAudio['cb'] =>
  (result) =>
    result instanceof File ? resolve(result) : reject(result);

/**
 * Returns methods that run the Replace (AI) job for a recording and resolve
 * the rendered audio. The job is saved on the recording while it runs. Setting
 * `cancelRef` stops the wait; the job keeps running on the server.
 */
export const useRenderReplacements = (
  mediaId: string,
  cancelRef: RefObject<boolean>
) => {
  const [memory] = useGlobal('memory');
  const { requestAudioAi, resumeAudioAi } = useAudioAi();
  const saveInfillingTask = useInfillingTaskSave();

  const savedJob = () =>
    storedInfillingTask(
      findRecord(memory, 'mediafile', mediaId) as MediaFileD | undefined
    );

  const clearJob = () => saveInfillingTask(mediaId, undefined);

  const requestRendering = async ({
    source,
    replacements,
    onAccepted,
  }: IRequestRendering) => {
    // The Aero tool doesn't seem to support Opus-encoded OGG, so it always gets WAV.
    const wav = await toWav(source);
    // Uploads share one S3 folder, so a fixed name would collide across users.
    const file = new File([wav], `${crypto.randomUUID()}.wav`, {
      type: 'audio/wav',
    });
    const payload = {
      fileUrl: file.name,
      replacements: JSON.stringify(
        await buildReplacementPayloads(replacements)
      ),
    };
    return new Promise<File>((resolve, reject) => {
      requestAudioAi({
        func: AudioAiFunc.infillingReplace,
        cancelRef,
        file,
        payload,
        cb: settle(resolve, reject),
        onStarted: async (taskId) => {
          await onAccepted();
          await saveInfillingTask(mediaId, { taskId, startedAt: Date.now() });
        },
      }).catch(reject);
    });
  };

  const resumeRendering = (job: AiTask) =>
    new Promise<File>((resolve, reject) => {
      resumeAudioAi({
        func: AudioAiFunc.infillingReplace,
        cancelRef,
        cb: settle(resolve, reject),
        ...job,
      });
    });

  return { savedJob, clearJob, requestRendering, resumeRendering };
};
