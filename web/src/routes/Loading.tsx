import { useState, useEffect, useContext, useRef } from 'react';
import Axios from 'axios';
import { useGlobal, useGetGlobal } from '../context/useGlobal';
import { TokenContext } from '../context/TokenProvider';
import { shallowEqual } from 'react-redux';
import {
  IState,
  IToken,
  IMainStrings,
  Invitation,
  User,
  InvitationD,
  IApiError,
  UserD,
} from '../model';
import { Box, SxProps } from '@mui/material';
import * as action from '../store';
import Memory from '@orbit/memory';
import JSONAPISource from '@orbit/jsonapi';
import IndexedDBSource from '@orbit/indexeddb';
import {
  uiLang,
  uiLangDev,
  localeDefault,
  localUserKey,
  LocalKey,
  currentDateTime,
  forceLogin,
  useMyNavigate,
  useDataChanges,
  isOrbitQueueCancelled,
  orbitErr,
  orbitInfo,
  withNetworkRetry,
} from '../utils';
import {
  isUnauthorized,
  isFetchNetworkError,
  isRetryableError,
} from '../utils/httpError';
import {
  related,
  GetUser,
  LoadData,
  remoteIdGuid,
  usePlan,
  useLoadProjectData,
  SetUserLanguage,
  useOfflineSetup,
  useRole,
  AcceptInvitation,
  useProjectType,
  findRecord,
} from '../crud';
import { useSnackBar } from '../hoc/SnackBar';
import {
  API_CONFIG,
  isElectron,
  OrbitNetworkErrorRetries,
} from '../../api-variable';
import AppLayout from '../components/App/AppLayout';
import { useOfflnProjRead } from '../crud/useOfflnProjRead';
import ImportTab from '../components/ImportTab';
import { jwtDecode } from 'jwt-decode';
import { ApmSplash } from '../components/ApmSplash';
import { Button } from '../control';
import { RecordKeyMap } from '@orbit/records';
import { useSelector } from 'react-redux';
import { mainSelector } from '../selector';
import { useDispatch } from 'react-redux';

const centerProps = { display: 'flex', justifyContent: 'center' } as SxProps;

