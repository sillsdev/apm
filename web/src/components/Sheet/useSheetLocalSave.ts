import { useGlobal } from '../../context/useGlobal';
import {
  SectionD,
  Passage,
  PassageD,
  ActivityStates,
  ISheet,
} from '../../model';
import {
  AddRecord,
  ReplaceRelatedRecord,
  UpdateRecord,
  UpdateRelatedRecord,
} from '../../model/baseModel';
import {
  RecordOperation,
  RecordIdentity,
  RecordKeyMap,
  RecordTransformBuilder,
} from '@orbit/records';
import { related } from '../../crud/related';
import { remoteId } from '../../crud/remoteId';
import { recordOfflineDelete } from '../../utils/offlineDeletes';
import { findRecord } from '../../crud/tryFindRecord';
import { UpdateRelatedPassageOps } from '../../crud/updatePassageState';
import { parseRef } from '../../crud/passage';
import { isPassageRow, isSectionRow } from './isSectionPassage';
import {
  isPassageAdding,
  isPassageUpdated,
  isSectionAdding,
  isSectionUpdated,
} from './isSectionPassageUpdated';
import { usePassageType } from '../../crud/usePassageType';
import { usePublishDestination } from '../../crud/usePublishDestination';
import { useDataChanges } from '../../utils/useDataChanges';

interface IProps {
  setComplete: (val: number) => void;
}

