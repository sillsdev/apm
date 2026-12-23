import { useCallback, useEffect, useReducer, useRef } from 'react';
import { useGlobal, useGetGlobal } from '../context/useGlobal';
import { isElectron } from '../../api-variable';
import { remoteIdGuid, remoteId } from '../crud';
import { dataPath, PathType } from '../utils/dataPath';
import { mediaLocalUrl } from './mediaLocalUrl';
import { ISharedStrings, MediaFileD } from '../model';
import { infoMsg, logError, Severity } from '../utils';
import { useFetchUrlNow } from './useFetchUrlNow';
import { saveStreamedMedia } from './saveStreamedMedia';
import { storableMediaTarget } from './storableMediaTarget';
import { findLocalMediaBlob } from './findLocalMediaBlob';
import { localMediaBlobIds } from './localMediaBlobIds';
import { isLocalMediaPath } from '../utils/localMediaPath';
import { RecordKeyMap } from '@orbit/records';
import { shallowEqual, useSelector } from 'react-redux';
import { sharedSelector } from '../selector';
import { MainAPI } from '@model/main-api';
const ipc = window?.api as MainAPI;
// See: https://www.smashingmagazine.com/2020/07/custom-react-hook-fetch-cache-data/

export enum MediaSt {
  IDLE,
  PENDING,
  FETCHED,
  ERROR,
}

export interface IMediaState {
  status: MediaSt;
  error: null | string;
  url: string; // temporary url
  id: string; // media id
  remoteId: string;
  cancelled: boolean;
  /** Web: play the cloud url while it downloads; see saveStreamedCopy. */
  stream?: boolean;
}
export const mediaClean: IMediaState = {
  status: MediaSt.IDLE,
  error: null,
  url: '',
  id: '',
  remoteId: '',
  cancelled: false,
};

type Action =
  | { type: MediaSt.PENDING; payload: IMediaState } // mediaId
  | { type: MediaSt.FETCHED; payload: string } // temporary url
  | { type: MediaSt.ERROR; payload: string }
  | { type: MediaSt.IDLE; payload: undefined };

const stateReducer = (state: IMediaState, action: Action): IMediaState => {
  switch (action?.type) {
    case MediaSt.PENDING:
      return {
        ...mediaClean,
        ...action.payload,
        status: MediaSt.PENDING,
        error: '',
      };
    case MediaSt.FETCHED:
      return {
        ...state,
        status: MediaSt.FETCHED,
        url: action.payload,
      };
    case MediaSt.ERROR:
      return {
        ...state,
        status: MediaSt.ERROR,
        error: action.payload + ' ' + state.id,
      };
    case MediaSt.IDLE:
      return { ...mediaClean, status: MediaSt.IDLE };

    default:
      return state;
  }
};

export interface IFetchMediaProps {
  id: string;
  stream?: boolean;
}

/** A streamed take whose device copy is not saved yet. */
interface IStreamedTake {
  id: string;
  saveCopy: () => Promise<boolean>;
  /** Plays the saved copy only while this take is still the request. */
  playCopy: () => Promise<boolean>;
}

