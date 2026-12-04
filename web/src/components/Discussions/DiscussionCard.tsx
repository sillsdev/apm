import { useEffect, useContext, useMemo, useRef, useState } from 'react';
import { useGlobal } from '../../context/useGlobal';
import {
  Box,
  BoxProps,
  Card,
  CardContent,
  CardProps,
  Chip,
  IconButton,
  IconButtonProps,
  styled,
  SxProps,
  TextField,
  Typography,
} from '@mui/material';
import Confirm from '../AlertDialog';
import {
  Discussion,
  DiscussionD,
  Comment,
  CommentD,
  IDiscussionCardStrings,
  MediaFile,
  ISharedStrings,
  ArtifactCategory,
  Section,
  Plan,
  Passage,
  OrganizationD,
  MediaFileD,
} from '../../model';
import ResolveIcon from '@mui/icons-material/Check';
import HideIcon from '@mui/icons-material/ArrowDropUp';
import ShowIcon from '@mui/icons-material/ArrowDropDown';
import LocationIcon from '@mui/icons-material/LocationSearching';
import { shallowEqual } from 'react-redux';
import {
  isPersonalTeam,
  PermissionName,
  related,
  usePermissions,
  useRole,
} from '../../crud';
import { computeCommentVisibleString } from '../../crud/computeCommentVisible';
import { remoteId } from '../../crud/remoteId';
import { RecordKeyMap } from '@orbit/records';
import CommentCard from './CommentCard';
import ReplyCard from './ReplyCard';
import UserAvatar from '../UserAvatar';
import DiscussionMenu from './DiscussionMenu';
import {
  AddRecord,
  ReplaceRelatedRecord,
  UpdateRecord,
  UpdateRelatedRecord,
} from '../../model/baseModel';
import {
  ArtifactCategoryType,
  useArtifactCategory,
} from '../../crud/useArtifactCategory';
import { Button, LightTooltip, StageReport } from '../../control';
import { PassageDetailContext } from '../../context/PassageDetailContext';
import {
  removeExtension,
  startEnd,
  useWaitForRemoteQueue,
  waitForIt,
} from '../../utils';
import { useOrgWorkflowSteps } from '../../crud/useOrgWorkflowSteps';
import { NewDiscussionToolId, NewCommentToolId } from './DiscussionList';
import { SaveInfo, UnsavedContext } from '../../context/UnsavedContext';
import GroupAvatar from '../GroupAvatar';
import GroupOrUserAssignment from '../../control/GroupOrUserAssignment';
import { usePeerGroups } from '../Peers/usePeerGroups';
import { OldVernVersion } from '../../control/OldVernVersion';
import { useSelector } from 'react-redux';
import { discussionCardSelector, sharedSelector } from '../../selector';
import { CommentEditor } from './CommentEditor';
import { useSaveComment } from '../../crud/useSaveComment';
import { useRecordComment } from './useRecordComment';
import {
  audioCommentPendingRestore,
  startAudioCommentSave,
} from './startAudioCommentSave';
import BigDialog from '../../hoc/BigDialog';
import { DiscussionMove } from './DiscussionMove';
import { useOrbitData } from '../../hoc/useOrbitData';
import { RecordOperation, RecordTransformBuilder } from '@orbit/records';
import { useGroupOrUser } from '../../crud/useGroupOrUser';
import SelectArtifactCategory from '../../components/Sheet/SelectArtifactCategory';
import { ArtCatScr } from '../../components/Sheet/ArtCatScr';
import {
  discussionCardTopicItemProps,
  discussionCardTopicProps,
} from './discussionCardTopicStyles';

const DiscussionCardRoot = styled(Box)<BoxProps>(() => ({
  width: '100%',
  display: 'flex',
  '& .MuiTypography-root': {
    cursor: 'default ',
  },
  '& .MuiChip-root': {
    backgroundColor: 'lightgrey',
  },
}));

const EditContainer = styled(Box)<BoxProps>(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  flexGrow: 1,
  width: '100%',
  // TODO cleanup when we move to the new Discussions design. Fields come from shared components with their own margins and widths, so we even them out here.
  // Can we instead do some standardization of the field component styling.
  gap: theme.spacing(1),
  '& .MuiFormControl-root, & .MuiAutocomplete-root': {
    margin: 0,
    width: '100%',
    maxWidth: 'none',
  },
  '& .MuiFormHelperText-root': { color: theme.palette.text.primary },
  // Space the comment field from the Record button below it
  '& #commentedit': { gap: theme.spacing(1) },
}));

