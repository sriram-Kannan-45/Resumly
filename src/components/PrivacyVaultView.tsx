import { useState } from 'react';
import { ArrowRight, Database, KeyRound, Laptop, ShieldCheck, Trash2 } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export function PrivacyVaultView() {
  const {
    apiProfiles,
    candidateProfile,
    generatedResumes,
    piiRedactionEnabled,
    keyStorageMode,
    updatePreferences,
    purgeAll,
  } = useAppStore();
  const [confirming, setConfirming] = useState(false);
  const [purged, setPurged] = useState(false);

  const handlePurge = async () => {
    await purgeAll();
    setConfirming(false);
    setPurged(true);
  };

  return (
    <div className="space-y-6">
      <section className="card space-y-6 p-6 md:p-7">
        <div className="flex items-start gap-3.5">
          <span className="pill-emerald flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
              Privacy &amp; Security Center
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Zero accounts, zero telemetry, zero central database. Resume text leaves this device <strong>only</strong> when you call your chosen model API.
            </p>
          </div>
        </div>

        {/* Visual Data Flow Strip */}
        <div className="card-subtle grid items-center gap-3 p-4 sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
          {[
            ['Your Device', 'Parsed locally in browser', Laptop],
            ['PII Redactor', piiRedactionEnabled ? 'Tokens masked' : 'Bypassed', ShieldCheck],
            ['Your Model API', 'Zero third-party storage', KeyRound],
          ].map(([title, sub, Icon], idx) => {
            const C = Icon as typeof Laptop;
            return (
              <div key={title as string} className="contents">
                {idx > 0 && (
                  <ArrowRight className="mx-auto hidden h-4 w-4 sm:block" style={{ color: 'var(--text-muted)' }} />
                )}
                <div className="flex items-center gap-3 rounded-xl border p-3" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-hairline)' }}>
                  <C className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
                  <div>
                    <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{title as string}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{sub as string}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Tactile Switch */}
        <div className="card-subtle flex items-center justify-between gap-4 p-4">
          <div>
            <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              Mask Personal Identifiers Before API Calls
            </div>
            <div className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              Replaces name, email, phone, and profile URLs with tokens locally and restores them on return.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={piiRedactionEnabled}
            data-on={piiRedactionEnabled}
            className="toggle-track"
            onClick={() => void updatePreferences({ piiRedactionEnabled: !piiRedactionEnabled })}
          >
            <span className="toggle-thumb" />
          </button>
        </div>

        {/* Stats Tiles */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="card-subtle p-4">
            <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <KeyRound className="h-3.5 w-3.5" /> Key Storage
            </div>
            <div className="mt-1.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              {keyStorageMode === 'session' ? 'Memory-Only' : 'AES-256-GCM Vault'}
            </div>
          </div>
          <div className="card-subtle p-4">
            <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <Database className="h-3.5 w-3.5" /> API Profiles
            </div>
            <div className="font-display mt-1.5 text-lg font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
              {apiProfiles.length}
            </div>
          </div>
          <div className="card-subtle p-4">
            <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <Database className="h-3.5 w-3.5" /> Saved Drafts
            </div>
            <div className="font-display mt-1.5 text-lg font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
              {generatedResumes.length} · {candidateProfile ? '1 master' : '0 master'}
            </div>
          </div>
        </div>
      </section>

      {/* Danger Zone */}
      <section className="card space-y-4 p-6 md:p-7" style={{ borderColor: 'var(--rose-border)' }}>
        <h3 className="font-display text-base font-bold" style={{ color: 'var(--rose-text)' }}>
          Permanent Local Wipe
        </h3>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Deletes all API profiles, encrypted keys, master resume data, job descriptions, ATS reports, and saved tailored versions from this browser.
        </p>
        {!confirming ? (
          <button
            className="btn-danger"
            onClick={() => {
              setPurged(false);
              setConfirming(true);
            }}
          >
            <Trash2 className="h-4 w-4" />
            Delete All Local Data &amp; Keys
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <button
              className="btn-primary"
              style={{ background: '#e11d48', boxShadow: 'none' }}
              onClick={() => void handlePurge()}
            >
              Confirm Permanent Wipe
            </button>
            <button className="btn-secondary" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        )}
        {purged && <p className="text-sm font-medium" style={{ color: 'var(--emerald-text)' }}>All local data and session keys have been cleared.</p>}
      </section>
    </div>
  );
}