export const useFetchMediaUrl = (reporter?: any) => {
  const [state, dispatch] = useReducer(stateReducer, mediaClean);
  const [memory] = useGlobal('memory');

  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const getGlobal = useGetGlobal();
  const fetchUrl = useFetchUrlNow();
  // Not state: nothing renders from it, and saveStreamedCopy must stay stable.
  const streamedTake = useRef<IStreamedTake | undefined>(undefined);
  const safeURL = async (path: string) => {
    if (!path.startsWith('http')) {
      // recommended for tighter security but doesn't work between web and electron
      // const blob = isElectron ? await loadBlobAsync(path) : undefined;
      // if (blob) {
      //   return URL.createObjectURL(blob);
      // }
      const start = (await ipc?.isWindows()) ? 8 : 7;
      const url = new URL(`file://${path}`).toString().slice(start);
      return `file://${url}`;
    }
    return path;
  };
  const guidId = (id: string) => {
    return !isNaN(Number(id))
      ? (remoteIdGuid(
          'mediafile',
          id,
          memory?.keyMap as RecordKeyMap
        ) as string)
      : id;
  };

  const remId = (id: string) => {
    return isNaN(Number(id))
      ? (remoteId('mediafile', id, memory?.keyMap as RecordKeyMap) as string)
      : id;
  };

  useEffect(() => {
    let cancelRequest = false;
    if (!state.id) return;

    const cancelled = () => {
      if (cancelRequest) {
        // setting to idle here clears the fetched url when component refreshed
        // dispatch({ payload: undefined, type: MediaSt.IDLE });
        return true;
      }
      return false;
    };

    /** Plays this device's Local Media Blob; true once there is nothing left to do. */
    const playLocalBlob = async (): Promise<boolean> => {
      const blob = await findLocalMediaBlob(
        localMediaBlobIds(memory, state.id),
        reporter
      );
      if (cancelled()) return true;
      if (!blob) return false;
      dispatch({ payload: URL.createObjectURL(blob), type: MediaSt.FETCHED });
      return true;
    };

    const fetchData = async () => {
      if (isElectron) {
        try {
          if (cancelled()) return;
          const mediarec = memory.cache.query((q) =>
            q.findRecord({
              type: 'mediafile',
              id: state.id,
            })
          ) as MediaFileD;
          if (mediarec && mediarec.attributes) {
            if (cancelled()) return;
            const local = { localname: '' };
            const path = await dataPath(
              mediaLocalUrl(mediarec, memory),
              PathType.MEDIA,
              local
            );
            const foundLocal = local.localname === path;
            if (foundLocal || getGlobal('offline')) {
              if (!path.startsWith('http')) {
                if (cancelled()) return;
                dispatch({
                  payload: await safeURL(path),
                  type: MediaSt.FETCHED,
                });
                return;
              } else if (getGlobal('offline')) {
                dispatch({
                  payload: 'no offline file',
                  type: MediaSt.ERROR,
                });
                return;
              }
            }
          }
        } catch (e: any) {
          if (cancelled()) return;
          // we don't have it in our keymap?
          logError(Severity.error, reporter, infoMsg(e, ''));
          dispatch({ payload: e.message, type: MediaSt.ERROR });
        }
      } else {
        // Web local-first read (ADR 0016/0017): play the Local Media Blob when
        // this device has one; else fetchUrl downloads cloud→IDB (lazy) and we
        // play that blob, or fall through to the cloud url.
        if (await playLocalBlob()) return;
      }
      if (cancelled()) return;
      try {
        const url = await fetchUrl({
          id: state.remoteId,
          cancelled,
          ...(state.stream && { stream: true }),
        });
        if (url === ts.expiredToken) {
          dispatch({
            payload: ts.expiredToken,
            type: MediaSt.ERROR,
          });
          return;
        }
        if (cancelled()) return;
        if (url && isLocalMediaPath(url) && !isElectron) {
          if (await playLocalBlob()) return;
        }
        // A local path whose blob vanished (evicted meanwhile) is not a url.
        if (!url || isLocalMediaPath(url)) {
          dispatch({ payload: 'no url', type: MediaSt.ERROR });
          return;
        }
        const path = await safeURL(url);
        if (cancelled()) return;
        // The target is fixed now: the user may have left the project by
        // the time playback stops and the copy is saved.
        const target =
          state.stream && !isElectron
            ? storableMediaTarget(state.id, memory, getGlobal('project'))
            : undefined;
        if (target) {
          streamedTake.current = {
            id: target.mediafileId,
            saveCopy: async () =>
              (
                await saveStreamedMedia({
                  ...target,
                  audioUrl: url,
                  blobIds: localMediaBlobIds(memory, target.mediafileId),
                  reporter,
                })
              ).ok,
            playCopy: playLocalBlob,
          };
        }
        dispatch({ payload: path, type: MediaSt.FETCHED });
      } catch (e: any) {
        if (cancelled()) return;
        logError(Severity.error, reporter, infoMsg(e, 'media fetch failure'));
        dispatch({ payload: e.message, type: MediaSt.ERROR });
      }
    };

    fetchData();

    return function cleanup() {
      cancelRequest = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.id]);

  // This hook made the blob: url, so it revokes it on change or unmount. Some
  // consumers revoke too (a second revoke is a no-op); others (MediaDisplay,
  // usePassagePlayback) don't, so this one must.
  useEffect(() => {
    const url = state.url;
    if (!url.startsWith('blob:')) return;
    return () => URL.revokeObjectURL(url);
  }, [state.url]);

  /** Call once playback ends or stops (not on pause: the swap to the device
   *  copy restarts the take). Saving during playback would share a slow link
   *  with the stream. Later calls do nothing until the next stream. */
  const saveStreamedCopy = useCallback(() => {
    const take = streamedTake.current;
    if (!take) return;
    streamedTake.current = undefined;
    take
      .saveCopy()
      .then((saved) => (saved ? take.playCopy() : false))
      .catch((err: unknown) =>
        logError(
          Severity.error,
          reporter,
          `Streamed media save failed for ${take.id}: ${String(err)}`
        )
      );
  }, [reporter]);

  const fetchMediaUrl = (props: IFetchMediaProps) => {
    const { stream } = props;
    let { id } = props;
    if (!id) {
      dispatch({ payload: undefined, type: MediaSt.IDLE });
      return;
    }
    const remoteId = remId(id);
    id = guidId(id);
    dispatch({
      payload: { ...mediaClean, id, remoteId, ...(stream && { stream }) },
      type: MediaSt.PENDING,
    });
  };

  return { fetchMediaUrl, safeURL, saveStreamedCopy, mediaState: state };
};

export default useFetchMediaUrl;
