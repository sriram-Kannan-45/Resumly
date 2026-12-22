import { create } from 'zustand';
import { decryptSecret, encryptSecret } from '../core/crypto/vault';
import { addUserVerifiedSkill } from '../core/customizer/pipeline';
import type { ApiProfile, ModelCapabilities } from '../core/llm/types';
import type {
  ATSCompatibilityReport,
  CandidateProfile,
  JobDescriptionProfile,
} from '../core/schemas';
import { db, purgeAllLocalData, type StoredGeneratedResume } from '../core/storage/db';

export type ActiveTab = 'api' | 'resume' | 'jd' | 'tailor' | 'export' | 'history' | 'privacy';

interface AppState {
  activeTab: ActiveTab;
  hydrated: boolean;
  apiProfiles: ApiProfile[];
  activeApiProfileId: string | null;
  sessionKeys: Record<string, string>;
  candidateProfile: CandidateProfile | null;
  jdRawText: string;
  jdProfile: JobDescriptionProfile | null;
  atsReport: ATSCompatibilityReport | null;
  generatedResumes: StoredGeneratedResume[];
  activeGeneratedId: string | null;
  piiRedactionEnabled: boolean;
  keyStorageMode: 'session' | 'vault';
  defaultRelayUrl: string;
  lastError: string | null;

  setActiveTab: (tab: ActiveTab) => void;
  setLastError: (msg: string | null) => void;
  hydrate: () => Promise<void>;
  saveApiProfile: (profile: ApiProfile, apiKey: string, passphrase?: string) => Promise<void>;
  unlockVaultKey: (profileId: string, passphrase: string) => Promise<boolean>;
  updateApiCapabilities: (profileId: string, caps: ModelCapabilities) => Promise<void>;
  deleteApiProfile: (profileId: string) => Promise<void>;
  setActiveApiProfile: (profileId: string) => Promise<void>;
  setCandidateProfile: (profile: CandidateProfile | null) => Promise<void>;
  addVerifiedSkill: (skillName: string) => Promise<void>;
  updateCandidateContact: (patch: Partial<CandidateProfile['contact']>) => Promise<void>;
  setJdRawText: (text: string) => void;
  setJdAnalysis: (rawText: string, jd: JobDescriptionProfile, ats: ATSCompatibilityReport | null) => Promise<void>;
  saveGeneratedResume: (entry: StoredGeneratedResume) => Promise<void>;
  updateGeneratedResume: (entry: StoredGeneratedResume) => Promise<void>;
  deleteGeneratedResume: (id: string) => Promise<void>;
  setActiveGeneratedId: (id: string | null) => void;
  updatePreferences: (prefs: {
    piiRedactionEnabled?: boolean;
    keyStorageMode?: 'session' | 'vault';
    defaultRelayUrl?: string;
  }) => Promise<void>;
  purgeAll: () => Promise<void>;
}

