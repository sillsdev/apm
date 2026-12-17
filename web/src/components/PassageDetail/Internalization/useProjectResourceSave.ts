import { useMemo } from 'react';
import { useGlobal } from '../../../context/useGlobal';
import {
  MediaFile,
  MediaFileAttributes,
  MediaFileD,
  SectionResource,
  SectionResourceD,
} from '../../../model';
import {
  RecordIdentity,
  RecordOperation,
  RecordTransformBuilder,
} from '@orbit/records';
import {
  ArtifactTypeSlug,
  related,
  useArtifactType,
  useSecResCreate,
} from '../../../crud';
import {
  getSegments,
  prettySegment,
  NamedRegions,
  updateSegments,
} from '../../../utils';
import {
  AddRecord,
  UpdateRecord,
  UpdateRelatedRecord,
} from '../../../model/baseModel';
import { IInfo } from '.';
import { findProjectResourceMedia } from './projectResourceAssignments';

interface IProps {
  t: RecordTransformBuilder;
  media: MediaFile;
  i: IInfo;
  topicIn: string;
  /** The Title typed for this chunk, kept as its region's `label`. */
  title: string;
  limitValue: string;
  mediafiles: MediaFile[];
  sectionResources: SectionResource[];
}

export const useProjectResourceSave = () => {
  const [memory] = useGlobal('memory');
  const [user] = useGlobal('user');
  const { AddSectionResource } = useSecResCreate({} as RecordIdentity);
  const { getTypeId } = useArtifactType();

  const resourceType = useMemo(
    () => getTypeId(ArtifactTypeSlug.Resource) || '',
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return async (props: IProps) => {
    const {
      t,
      media,
      i,
      topicIn,
      title,
      limitValue,
      mediafiles,
      sectionResources,
    } = props;
    const topic = topicIn;
    const ops: RecordOperation[] = [];
    const medResRec = findProjectResourceMedia(
      media,
      i,
      mediafiles,
      sectionResources,
      resourceType
    );

    if (medResRec) {
      const attr = medResRec.attributes;
      //this isn't formatted like all other mediafiles, so don't use parseRegions
      const regions = JSON.parse(
        getSegments(NamedRegions.ProjectResource, attr.segments)
      );
      const firstSeg = prettySegment(regions[0]);
      const limits = limitValue.split('-');
      const newLimits = firstSeg !== limitValue && limits.length === 2;
      let change = false;
      if (newLimits || regions[0]?.label !== title) {
        regions[0] = newLimits
          ? {
              start: parseFloat(limits[0]),
              end: parseFloat(limits[1]),
              label: title,
            }
          : { ...regions[0], label: title };
        const segments = updateSegments(
          NamedRegions.ProjectResource,
          attr.segments,
          JSON.stringify(regions)
        );
        ops.push(
          ...UpdateRecord(
            t,
            {
              ...medResRec,
              attributes: { ...attr, segments },
            } as MediaFileD,
            user
          )
        );
        attr.segments = segments;
        change = true;
      }

      if (attr.topic.trim() !== topic.trim()) {
        ops.push(
          ...UpdateRecord(
            t,
            {
              ...medResRec,
              attributes: { ...attr, topic: topic.trim() },
            } as MediaFileD,
            user
          )
        );
        const secResRec = i.passage
          ? sectionResources.find(
              (r) =>
                related(r, 'passage') === i.passage?.id &&
                related(r, 'mediafile') === medResRec?.id
            )
          : sectionResources.find(
              (r) =>
                related(r, 'section') === i.section.id &&
                !related(r, 'passage') &&
                related(r, 'mediafile') === medResRec?.id
            );
        if (secResRec) {
          ops.push(
            ...UpdateRecord(
              t,
              {
                ...secResRec,
                attributes: {
                  ...secResRec.attributes,
                  description: topic,
                },
              } as SectionResourceD,
              user
            )
          );
        }
        change = true;
      }
      if (change) await memory.update(ops);
    } else {
      let segments = '{}';
      const limits = limitValue.split('-');
      if (limits.length === 2) {
        const regions = [
          {
            start: parseFloat(limits[0]),
            end: parseFloat(limits[1]),
            label: title,
          },
        ];
        segments = updateSegments(
          NamedRegions.ProjectResource,
          '',
          JSON.stringify(regions) //this doesn't match the rest of the mediafiles but is only used to play resources so leave it.
        );
      }
      const newMedia = {
        type: 'mediafile',
        attributes: {
          ...media.attributes,
          segments,
          topic: topic,
        } as MediaFileAttributes,
        relationships: { ...media.relationships },
      } as MediaFile;
      ops.push(...AddRecord(t, newMedia as MediaFileD, user, memory));
      ops.push(
        ...UpdateRelatedRecord(
          t,
          newMedia as MediaFileD,
          'artifactType',
          'artifacttype',
          resourceType,
          user
        )
      );
      if (i.passage) {
        ops.push(
          ...UpdateRelatedRecord(
            t,
            newMedia as MediaFileD,
            'passage',
            'passage',
            i.passage?.id,
            user
          )
        );
      }
      ops.push(
        ...UpdateRelatedRecord(
          t,
          newMedia as MediaFileD,
          'sourceMedia',
          'mediafile',
          media.id,
          user
        )
      );
      await memory.update(ops);
      const secId = i.passage ? related(i.passage, 'section') : i.section.id;
      const cnt =
        sectionResources.filter((r) => related(r, 'section') === secId).length +
        1;
      await AddSectionResource(
        cnt,
        topic,
        newMedia as RecordIdentity,
        i.passage?.id,
        secId
      );
    }
  };
};