export const useWfLocalSave = (props: IProps) => {
  const { setComplete } = props;
  const [memory] = useGlobal('memory');
  const [plan] = useGlobal('plan'); //will be constant here
  const [user] = useGlobal('user');
  const [offlineOnly] = useGlobal('offlineOnly'); //will be constant here
  const [offline] = useGlobal('offline'); //will be constant here
  const [project] = useGlobal('project'); //will be constant here
  const { getPassageTypeRec, checkIt } = usePassageType();
  const { setPublishTo, isPublished } = usePublishDestination();
  const forceDataChanges = useDataChanges();
  /** TT-7904: offline mode has no remote queue, and the snapshot ITF reads
   *  only records that still exist, so a removed server row is recorded for
   *  the snapshot ITF to send as archived. Online, or with the connection
   *  lost, the remove is queued and sent like any other edit. A record with
   *  no server id was never on the server. */
  const removeRecord = async (rec: RecordIdentity) => {
    const serverId = offline
      ? remoteId(rec.type, rec.id, memory?.keyMap as RecordKeyMap)
      : undefined;
    const t = new RecordTransformBuilder();
    await memory.update(t.removeRecord(rec));
    if (serverId)
      recordOfflineDelete({ project, type: rec.type, remoteId: serverId });
  };
  return async (
    sheet: ISheet[],
    sections: SectionD[],
    passages: PassageD[],
    lastSaved?: string
  ) => {
    let lastSec = { id: 'never here' } as RecordIdentity;
    const numRecs = sheet.length;
    let forceUpdate = false;
    for (let rIdx = 0; rIdx < numRecs; rIdx += 1) {
      // if numRecs >= 200, status set in caller
      if ((offlineOnly || numRecs < 200) && rIdx % 20 === 0) {
        //this is slow...so find a happy medium between info and speed
        setComplete(((rIdx / numRecs) * 100) | 0);
      }
      const item = sheet[rIdx];
      if (isSectionRow(item)) {
        if (isSectionUpdated(item, lastSaved)) {
          if (!isSectionAdding(item) && !item.deleted) {
            const itemId = item?.sectionId?.id || '';
            const published = item.published || [];
            const curSec =
              (itemId
                ? (findRecord(memory, 'section', itemId) as
                    SectionD | undefined)
                : undefined) || sections.filter((s) => s.id === itemId)[0];
            if (!curSec) {
              throw new Error(
                `localSave: section not found for ${itemId || item.title}`
              );
            }
            forceUpdate =
              forceUpdate ||
              curSec.attributes.publishTo !== setPublishTo(published);
            const secRec: SectionD = {
              ...curSec,
              attributes: {
                ...curSec.attributes,
                sequencenum: item.sectionSeq,
                name: item.title || '',
                level: item.level,
                published: isPublished(published),
                publishTo: setPublishTo(published),
                state: item.level < 3 ? (item.reference ?? '') : '',
              },
            };
            const t = new RecordTransformBuilder();
            const ops: RecordOperation[] = [...UpdateRecord(t, secRec, user)];
            if (item?.titleMediaId?.id !== related(curSec, 'titleMediafile')) {
              ops.push(
                ...UpdateRelatedRecord(
                  t,
                  secRec,
                  'titleMediafile',
                  'mediafile',
                  item?.titleMediaId?.id,
                  user
                )
              );
            }
            await memory.update(ops);
            lastSec = secRec;
          } else if (item.deleted) {
            await removeRecord(item.sectionId as RecordIdentity);
          } else {
            // Adding Section
            const newRec = {
              type: 'section',
              attributes: {
                sequencenum: item.sectionSeq,
                name: item.title || '',
                state: item.level < 3 ? item.reference : '',
                level: item.level,
                published: isPublished(item.published || []),
                publishTo: setPublishTo(item.published || []),
              },
            } as any;
            const t = new RecordTransformBuilder();
            const ops: RecordOperation[] = [
              ...AddRecord(t, newRec, user, memory),
              ...ReplaceRelatedRecord<SectionD>(
                t,
                newRec,
                'plan',
                'plan',
                plan
              ),
            ];
            if (item?.titleMediaId?.id)
              ops.push(
                ...ReplaceRelatedRecord<SectionD>(
                  t,
                  newRec,
                  'titleMediafile',
                  'mediafile',
                  item?.titleMediaId?.id
                )
              );
            await memory.update(ops);
            item.sectionId = { type: 'section', id: newRec.id };
            lastSec = newRec;
          }
        } else {
          lastSec = item.sectionId as RecordIdentity;
        }
      }
      if (isPassageRow(item) && isPassageUpdated(item, lastSaved)) {
        const psgType = getPassageTypeRec(item.passageType);
        if (!isPassageAdding(item) && !item.deleted) {
          const itemId = item?.passage?.id || '';
          const curPass = passages.filter((p) => p.id === itemId)[0];
          const referenceChanged =
            curPass.attributes.reference !== item.reference;
          const passRec = {
            ...curPass,
            attributes: {
              ...curPass.attributes,
              sequencenum: item.passageSeq,
              book: item.book,
              reference: item.reference,
              title: item.comment,
            },
          } as PassageD;
          if (referenceChanged) {
            // TT-7704b / PR #675 review: the cached startChapter/endChapter/
            // startVerse/endVerse were calculated for the old reference.
            // Clear them (not just on the sheet row's ws.passage) and run
            // parseRef immediately rather than leaving them undefined —
            // JSONAPIResourceSerializer skips undefined attributes when
            // building the outgoing PATCH, so an undefined value would never
            // overwrite the stale number already stored in the online db.
            passRec.attributes.startChapter = undefined;
            passRec.attributes.endChapter = undefined;
            passRec.attributes.startVerse = undefined;
            passRec.attributes.endVerse = undefined;
            parseRef(passRec);
          }
          const t = new RecordTransformBuilder();
          const ops = UpdateRecord(t, passRec, user);
          if (lastSec.id !== related(curPass, 'section'))
            ops.push(
              ...UpdateRelatedRecord(
                t,
                passRec,
                'section',
                'section',
                lastSec.id,
                user
              )
            );
          if (psgType?.id && psgType.id !== related(curPass, 'passagetype')) {
            ops.push(
              ...UpdateRelatedRecord(
                t,
                passRec,
                'passagetype',
                'passagetype',
                psgType.id,
                user
              )
            );
          }
          UpdateRelatedPassageOps(lastSec.id, plan, user, t, ops);
          await memory.update(ops);
        } else if (item.deleted) {
          await removeRecord(item.passage as RecordIdentity);
        } else {
          // Adding Passage
          const passRec = {
            type: 'passage',
            attributes: {
              sequencenum: item.passageSeq,
              book: item.book,
              reference: item.reference,
              title: item.comment,
              state: ActivityStates.NoMedia,
            },
          } as Passage;
          const t = new RecordTransformBuilder();
          const ops: RecordOperation[] = [
            ...AddRecord(t, passRec, user, memory),
            ...ReplaceRelatedRecord(
              t,
              passRec as PassageD,
              'section',
              'section',
              lastSec.id
            ),
          ];
          if (psgType)
            ops.push(
              ...ReplaceRelatedRecord(
                t,
                passRec as PassageD,
                'passagetype',
                'passagetype',
                psgType?.id
              )
            );
          await memory.update(ops);
        }
      }
    }
    if (forceUpdate) {
      await forceDataChanges();
    }
    checkIt('WFLocalSave');
  };
};
