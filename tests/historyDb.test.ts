import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { analyzeJobDescriptionDeterministic } from '../src/core/ats/atsAnalyzer';
import { customizeResumeDeterministic } from '../src/core/customizer/pipeline';
import { buildCandidateProfileFromText } from '../src/core/parser/resumeParser';
import { purgeAllLocalData, ResumlyDatabase } from '../src/core/storage/db';

describe('ResumlyDatabase v2 & version history (Sprint 4)', () => {
  it('stores multiple tailored resume versions without mutating master profile and purges cleanly', async () => {
    const db = new ResumlyDatabase(`test_db_${Date.now()}`);
    const master = buildCandidateProfileFromText({
      rawText: `Dev User\ndev@example.com\nSkills\nPython, SQL\nExperience\nBeta Inc 2022 - Present\n- Built Python ETL.`,
      fileName: 'dev.txt',
      fileType: 'txt',
    });
    await db.candidateProfiles.put(master);

    const jd1 = analyzeJobDescriptionDeterministic('Python Dev\nRequired\nPython');
    const jd2 = analyzeJobDescriptionDeterministic('SQL Analyst\nRequired\nSQL');
    const r1 = customizeResumeDeterministic(master, jd1);
    const r2 = customizeResumeDeterministic(master, jd2);

    const now = new Date().toISOString();
    await db.generatedResumes.put({
      id: 'v1',
      profileId: master.profile_id,
      jdId: jd1.jd_id,
      jobTitle: jd1.job_title,
      templateId: 'modern-sans',
      mode: 'deterministic',
      customized: r1.customized,
      factReport: r1.factReport,
      atsReport: r1.atsReport,
      qualityNotes: [],
      revertedPaths: [],
      createdAt: now,
      updatedAt: now,
    });
    await db.generatedResumes.put({
      id: 'v2',
      profileId: master.profile_id,
      jdId: jd2.jd_id,
      jobTitle: jd2.job_title,
      templateId: 'classic-serif',
      mode: 'deterministic',
      customized: r2.customized,
      factReport: r2.factReport,
      atsReport: r2.atsReport,
      qualityNotes: [],
      revertedPaths: [],
      createdAt: now,
      updatedAt: now,
    });

    expect(await db.generatedResumes.count()).toBe(2);
    const savedMaster = await db.candidateProfiles.get(master.profile_id);
    expect(savedMaster?.raw_text).toBe(master.raw_text);

    await purgeAllLocalData(db);
    expect(await db.generatedResumes.count()).toBe(0);
    expect(await db.candidateProfiles.count()).toBe(0);
    db.close();
  });
});
