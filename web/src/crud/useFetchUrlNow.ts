import { useContext } from 'react';

import { isElectron } from '../../api-variable';
import { TokenContext } from '../context/TokenProvider';

import { tryDownload } from '../utils/tryDownload';
import { isUnauthorized } from '../utils/httpError';
import { useSelector, shallowEqual } from 'react-redux';
import { ISharedStrings, MediaFileD } from '../model';
import { useGlobal } from '../context/useGlobal';
import { RecordKeyMap } from '@orbit/records';
import { remoteIdGuid } from './remoteId';
import { findRecord } from './tryFindRecord';
import { mediaLocalUrl } from './mediaLocalUrl';
import { sharedSelector } from '../selector';
import { errStatus } from '../store/AxiosStatus';
import { axiosGet } from '../utils/axios';
import { AxiosError } from 'axios';

export interface IFetchNowProps {
  id: string;
  cancelled: () => boolean;
  noDownload?: boolean;
}
export const useFetchUrlNow = () => {
  const [memory] = useGlobal('memory');
  const accessToken = useContext(TokenContext)?.state?.accessToken ?? null;
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);

  const fetchUrl = async (props: IFetchNowProps): Promise<string> => {
    const { id, cancelled, noDownload } = props;
    try {
      const strings = (await axiosGet(
        `mediafiles/${id}/fileurl`,
        undefined,
        accessToken
      )) as { data: { attributes: { 'audio-url': string } } };
      const attr: any = strings.data.attributes;
      if (!attr || cancelled()) return '';
      const audioUrl = attr['audio-url'] as string;
      if (isElectron && !noDownload) {
        // save it under the name playback and the missing-files scan look for
        const rec = memory
          ? (findRecord(
              memory,
              'mediafile',
              remoteIdGuid('mediafile', id, memory.keyMap as RecordKeyMap) ?? id
            ) as MediaFileD | undefined) // findRecord is untyped; the table is mediafile
          : undefined;
        const downloaded = await tryDownload(
          audioUrl,
          rec ? mediaLocalUrl(rec, memory) : undefined
        );
        return downloaded.ok ? downloaded.path : audioUrl;
      } else return audioUrl;
    } catch (errorResult: unknown) {
      const error = errorResult as { errStatus: number } & AxiosError;
      if (isUnauthorized(error)) return ts.expiredToken;
      if (errStatus(error).errMsg.includes('transient')) {
        return await fetchUrl(props);
      } else throw error;
    }
  };

  return fetchUrl;
};
