import {
  RecordKeyMap,
  RecordTransformBuilder,
  RecordSchemaSettings,
  RecordSchema,
  RecordOperation,
} from '@orbit/records';
import { MemorySource } from '@orbit/memory';
import IndexedDBSource from '@orbit/indexeddb';
import Coordinator from '@orbit/coordinator';
import { isElectron, API_CONFIG } from '../api-variable';
import { LocalKey } from './utils/localUserKey';
import { getFingerprint } from './utils/getFingerprint';
import { waitForIt } from './utils/waitForIt';
import { offlineProjectCreate } from './crud/offlineProjectCreate';
import { related } from './crud/related';
import { MediaFileD, OrganizationD, PassageD, ProjectD, UserD } from './model';
const { schemaVersion } = API_CONFIG;

const schemaDefinition: RecordSchemaSettings = {
  models: {
    activitystate: {
      keys: { remoteId: {} },
      attributes: {
        state: { type: 'string' },
        sequencenum: { type: 'number' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    group: {
      keys: { remoteId: {} },
      attributes: {
        name: { type: 'string' },
        abbreviation: { type: 'string' },
        ownerId: { type: 'number' },
        permissions: { type: 'string' },
        allUsers: { type: 'boolean' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        owner: { kind: 'hasOne', type: 'organization' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    groupmembership: {
      keys: { remoteId: {} },
      attributes: {
        font: { type: 'string' },
        fontSize: { type: 'string' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        user: { kind: 'hasOne', type: 'user' },
        group: { kind: 'hasOne', type: 'group' },
        role: { kind: 'hasOne', type: 'role' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    integration: {
      keys: { remoteId: {} },
      attributes: {
        name: { type: 'string' },
        url: { type: 'string' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    invitation: {
      keys: { remoteId: {} },
      attributes: {
        email: { type: 'string' },
        loginLink: { type: 'string' },
        invitedBy: { type: 'string' },
        strings: { type: 'string' },
        accepted: { type: 'boolean' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastUpdatedBy: { type: 'number' },
      },
      relationships: {
        organization: {
          kind: 'hasOne',
          type: 'organization',
        },
        role: {
          kind: 'hasOne',
          type: 'role',
        },
        allUsersRole: {
          kind: 'hasOne',
          type: 'role',
        },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    organization: {
      keys: { remoteId: {} },
      attributes: {
        name: { type: 'string' },
        slug: { type: 'string' },
        description: { type: 'string' },
        websiteUrl: { type: 'string' },
        logoUrl: { type: 'string' },
        publicByDefault: { type: 'boolean' },
        clusterbase: { type: 'boolean' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
        defaultParams: { type: 'string' },
      },
      relationships: {
        owner: { kind: 'hasOne', type: 'user' },
        cluster: { kind: 'hasOne', type: 'organization' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    organizationmembership: {
      keys: { remoteId: {} },
      attributes: {
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        user: {
          kind: 'hasOne',
          type: 'user',
        },
        organization: { kind: 'hasOne', type: 'organization' },
        role: { kind: 'hasOne', type: 'role' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    plan: {
      keys: { remoteId: {} },
      attributes: {
        name: { type: 'string' },
        organizedBy: { type: 'string' },
        tags: { type: 'string' },
        flat: { type: 'boolean' },
        sectionCount: { type: 'number' },
        slug: { type: 'string' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        owner: { kind: 'hasOne', type: 'user' },
        project: { kind: 'hasOne', type: 'project', inverse: 'plans' },
        plantype: { kind: 'hasOne', type: 'plantype' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    plantype: {
      keys: { remoteId: {} },
      attributes: {
        name: { type: 'string' },
        description: { type: 'string' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    project: {
      keys: { remoteId: {} },
      attributes: {
        name: { type: 'string' },
        slug: { type: 'string' },
        description: { type: 'string' },
        uilanguagebcp47: { type: 'string' },
        language: { type: 'string' },
        languageName: { type: 'string' },
        defaultFont: { type: 'string' },
        defaultFontSize: { type: 'string' },
        rtl: { type: 'boolean' },
        spellCheck: { type: 'boolean' },
        allowClaim: { type: 'boolean' },
        isPublic: { type: 'boolean' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        dateExported: { type: 'string' }, // datetime
        dateImported: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
        defaultParams: { type: 'string' },
      },
      relationships: {
        projecttype: { kind: 'hasOne', type: 'projecttype' },
        owner: { kind: 'hasOne', type: 'user' },
        organization: { kind: 'hasOne', type: 'organization' },
        group: { kind: 'hasOne', type: 'group' },
        plans: { kind: 'hasMany', type: 'plan', inverse: 'project' },
        editsheetuser: { kind: 'hasOne', type: 'user' },
        editsheetgroup: { kind: 'hasOne', type: 'group' },
        publishuser: { kind: 'hasOne', type: 'user' },
        publishgroup: { kind: 'hasOne', type: 'group' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    projectintegration: {
      keys: { remoteId: {} },
      attributes: {
        settings: { type: 'string' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        integration: {
          kind: 'hasOne',
          type: 'integration',
        },
        project: {
          kind: 'hasOne',
          type: 'project',
        },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    projecttype: {
      keys: { remoteId: {} },
      attributes: {
        name: { type: 'string' },
        description: { type: 'string' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    role: {
      keys: { remoteId: {} },
      attributes: {
        orgRole: { type: 'boolean' },
        groupRole: { type: 'boolean' }, //bkwd compat only
        roleName: { type: 'string' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    section: {
      keys: { remoteId: {} },
      attributes: {
        sequencenum: { type: 'number' },
        name: { type: 'string' },
        published: { type: 'boolean' },
        level: { type: 'number' },
        state: { type: 'string' }, //publishing info
        publishTo: { type: 'string' }, //publishing destinations
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        plan: { kind: 'hasOne', type: 'plan' },
        passages: {
          kind: 'hasMany',
          type: 'passage',
          inverse: 'section',
        },
        titleMediafile: { kind: 'hasOne', type: 'mediafile' },
        editor: { kind: 'hasOne', type: 'user' },
        transcriber: { kind: 'hasOne', type: 'user' },
        group: { kind: 'hasOne', type: 'group' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
        organizationScheme: { kind: 'hasOne', type: 'organizationscheme' },
      },
    },
    passage: {
      keys: { remoteId: {} },
      attributes: {
        sequencenum: { type: 'number' },
        book: { type: 'string' },
        reference: { type: 'string' },
        state: { type: 'string' }, //not used anymore bkwd compat only
        hold: { type: 'boolean' },
        title: { type: 'string' },
        lastComment: { type: 'string' },
        stepComplete: { type: 'string' }, //json
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
        startChapter: { type: 'number' },
        startVerse: { type: 'number' },
        endChapter: { type: 'number' },
        endVerse: { type: 'number' },
        unversionedRenderingUrl: { type: 'string' },
      },
      relationships: {
        section: {
          kind: 'hasOne',
          type: 'section',
          inverse: 'passages',
        },
        passagetype: { kind: 'hasOne', type: 'passagetype' },
        sharedResource: { kind: 'hasOne', type: 'sharedresource' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    passagestatechange: {
      keys: { remoteId: {} },
      attributes: {
        state: { type: 'string' },
        comments: { type: 'string' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
        offlineId: { type: 'string' },
      },
      relationships: {
        passage: { kind: 'hasOne', type: 'passage' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    passagetype: {
      keys: { remoteId: {} },
      attributes: {
        usfm: { type: 'string' },
        title: { type: 'string' },
        abbrev: { type: 'string' },
        defaultOrder: { type: 'number' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
        offlineId: { type: 'string' },
      },
      relationships: {
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    mediafile: {
      keys: { remoteId: {} },
      attributes: {
        versionNumber: { type: 'number' },
        eafUrl: { type: 'string' },
        audioUrl: { type: 'string' },
        s3file: { type: 'string' },
        duration: { type: 'number' },
        contentType: { type: 'string' },
        audioQuality: { type: 'string' },
        textQuality: { type: 'string' },
        transcription: { type: 'string' },
        originalFile: { type: 'string' },
        filesize: { type: 'number' },
        position: { type: 'number' },
        segments: { type: 'string' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
        languagebcp47: { type: 'string' },
        link: { type: 'boolean' },
        readyToShare: { type: 'boolean' },
        performedBy: { type: 'string' },
        resourcePassageId: { type: 'number' },
        offlineId: { type: 'string' },
        sourceSegments: { type: 'string' },
        sourceMediaOfflineId: { type: 'string' },
        transcriptionstate: { type: 'string' },
        topic: { type: 'string' },
        //backward compatability
        planId: { type: 'number' },
        artifactTypeId: { type: 'number' },
        passageId: { type: 'number' },
        userId: { type: 'number' },
        recordedbyUserId: { type: 'number' },
        recordedByUserId: { type: 'number' },
        sourceMediaId: { type: 'number' },
        publishedAs: { type: 'string' },
        publishTo: { type: 'string' },
        note: { type: 'string' },
      },
      relationships: {
        artifactType: { kind: 'hasOne', type: 'artifacttype' },
        artifactCategory: { kind: 'hasOne', type: 'artifactcategory' },
        orgWorkflowStep: { kind: 'hasOne', type: 'orgworkflowstep' },
        plan: { kind: 'hasOne', type: 'plan' },
        passage: { kind: 'hasOne', type: 'passage' },
        resourcePassage: { kind: 'hasOne', type: 'passage' },
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
        recordedbyUser: { kind: 'hasOne', type: 'user' },
        sourceMedia: { kind: 'hasOne', type: 'mediafile' },
        renderSourceMedia: { kind: 'hasOne', type: 'mediafile' },
      },
    },
    user: {
      keys: { remoteId: {} },
      attributes: {
        name: { type: 'string' },
        givenName: { type: 'string' },
        familyName: { type: 'string' },
        email: { type: 'string' },
        phone: { type: 'string' },
        timezone: { type: 'string' },
        locale: { type: 'string' },
        isLocked: { type: 'boolean' },
        auth0Id: { type: 'string' },
        silUserid: { type: 'number' },
        identityToken: { type: 'string' },
        uilanguagebcp47: { type: 'string' },
        timercountUp: { type: 'boolean' },
        playbackSpeed: { type: 'number' },
        progressbarTypeid: { type: 'number' },
        avatarUrl: { type: 'string' },
        hotKeys: { type: 'string' },
        digestPreference: { type: 'number' },
        newsPreference: { type: 'boolean' },
        sharedContentAdmin: { type: 'boolean' },
        sharedContentCreator: { type: 'boolean' },
        canPublish: { type: 'boolean' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    currentuser: {
      keys: { remoteId: {} },
      attributes: {
        name: { type: 'string' },
        givenName: { type: 'string' },
        familyName: { type: 'string' },
        email: { type: 'string' },
        phone: { type: 'string' },
        timezone: { type: 'string' },
        locale: { type: 'string' },
        isLocked: { type: 'boolean' },
        auth0Id: { type: 'string' },
        silUserid: { type: 'number' },
        identityToken: { type: 'string' },
        uilanguagebcp47: { type: 'string' },
        timercountUp: { type: 'boolean' },
        playbackSpeed: { type: 'number' },
        progressbarTypeid: { type: 'number' },
        avatarUrl: { type: 'string' },
        hotKeys: { type: 'string' },
        dateCreated: { type: 'string' }, // datetime
        dateUpdated: { type: 'string' }, // datetime
        lastModifiedBy: { type: 'number' }, //bkwd compat only
      },
      relationships: {
        lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      },
    },
    orgdata: {
      keys: { remoteId: {} },
      attributes: {
        json: { type: 'string' },
        startnext: { type: 'number' },
      },
      relationships: {},
    },
    projdata: {
      keys: { remoteId: {} },
      attributes: {
        json: { type: 'string' },
        startnext: { type: 'number' },
        projectid: { type: 'number' },
      },
      relationships: {},
    },

    sectionpassage: {
      keys: { remoteId: {} },
      attributes: {
        data: { type: 'string' },
        planId: { type: 'number' },
        uuid: { type: 'string' },
        complete: { type: 'boolean' },
      },
      relationships: {},
    },
  },
  version: 1,
};
export const requestedSchema = parseInt(schemaVersion);

/* you can set your REACT_APP_SCHEMAVERSION to a version if you want to go back
   for testing purposes */
if (requestedSchema > 1 && schemaDefinition.models) {
  schemaDefinition.models.offlineproject = {
    keys: { remoteId: {} },
    attributes: {
      computerfp: { type: 'string' },
      snapshotDate: { type: 'string' }, // datetime
      offlineAvailable: { type: 'boolean' },
      exportedDate: { type: 'string' }, // datetime
      fileDownloadDate: { type: 'string' }, // datetime
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
      startNext: { type: 'number' },
    },
    relationships: {
      project: {
        kind: 'hasOne',
        type: 'project',
      },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  if (schemaDefinition.models.project?.attributes) {
    delete schemaDefinition.models.project.attributes.dateImported;
    delete schemaDefinition.models.project.attributes.dateExported;
  }
  schemaDefinition.version = 2;
}
if (requestedSchema > 2 && schemaDefinition.models) {
  schemaDefinition.models.audacityproject = {
    keys: { remoteId: {} },
    attributes: {
      audacityName: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
    },
    relationships: {
      passage: {
        kind: 'hasOne',
        type: 'passage',
      },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.version = 3;
}
if (requestedSchema > 3 && schemaDefinition.models) {
  schemaDefinition.models.artifactcategory = {
    keys: { remoteId: {} },
    attributes: {
      categoryname: { type: 'string' },
      discussion: { type: 'boolean' },
      resource: { type: 'boolean' },
      note: { type: 'boolean' },
      color: { type: 'string' },
      specialuse: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
    },
    relationships: {
      organization: { kind: 'hasOne', type: 'organization' },
      titleMediafile: { kind: 'hasOne', type: 'mediafile' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.artifacttype = {
    keys: { remoteId: {} },
    attributes: {
      typename: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
    },
    relationships: {
      organization: { kind: 'hasOne', type: 'organization' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.workflowstep = {
    keys: { remoteId: {} },
    attributes: {
      process: { type: 'string' },
      name: { type: 'string' },
      sequencenum: { type: 'number' },
      tool: { type: 'string' },
      permissions: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
    },
    relationships: {
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.orgworkflowstep = {
    keys: { remoteId: {} },
    attributes: {
      process: { type: 'string' },
      name: { type: 'string' },
      sequencenum: { type: 'number' },
      tool: { type: 'string' },
      permissions: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
    },
    relationships: {
      organization: { kind: 'hasOne', type: 'organization' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.discussion = {
    keys: { remoteId: {} },
    attributes: {
      segments: { type: 'string' },
      subject: { type: 'string' },
      resolved: { type: 'boolean' },
      tool: { type: 'string' },
      permissions: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
      offlineId: { type: 'string' },
      offlineMediafileId: { type: 'string' },
    },
    relationships: {
      mediafile: { kind: 'hasOne', type: 'mediafile' },
      group: { kind: 'hasOne', type: 'group' },
      user: { kind: 'hasOne', type: 'user' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      artifactCategory: { kind: 'hasOne', type: 'artifactcategory' },
      orgWorkflowStep: {
        kind: 'hasOne',
        type: 'orgworkflowstep',
      },
      creatorUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.comment = {
    keys: { remoteId: {} },
    attributes: {
      commentText: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
      offlineId: { type: 'string' },
      offlineDiscussionId: { type: 'string' },
      offlineMediafileId: { type: 'string' },
      visible: { type: 'string' },
    },
    relationships: {
      discussion: { kind: 'hasOne', type: 'discussion' },
      mediafile: { kind: 'hasOne', type: 'mediafile' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
      creatorUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.sectionresource = {
    keys: { remoteId: {} },
    attributes: {
      sequenceNum: { type: 'number' },
      description: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
    },
    relationships: {
      section: {
        kind: 'hasOne',
        type: 'section',
      },
      passage: {
        kind: 'hasOne',
        type: 'passage',
      },
      project: {
        kind: 'hasOne',
        type: 'project',
      },
      mediafile: {
        kind: 'hasOne',
        type: 'mediafile',
      },
      orgWorkflowStep: {
        kind: 'hasOne',
        type: 'orgworkflowstep',
      },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };

  schemaDefinition.models.sectionresourceuser = {
    keys: { remoteId: {} },
    attributes: {
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
      offlineId: { type: 'string' },
    },
    relationships: {
      sectionresource: {
        kind: 'hasOne',
        type: 'sectionresource',
      },
      user: {
        kind: 'hasOne',
        type: 'user',
      },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.resource = {
    keys: { remoteId: {} },
    attributes: {
      projectName: { type: 'string' },
      organization: { type: 'string' },
      language: { type: 'string' },
      plan: { type: 'string' },
      plantype: { type: 'string' },
      section: { type: 'string' },
      sectionSequencenum: { type: 'number' },
      mediafileId: { type: 'number' },
      passageId: { type: 'number' },
      passageSequencenum: { type: 'number' },
      passageDesc: { type: 'string' },
      book: { type: 'string' },
      reference: { type: 'string' },
      versionNumber: { type: 'number' },
      audioUrl: { type: 'string' },
      duration: { type: 'number' },
      contentType: { type: 'string' },
      transcription: { type: 'string' },
      originalFile: { type: 'string' },
      filesize: { type: 'number' },
      languagebcp47: { type: 'string' },
      categoryName: { type: 'string' },
      typeName: { type: 'string' },
      latest: { type: 'boolean' },
      title: { type: 'string' },
      description: { type: 'string' },
      termsOfUse: { type: 'string' },
      keywords: { type: 'string' },
      resourceId: { type: 'number' },
      idList: { type: 'number' },
      s3file: { type: 'string' },
      dateCreated: { type: 'string' },
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' },
    },
    relationships: {
      passage: { kind: 'hasOne', type: 'passage' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
}
if (requestedSchema > 4 && schemaDefinition.models) {
  schemaDefinition.models.intellectualproperty = {
    keys: { remoteId: {} },
    attributes: {
      rightsHolder: { type: 'string' },
      notes: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' },
      offlineId: { type: 'string' },
      offlineMediafileId: { type: 'string' },
    },
    relationships: {
      organization: {
        kind: 'hasOne',
        type: 'organization',
      },
      releaseMediafile: {
        kind: 'hasOne',
        type: 'mediafile',
      },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };

  schemaDefinition.version = 5;
}
if (requestedSchema > 5 && schemaDefinition.models) {
  schemaDefinition.models.orgkeyterm = {
    keys: { remoteId: {} },
    attributes: {
      term: { type: 'string' },
      domain: { type: 'string' },
      definition: { type: 'string' },
      category: { type: 'string' },
      offlineId: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
    },
    relationships: {
      organization: { kind: 'hasOne', type: 'organization' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.orgkeytermtarget = {
    keys: { remoteId: {} },
    attributes: {
      term: { type: 'string' },
      termIndex: { type: 'number' },
      target: { type: 'string' },
      offlineId: { type: 'string' },
      offlineMediafileId: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
    },
    relationships: {
      organization: { kind: 'hasOne', type: 'organization' },
      mediafile: { kind: 'hasOne', type: 'mediafile' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.orgkeytermreference = {
    keys: { remoteId: {} },
    attributes: {
      term: { type: 'string' },
      termIndex: { type: 'number' },
      target: { type: 'string' },
      offlineId: { type: 'string' },
      offlineMediafileId: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
    },
    relationships: {
      orgkeyterm: { kind: 'hasOne', type: 'orgkeyterm' },
      project: { kind: 'hasOne', type: 'project' },
      section: { kind: 'hasOne', type: 'section' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.sharedresource = {
    keys: { remoteId: {} },
    attributes: {
      title: { type: 'string' },
      description: { type: 'string' },
      languagebcp47: { type: 'string' },
      termsOfUse: { type: 'string' },
      keywords: { type: 'string' },
      linkurl: { type: 'string' },
      note: { type: 'boolean' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
    },
    relationships: {
      passage: { kind: 'hasOne', type: 'passage' },
      cluster: { kind: 'hasOne', type: 'organization' },
      artifactCategory: { kind: 'hasOne', type: 'artifactcategory' },
      titleMediafile: { kind: 'hasOne', type: 'mediafile' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.sharedresourcereference = {
    keys: { remoteId: {} },
    attributes: {
      book: { type: 'string' },
      chapter: { type: 'number' },
      verses: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
    },
    relationships: {
      sharedResource: { kind: 'hasOne', type: 'sharedresource' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.version = 6;
}
if (requestedSchema > 6 && schemaDefinition.models) {
  schemaDefinition.models.vwchecksum = {
    keys: { remoteId: {} },
    attributes: {
      name: { type: 'string' },
      projectId: { type: 'number' },
      checksum: { type: 'number' },
    },
  };
  schemaDefinition.version = 7;
}
if (requestedSchema > 7 && schemaDefinition.models) {
  schemaDefinition.models.bible = {
    keys: { remoteId: {} },
    attributes: {
      bibleId: { type: 'string' },
      bibleName: { type: 'string' },
      iso: { type: 'string' },
      description: { type: 'string' },
      publishingData: { type: 'string' },
      anyPublished: { type: 'boolean' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
    },
    relationships: {
      isoMediafile: { kind: 'hasOne', type: 'mediafile' },
      bibleMediafile: { kind: 'hasOne', type: 'mediafile' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.organizationbible = {
    keys: { remoteId: {} },
    attributes: {
      ownerorg: { type: 'boolean' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
    },
    relationships: {
      bible: { kind: 'hasOne', type: 'bible' },
      organization: { kind: 'hasOne', type: 'organization' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.graphic = {
    keys: { remoteId: {} },
    attributes: {
      resourceType: { type: 'string' },
      resourceId: { type: 'number' },
      info: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
    },
    relationships: {
      organization: { kind: 'hasOne', type: 'organization' },
      mediafile: { kind: 'hasOne', type: 'mediafile' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };

  schemaDefinition.version = 8;
}
if (requestedSchema > 8 && schemaDefinition.models) {
  schemaDefinition.models.vwbiblebrainlanguage = {
    keys: { remoteId: {} },
    attributes: {
      iso: { type: 'string' },
      languageName: { type: 'string' },
      nt: { type: 'boolean' },
      ot: { type: 'boolean' },
      ntTiming: { type: 'boolean' },
      otTiming: { type: 'boolean' },
    },
  };
  schemaDefinition.models.vwbiblebrainbible = {
    keys: { remoteId: {} },
    attributes: {
      iso: { type: 'string' },
      languageName: { type: 'string' },
      bibleid: { type: 'string' },
      bibleName: { type: 'string' },
      nt: { type: 'boolean' },
      ot: { type: 'boolean' },
      ntTiming: { type: 'boolean' },
      otTiming: { type: 'boolean' },
      pubdate: { type: 'string' },
    },
  };
  schemaDefinition.version = 9;
}
if (requestedSchema > 9 && schemaDefinition.models) {
  schemaDefinition.models.organizationscheme = {
    keys: { remoteId: {} },
    attributes: {
      name: { type: 'string' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
    },
    relationships: {
      organization: { kind: 'hasOne', type: 'organization' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.models.organizationschemestep = {
    keys: { remoteId: {} },
    attributes: {
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
    },
    relationships: {
      organizationscheme: { kind: 'hasOne', type: 'organizationscheme' },
      orgWorkflowStep: { kind: 'hasOne', type: 'orgworkflowstep' },
      user: { kind: 'hasOne', type: 'user' },
      group: { kind: 'hasOne', type: 'group' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.version = 10;
}
if (requestedSchema > 10 && schemaDefinition.models) {
  schemaDefinition.models.useranalytics = {
    keys: { remoteId: {} },
    attributes: {
      userId: { type: 'number' },
      year: { type: 'number' },
      month: { type: 'number' },
    },
  };
  schemaDefinition.models.countryanalytics = {
    keys: { remoteId: {} },
    attributes: {
      country: { type: 'string' },
      year: { type: 'number' },
      month: { type: 'number' },
    },
  };
  schemaDefinition.version = 11;
}
if (requestedSchema > 11 && schemaDefinition.models) {
  schemaDefinition.models.mediareplacement = {
    keys: { remoteId: {} },
    attributes: {
      selectionStart: { type: 'number' },
      selectionEnd: { type: 'number' },
      dateCreated: { type: 'string' }, // datetime
      dateUpdated: { type: 'string' }, // datetime
      lastModifiedBy: { type: 'number' }, //bkwd compat only
    },
    relationships: {
      passage: { kind: 'hasOne', type: 'passage' },
      replacementMediafile: { kind: 'hasOne', type: 'mediafile' },
      outputMediafile: { kind: 'hasOne', type: 'mediafile' },
      lastModifiedByUser: { kind: 'hasOne', type: 'user' },
    },
  };
  schemaDefinition.version = 12;
}
if (requestedSchema > 12) {
  // Removed hasMany links are still stored on records and in __inverseRels__.
  // Orbit replays those links as record operations, which the schema now rejects.
  schemaDefinition.version = 13;
}
/** TT-7913: tables the queue-built ITF can create rows in (queueChanges'
 *  SYNC_WRITABLE_TYPES) that had no offline-id yet. */
const OFFLINE_ID_V14 = [
  'organization',
  'invitation',
  'graphic',
  'bible',
  'organizationmembership',
  'group',
  'groupmembership',
  'artifactcategory',
  'orgworkflowstep',
  'organizationscheme',
  'organizationschemestep',
  'organizationbible',
  'project',
  'projectintegration',
  'plan',
  'section',
  'passage',
  'sectionresource',
  'sharedresource',
  'sharedresourcereference',
];
if (requestedSchema > 13 && schemaDefinition.models) {
  // TT-7913: the server keeps a row's local id in offline-id when an ITF
  // creates it. The data-changes pull needs the attribute to find the local
  // record that row came from (adoptServerCopy), or the creating device keeps
  // both copies. Records gain it as they are pulled, so the backup needs no
  // data migration (migrateDB only registers models).
  for (const type of OFFLINE_ID_V14) {
    const model = schemaDefinition.models[type];
    if (model)
      model.attributes = { ...model.attributes, offlineId: { type: 'string' } };
  }
  schemaDefinition.version = 14;
}

export const schema = new RecordSchema(schemaDefinition);

export const keyMap = new RecordKeyMap();

export const memory = new MemorySource({
  schema,
  keyMap,
});
const findMissingModels = (schema: RecordSchema, db: IDBDatabase): string[] => {
  return Object.keys(schema.models).filter(
    (model) => !db.objectStoreNames.contains(model)
  );
};
const saveOfflineProjectInfo = async (
  backup: IndexedDBSource,
  memory: MemorySource
): Promise<string[]> => {
  if (isElectron) {
    let recs = (await backup.query((q) =>
      q.findRecords('project')
    )) as ProjectD[];
    if (!Array.isArray(recs)) recs = [recs];
    const ops: RecordOperation[] = [];
    const fingerprint = recs.length > 0 ? await getFingerprint() : '';
    recs.forEach((r: ProjectD) => {
      offlineProjectCreate(
        r,
        ops,
        memory,
        fingerprint,
        r.attributes.dateImported as string,
        r.attributes.dateImported as string,
        true
      );
    });
    await backup.sync(() => ops);
    await memory.update(ops);
    console.log('done with upgrade to v2');
    return []; // Return an empty array as a default value
  }
  return []; // Ensure a value is always returned
};
const updatePublicFlags = async (
  backup: IndexedDBSource,
  memory: MemorySource
): Promise<void> => {
  let pRecs = (await backup.query((q) =>
    q.findRecords('project')
  )) as ProjectD[];
  if (!Array.isArray(pRecs)) pRecs = [pRecs];
  const ops: RecordOperation[] = [];
  const tb = new RecordTransformBuilder();
  pRecs
    .filter((r: ProjectD) => r?.attributes?.isPublic)
    .forEach((r: ProjectD) => {
      r.attributes = { ...r.attributes, isPublic: false };
      ops.push(tb.updateRecord(r).toOperation());
    });
  let oRecs = (await backup.query((q) =>
    q.findRecords('organization')
  )) as OrganizationD[];
  if (!Array.isArray(oRecs)) oRecs = [oRecs];
  oRecs
    .filter((r: OrganizationD) => r?.attributes?.publicByDefault)
    .forEach((r: OrganizationD) => {
      r.attributes = { ...r.attributes, publicByDefault: false };
      ops.push(tb.updateRecord(r).toOperation());
    });
  if (ops.length > 0) {
    await backup.sync(() => ops);
    await memory.sync(() => ops);
  }
};
const moveTranscriptionState = async (
  backup: IndexedDBSource,
  memory: MemorySource
): Promise<void> => {
  let pRecs = (await backup.query((q) =>
    q.findRecords('passage')
  )) as PassageD[];
  if (!Array.isArray(pRecs)) pRecs = [pRecs];
  let mediafiles = (await backup.query((q) =>
    q.findRecords('mediafile')
  )) as MediaFileD[];
  if (!Array.isArray(mediafiles)) mediafiles = [mediafiles];

  const ops: RecordOperation[] = [];
  const tb = new RecordTransformBuilder();
  pRecs.forEach((r: PassageD) => {
    //find the latest mediafile
    const meds = mediafiles
      .filter((m) => related(m, 'passage') === r.id)
      .sort(
        (a, b) => b.attributes?.versionNumber - a.attributes?.versionNumber
      );
    if (meds.length > 0) {
      const mediafile = meds[0] as MediaFileD;
      if (
        Boolean(r?.attributes?.state) &&
        mediafile?.attributes?.transcriptionstate !== r.attributes.state
      ) {
        mediafile.attributes = {
          ...mediafile.attributes,
          transcriptionstate: r.attributes.state,
        };
        ops.push(tb.updateRecord(mediafile).toOperation());
      }
    }
  });
  if (ops.length > 0) {
    await backup.sync(() => ops);
    await memory.sync(() => ops);
  }
  console.log('done with upgrade to v4');
};
const fixVersion8 = async (backup: IndexedDBSource): Promise<void> => {
  const ops: RecordOperation[] = [];
  const tb = new RecordTransformBuilder();
  let pRecs = (await backup.query((q) =>
    q.findRecords('mediafile')
  )) as MediaFileD[];
  if (!Array.isArray(pRecs)) pRecs = [pRecs];

  pRecs.forEach((r) => {
    if (
      r.attributes.planId ||
      r.attributes.artifactTypeId ||
      r.attributes.passageId ||
      r.attributes.userId ||
      r.attributes.recordedByUserId ||
      r.attributes.recordedbyUserId ||
      r.attributes.sourceMediaId
    ) {
      r.attributes = {
        ...r.attributes,
        planId: undefined,
        artifactTypeId: undefined,
        passageId: undefined,
        userId: undefined,
        recordedByUserId: undefined,
        recordedbyUserId: undefined,
        sourceMediaId: undefined,
      };
      ops.push(tb.updateRecord(r).toOperation());
    }
  });

  let oRecs = (await backup.query((q) => q.findRecords('user'))) as UserD[];
  if (!Array.isArray(oRecs)) oRecs = [oRecs];
  oRecs.forEach((r: UserD) => {
    if (
      (r.attributes?.digestPreference as unknown as boolean) === false ||
      (r.attributes?.digestPreference as unknown as boolean) === true
    ) {
      r.attributes = {
        ...r.attributes,
        digestPreference: r.attributes?.digestPreference ? 1 : 0,
      };
      ops.push(tb.updateRecord(r).toOperation());
    }
  });
  if (ops.length > 0) {
    await backup.sync(() => ops);
  }
  console.log('done with upgrade to v8');
};
const dropUndefinedRelationships = (transaction: IDBTransaction) => {
  console.log('dropping undefined relationships');
  const gone = (type: string, relationship: string) =>
    !schema.hasRelationship(type, relationship);
  for (const type of Object.keys(schema.models)) {
    if (!transaction.db.objectStoreNames.contains(type)) continue;
    const request = transaction.objectStore(type).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const rels = cursor.value?.relationships;
      if (rels) {
        let changed = false;
        for (const name of Object.keys(rels)) {
          if (gone(type, name)) {
            delete rels[name];
            changed = true;
          }
        }
        if (changed) cursor.update(cursor.value);
      }
      cursor.continue();
    };
  }
  if (!transaction.db.objectStoreNames.contains('__inverseRels__')) return;
  const request = transaction.objectStore('__inverseRels__').openCursor();
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    const row = cursor.value;
    if (row.type && row.relationship && gone(row.type, row.relationship)) {
      cursor.delete();
    }
    cursor.continue();
  };
};
export const backup = window.indexedDB
  ? new IndexedDBSource({
      schema,
      keyMap,
      name: 'backup',
      namespace: 'transcriber',
      defaultTransformOptions: {
        useBuffer: true,
      },
      autoUpgrade: false,
    })
  : ({} as IndexedDBSource);
//LocalKey.migration throws an error here?!
localStorage.setItem('migration', 'WAIT');
let migrating = 0;

if (backup?.cache) {
  backup.cache.migrateDB = function (db, event) {
    migrating++; //add one right away so everyone waits
    console.log('migrateDb', event);
    // Ensure that all models are registered
    findMissingModels(this.schema, db).forEach((model) => {
      console.log(
        `Registering IndexedDB model at version ${event.newVersion}: ${model}`
      );
      this.registerModel(db, model);
    });
    if (isElectron && event.newVersion === 2) {
      migrating++;
      saveOfflineProjectInfo(backup, memory).then(() => migrating--);
    }
    if (event.newVersion === 3) {
      //Summer 2021
      // Add missing `relatedIdentity` index. This is required.
      // https://github.com/orbitjs/orbit/pull/825
      const transaction = (event.target as IDBOpenDBRequest).transaction;
      if (transaction) {
        const objectStore = transaction.objectStore('__inverseRels__');
        if (!objectStore.indexNames.contains('relatedIdentity'))
          objectStore.createIndex('relatedIdentity', 'relatedIdentity', {
            unique: false,
          });
      }
    }
    if (event.newVersion === 4) {
      //Mar 2022
      // update public flags to false because we're going to start using them
      migrating++;
      updatePublicFlags(backup, memory).then(() => {
        moveTranscriptionState(backup, memory).then(() => migrating--);
      });
    }
    if (event.newVersion === 8) {
      //Feb 2024
      migrating++;
      fixVersion8(backup).then(() => {
        migrating--;
      });
    }
    if (event.newVersion === 13 && event.oldVersion < 13) {
      const transaction = (event.target as IDBOpenDBRequest).transaction;
      if (transaction) dropUndefinedRelationships(transaction);
    }
    migrating--;
  };
}
if (process.env.NODE_ENV === 'test') {
  console.log('upgrade skipped for test');
  localStorage.setItem(LocalKey.migration, schema.version.toString());
} else {
  waitForIt(
    'backup open',
    () => Boolean(backup?.cache?.isDBOpen),
    () => false,
    1000
  ).then(() => {
    backup
      ?.upgrade()
      .catch((e) => {
        console.log('upgrade error', e);
      })
      .finally(() =>
        waitForIt(
          'migration',
          () => !migrating,
          () => false,
          1000
        ).then(() => {
          console.log('upgrade complete');
          localStorage.setItem(LocalKey.migration, schema.version.toString());
        })
      );
  });
}

export const coordinator = new Coordinator();
coordinator.addSource(memory);
if (window.indexedDB) coordinator.addSource(backup);
