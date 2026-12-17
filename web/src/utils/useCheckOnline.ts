import { useGetGlobal, useGlobal } from '../context/useGlobal';
import * as actions from '../store';
import Axios from 'axios';
import JSONAPISource from '@orbit/jsonapi';
import {
  API_CONFIG,
  isElectron,
  OrbitNetworkErrorRetries,
} from '../../api-variable';
import { useDispatch } from 'react-redux';
import { LocalKey } from '../utils';
import Bugsnag from '@bugsnag/js';
import { orbitReset } from '../crud/orbitReset';
import { markNeedItfSyncOnDisconnect } from './needItfSync';
import { startItfOnReconnect } from './itfReconnectRun';
import { isRemoteQueueHeldUntilReconnect } from './remoteQueueHold';

export function Online(doCheck: boolean, cb: (result: boolean) => void): void {
  const opts = {
    timeout: 10000,
  };

  //if we're electron, don't be using the internet even if it's available
  //until the user logs in or the override is true
  if (!doCheck) {
    // TT-7904: answer once. Going on to ask the server called back a second
    // time, so an offline-mode sheet save ran twice (local, then online).
    cb(false);
    return;
  }

  Axios.get(API_CONFIG.host + '/api/AmIOnline/', opts)
    .then(() => {
      cb(true);
    })
    .catch((reason) => {
      cb(reason.response !== undefined);
    });
}
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type, @typescript-eslint/no-unused-vars
export const useCheckOnline = (label: string) => {
  const dispatch = useDispatch();
  const resetOrbitError = actions.resetOrbitError;
  const getGlobal = useGetGlobal();
  const [, setConnected] = useGlobal('connected');
  const [, setOrbitRetries] = useGlobal('orbitRetries');
  const [coordinator] = useGlobal('coordinator');
  const remote = coordinator?.getSource('remote') as JSONAPISource;

  const errorReset = async () => {
    dispatch(resetOrbitError());
    await orbitReset(remote, setOrbitRetries);
    // queue.retry() can re-dispatch ORBIT_RETRY via Sources updateError; clear
    // again so a later Record remount does not re-snack (TT-7720).
    dispatch(resetOrbitError());
  };

  /** Offline→online edge: send an ITF of the offline edits when one is due
   *  (TT-7911), otherwise replay the queued edits as before. */
  const reconnect = async () => {
    if (startItfOnReconnect({ offline: Boolean(getGlobal('offline')) })) {
      dispatch(resetOrbitError());
      return;
    }
    await errorReset();
  };

  const checkOnline = (
    cb: (result: boolean) => void,
    forceCheck: boolean = false
  ): void => {
    if (!forceCheck && getGlobal('offline')) {
      localStorage.setItem(LocalKey.connected, 'false');
    }
    const statusChange = (result: boolean) => {
      localStorage.setItem(
        LocalKey.connected,
        `${result && !getGlobal('offline')}`
      );
      if (API_CONFIG.snagId !== '') {
        if (result) {
          Bugsnag.resumeSession();
        } else {
          Bugsnag.pauseSession();
        }
      }
      setConnected(result);
    };
    //console.log('Checking online status for ' + label);
    Online(forceCheck || !getGlobal('offline'), (result) => {
      // TT-7720: clear stale orbit network-error snack when AmIOnline succeeds
      // even if `connected` is already true (Pending Retry / CloudOff paths).
      // Only run full orbitReset (queue.retry) on a false→true edge — retrying
      // the queue while already online re-fires non-network failures (e.g. 403
      // on passagestatechanges) and can surface a spurious API Error 500 page.
      if (result) {
        // TT-7904: a hold taken by an offline answer that came in while the
        // reconnect was still replaying is ended here, or the queue would
        // stay held with the app connected.
        if (
          getGlobal('connected') !== result ||
          isRemoteQueueHeldUntilReconnect()
        ) {
          reconnect().finally(() => {
            statusChange(result);
          });
        } else {
          // statusChange only runs on an edge, so a 'false' written at startup
          // (AmIOnline timed out) or left from an offline session would never
          // be corrected while `connected` stays true. logErrorService reads it.
          localStorage.setItem(LocalKey.connected, `${!getGlobal('offline')}`);
          dispatch(resetOrbitError());
          setOrbitRetries(OrbitNetworkErrorRetries);
        }
      } else {
        // TT-7905: queued edits made after this drop must reach the server
        // through an ITF on the next online start.
        // TT-7904: on every offline answer, not only the first: a sheet Save
        // checks the connection before its own edit is queued, so the queue
        // can still be empty when the drop is noticed.
        markNeedItfSyncOnDisconnect({
          isElectron,
          offline: Boolean(getGlobal('offline')),
          remote,
        });
        if (getGlobal('connected') !== result) statusChange(result);
      }
      cb(result);
    });
  };
  return checkOnline;
};