export function Loading() {
  const orbitFetchResults = useSelector(
    (state: IState) => state.orbit.fetchResults
  );
  const orbitErrorMsg = useSelector((state: IState) => state.orbit.message);
  const t: IMainStrings = useSelector(mainSelector, shallowEqual);
  const dispatch = useDispatch();
  const fetchLocalization = () => dispatch(action.fetchLocalization() as any);
  const setLanguage = (lang: string) =>
    dispatch(action.setLanguage(lang) as any);
  const fetchOrbitData = (props: action.IFetchOrbitData) =>
    dispatch(action.fetchOrbitData(props) as any);
  const setExpireAt = (expireAt: number) =>
    dispatch(action.setExpireAt(expireAt) as any);
  const doOrbitError = (error: IApiError) =>
    dispatch(action.doOrbitError(error) as any);
  const orbitComplete = () => dispatch(action.orbitComplete() as any);
  const [coordinator] = useGlobal('coordinator');
  const memory = coordinator?.getSource('memory') as Memory;
  const backup = coordinator?.getSource('backup') as IndexedDBSource;
  const remote = coordinator?.getSource('remote') as JSONAPISource;
  const [offline] = useGlobal('offline'); //verified this is not used in a function 2/18/25
  const [fingerprint] = useGlobal('fingerprint');
  const [user, setUser] = useGlobal('user');
  const [, setOrbitRetries] = useGlobal('orbitRetries'); //verified this is not used in a function 2/18/25
  const [, setRemoteBusy] = useGlobal('remoteBusy');
  const [errorReporter] = useGlobal('errorReporter');
  const [, setProjectsLoaded] = useGlobal('projectsLoaded');
  const [loadComplete, setLoadComplete] = useGlobal('loadComplete');
  const [isDeveloper] = useGlobal('developer');
  const [, setOrganization] = useGlobal('organization');
  const { setMyOrgRole } = useRole();
  const [, setProject] = useGlobal('project');
  const tokenCtx = useContext(TokenContext);
  const { accessToken, profile, authenticated } = tokenCtx.state;
  const [uiLanguages] = useState(isDeveloper ? uiLangDev : uiLang);
  const [, setCompleted] = useGlobal('progress');
  const { showMessage } = useSnackBar();
  const navigate = useMyNavigate();
  const getOfflineProject = useOfflnProjRead();
  const { getPlan } = usePlan();
  const [importOpen, setImportOpen] = useState(false);
  const [doSync, setDoSync] = useState(false);
  const [syncComplete, setSyncComplete] = useState(false);
  const [, setBusy] = useGlobal('importexportBusy');
  const offlineSetup = useOfflineSetup();
  const LoadProjData = useLoadProjectData();
  const { setProjectType } = useProjectType();
  const [, setPlan] = useGlobal('plan');
  const [view, setView] = useState('');
  const [inviteError, setInviteError] = useState('');
  // Sources() runs once per login, so anything passed by value would be frozen
  // at that moment. Hand it a getter over a ref instead, so orbit's messages
  // follow a runtime language switch (docs/ai/localization.md).
  const tRef = useRef(t);
  tRef.current = t;
  const mounted = useRef(0);
  const authFailureHandled = useRef(false);
  const getGlobal = useGetGlobal();
  const forceDataChanges = useDataChanges();
  const { expiresAt } = tokenCtx.state;

  const handleAuthFailure = () => {
    // invalidateOnlineSession() now calls forceLogin() itself; guard against
    // calling it twice since on web it triggers an actual page redirect.
    localStorage.removeItem(LocalKey.goingOnline);
    setCompleted(0);
    setRemoteBusy(false);
    setUser('');
    setOrbitRetries(OrbitNetworkErrorRetries);
    const alreadyInvalidated = tokenCtx.state.expiresAt === -1;
    if (!alreadyInvalidated) {
      tokenCtx.state.invalidateOnlineSession();
    }
    if (isElectron) {
      navigate('/access/online');
    }
  };

  //remote is passed in because it wasn't always available in global
  const InviteUser = async (newremote: JSONAPISource, userEmail: string) => {
    const inviteId = localStorage.getItem('inviteId');
    let inviteErr = '';

    //filter will be passed to api which will lowercase the email before comparison
    const allinvites: InvitationD[] = (await newremote.query((q) =>
      q.findRecords('invitation').filter(
        { attribute: 'email', value: userEmail.toLowerCase() }
        // { attribute: 'accepted', value: false }  //went from AND to OR between attributes :/
      )
    )) as any;
    allinvites
      .filter((i) => !i.attributes.accepted)
      .forEach(async (invitation) => {
        await AcceptInvitation(newremote, invitation);
      });

    if (inviteId) {
      const invite = allinvites.find((i) => i.id === inviteId);
      if (!invite) {
        try {
          //ARGH...this ignores the id and just gets them all...
          const thisinvite: Invitation[] = (
            (await newremote.query((q) =>
              q.findRecord({ type: 'invitation', id: inviteId })
            )) as Invitation[]
          ).filter((i) => i.keys?.remoteId === inviteId);
          if (
            (thisinvite[0] as InvitationD).attributes.email.toLowerCase() !==
            userEmail.toLowerCase()
          ) {
            /* they must have logged in with another email */
            inviteErr = t.inviteError;
          }
        } catch {
          //it's either deleted, or I don't have access to it
          //check if my paratext email is linked
          if (!(await checkAlternateParatextEmail(inviteId))) {
            inviteErr = t.deletedInvitation;
          }
        }
      }
      if (inviteErr !== '') {
        setInviteError(inviteErr);
        localStorage.setItem('inviteError', inviteErr);
        showMessage(inviteErr);
      } else {
        localStorage.removeItem('inviteId');
      }
    }
  };

  const checkAlternateParatextEmail = async (inviteId: string) => {
    try {
      const response = await Axios.get(
        API_CONFIG.host + '/api/paratext/useremail/' + inviteId,
        {
          headers: {
            Authorization: 'Bearer ' + accessToken,
          },
        }
      );
      if (response.data === inviteId) return true;
    } catch {
      return false;
    }
  };
  useEffect(() => {
    if (mounted.current > 0) return;
    if (!offline && (!accessToken || !authenticated())) return;
    mounted.current += 1;
    if (!offline) {
      const decodedToken = jwtDecode(accessToken || '') as IToken;
      setExpireAt(decodedToken.exp);
    }
    setLanguage(localeDefault(isDeveloper));
    localStorage.removeItem('inviteError');
    fetchLocalization();
    fetchOrbitData({
      coordinator,
      tokenCtx,
      fingerprint,
      errorReporter,
      setUser,
      setProjectsLoaded,
      setOrbitRetries,
      getOfflineProject,
      offlineSetup,
      showMessage,
      forceDataChanges,
      getStrings: () => tRef.current,
    });
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [accessToken, offline]);

  useEffect(() => {
    if (orbitFetchResults) {
      //fetchOrbitData is complete

      //set user language
      SetUserLanguage(memory, user, setLanguage);

      if (orbitFetchResults?.syncBuffer || orbitFetchResults?.syncReport) {
        setImportOpen(true);
        setDoSync(true);
      } else {
        setSyncComplete(true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orbitFetchResults, memory, user]);

  useEffect(() => {
    if (!importOpen && doSync) {
      //import dialog has been closed
      setDoSync(false);
      setSyncComplete(true);
      setBusy(false);
    }
  }, [doSync, importOpen, setBusy]);

  const getGotoUrl = () => {
    const fromUrl =
      localStorage.getItem(LocalKey.deeplink) ??
      localStorage.getItem(localUserKey(LocalKey.url));

    if (fromUrl) {
      localStorage.removeItem(LocalKey.deeplink);
      return fromUrl;
    }
    return null;
  };
  const loadDone = (projectId: string, planId: string) => {
    const projRec = findRecord(memory, 'project', projectId);
    if (projRec) {
      setProject(projectId);
      const orgId = related(projRec, 'organization') as string;
      setOrganization(orgId);
      localStorage.setItem(localUserKey(LocalKey.team), orgId);
      setMyOrgRole(orgId);
      setProjectType(projectId);
      setPlan(planId);
    }
  };

  const LoadComplete = () => {
    setCompleted(100);
    setLoadComplete(true);
    orbitComplete();
    //state inviteError not set yet...so use this
    if (localStorage.getItem('inviteError')) {
      return;
    }
    // Sources.tsx only refreshes the user's own profile fields from the
    // server when !offline (see its "Activating remote for user" block) —
    // when genuinely offline (e.g. right after "Go Offline" relaunches),
    // memory only has whatever the local backup restored, which isn't
    // guaranteed to include givenName/timezone/locale even for a real,
    // already-completed profile. Checking completeness against unverified
    // local data here incorrectly bounced a returning offline user to
    // /createProfile instead of resuming where they left off.
    if (!getGlobal('offline')) {
      const user = localStorage.getItem(LocalKey.userId) as string;
      const userRec: User = GetUser(memory, user);
      if (
        !userRec?.attributes?.givenName ||
        !userRec?.attributes?.timezone ||
        !userRec?.attributes?.locale ||
        !uiLanguages.includes(userRec?.attributes?.locale)
      ) {
        setView('/createProfile');
        return;
      }
    }
    let fromUrl = getGotoUrl();
    let waitToNavigate = false;
    if (fromUrl && !/^\/plan|^\/detail/.test(fromUrl)) fromUrl = null;
    if (fromUrl) {
      const m = /^\/[workplandetail]+\/([0-9a-f-]+)\/?([0-9a-f-]*)/.exec(
        fromUrl
      );
      if (m) {
        const planId =
          remoteIdGuid(
            'plan',
            m[1] as string,
            memory?.keyMap as RecordKeyMap
          ) || m[1];
        const planRec = getPlan(planId || '');
        if (getGlobal('offline')) {
          const oProjRec = planRec && getOfflineProject(planRec);
          if (!oProjRec?.attributes?.offlineAvailable) fromUrl = null;
          if (fromUrl) {
            const projectId = related(planRec, 'project') as string | null;
            if (projectId) {
              loadDone(projectId, planId || '');
            }
          }
        } else {
          const projectId = related(planRec, 'project') as string | null;
          if (projectId) {
            waitToNavigate = true;
            LoadProjData(projectId, () => {
              if (
                fromUrl?.startsWith('/detail/') &&
                !remoteIdGuid(
                  'passage',
                  m[2] as string,
                  memory?.keyMap as RecordKeyMap
                )
              ) {
                fromUrl = `/plan/${m[1]}/0`;
              }
              loadDone(projectId, planId || '');
              // replace so /loading is removed from history — otherwise a
              // back-traversal (Electron/OS back gesture, mouse button) returns
              // here and re-runs the whole bootstrap, discarding in-memory work
              // such as an unsaved recording. /loading is transient; you should
              // never be able to navigate back into it.
              navigate(fromUrl || '/team', { replace: true });
            });
          }
        }
      }
    }
    // replace: see note above — /loading must not remain in the history stack.
    if (!waitToNavigate) navigate(fromUrl || '/team', { replace: true });
  };

  useEffect(() => {
    const finishRemoteLoad = () => {
      const tokData = profile || { sub: '' };
      localStorage.removeItem(LocalKey.goingOnline);
      withNetworkRetry(() =>
        remote.query((q) =>
          q
            .findRecords('user')
            .filter({ attribute: 'auth0Id', value: tokData.sub })
        )
      )
        .then((result) => {
          let users: UserD[] = result as any;
          if (!Array.isArray(users)) users = [users];
          const user = users[0];
          InviteUser(
            remote,
            user?.attributes?.email?.toLowerCase() || 'neverhere'
          ).then(() => {
            setCompleted(10);
            LoadData(
              coordinator,
              setCompleted,
              doOrbitError,
              t.loadDataOffline,
              setOrbitRetries
            ).then((ok) => {
              if (ok) LoadComplete();
            });
          });
        })
        .catch((ex: unknown) => {
          const apiEx = ex as IApiError;
          if (isUnauthorized(ex)) {
            handleAuthFailure();
            return;
          }
          if (isOrbitQueueCancelled(ex)) return;
          if (isRetryableError(ex)) {
            setOrbitRetries(OrbitNetworkErrorRetries - 1);
            if (isFetchNetworkError(ex)) {
              doOrbitError(orbitInfo(null, t.loadDataOffline));
              return;
            }
          }
          if (apiEx?.response?.status != null) {
            doOrbitError(apiEx);
          } else {
            doOrbitError(
              orbitErr(ex instanceof Error ? ex : null, 'fetch user')
            );
          }
        });
    };
    const processBackup = async () => {
      //sync was either not needed, or is done
      if (syncComplete && orbitFetchResults && !orbitErrorMsg) {
        if (orbitFetchResults.goRemote) {
          localStorage.setItem(localUserKey(LocalKey.time), currentDateTime());
          if (isElectron) finishRemoteLoad();
          else {
            await backup?.reset();
            await backup?.cache.openDB();
            setProjectsLoaded([]);
            finishRemoteLoad();
          }
        } else {
          LoadComplete();
        }
      }
    };
    processBackup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncComplete, orbitFetchResults, orbitErrorMsg]);
  const continueWithCurrentUser = () => {
    localStorage.removeItem('inviteError');
    localStorage.removeItem('inviteId');
    LoadComplete();
  };

  const logoutAndTryAgain = () => {
    forceLogin();
    setView('/logout');
  };

  useEffect(() => {
    if (orbitErrorMsg) {
      setRemoteBusy(false);
      setCompleted(0);
    }
  }, [orbitErrorMsg, setCompleted, setRemoteBusy]);

  useEffect(() => {
    if ((expiresAt ?? 0) > 0) {
      authFailureHandled.current = false;
    }
  }, [expiresAt]);

  useEffect(() => {
    if (
      !offline &&
      expiresAt === -1 &&
      !authFailureHandled.current &&
      isElectron
    ) {
      authFailureHandled.current = true;
      handleAuthFailure();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline, expiresAt]);

  if (view !== '') navigate(view);

  return (
    <AppLayout>
      <Box sx={centerProps}>
        <ApmSplash
          message={inviteError || orbitErrorMsg || undefined}
          component={
            <>
              {orbitErrorMsg && (
                <Box sx={centerProps}>
                  <Button id="loadErrLogout" onClick={logoutAndTryAgain}>
                    {t.logout}
                  </Button>
                </Box>
              )}
              {loadComplete && inviteError && (
                <Box sx={centerProps}>
                  <Button
                    id="errCont"
                    color="primary"
                    onClick={continueWithCurrentUser}
                  >
                    {t.continueCurrentUser}
                  </Button>
                  <Button id="errLogout" onClick={logoutAndTryAgain}>
                    {t.logout}
                  </Button>
                </Box>
              )}
              {importOpen && (
                <ImportTab
                  syncBuffer={orbitFetchResults?.syncBuffer}
                  syncFile={orbitFetchResults?.syncFile}
                  // TT-7913: the startup queue ITF's report, shown only when
                  // no snapshot ITF follows (that one shows its own).
                  // TT-7904: web shows it too (a web start's catch-up ITF).
                  report={
                    orbitFetchResults?.syncBuffer
                      ? undefined
                      : orbitFetchResults?.syncReport
                  }
                  isOpen={importOpen}
                  onOpen={setImportOpen}
                  offerPtf={false}
                />
              )}
            </>
          }
        />
      </Box>
    </AppLayout>
  );
}

export default Loading;
