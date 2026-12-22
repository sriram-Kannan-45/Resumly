import Dexie, { type Table } from 'dexie';
import type { EncryptedSecret } from '../crypto/vault';
import type { ApiProfile } from '../llm/types';
import type {
  ATSCompatibilityReport,
  CandidateProfile,
  CustomizedResume,
  FactValidationReport,
  JobDescriptionProfile,
} from '../schemas';

export interface StoredApiKey {
  profileId: string;
  encrypted: EncryptedSecret;
  updatedAt: string;
}

export interface StoredJobDescription {
  jd_id: string;
  rawText: string;
  profile: JobDescriptionProfile;
  createdAt: string;
}

export interface StoredAtsReport {
  id: string;
  profileId: string;
  jdId: string;
  report: ATSCompatibilityReport;
  createdAt: string;
}

export interface StoredGeneratedResume {
  id: string;
  profileId: string;
  jdId: string;
  jobTitle: string;
  templateId: string;
  mode: 'ai' | 'deterministic';
  customized: CustomizedResume;
  factReport: FactValidationReport;
  atsReport: ATSCompatibilityReport;
  qualityNotes: string[];
  revertedPaths: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AppSettingsRecord {
  key: 'preferences';
  piiRedactionEnabled: boolean;
  keyStorageMode: 'session' | 'vault';
  defaultRelayUrl: string;
  updatedAt: string;
}

export class ResumlyDatabase extends Dexie {
  apiProfiles!: Table<ApiProfile, string>;
  encryptedKeys!: Table<StoredApiKey, string>;
  candidateProfiles!: Table<CandidateProfile, string>;
  jobDescriptions!: Table<StoredJobDescription, string>;
  atsReports!: Table<StoredAtsReport, string>;
  generatedResumes!: Table<StoredGeneratedResume, string>;
  settings!: Table<AppSettingsRecord, string>;

  constructor(name = 'resumly_local_db') {
    super(name);
    this.version(1).stores({
      apiProfiles: 'id, presetId, isDefault, updatedAt',
      encryptedKeys: 'profileId, updatedAt',
      candidateProfiles: 'profile_id, updated_at',
      jobDescriptions: 'jd_id, createdAt',
      atsReports: 'id, profileId, jdId, createdAt',
      settings: 'key',
    });
    this.version(2).stores({
      apiProfiles: 'id, presetId, isDefault, updatedAt',
      encryptedKeys: 'profileId, updatedAt',
      candidateProfiles: 'profile_id, updated_at',
      jobDescriptions: 'jd_id, createdAt',
      atsReports: 'id, profileId, jdId, createdAt',
      generatedResumes: 'id, profileId, jdId, updatedAt',
      settings: 'key',
    });
  }
}

export const db = new ResumlyDatabase();

export async function purgeAllLocalData(database: ResumlyDatabase = db): Promise<void> {
  await database.transaction(
    'rw',
    [
      database.apiProfiles,
      database.encryptedKeys,
      database.candidateProfiles,
      database.jobDescriptions,
      database.atsReports,
      database.generatedResumes,
      database.settings,
    ],
    async () => {
      await Promise.all([
        database.apiProfiles.clear(),
        database.encryptedKeys.clear(),
        database.candidateProfiles.clear(),
        database.jobDescriptions.clear(),
        database.atsReports.clear(),
        database.generatedResumes.clear(),
        database.settings.clear(),
      ]);
    }
  );
}
