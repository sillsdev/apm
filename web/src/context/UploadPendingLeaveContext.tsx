import { isItfReconnectBusy } from '../utils/itfReconnectRun';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { isElectron } from '../../api-variable';
import {
  UploadPendingLeaveDialog,
  type UploadPendingLeavePhase,
  type UploadPendingLeaveReason,
} from '../components/Team/UploadPendingLeaveDialog';
import { useUploadPendingBlobUpload } from '../crud/useUploadPendingBlobUpload';
import { AlertSeverity, useSnackBar } from '../hoc/SnackBar';
import { mediaTabSelector } from '../selector';
import {
  drainUploadPending,
  waitForProjectDrainLock,
} from '../store/upload/drainUploadPending';
import { needsUploadPendingLeaveGate } from '../store/upload/uploadPendingLeaveGate';
import {
  discardUploadPendingForProject,
  listUploadPendingEntries,
} from '../store/upload/uploadPendingBlobs';
import { infoMsg } from '../utils/infoMsg';
import { LocalKey, localUserKey } from '../utils/localUserKey';
import { logError, Severity } from '../utils/logErrorService';
import { useGlobal } from './useGlobal';
import { useItfReconnectLeave } from './itfReconnectLeave';

export interface GuardLeaveArgs {
  /** The project being opened; omit when logging out. */
  enteringProjectId?: string;
  reason: Exclude<UploadPendingLeaveReason, 'afterSwitch'>;
  /** Runs once the user has uploaded, discarded, or had nothing pending. */
  proceed: () => void;
}

type LeaveRequest = {
  leavingProjectId: string;
  reason: UploadPendingLeaveReason;
  proceed: () => void;
};

/** `busy`: uploading or discarding; `failed`: Upload all left takes behind. */
type GateStatus = 'idle' | 'busy' | 'failed';

type GateState =
  | { phase: 'closed' }
  | {
      phase: UploadPendingLeavePhase;
      request: LeaveRequest;
      status: GateStatus;
    };

const CLOSED: GateState = { phase: 'closed' };

const openGate = (request: LeaveRequest): GateState => ({
  phase: 'prompt',
  request,
  status: 'idle',
});

/** Without a provider (tests, desktop shells) leaving is never gated. */
const UploadPendingLeaveContext = createContext<(args: GuardLeaveArgs) => void>(
  (args) => args.proceed()
);

/** Runs `proceed` now, or after the web Upload Pending leave gate settles. */
export const useUploadPendingLeave = () =>
  useContext(UploadPendingLeaveContext);

const lastProjectKey = () => localUserKey(LocalKey.uploadPendingProject);

/** Web Upload Pending leave gate (ADR 0017); desktop no-op. Above the routes,
 * it keeps the last project per user: Team home clears `project` first, and a
 * deep link or reload skips the gate (it then asks about the previous one). */
