import { useEffect, useState } from 'react';
import {
  Briefcase,
  FileDown,
  FileText,
  History,
  Moon,
  PlugZap,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import { ApiSettingsView } from './components/ApiSettingsView';
import { HistoryView } from './components/HistoryView';
import { JobAnalysisView } from './components/JobAnalysisView';
import { PreviewEditExportView } from './components/PreviewEditExportView';
import { PrivacyVaultView } from './components/PrivacyVaultView';
import { ResumeUploadView } from './components/ResumeUploadView';
import { TailorView } from './components/TailorView';
import { WorkflowStepper } from './components/WorkflowStepper';
import { useAppStore, type ActiveTab } from './store/useAppStore';

const NAV_ITEMS: { id: ActiveTab; label: string; shortLabel: string; desc: string; icon: typeof PlugZap }[] = [
  { id: 'api', label: 'Model API', shortLabel: 'API', desc: 'BYOK Providers', icon: PlugZap },
  { id: 'resume', label: 'Master Resume', shortLabel: 'Resume', desc: 'Parse & Verify', icon: FileText },
  { id: 'jd', label: 'JD & ATS Score', shortLabel: 'JD', desc: 'Match Analysis', icon: Briefcase },
  { id: 'tailor', label: 'AI Tailor', shortLabel: 'Tailor', desc: 'P03–P08 Engine', icon: Sparkles },
  { id: 'export', label: 'Document Studio', shortLabel: 'Studio', desc: 'Preview & Export', icon: FileDown },
  { id: 'history', label: 'Version Library', shortLabel: 'History', desc: 'Saved Drafts', icon: History },
  { id: 'privacy', label: 'Privacy & Vault', shortLabel: 'Privacy', desc: 'Security Controls', icon: ShieldCheck },
];

const MOBILE_NAV = NAV_ITEMS.filter((n) => n.id !== 'privacy');

export default function App() {
  const {
    activeTab,
    setActiveTab,
    hydrate,
    apiProfiles,
    activeApiProfileId,
    sessionKeys,
    candidateProfile,
    jdProfile,
    generatedResumes,
    piiRedactionEnabled,
  } = useAppStore();

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('resumly_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#09090b' : '#f6f6f3');
    try {
      localStorage.setItem('resumly_theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const activeApi = apiProfiles.find((p) => p.id === activeApiProfileId);
  const apiReady = Boolean(activeApi && sessionKeys[activeApi.id]);
  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab)!;

  return (
    <div className="min-h-screen md:flex">
      {/* Desktop Command Rail */}
      <aside
        className="sticky top-0 hidden h-screen w-[256px] shrink-0 flex-col border-r p-4 backdrop-blur-xl md:flex"
        style={{ background: 'var(--bg-rail)', borderColor: 'var(--border-hairline)' }}
      >
        {/* Brand */}
        <div className="flex items-center justify-between px-2 py-1.5">
          <div className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl text-sm font-extrabold text-white shadow-lg"
              style={{
                background: 'linear-gradient(135deg, var(--accent-from), var(--accent-to))',
                boxShadow: '0 8px 20px -6px rgba(109, 94, 246, 0.7)',
              }}
            >
              R
            </div>
            <div>
              <h1 className="font-display text-[15px] font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>
                Resumly
              </h1>
              <p className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Resume Studio · BYOK
              </p>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="mt-6 flex-1 space-y-1">
          <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>
            Workspace
          </p>
          {NAV_ITEMS.map(({ id, label, desc, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className="group relative flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition"
                style={
                  active
                    ? {
                        background: 'var(--accent-soft)',
                        border: '1px solid var(--accent-border)',
                        color: 'var(--accent-text)',
                      }
                    : {
                        background: 'transparent',
                        border: '1px solid transparent',
                        color: 'var(--text-secondary)',
                      }
                }
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition"
                  style={
                    active
                      ? { background: 'var(--accent-solid)', color: '#fff' }
                      : { background: 'var(--bg-inset)', color: 'var(--text-muted)' }
                  }
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold leading-tight" style={{ color: active ? 'var(--text-primary)' : 'inherit' }}>
                    {label}
                  </div>
                  <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {desc}
                  </div>
                </div>
                {id === 'history' && generatedResumes.length > 0 && (
                  <span className="pill-neutral rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
                    {generatedResumes.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Live Status Tile */}
        <div className="card-subtle mt-4 space-y-2.5 p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${apiReady ? 'bg-emerald-400 pulse-dot' : 'bg-amber-400'}`}
              />
              <span className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
                {activeApi ? activeApi.modelId : 'Connect Model'}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span>PII Masking</span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${piiRedactionEnabled ? 'pill-emerald' : 'pill-amber'}`}>
              {piiRedactionEnabled ? 'Protected' : 'Off'}
            </span>
          </div>

          <button
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            className="flex w-full cursor-pointer items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition"
            style={{
              background: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <span>{theme === 'dark' ? 'Obsidian Dark' : 'Alabaster Light'}</span>
            {theme === 'dark' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col pb-24 md:pb-8">
        <header
          className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b px-4 py-3 backdrop-blur-xl md:px-8 md:py-3.5"
          style={{ background: 'var(--bg-header)', borderColor: 'var(--border-hairline)' }}
        >
          {/* Mobile Brand */}
          <div className="flex items-center gap-2.5 md:hidden">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-extrabold text-white"
              style={{ background: 'linear-gradient(135deg, var(--accent-from), var(--accent-to))' }}
            >
              R
            </div>
            <div>
              <div className="font-display text-sm font-bold leading-none" style={{ color: 'var(--text-primary)' }}>
                Resumly
              </div>
              <div className="mt-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {activeNav.label}
              </div>
            </div>
          </div>

          {/* Desktop Title */}
          <div className="hidden min-w-0 md:block lg:hidden">
            <div className="font-display text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
              {activeNav.label}
            </div>
          </div>

          {/* Workflow Stepper on Laptop / Desktop */}
          <WorkflowStepper
            activeTab={activeTab}
            onSelect={setActiveTab}
            hasApi={apiReady}
            hasResume={Boolean(candidateProfile)}
            hasJd={Boolean(jdProfile)}
            hasGenerated={generatedResumes.length > 0}
          />

          {/* Right Controls */}
          <div className="flex shrink-0 items-center gap-2">
            <span
              className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium sm:inline-flex ${
                apiReady ? 'pill-emerald' : 'pill-neutral'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${apiReady ? 'bg-emerald-400' : 'bg-zinc-400'}`} />
              {apiReady ? activeApi?.label : 'No live key'}
            </span>

            <button
              aria-label="Toggle theme"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition md:hidden"
              style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <button
              aria-label="Privacy controls"
              onClick={() => setActiveTab('privacy')}
              className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition md:hidden ${
                activeTab === 'privacy' ? 'pill-accent' : ''
              }`}
              style={
                activeTab === 'privacy'
                  ? undefined
                  : { background: 'var(--bg-surface)', borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }
              }
            >
              <ShieldCheck className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        <main key={activeTab} className="animate-view mx-auto w-full max-w-6xl flex-1 p-4 md:p-8">
          {activeTab === 'api' && <ApiSettingsView />}
          {activeTab === 'resume' && <ResumeUploadView />}
          {activeTab === 'jd' && <JobAnalysisView />}
          {activeTab === 'tailor' && <TailorView />}
          {activeTab === 'export' && <PreviewEditExportView />}
          {activeTab === 'history' && <HistoryView />}
          {activeTab === 'privacy' && <PrivacyVaultView />}
        </main>
      </div>

      {/* Floating Mobile Glass Dock */}
      <nav
        className="fixed inset-x-3 bottom-3 z-30 grid grid-cols-6 rounded-2xl border p-1.5 shadow-2xl backdrop-blur-2xl md:hidden"
        style={{
          background: 'var(--bg-rail)',
          borderColor: 'var(--border-strong)',
          marginBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        {MOBILE_NAV.map(({ id, shortLabel, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className="flex cursor-pointer flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition"
              style={
                active
                  ? {
                      background: 'linear-gradient(135deg, var(--accent-from), var(--accent-to))',
                      color: '#ffffff',
                      boxShadow: '0 6px 14px -4px rgba(109, 94, 246, 0.7)',
                    }
                  : { color: 'var(--text-muted)' }
              }
            >
              <Icon className="h-4 w-4" />
              <span>{shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