// see: https://mui.com/material-ui/customization/how-to-customize/
interface StyledCardProps extends CardProps {
  resolved?: boolean;
  highlight?: boolean;
}
const StyledCard = styled(Card, {
  shouldForwardProp: (prop) => prop !== 'resolved' && prop !== 'highlight',
})<StyledCardProps>(({ resolved, highlight, theme }) => ({
  ...(resolved
    ? {
        margin: theme.spacing(1),
        backgroundColor: 'grey',
        flexGrow: 1,
      }
    : highlight
      ? {
          margin: theme.spacing(1),
          backgroundColor: theme.palette.secondary.light,
          flexGrow: 1,
        }
      : {
          margin: theme.spacing(1),
          backgroundColor: '#39a0da',
          flexGrow: 1,
        }),
}));

const SmallButton = styled(IconButton)<IconButtonProps>(({ theme }) => ({
  width: theme.spacing(3),
  height: theme.spacing(3),
  color: theme.palette.background.paper,
}));

const titleProps = {
  display: 'flex',
  flexDirection: 'row',
  justifyContent: 'space-between',
  flexGrow: 1,
  flexShrink: 1,
  width: '100%',
  minWidth: 0,
} as SxProps;
const titleCtrlProps = { display: 'flex', flexDirection: 'row' } as SxProps;
const cardFlowProps = {
  px: 2,
  bgColor: 'background.paper',
  display: 'flex',
  width: '100%',
  boxSizing: 'border-box',
  flexGrow: 1,
  flexDirection: 'column',
} as SxProps;
const lightButton = { color: 'background.paper' } as SxProps;

interface IProps {
  id: string;
  discussion: DiscussionD;
  collapsed: boolean;
  showStep: boolean;
  showReference: boolean;
  onAddComplete?: (id: string) => void;
  requestHighlight: string;
  refreshList: () => void;
}

export const DiscussionRegion = (discussion: Discussion) => {
  return startEnd(discussion.attributes?.subject);
};