export function UploadPendingLeaveProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const t = useSelector(mediaTabSelector, shallowEqual);
  const { showMessage } = useSnackBar();
  const [reporter] = useGlobal('errorReporter');
  const [project] = useGlobal('project');
  const [connected] = useGlobal('connected');
  const [offline] = useGlobal('offline');
  const uploadOne = useUploadPendingBlobUpload();
  const guardItfLeave = useItfReconnectLeave();
  const [gate, setGate] = useState<GateState>(CLOSED);

  const logGateError = useCallback(
    (err: unknown, what: string) =>
      logError(Severity.error, reporter, infoMsg(err as Error, what)),
    [reporter]
  );

  /** Never rejects: a failed read counts as nothing pending, so the user can go. */
  const countPending = useCallback(
    async (projectId: string): Promise<number> => {
      if (!projectId) return 0;
      try {
        return (await listUploadPendingEntries(projectId)).length;
      } catch (err: unknown) {
        // Nothing is discarded; the blobs upload when the project is opened again.
        logGateError(err, 'Upload Pending leave gate read failed');
        return 0;
      }
    },
    [logGateError]
  );

  // Remember the open project, and catch projects opened around the gate.
  useEffect(() => {
    if (isElectron || !project) return;
    const previous = localStorage.getItem(lastProjectKey()) ?? '';
    localStorage.setItem(lastProjectKey(), project);
    if (!previous || previous === project) return;
    countPending(previous)
      .then((pendingCount) => {
        if (pendingCount === 0) return;
        setGate((current) =>
          current.phase === 'closed'
            ? openGate({
                leavingProjectId: previous,
                reason: 'afterSwitch',
                // Already in the new project; closing the dialog is all.
                proceed: () => undefined,
              })
            : current
        );
      })
      .catch((err: unknown) =>
        logGateError(err, 'Upload Pending after-switch check failed')
      );
  }, [project, countPending, logGateError]);

  const guardUploadPendingLeave = useCallback(
    (args: GuardLeaveArgs) => {
      if (isElectron) {
        args.proceed();
        return;
      }
      const leavingProjectId =
        project || localStorage.getItem(lastProjectKey()) || '';
      countPending(leavingProjectId)
        .then((pendingCount) => {
          if (
            !needsUploadPendingLeaveGate({
              leavingProjectId,
              enteringProjectId: args.enteringProjectId,
              pendingCount,
            })
          ) {
            args.proceed();
            return;
          }
          setGate(
            openGate({
              leavingProjectId,
              reason: args.reason,
              proceed: args.proceed,
            })
          );
        })
        .catch((err: unknown) =>
          logGateError(err, 'Upload Pending leave gate failed')
        );
    },
    [project, countPending, logGateError]
  );

  // TT-7911: a reconnect ITF still sending offline changes holds the leave
  // first; the Upload Pending prompt (web) follows once it has finished.
  const guardLeave = useCallback(
    (args: GuardLeaveArgs) =>
      guardItfLeave(() => guardUploadPendingLeave(args)),
    [guardItfLeave, guardUploadPendingLeave]
  );

  /** Settles the request: closes the dialog, then lets the user leave. */
  const finish = (request: LeaveRequest) => {
    setGate(CLOSED);
    request.proceed();
  };

  const showUploadFailed = () =>
    setGate((current) =>
      current.phase === 'prompt' ? { ...current, status: 'failed' } : current
    );

  const handleUploadAll = () => {
    if (gate.phase !== 'prompt' || gate.status === 'busy') return;
    const { request } = gate;
    setGate({ ...gate, status: 'busy' });
    const leaving = request.leavingProjectId;
    // TT-7904: after any drain of this project in this or another tab, not
    // beside it. A user's Upload all includes parked takes.
    waitForProjectDrainLock(leaving, async () => {
      const entries = await listUploadPendingEntries(leaving);
      let done = 0;
      const pass = await drainUploadPending(
        entries,
        async (e) => {
          const result = await uploadOne(e);
          if (result === 'done') done += 1;
          return result;
        },
        // TT-7913: not a take a catch-up ITF is carrying.
        isItfReconnectBusy
      );
      // Judged by what each upload returned, not by counting the store: a
      // take is marked Cloud-backed only after its upload has reported done,
      // so the store still lists it here (TT-7904).
      return !pass.stopped && done === entries.length;
    })
      .then((allSent) => (allSent ? finish(request) : showUploadFailed()))
      .catch((err: unknown) => {
        logGateError(err, 'Upload Pending leave drain failed');
        showUploadFailed();
      });
  };

  const handleContinueWithoutUpload = () => {
    if (gate.phase !== 'prompt' || gate.status === 'busy') return;
    setGate({ ...gate, phase: 'warn' });
  };

  const handleConfirmDiscard = () => {
    if (gate.phase !== 'warn' || gate.status === 'busy') return;
    const { request } = gate;
    setGate({ ...gate, status: 'busy' });
    discardUploadPendingForProject(request.leavingProjectId)
      .then(() => finish(request))
      .catch((err: unknown) => {
        logGateError(err, 'Upload Pending discard failed');
        showMessage(t.pendingUploadDiscardFailed, AlertSeverity.Error);
        setGate((current) =>
          current.phase === 'warn' ? { ...current, status: 'idle' } : current
        );
      });
  };

  const handleCancel = () => setGate(CLOSED);

  return (
    <UploadPendingLeaveContext.Provider value={guardLeave}>
      {children}
      {gate.phase !== 'closed' && (
        <UploadPendingLeaveDialog
          phase={gate.phase}
          reason={gate.request.reason}
          busy={gate.status === 'busy'}
          canUpload={connected && !offline}
          uploadFailed={gate.status === 'failed'}
          onUploadAll={handleUploadAll}
          onContinueWithoutUpload={handleContinueWithoutUpload}
          onConfirmDiscard={handleConfirmDiscard}
          onCancel={handleCancel}
        />
      )}
    </UploadPendingLeaveContext.Provider>
  );
}
