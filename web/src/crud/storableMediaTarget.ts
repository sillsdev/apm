import type Memory from '@orbit/memory';
import {
  type MediafileProject,
  resolveMediafileProject,
} from './mediafileProject';

/** Web keeps Local Media Blobs for the open project only (ADR 0017). */
export const storableMediaTarget = (
  id: string,
  memory: Memory | undefined,
  openProjectId: string
): MediafileProject | undefined => {
  const target = resolveMediafileProject(id, memory);
  return target && target.projectId === openProjectId ? target : undefined;
};
