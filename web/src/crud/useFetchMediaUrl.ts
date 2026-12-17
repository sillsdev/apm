import { useEffect, useReducer } from 'react';
import { useGlobal, useGetGlobal } from '../context/useGlobal';
import { isElectron } from '../../api-variable';
import { remoteIdGuid, remoteId } from '../crud';
import { dataPath, PathType } from '../utils/dataPath';
import { mediaLocalUrl } from './mediaLocalUrl';
import { ISharedStrings, MediaFileD } from '../model';
import { infoMsg, logError, Severity } from '../utils';
import { NoOfflineFile } from '../utils/mediaErrorMessage';
import { useFetchUrlNow } from './useFetchUrlNow';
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
}
export const mediaClean: IMediaState = {
  status: MediaSt.IDLE,
  error: null,
  url: '',
  id: '',
  remoteId: '',
  cancelled: false,
};

/** `retries` changes when a failed media is requested again, to refetch it. */
interface IFetchState extends IMediaState {
  retries: number;
}

type Action =
  | { type: MediaSt.PENDING; payload: IMediaState } // mediaId
  | { type: MediaSt.FETCHED; payload: string } // temporary url
  | { type: MediaSt.ERROR; payload: string }
  | { type: MediaSt.IDLE; payload: undefined };

const stateReducer = (state: IFetchState, action: Action): IFetchState => {
  switch (action?.type) {
    case MediaSt.PENDING:
      return {
        ...mediaClean,
        ...action.payload,
        status: MediaSt.PENDING,
        error: '',
        retries:
          state.status === MediaSt.ERROR ? state.retries + 1 : state.retries,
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
      return { ...mediaClean, status: MediaSt.IDLE, retries: state.retries };

    default:
      return state;
  }
};

export interface IFetchMediaProps {
  id: string;
}

export const useFetchMediaUrl = (reporter?: any) => {
  const [state, dispatch] = useReducer(stateReducer, {
    ...mediaClean,
    retries: 0,
  });
  const [memory] = useGlobal('memory');

  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const getGlobal = useGetGlobal();
  const fetchUrl = useFetchUrlNow();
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
            const path = await dataPath(
              mediaLocalUrl(mediarec, memory),
              PathType.MEDIA
            );
            // dataPath returns a path for a local url even if the file is gone
            const foundLocal =
              !path.startsWith('http') && (await ipc?.exists(path));
            if (cancelled()) return;
            if (foundLocal) {
              const payload = await safeURL(path);
              if (cancelled()) return;
              dispatch({ payload, type: MediaSt.FETCHED });
              return;
            }
            // Without a remote id, the server has no copy to fall back to
            if (getGlobal('offline') || !state.remoteId) {
              dispatch({ payload: NoOfflineFile, type: MediaSt.ERROR });
              return;
            }
          }
        } catch (e: any) {
          if (cancelled()) return;
          // we don't have it in our keymap?
          logError(Severity.error, reporter, infoMsg(e, ''));
          dispatch({ payload: e.message, type: MediaSt.ERROR });
        }
      }
      if (cancelled()) return;
      try {
        fetchUrl({ id: state.remoteId, cancelled }).then((url) => {
          if (url === ts.expiredToken) {
            dispatch({
              payload: ts.expiredToken,
              type: MediaSt.ERROR,
            });
            return;
          }
          if (url)
            safeURL(url).then((path) => {
              dispatch({
                payload: path,
                type: MediaSt.FETCHED,
              });
            });
          else if (cancelled()) return;
          else
            dispatch({
              payload: 'no url',
              type: MediaSt.ERROR,
            });
        });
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
  }, [state.id, state.retries]);

  const fetchMediaUrl = (props: IFetchMediaProps) => {
    let { id } = props;
    if (!id) {
      dispatch({ payload: undefined, type: MediaSt.IDLE });
      return;
    }
    const remoteId = remId(id);
    id = guidId(id);
    dispatch({
      payload: { ...mediaClean, id, remoteId },
      type: MediaSt.PENDING,
    });
  };

  return { fetchMediaUrl, safeURL, mediaState: state };
};

export default useFetchMediaUrl;
