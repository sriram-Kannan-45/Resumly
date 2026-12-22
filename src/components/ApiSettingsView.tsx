import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  PlugZap,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { probeCapabilities } from '../core/llm/adapter';
import { getPresetById, PROVIDER_PRESETS } from '../core/llm/presets';
import type { ApiProfile, RoutingMode } from '../core/llm/types';
import { useAppStore } from '../store/useAppStore';

const PROVIDER_META: Record<string, { code: string; color: string }> = {
  openai: { code: 'OA', color: '#10b981' },
  openrouter: { code: 'OR', color: '#6366f1' },
  gemini: { code: 'GM', color: '#3b82f6' },
  anthropic: { code: 'AN', color: '#d97706' },
  groq: { code: 'GQ', color: '#f97316' },
  deepseek: { code: 'DS', color: '#0ea5e9' },
  mistral: { code: 'MS', color: '#f43f5e' },
  together: { code: 'TG', color: '#8b5cf6' },
  xai: { code: 'xA', color: '#71717a' },
  'azure-openai': { code: 'AZ', color: '#0284c7' },
  custom: { code: 'CU', color: '#14b8a6' },
};

export function ApiSettingsView() {
  const {
    apiProfiles,
    activeApiProfileId,
    sessionKeys,
    keyStorageMode,
    defaultRelayUrl,
    saveApiProfile,
    unlockVaultKey,
    updateApiCapabilities,
    deleteApiProfile,
    setActiveApiProfile,
    updatePreferences,
    setLastError,
    setActiveTab,
  } = useAppStore();

  const [presetId, setPresetId] = useState('openai');
  const preset = useMemo(() => getPresetById(presetId), [presetId]);

  const [label, setLabel] = useState(preset.label);
  const [baseUrl, setBaseUrl] = useState(preset.defaultBaseUrl);
  const [modelId, setModelId] = useState(preset.exampleModel);
  const [authHeader, setAuthHeader] = useState(preset.authHeader);
  const [authPrefix, setAuthPrefix] = useState(preset.authPrefix);
  const [apiKey, setApiKey] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [routingMode, setRoutingMode] = useState<RoutingMode>('auto');
  const [relayUrl, setRelayUrl] = useState(defaultRelayUrl);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [unlockPass, setUnlockPass] = useState('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handlePresetChange = (nextId: string) => {
    const p = getPresetById(nextId);
    setPresetId(nextId);
    setLabel(p.label);
    setBaseUrl(p.defaultBaseUrl);
    setModelId(p.exampleModel);
    setAuthHeader(p.authHeader);
    setAuthPrefix(p.authPrefix);
    setShowAdvanced(nextId === 'custom' || nextId === 'azure-openai');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    if (!baseUrl.trim() || !modelId.trim()) {
      setStatusMsg({ kind: 'err', text: 'Base URL and Model ID are required.' });
      return;
    }
    if (keyStorageMode === 'vault' && apiKey.trim() && passphrase.trim().length < 4) {
      setStatusMsg({ kind: 'err', text: 'Enter a vault passphrase (min 4 chars) to encrypt your key.' });
      return;
    }

    const now = new Date().toISOString();
    const profile: ApiProfile = {
      id: `api_${Date.now().toString(36)}`,
      label: label.trim() || preset.label,
      presetId,
      kind: preset.kind,
      baseUrl: baseUrl.trim(),
      modelId: modelId.trim(),
      authHeader: authHeader.trim() || 'Authorization',
      authPrefix,
      routingMode,
      relayUrl: relayUrl.trim() || '/v1/relay/chat',
      timeoutMs: 90_000,
      maxRetries: 2,
      isDefault: true,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await saveApiProfile(profile, apiKey, passphrase);
      setApiKey('');
      setPassphrase('');
      setStatusMsg({
        kind: 'ok',
        text: `Saved "${profile.label}" (${profile.modelId}). Click Test Connection below to verify and auto-detect JSON tier.`,
      });
    } catch (err) {
      setStatusMsg({ kind: 'err', text: (err as Error).message });
    }
  };

  const handleProbe = async (profile: ApiProfile) => {
    setStatusMsg(null);
    const key = sessionKeys[profile.id];
    if (!key) {
      setStatusMsg({
        kind: 'err',
        text: 'API key is not unlocked in memory for this session. Re-enter or unlock it below.',
      });
      return;
    }
    setTestingId(profile.id);
    try {
      const caps = await probeCapabilities(profile, key);
      await updateApiCapabilities(profile.id, caps);
      setStatusMsg({
        kind: caps.reachable ? 'ok' : 'err',
        text: caps.reachable
          ? `Verified! JSON Tier ${caps.jsonTier} ready in ${caps.latencyMs}ms.`
          : `Reached endpoint, but probe could not confirm JSON output: ${caps.notes.join(' | ')}`,
      });
    } catch (err) {
      const msg = (err as Error).message;
      setLastError(msg);
      setStatusMsg({ kind: 'err', text: msg });
    } finally {
      setTestingId(null);
    }
  };

  const handleUnlock = async (profileId: string) => {
    const ok = await unlockVaultKey(profileId, unlockPass);
    if (ok) {
      setUnlockPass('');
      setStatusMsg({ kind: 'ok', text: 'API key decrypted into session memory.' });
    } else {
      setStatusMsg({ kind: 'err', text: 'Wrong passphrase or no encrypted key stored for this profile.' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Studio Hero */}
      <section className="card relative overflow-hidden p-6 md:p-8">
        <div
          className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full blur-3xl opacity-25"
          style={{ background: 'linear-gradient(135deg, var(--accent-from), var(--accent-to))' }}
        />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <span className="pill-accent inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold">
              <Sparkles className="h-3 w-3" />
              Bring Your Own Model · Zero Vendor Lock-In
            </span>
            <h2 className="font-display mt-3 text-2xl font-bold tracking-tight md:text-3xl" style={{ color: 'var(--text-primary)' }}>
              Tailor resumes with any model API — factually verified.
            </h2>
            <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Connect OpenAI, Claude, Gemini, OpenRouter, Groq, DeepSeek, or any custom endpoint. Keys stay encrypted on your device, PII is masked before sending, and every rewritten claim is audited deterministically.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button className="btn-secondary text-xs" onClick={() => setActiveTab('resume')}>
              Skip to Resume Upload
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Mini trust metrics row */}
        <div className="relative mt-6 grid gap-3 sm:grid-cols-3">
          {[
            ['11+ Providers', 'Plus any custom OpenAI-compat URL', PlugZap],
            ['3-Tier JSON', 'Auto-adapts to weak & reasoning APIs', Sparkles],
            ['Local-First Privacy', 'PII redacted · AES-256-GCM vault', ShieldCheck],
          ].map(([title, sub, Icon]) => {
            const C = Icon as typeof PlugZap;
            return (
              <div key={title as string} className="card-subtle flex items-center gap-3 p-3.5">
                <span className="pill-accent flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
                  <C className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{title as string}</div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{sub as string}</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Provider Gallery + Form */}
      <section className="card p-6 md:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
              Choose a Provider
            </h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              Select a preset below to pre-fill URL, auth format, and recommended model.
            </p>
          </div>
          <span className="pill-neutral inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium">
            <KeyRound className="h-3.5 w-3.5" />
            {keyStorageMode === 'session' ? 'Memory-Only Session' : 'AES-256-GCM Vault'}
          </span>
        </div>

        {/* Clickable Provider Gallery */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
          {PROVIDER_PRESETS.map((p) => {
            const meta = PROVIDER_META[p.id] ?? { code: 'AI', color: '#7c6cf8' };
            const selected = p.id === presetId;
            return (
              <button
                type="button"
                key={p.id}
                onClick={() => handlePresetChange(p.id)}
                className={`card-interactive flex cursor-pointer items-center gap-2.5 p-3 text-left ${selected ? 'card-selected' : ''}`}
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-bold text-white"
                  style={{ background: meta.color }}
                >
                  {meta.code}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {p.label.replace(' (Native)', '').replace(' (Any Model)', '')}
                  </div>
                  <div className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {p.defaultSupportsStrictSchema ? 'Strict Schema' : 'Auto-Probed'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSave} className="mt-6 space-y-5 border-t pt-6" style={{ borderColor: 'var(--border-hairline)' }}>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Profile Name
              </label>
              <input className="input-field" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Work OpenAI / Fast Groq" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Model ID
              </label>
              <input className="input-field font-mono text-xs" value={modelId} onChange={(e) => setModelId(e.target.value)} placeholder="gpt-4o-mini" required />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                API Key
              </label>
              <input
                className="input-field font-mono text-xs"
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Paste your key (never sent to any third party)"
                autoComplete="off"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                API Base URL
              </label>
              <input className="input-field font-mono text-xs" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" required />
            </div>
          </div>

          {/* Segmented Controls */}
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Network Routing
              </label>
              <div className="card-subtle grid grid-cols-3 gap-1 p-1">
                {([
                  ['auto', 'Auto'],
                  ['direct', 'Direct'],
                  ['relay', 'CORS Relay'],
                ] as const).map(([val, text]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setRoutingMode(val)}
                    className="cursor-pointer rounded-lg py-1.5 text-xs font-semibold transition"
                    style={
                      routingMode === val
                        ? { background: 'var(--accent-solid)', color: '#ffffff' }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Key Persistence
              </label>
              <div className="card-subtle grid grid-cols-2 gap-1 p-1">
                {([
                  ['session', 'Session Only'],
                  ['vault', 'Encrypted Vault'],
                ] as const).map(([val, text]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => void updatePreferences({ keyStorageMode: val })}
                    className="cursor-pointer rounded-lg py-1.5 text-xs font-semibold transition"
                    style={
                      keyStorageMode === val
                        ? { background: 'var(--accent-solid)', color: '#ffffff' }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {keyStorageMode === 'vault' && (
            <div className="max-w-sm">
              <label className="mb-1.5 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Vault Encryption Passphrase
              </label>
              <input
                className="input-field"
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Min 4 characters (stays on device)"
                autoComplete="off"
              />
            </div>
          )}

          {/* Collapsible Advanced Auth & Relay */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="cursor-pointer text-xs font-medium transition hover:underline"
              style={{ color: 'var(--accent-text)' }}
            >
              {showAdvanced ? 'Hide' : 'Show'} advanced auth headers &amp; relay URL
            </button>
            {showAdvanced && (
              <div className="mt-3 grid gap-4 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Auth Header</label>
                  <input className="input-field font-mono text-xs" value={authHeader} onChange={(e) => setAuthHeader(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Auth Prefix</label>
                  <input className="input-field font-mono text-xs" value={authPrefix} onChange={(e) => setAuthPrefix(e.target.value)} placeholder="Bearer " />
                </div>
                <div>
                  <label className="mb-1 block text-xs" style={{ color: 'var(--text-muted)' }}>Relay Endpoint</label>
                  <input className="input-field font-mono text-xs" value={relayUrl} onChange={(e) => setRelayUrl(e.target.value)} />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{preset.notes}</p>
            <button type="submit" className="btn-primary">
              <PlugZap className="h-4 w-4" />
              Save Profile
            </button>
          </div>
        </form>

        {statusMsg && (
          <div
            className={`mt-5 flex items-start gap-2.5 rounded-xl p-3.5 text-sm ${
              statusMsg.kind === 'ok' ? 'pill-emerald' : 'pill-amber'
            }`}
          >
            {statusMsg.kind === 'ok' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}
      </section>

      {/* Saved Profiles */}
      <section className="card p-6 md:p-7">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            Connected Profiles
          </h3>
          <span className="pill-neutral rounded-full px-2.5 py-0.5 font-mono text-xs tabular-nums">
            {apiProfiles.length}
          </span>
        </div>

        {apiProfiles.length === 0 ? (
          <div className="card-subtle mt-4 p-8 text-center">
            <PlugZap className="mx-auto h-7 w-7 opacity-40" style={{ color: 'var(--text-muted)' }} />
            <p className="mt-2 text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
              No API profiles saved yet
            </p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Pick any provider above and add your API key to auto-detect its JSON tier and speed.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {apiProfiles.map((p) => {
              const isActive = p.id === activeApiProfileId;
              const hasLiveKey = Boolean(sessionKeys[p.id]);
              const meta = PROVIDER_META[p.presetId] ?? { code: 'AI', color: '#7c6cf8' };
              return (
                <div
                  key={p.id}
                  className={`card-interactive p-4 ${isActive ? 'card-selected' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-bold text-white"
                        style={{ background: meta.color }}
                      >
                        {meta.code}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{p.label}</span>
                          <span className="pill-neutral rounded-md px-2 py-0.5 font-mono text-[11px]">{p.modelId}</span>
                          {hasLiveKey ? (
                            <span className="pill-emerald inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 pulse-dot" />
                              Ready
                            </span>
                          ) : (
                            <span className="pill-amber rounded-full px-2 py-0.5 text-[10px] font-semibold">
                              Key Locked
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          <span className="truncate font-mono">{p.baseUrl}</span>
                          {p.capabilities && (
                            <>
                              <span>·</span>
                              <span className="font-semibold tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                                Tier {p.capabilities.jsonTier} · {p.capabilities.latencyMs}ms
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isActive && (
                        <button className="btn-secondary py-1.5 text-xs" onClick={() => void setActiveApiProfile(p.id)}>
                          Set Active
                        </button>
                      )}
                      <button
                        className="btn-primary py-1.5 text-xs"
                        disabled={testingId === p.id}
                        onClick={() => void handleProbe(p)}
                      >
                        {testingId === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
                        Test Connection
                      </button>
                      <button
                        className="btn-danger px-2.5 py-1.5 text-xs"
                        aria-label={`Delete ${p.label}`}
                        onClick={() => void deleteApiProfile(p.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {!hasLiveKey && keyStorageMode === 'vault' && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--border-hairline)' }}>
                      <Lock className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                      <input
                        className="input-field max-w-xs py-1.5 text-xs"
                        type="password"
                        placeholder="Enter vault passphrase to unlock"
                        value={unlockPass}
                        onChange={(e) => setUnlockPass(e.target.value)}
                      />
                      <button className="btn-secondary py-1.5 text-xs" onClick={() => void handleUnlock(p.id)}>
                        Unlock Key
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