export const useAppStore = create<AppState>((set, get) => ({
  activeTab: 'api',
  hydrated: false,
  apiProfiles: [],
  activeApiProfileId: null,
  sessionKeys: {},
  candidateProfile: null,
  jdRawText: '',
  jdProfile: null,
  atsReport: null,
  generatedResumes: [],
  activeGeneratedId: null,
  piiRedactionEnabled: true,
  keyStorageMode: 'session',
  defaultRelayUrl: '/v1/relay/chat',
  lastError: null,

  setActiveTab: (tab) => set({ activeTab: tab, lastError: null }),
  setLastError: (msg) => set({ lastError: msg }),

  hydrate: async () => {
    try {
      const [profiles, candidates, jds, reports, generated, prefs] = await Promise.all([
        db.apiProfiles.orderBy('updatedAt').reverse().toArray(),
        db.candidateProfiles.orderBy('updated_at').reverse().toArray(),
        db.jobDescriptions.orderBy('createdAt').reverse().toArray(),
        db.atsReports.orderBy('createdAt').reverse().toArray(),
        db.generatedResumes.orderBy('updatedAt').reverse().toArray(),
        db.settings.get('preferences'),
      ]);

      const defaultApi = profiles.find((p) => p.isDefault) ?? profiles[0] ?? null;
      set({
        hydrated: true,
        apiProfiles: profiles,
        activeApiProfileId: defaultApi?.id ?? null,
        candidateProfile: candidates[0] ?? null,
        jdRawText: jds[0]?.rawText ?? '',
        jdProfile: jds[0]?.profile ?? null,
        atsReport: reports[0]?.report ?? null,
        generatedResumes: generated,
        activeGeneratedId: generated[0]?.id ?? null,
        piiRedactionEnabled: prefs?.piiRedactionEnabled ?? true,
        keyStorageMode: prefs?.keyStorageMode ?? 'session',
        defaultRelayUrl: prefs?.defaultRelayUrl ?? '/v1/relay/chat',
      });
    } catch {
      set({ hydrated: true });
    }
  },

  saveApiProfile: async (profile, apiKey, passphrase) => {
    const normalized: ApiProfile = { ...profile, updatedAt: new Date().toISOString() };
    await db.apiProfiles.put(normalized);

    if (normalized.isDefault) {
      const others = await db.apiProfiles.where('id').notEqual(normalized.id).toArray();
      await Promise.all(
        others.filter((o) => o.isDefault).map((o) => db.apiProfiles.update(o.id, { isDefault: false }))
      );
    }

    const mode = get().keyStorageMode;
    if (mode === 'vault' && passphrase && apiKey.trim()) {
      const encrypted = await encryptSecret(apiKey.trim(), passphrase);
      await db.encryptedKeys.put({
        profileId: normalized.id,
        encrypted,
        updatedAt: new Date().toISOString(),
      });
    }

    const all = await db.apiProfiles.orderBy('updatedAt').reverse().toArray();
    set((s) => ({
      apiProfiles: all,
      activeApiProfileId: normalized.id,
      sessionKeys: apiKey.trim()
        ? { ...s.sessionKeys, [normalized.id]: apiKey.trim() }
        : s.sessionKeys,
    }));
  },

  unlockVaultKey: async (profileId, passphrase) => {
    const row = await db.encryptedKeys.get(profileId);
    if (!row) return false;
    try {
      const key = await decryptSecret(row.encrypted, passphrase);
      set((s) => ({ sessionKeys: { ...s.sessionKeys, [profileId]: key }, lastError: null }));
      return true;
    } catch {
      set({ lastError: 'Incorrect vault passphrase — could not decrypt API key.' });
      return false;
    }
  },

  updateApiCapabilities: async (profileId, caps) => {
    await db.apiProfiles.update(profileId, {
      capabilities: caps,
      updatedAt: new Date().toISOString(),
    });
    const all = await db.apiProfiles.orderBy('updatedAt').reverse().toArray();
    set({ apiProfiles: all });
  },

  deleteApiProfile: async (profileId) => {
    await Promise.all([db.apiProfiles.delete(profileId), db.encryptedKeys.delete(profileId)]);
    const all = await db.apiProfiles.orderBy('updatedAt').reverse().toArray();
    set((s) => {
      const nextKeys = { ...s.sessionKeys };
      delete nextKeys[profileId];
      return {
        apiProfiles: all,
        sessionKeys: nextKeys,
        activeApiProfileId: s.activeApiProfileId === profileId ? (all[0]?.id ?? null) : s.activeApiProfileId,
      };
    });
  },

  setActiveApiProfile: async (profileId) => {
    const target = get().apiProfiles.find((p) => p.id === profileId);
    if (!target) return;
    await db.apiProfiles.update(profileId, { isDefault: true, updatedAt: new Date().toISOString() });
    const others = await db.apiProfiles.where('id').notEqual(profileId).toArray();
    await Promise.all(others.map((o) => db.apiProfiles.update(o.id, { isDefault: false })));
    const all = await db.apiProfiles.orderBy('updatedAt').reverse().toArray();
    set({ apiProfiles: all, activeApiProfileId: profileId });
  },

  setCandidateProfile: async (profile) => {
    if (profile) {
      await db.candidateProfiles.put({ ...profile, updated_at: new Date().toISOString() });
    }
    set({ candidateProfile: profile });
  },

  addVerifiedSkill: async (skillName) => {
    const cur = get().candidateProfile;
    if (!cur) return;
    const updated = addUserVerifiedSkill(cur, skillName);
    await db.candidateProfiles.put(updated);
    set({ candidateProfile: updated });
  },

  updateCandidateContact: async (patch) => {
    const cur = get().candidateProfile;
    if (!cur) return;
    const updated: CandidateProfile = {
      ...cur,
      contact: { ...cur.contact, ...patch },
      updated_at: new Date().toISOString(),
    };
    await db.candidateProfiles.put(updated);
    set({ candidateProfile: updated });
  },

  setJdRawText: (text) => set({ jdRawText: text }),

  setJdAnalysis: async (rawText, jd, ats) => {
    await db.jobDescriptions.put({
      jd_id: jd.jd_id,
      rawText,
      profile: jd,
      createdAt: new Date().toISOString(),
    });
    const candidate = get().candidateProfile;
    if (ats && candidate) {
      await db.atsReports.put({
        id: `ats_${Date.now().toString(36)}`,
        profileId: candidate.profile_id,
        jdId: jd.jd_id,
        report: ats,
        createdAt: new Date().toISOString(),
      });
    }
    set({ jdRawText: rawText, jdProfile: jd, atsReport: ats });
  },

  saveGeneratedResume: async (entry) => {
    await db.generatedResumes.put(entry);
    const list = await db.generatedResumes.orderBy('updatedAt').reverse().toArray();
    set({ generatedResumes: list, activeGeneratedId: entry.id });
  },

  updateGeneratedResume: async (entry) => {
    const updated = { ...entry, updatedAt: new Date().toISOString() };
    await db.generatedResumes.put(updated);
    const list = await db.generatedResumes.orderBy('updatedAt').reverse().toArray();
    set({ generatedResumes: list });
  },

  deleteGeneratedResume: async (id) => {
    await db.generatedResumes.delete(id);
    const list = await db.generatedResumes.orderBy('updatedAt').reverse().toArray();
    set((s) => ({
      generatedResumes: list,
      activeGeneratedId: s.activeGeneratedId === id ? (list[0]?.id ?? null) : s.activeGeneratedId,
    }));
  },

  setActiveGeneratedId: (id) => set({ activeGeneratedId: id }),

  updatePreferences: async (prefs) => {
    const cur = get();
    const next = {
      key: 'preferences' as const,
      piiRedactionEnabled: prefs.piiRedactionEnabled ?? cur.piiRedactionEnabled,
      keyStorageMode: prefs.keyStorageMode ?? cur.keyStorageMode,
      defaultRelayUrl: prefs.defaultRelayUrl ?? cur.defaultRelayUrl,
      updatedAt: new Date().toISOString(),
    };
    await db.settings.put(next);
    set({
      piiRedactionEnabled: next.piiRedactionEnabled,
      keyStorageMode: next.keyStorageMode,
      defaultRelayUrl: next.defaultRelayUrl,
    });
  },

  purgeAll: async () => {
    await purgeAllLocalData();
    set({
      apiProfiles: [],
      activeApiProfileId: null,
      sessionKeys: {},
      candidateProfile: null,
      jdRawText: '',
      jdProfile: null,
      atsReport: null,
      generatedResumes: [],
      activeGeneratedId: null,
      piiRedactionEnabled: true,
      keyStorageMode: 'session',
      defaultRelayUrl: '/v1/relay/chat',
      lastError: null,
    });
  },
}));