export const DiscussionCard = (props: IProps) => {
  const {
    id,
    discussion,
    collapsed,
    showStep,
    showReference,
    onAddComplete,
    requestHighlight,
    refreshList,
  } = props;
  const comments = useOrbitData<CommentD[]>('comment');
  const mediafiles = useOrbitData<MediaFileD[]>('mediafile');
  const passages = useOrbitData<Passage[]>('passage');
  const sections = useOrbitData<Section[]>('section');
  const plans = useOrbitData<Plan[]>('plan');
  const artifactcategorys =
    useOrbitData<ArtifactCategory[]>('artifactcategory');
  const teams = useOrbitData<OrganizationD[]>('organization');
  const t: IDiscussionCardStrings = useSelector(
    discussionCardSelector,
    shallowEqual
  );
  const tdcs = t;
  const ts: ISharedStrings = useSelector(sharedSelector, shallowEqual);
  const ctx = useContext(PassageDetailContext);
  const {
    currentstep,
    playerMediafile,
    setPlayerSegments,
    currentSegment,
    handleHighlightDiscussion,
    highlightDiscussion,
    refresh,
  } = ctx.state;
  const {
    toolChanged,
    toolsChanged,
    saveCompleted,
    saveRequested,
    clearRequested,
    clearCompleted,
    startSave,
    startClear,
  } = useContext(UnsavedContext).state;
  const [user] = useGlobal('user');
  const [team] = useGlobal('organization');
  const [memory] = useGlobal('memory');
  const [offline] = useGlobal('offline'); //verified this is not used in a function 2/18/25
  const [offlineOnly] = useGlobal('offlineOnly'); //will be constant here
  const [myComments, setMyComments] = useState<CommentD[]>([]);
  const [showComments, setShowComments] = useState(true);
  const [artifactCategory, setArtifactCategory] = useState('');
  const [step, setStep] = useState('');
  const [reference, setReference] = useState('');
  const [sourceMediafile, setSourceMediafile] = useState<MediaFile>();
  const [editing, setEditing] = useState(false);
  const [confirmAction, setConfirmAction] = useState('');
  const changeRef = useRef(false);
  const [myChanged, setMyChanged] = useState(false);
  const segSavingRef = useRef(false);
  const cardSavingRef = useRef(false);
  // saveCategory() handle for the category field; called at save so a newly typed
  // category is created on submission rather than on blur.
  const categorySaveRef = useRef<(() => Promise<string>) | null>(null);
  const [showMove, setShowMove] = useState(false);
  const [moveTo, setMoveTo] = useState<string>();
  const waitForRemoteQueue = useWaitForRemoteQueue();
  const [editSubject, setEditSubject] = useState(
    discussion.attributes?.subject
  );
  const {
    permissions,
    canAccess,
    approvalStatus,
    getMentorAuthor,
    hasPermission,
  } = usePermissions();
  const { myGroups, citGroup, mentorGroup } = usePeerGroups();
  const {
    assignedGroup,
    assignedUser,
    editAssigned,
    setEditAssigned,
    setAssigned,
  } = useGroupOrUser();
  const [editCategory, setEditCategory] = useState('');
  const [editCard, setEditCard] = useState(false);
  const { localizedArtifactCategory } = useArtifactCategory();
  const { localizedWorkStepFromId } = useOrgWorkflowSteps();
  const cardRef = useRef<HTMLDivElement>(null);
  const commentText = useRef('');
  const [comment, setComment] = useState('');
  const commentMediaId = useRef<string | undefined>(undefined);
  const [canSaveRecording, setCanSaveRecording] = useState(false);
  const canSaveRecordingRef = useRef(false);
  const [hasAudioDraft, setHasAudioDraft] = useState(false);
  const [commentIsRecording, setCommentIsRecording] = useState(false);
  const { userIsAdmin } = useRole();

  useEffect(() => {
    canSaveRecordingRef.current = canSaveRecording;
  }, [canSaveRecording]);

  const CommentAuthor = (comment: CommentD) =>
    getMentorAuthor(comment.attributes.visible) ??
    related(comment, 'creatorUser') ??
    related(comment, 'lastModifiedByUser');

  const DiscussionAuthor = (discussion: DiscussionD) =>
    related(discussion, 'creatorUser') ??
    related(discussion, 'lastModifiedByUser') ??
    user;

  const canResolve: boolean = useMemo(
    () => userIsAdmin || DiscussionAuthor(discussion) === user,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [discussion, user, userIsAdmin]
  );
  const mediafileId = useMemo(() => {
    return playerMediafile?.id ?? '';
  }, [playerMediafile]);

  const myToolId: string = useMemo(() => {
    if (discussion.id) return discussion.id;
    else return NewDiscussionToolId;
  }, [discussion]);

  const saveComment = useSaveComment();

  const afterUploadCb = async (mediaId: string | undefined) => {
    commentMediaId.current = mediaId;
    if (!mediaId) {
      // Release Add/Cancel latch before saveCompleted re-renders (TT-7717).
      cardSavingRef.current = false;
      saveCompleted(NewCommentToolId, ts.NoSaveWoMedia);
    } else {
      await saveDiscussion();
      await saveMyComment();
    }
  };
  const pendingRestore = () =>
    audioCommentPendingRestore({
      discussionId: discussion.id,
      commentText: commentText.current,
      visible: computeCommentVisibleString({
        isCIT: hasPermission(PermissionName.CIT),
        isMentor: hasPermission(PermissionName.Mentor),
        authorId:
          remoteId('user', user, memory?.keyMap as RecordKeyMap) ?? user,
      }),
    });
  // Hand the discussion to whoever should answer next. Called only after one
  // of my comments saves: a permission change or list refresh is not a reply,
  // so it must not reassign the discussion (TT-7888).
  const handOffAfterMyComment = async () => {
    if (!discussion.id) return;
    const assignedToMe =
      assignedUser?.id === user ||
      myGroups.some((grp) => grp.id === assignedGroup?.id);
    if (!assignedToMe) return;
    let groupId = '';
    let userId = '';
    if (hasPermission(PermissionName.CIT) && mentorGroup) {
      groupId = mentorGroup.id; //a CIT always hands off to the mentors group
    } else if (hasPermission(PermissionName.Mentor) && citGroup) {
      groupId = citGroup.id; //a mentor always hands off to the CIT group
    } else {
      //otherwise hand back to whoever commented before me
      const previous = [...myComments]
        .sort((a, b) =>
          a.attributes.dateUpdated > b.attributes.dateUpdated ? -1 : 1
        )
        .find((c) => CommentAuthor(c) !== user);
      if (!previous) return;
      userId = CommentAuthor(previous);
    }
    if (
      groupId === (assignedGroup?.id ?? '') &&
      userId === (assignedUser?.id ?? '')
    )
      return;
    const t = new RecordTransformBuilder();
    await memory.update([
      ...UpdateRelatedRecord(t, discussion, 'group', 'group', groupId, user),
      ...UpdateRelatedRecord(t, discussion, 'user', 'user', userId, user),
    ]);
    setAssigned(groupId, userId);
  };
  const saveMyComment = async () => {
    if (discussion.id && (commentText.current || commentMediaId.current)) {
      await saveComment(
        discussion.id,
        '',
        commentText.current,
        commentMediaId.current,
        undefined
      );
      await handOffAfterMyComment();
    }
    saveCompleted(NewCommentToolId);
    commentText.current = '';
    commentMediaId.current = '';
    onAddComplete && onAddComplete(discussion.id);
    setEditing(false);
    setChanged(false);
    // reset card saving as comment saving is last thing and there are two ways to get here
    // handleSave and afterUploadCb,
    cardSavingRef.current = false;
  };

  const { passageId, fileName } = useRecordComment({
    mediafileId: mediafileId,
    commentNumber: -1,
  });

  const [changeAssignment, setChangeAssignment] = useState<
    boolean | undefined
  >();

  const handleSelect = (discussion: Discussion) => () => {
    selectDiscussion(discussion);
  };
  const handleEditCard = (val: boolean) => {
    if (val !== editCard) setEditCard(val);
  };

  const handleReset = () => {
    setEditSubject('');
    setAssigned('', '');
    setEditCategory('');
    setComment('');
    commentText.current = '';
    setHasAudioDraft(false);
    setCommentIsRecording(false);
    setMoveTo(undefined);
  };

  const isPersonal = useMemo(() => isPersonalTeam(team, teams), [teams, team]);

  useEffect(() => {
    if (canSaveRecording) {
      setChanged(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSaveRecording]);

  useEffect(() => {
    if (Boolean(onAddComplete) !== editing) {
      handleReset();
      setEditing(onAddComplete !== undefined);
    }
    if (Boolean(discussion.attributes?.subject) && !discussion.id) {
      //I'm adding but I have a subject already (target segment) so mark as changed
      setChanged(true);
    }
    setEditSubject(discussion.attributes?.subject);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentstep, discussion.id]);

  const myCommentIds = useMemo(() => {
    const myIds = myComments.map((d) => d.id);
    if (discussion.id) myIds.push(discussion.id + 'reply');
    else myIds.push(NewCommentToolId);
    return myIds;
  }, [myComments, discussion]);

  useEffect(() => {
    //if any of my comments are changed, add the discussion to the toolChanged list so DiscussionList will pick it up
    if (!changeRef.current) {
      const anyChanged = Object.keys(toolsChanged).some(
        (t) =>
          myCommentIds.includes(t) &&
          !(toolsChanged[t] as SaveInfo).clearChanged
      );
      if (anyChanged)
        if (discussion.id) toolChanged(myToolId, anyChanged);
        //new discussion and my comment changed so set myChanged also
        else setChanged(true);
      else if (!changeRef.current) saveCompleted(myToolId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolsChanged, myComments, myChanged]);

  useEffect(() => {
    if (changeAssignment === false) {
      handleSave();
      setChangeAssignment(undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changeAssignment]);

  useEffect(() => {
    if (comments) {
      setMyComments(
        comments
          .filter(
            (c) =>
              related(c, 'discussion') === discussion.id &&
              canAccess(c.attributes.visible)
          )
          .sort((a, b) =>
            a.attributes.dateCreated <= b.attributes.dateCreated ? -1 : 1
          )
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comments, discussion.id, permissions]);

  useEffect(() => {
    setAssigned(related(discussion, 'group'), related(discussion, 'user'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discussion]);

  useEffect(() => {
    if (mediafiles) {
      const u = mediafiles.filter(
        (u) => related(discussion, 'mediafile') === u.id
      );
      if (u.length > 0) setSourceMediafile(u[0]);
      else setSourceMediafile(undefined);
    }
  }, [mediafiles, discussion]);

  useEffect(() => {
    setShowComments(!collapsed && !discussion.attributes.resolved);
  }, [collapsed, discussion.attributes.resolved]);

  useEffect(() => {
    if (artifactcategorys && discussion.relationships?.artifactCategory) {
      const u = artifactcategorys.filter(
        (u) => related(discussion, 'artifactCategory') === u.id
      ) as ArtifactCategory[];
      if (u.length > 0) {
        setArtifactCategory(
          localizedArtifactCategory(
            (u[0] as ArtifactCategory).attributes.categoryname
          )
        );
        return;
      }
    }
    setArtifactCategory('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artifactcategorys, discussion]);

  useEffect(() => {
    if (showStep && discussion.relationships?.orgWorkflowStep) {
      setStep(localizedWorkStepFromId(related(discussion, 'orgWorkflowStep')));
    } else setStep('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discussion, showStep]);

  useEffect(() => {
    if (showReference && discussion.relationships?.mediafile) {
      const mediaId = related(discussion, 'mediafile');
      const mediaRec = mediafiles.find((m) => m.id === mediaId);
      const passageRec = passages.find(
        (p) => p.id === related(mediaRec, 'passage')
      );
      const sectionRec = sections.find(
        (s) => s.id === related(passageRec, 'section')
      );
      const planRec = plans.find(
        (s) => s.id === related(sectionRec, 'plan')
      ) as Plan;
      setReference(
        `${planRec?.attributes?.name || ''} ${
          sectionRec?.attributes?.sequencenum || ''
        }.${passageRec?.attributes?.sequencenum || ''} ${
          passageRec?.attributes?.reference || ''
        }`
      );
    } else setReference('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discussion, showReference]);

  function selectDiscussion(discussion: Discussion) {
    console.log('selectDiscussion not implemented', discussion);
  }

  function discussionDescription() {
    let media = '';
    if (sourceMediafile) {
      const parts = removeExtension(sourceMediafile.attributes.originalFile);
      media = parts.name;
    }
    return `${discussion.attributes?.subject} (${media})`;
  }

  const handleLocateClick = () => {
    handleHighlightDiscussion(myRegion?.start);
  };

  const handleLocate = () => {
    if (myRegion) {
      const regions = JSON.stringify([myRegion]);
      setPlayerSegments(JSON.stringify({ regions }));
    }
  };

  const handleResolveButton = () => {
    handleResolveDiscussion(true);
  };
  const handleResolveDiscussion = (resolved: boolean) => {
    discussion.attributes.resolved = resolved;
    memory.update((t) => UpdateRecord(t, discussion, user));
    refreshList();
  };
  const handleSetSegment = async () => {
    if (segSavingRef.current) return;
    segSavingRef.current = true;
    const ops: RecordOperation[] = [];
    const ops2: RecordOperation[] = [];
    const t = new RecordTransformBuilder();

    if (myRegion) {
      const subWords = editSubject.split(' ');
      const prevMedia = related(discussion, 'mediafile') as string;

      if (prevMedia !== mediafileId) {
        const newCmt = {
          type: 'comment',
          attributes: {
            commentText: `${subWords[0]} ${tdcs.earlierVersion}`,
          },
        } as Comment;
        ops2.push(...AddRecord(t, newCmt, user, memory));
        ops2.push(
          ...ReplaceRelatedRecord(
            t,
            newCmt as CommentD,
            'discussion',
            'discussion',
            discussion.id
          )
        );
        ops2.push(
          ...ReplaceRelatedRecord(
            t,
            newCmt as CommentD,
            'mediafile',
            'mediafile',
            prevMedia
          )
        );
      }
      subWords[0] = currentSegment.split(' ')[0] || '';
      discussion.attributes.subject = subWords.join(' ');
    } else {
      discussion.attributes.subject =
        currentSegment + (discussion.attributes?.subject || '');
    }
    ops.push(...UpdateRecord(t, discussion, user));
    ops.push(
      ...UpdateRelatedRecord(
        t,
        discussion,
        'mediafile',
        'mediafile',
        mediafileId,
        user
      )
    );
    await memory.update(ops);
    if (ops2.length > 0) await memory.update(ops2);
    segSavingRef.current = false;
    setTimeout(() => {
      const start = parseFloat(currentSegment.split('-')[0] || '0');
      if (!isNaN(start)) handleHighlightDiscussion(start);
    }, 2000);
  };

  const handleMove = () => {
    setShowMove(true);
  };

  const moveClose = () => {
    setShowMove(false);
  };

  const handleDoMove = (id: string) => {
    setMoveTo(id);
    setShowMove(false);
    handleDiscussionAction('edit');
    setTimeout(() => setChanged(true), 100);
  };

  const handleDiscussionAction = (what: string) => {
    if (what === 'edit') {
      setEditSubject(discussion.attributes.subject);
      setAssigned(related(discussion, 'group'), related(discussion, 'user'));
      setEditCategory(related(discussion, 'artifactCategory') || '');
      setEditing(true);
    } else if (what === 'delete') {
      setConfirmAction(what);
    } else if (what === 'resolve') {
      handleResolveDiscussion(true);
    } else if (what === 'reopen') {
      handleResolveDiscussion(false);
    } else if (what === 'set') {
      handleSetSegment();
    } else if (what === 'move') {
      handleMove();
    }
  };

  const handleDelete = () => {
    const ops: RecordOperation[] = [];
    const t = new RecordTransformBuilder();
    myComments.forEach((c) =>
      ops.push(
        t
          .removeRecord({
            type: 'comment',
            id: c.id,
          })
          .toOperation()
      )
    );
    ops.push(
      t
        .removeRecord({
          type: 'discussion',
          id: discussion.id,
        })
        .toOperation()
    );
    memory.update(ops);
  };

  const handleActionConfirmed = () => {
    if (confirmAction === 'delete') {
      handleDelete();
    }
    setConfirmAction('');
  };

  const handleActionRefused = () => {
    setConfirmAction('');
  };
  const handleToggleCollapse = () => {
    setShowComments(!showComments);
  };
  const setChanged = (changed: boolean) => {
    if (changed && !myChanged) {
      toolChanged(myToolId);
      setMyChanged(true);
      changeRef.current = true;
    } else if (!changed && myChanged) {
      saveCompleted(myToolId);
      setMyChanged(false);
      changeRef.current = false;
    }
  };
  const handleSubjectChange = (e: any) => {
    if (e.target.value !== editSubject) {
      setEditSubject(e.target.value);
      setChanged(true);
    }
  };
  const handleAssignedChange = (e: string) => {
    setEditAssigned(e);
    setChanged(true);
    setChangeAssignment(false);
  };
  const handleAssign = (e: string) => {
    if (e !== assignedGroup?.id && e !== assignedUser?.id) {
      setEditAssigned(e);
      setChanged(true);
    }
  };
  const onCategoryChange = (cat: string) => {
    if (cat !== editCategory) {
      setEditCategory(cat);
      setChanged(true);
    }
  };
  // A brand-new typed category is only committed to an id at save, so it never
  // fires onCategoryChange; mark the discussion changed so Save can enable when
  // a new category is the only edit.
  const onCategoryNewDraft = () => setChanged(true);
  const saveDiscussion = async () => {
    //we should only get here with no subject if they've clicked off the screen and then told us to save with no subject
    discussion.attributes.subject =
      editSubject.length > 0 ? editSubject : tdcs.topic;
    // Create the category now (at save) if the user typed a new one; on blur it
    // was only resolved against existing categories.
    const catId = categorySaveRef.current
      ? await categorySaveRef.current()
      : editCategory;
    const ops: RecordOperation[] = [];
    const t = new RecordTransformBuilder();
    if (!discussion.id) {
      ops.push(...AddRecord(t, discussion, user, memory));
      ops.push(
        ...UpdateRelatedRecord(
          t,
          discussion,
          'creatorUser',
          'user',
          assignedUser?.id ?? user ?? '',
          user
        )
      );
      ops.push(
        ...UpdateRelatedRecord(
          t,
          discussion,
          'mediafile',
          'mediafile',
          mediafileId,
          user
        )
      );
    } else ops.push(...UpdateRecord(t, discussion, user));
    ops.push(
      ...UpdateRelatedRecord(
        t,
        discussion,
        'orgWorkflowStep',
        'orgworkflowstep',
        moveTo ?? currentstep,
        user
      )
    );
    ops.push(
      ...UpdateRelatedRecord(
        t,
        discussion,
        'artifactCategory',
        'artifactcategory',
        catId,
        user
      ),
      ...UpdateRelatedRecord(
        t,
        discussion,
        'group',
        'group',
        assignedGroup?.id ?? '',
        user
      ),
      ...UpdateRelatedRecord(
        t,
        discussion,
        'user',
        'user',
        assignedUser?.id ?? '',
        user
      )
    );
    await memory.update(ops);
  };

  const handleSave = async () => {
    //if there is an audio comment, start the upload
    if (cardSavingRef.current || commentIsRecording) return;
    cardSavingRef.current = true;
    const hasPendingAudio =
      (canSaveRecording || hasAudioDraft) && !commentMediaId.current;
    if (hasPendingAudio) {
      const started = await startAudioCommentSave({
        isBlobReady: () => !hasAudioDraft || canSaveRecordingRef.current,
        waitForBlob: () =>
          waitForIt(
            'audio comment blob ready',
            () => canSaveRecordingRef.current,
            () => false,
            30
          ),
        discussionId: () => discussion.id,
        saveDiscussion,
        startSave: () => startSave(NewCommentToolId),
      });
      if (!started) cardSavingRef.current = false;
      //we'll do the rest in afterUpload
      return;
    } else if (mediafileId && myChanged) {
      await saveDiscussion();
    }
    setMoveTo(undefined);
    await saveMyComment();
    cardSavingRef.current = false;
  };

  const handleCancel = () => {
    if (cardSavingRef.current) return;
    cardSavingRef.current = true;
    commentText.current = '';
    commentMediaId.current = '';
    setHasAudioDraft(false);
    setCommentIsRecording(false);
    onAddComplete && onAddComplete('');
    setEditing(false);
    setChanged(false);
    setMoveTo(undefined);
    clearCompleted(myToolId);
    cardSavingRef.current = false;
  };

  const version = useMemo(() => {
    const mediafile = mediafiles.find(
      (m) => m.id === related(discussion, 'mediafile')
    ) as MediaFile;
    return mediafile?.attributes?.versionNumber || 0;
  }, [discussion, mediafiles]);

  useEffect(() => {
    if (saveRequested(myToolId) && !segSavingRef.current) {
      myCommentIds.forEach((id) => startSave(id));
      segSavingRef.current = true;
      handleSave().then(() => {
        waitForRemoteQueue('discussion save').then(() => {
          segSavingRef.current = false;
        });
      });
    } else if (clearRequested(myToolId)) {
      handleCancel();
      //if we're coming from unsavedcontext, this will be done already
      //but if we're coming from the discussion filter...we need to do it
      myCommentIds.forEach((id) => startClear(id));
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolsChanged]);

  const myRegion = useMemo(() => {
    return DiscussionRegion(discussion);
  }, [discussion]);

  // TT-7887: scroll on every locate, including a repeat locate of the same
  // region (which only bumps refresh), so the card's header comes back into
  // view even after the user scrolled the list away.
  const scrollCardIntoView = () =>
    cardRef.current?.scrollIntoView({ block: 'start' });

  useEffect(() => {
    //locate my region
    if (highlightDiscussion === undefined) {
      if (discussion.id === requestHighlight) scrollCardIntoView();
    } else if (myRegion?.start === highlightDiscussion) {
      handleLocate();
      scrollCardIntoView();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightDiscussion, myRegion?.start, refresh, requestHighlight]);

  const handleAssignedClick = () => {
    setAssigned(related(discussion, 'group'), related(discussion, 'user'));
    setChangeAssignment(!changeAssignment as boolean);
  };

  const handleTextChange = (newText: string) => {
    commentText.current = newText;
    setComment(newText);
    setChanged(true);
  };

  return (
    <DiscussionCardRoot>
      <>
        <StyledCard
          ref={cardRef}
          id={id}
          resolved={discussion.attributes.resolved}
          highlight={Boolean(
            myRegion?.start && myRegion?.start === highlightDiscussion
          )}
          onClick={handleSelect(discussion)}
        >
          <CardContent
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              color: 'primary.contrastText',
            }}
          >
            {editing ? (
              <EditContainer>
                <TextField
                  autoFocus
                  margin="dense"
                  id={`topic-${discussion.id || 'new'}`}
                  value={editSubject}
                  onChange={handleSubjectChange}
                  placeholder={t.topic}
                  required
                  fullWidth
                  disabled={!canResolve}
                />
                {!isPersonal && (
                  <Box sx={{ display: 'flex', flexDirection: 'row' }}>
                    <GroupOrUserAssignment
                      id={`group-${discussion.id}`}
                      listAdmins={true}
                      initAssignment={editAssigned}
                      onChange={handleAssign}
                      required={false}
                      label={t.assign}
                    />
                  </Box>
                )}
                <SelectArtifactCategory
                  id={`category-${discussion.id}`}
                  initCategory={editCategory ? { id: editCategory } : undefined}
                  onCategoryChange={onCategoryChange}
                  onNewDraft={onCategoryNewDraft}
                  categorySaveRef={categorySaveRef}
                  allowNew={userIsAdmin && (!offline || offlineOnly)}
                  required={false}
                  scripture={ArtCatScr.hide}
                  type={ArtifactCategoryType.Discussion}
                  disabled={!canResolve}
                />
                {onAddComplete && (
                  <CommentEditor
                    toolId={NewCommentToolId}
                    comment={commentText.current}
                    refresh={refresh}
                    setCanSaveRecording={setCanSaveRecording}
                    onAudioDraftChange={setHasAudioDraft}
                    onRecordingChange={setCommentIsRecording}
                    fileName={fileName(editSubject, '')}
                    afterUploadCb={afterUploadCb}
                    passageId={passageId}
                    onTextChange={handleTextChange}
                    cancelOnlyIfChanged={true}
                    pendingRestore={pendingRestore}
                  />
                )}
                <Box sx={{ display: 'flex', flexDirection: 'row', gap: 1 }}>
                  <Button
                    id={`ok-${discussion.id}`}
                    onClick={handleSave}
                    disabled={
                      cardSavingRef.current ||
                      segSavingRef.current ||
                      commentIsRecording ||
                      !mediafileId ||
                      editSubject === '' ||
                      !(
                        canSaveRecording ||
                        hasAudioDraft ||
                        myComments.length > 0 ||
                        comment
                      )
                    }
                  >
                    {onAddComplete
                      ? t.addComment
                      : discussion.id
                        ? ts.save
                        : t.addComment}
                  </Button>
                  <Button
                    id={`cancel-${discussion.id}`}
                    onClick={handleCancel}
                    disabled={cardSavingRef.current || segSavingRef.current}
                  >
                    {ts.cancel}
                  </Button>
                </Box>
              </EditContainer>
            ) : (
              <Box sx={titleProps}>
                <Box sx={discussionCardTopicItemProps}>
                  {myRegion &&
                    related(discussion, 'mediafile') === mediafileId && (
                      <IconButton
                        id={`locate-${discussion.id}`}
                        size="small"
                        sx={lightButton}
                        title={t.locate}
                        onClick={handleLocateClick}
                      >
                        <LocationIcon fontSize="small" />
                      </IconButton>
                    )}
                  {myRegion &&
                    related(discussion, 'mediafile') !== mediafileId && (
                      <Box sx={{ display: 'flex', alignItems: 'center' }}>
                        <OldVernVersion
                          id={discussion.id}
                          oldVernVer={version}
                          mediaId={related(discussion, 'mediafile')}
                          text={discussion.attributes?.subject}
                        />
                      </Box>
                    )}
                  <Typography
                    variant="h6"
                    component="h2"
                    sx={discussionCardTopicProps}
                    title={discussionDescription()}
                  >
                    {discussion.attributes?.subject}
                  </Typography>
                </Box>
                <Box sx={titleCtrlProps}>
                  {!isPersonal && assignedGroup && (
                    <LightTooltip title={t.changeAssignment}>
                      <IconButton
                        onClick={handleAssignedClick}
                        sx={{ p: '1px' }}
                      >
                        <GroupAvatar groupRec={assignedGroup} />
                      </IconButton>
                    </LightTooltip>
                  )}
                  {!isPersonal && assignedUser && (
                    <LightTooltip title={t.changeAssignment}>
                      <IconButton
                        onClick={handleAssignedClick}
                        sx={{ p: '1px' }}
                      >
                        <UserAvatar userRec={assignedUser} />
                      </IconButton>
                    </LightTooltip>
                  )}
                  {!isPersonal && changeAssignment && (
                    <GroupOrUserAssignment
                      id={`group-${discussion.id}`}
                      listAdmins={true}
                      initAssignment={editAssigned}
                      onChange={handleAssignedChange}
                      required={false}
                      label={t.assign}
                    />
                  )}
                  {!discussion.attributes.resolved && canResolve && (
                    <IconButton
                      id={`resolveDiscussion-${discussion.id}`}
                      sx={lightButton}
                      title={t.resolved}
                      onClick={handleResolveButton}
                    >
                      <ResolveIcon />
                    </IconButton>
                  )}
                  <DiscussionMenu
                    id={`menu-${discussion.id}`}
                    action={handleDiscussionAction}
                    resolved={discussion.attributes.resolved || false}
                    canSet={Boolean(currentSegment) && canResolve}
                    canResolve={canResolve}
                    canEdit={canResolve || !isPersonal} //can only assign
                  />
                </Box>
              </Box>
            )}

            {/* An unposted discussion draft has no comments to show or collapse yet; don't show a useless toggle */}
            {!onAddComplete && (
              <Box
                sx={{
                  width: '100%',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <SmallButton
                  id={`collapseDiscussion-${discussion.id}`}
                  title={t.collapse}
                  onClick={handleToggleCollapse}
                >
                  {showComments ? <HideIcon /> : <ShowIcon />}
                </SmallButton>
                <Typography variant="body2" component="p">
                  {t.comments.replace('{0}', myComments.length.toString())}
                </Typography>
                {artifactCategory && artifactCategory !== '' && (
                  <Chip
                    size="small"
                    label={t.category.replace('{0}', artifactCategory)}
                  />
                )}
                {step && <StageReport step={step} />}
                {reference && (
                  <Typography
                    variant="body2"
                    component="p"
                    title={reference}
                    sx={{ overflow: 'hidden' }}
                  >
                    {reference}
                  </Typography>
                )}
              </Box>
            )}
            {showComments && !onAddComplete && (
              <Box sx={cardFlowProps}>
                {myComments.map((i, j) => (
                  <CommentCard
                    key={i.id}
                    comment={i}
                    approvalStatus={approvalStatus(i.attributes?.visible)}
                    discussion={discussion}
                    commentNumber={j}
                    onEditing={handleEditCard}
                    onCommentSaved={handOffAfterMyComment}
                  />
                ))}
                {!discussion.attributes.resolved && !editCard && (
                  <ReplyCard
                    discussion={discussion}
                    commentNumber={myComments.length}
                    onCommentSaved={handOffAfterMyComment}
                  />
                )}
              </Box>
            )}
          </CardContent>
        </StyledCard>
        {confirmAction === '' || (
          <Confirm
            text={t.confirmDelete}
            yesResponse={handleActionConfirmed}
            noResponse={handleActionRefused}
          />
        )}
        {showMove && (
          <BigDialog title={t.move} isOpen={showMove} onOpen={moveClose}>
            <DiscussionMove onSelect={handleDoMove} />
          </BigDialog>
        )}
      </>
    </DiscussionCardRoot>
  );
};
export default DiscussionCard;
