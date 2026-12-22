import { Check } from 'lucide-react';
import type { ActiveTab } from '../store/useAppStore';

interface StepItem {
  id: ActiveTab;
  num: string;
  label: string;
  done: boolean;
}

interface WorkflowStepperProps {
  activeTab: ActiveTab;
  onSelect: (tab: ActiveTab) => void;
  hasApi: boolean;
  hasResume: boolean;
  hasJd: boolean;
  hasGenerated: boolean;
}

export function WorkflowStepper({
  activeTab,
  onSelect,
  hasApi,
  hasResume,
  hasJd,
  hasGenerated,
}: WorkflowStepperProps) {
  const steps: StepItem[] = [
    { id: 'api', num: '01', label: 'API', done: hasApi },
    { id: 'resume', num: '02', label: 'Resume', done: hasResume },
    { id: 'jd', num: '03', label: 'Target JD', done: hasJd },
    { id: 'tailor', num: '04', label: 'AI Tailor', done: hasGenerated },
    { id: 'export', num: '05', label: 'Studio', done: hasGenerated },
  ];

  return (
    <div className="hidden items-center gap-1 lg:flex xl:gap-1.5">
      {steps.map((step, idx) => {
        const active = activeTab === step.id;
        return (
          <div key={step.id} className="flex items-center gap-1.5">
            <button
              onClick={() => onSelect(step.id)}
              className="group inline-flex cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium transition"
              style={
                active
                  ? {
                      background: 'var(--accent-soft)',
                      border: '1px solid var(--accent-border)',
                      color: 'var(--accent-text)',
                    }
                  : step.done
                    ? {
                        background: 'var(--emerald-soft)',
                        border: '1px solid var(--emerald-border)',
                        color: 'var(--emerald-text)',
                      }
                    : {
                        background: 'transparent',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-muted)',
                      }
              }
            >
              <span
                className="flex h-4 w-4 items-center justify-center rounded-full font-mono text-[10px] font-semibold"
                style={
                  step.done && !active
                    ? { background: '#10b981', color: '#052e16' }
                    : active
                      ? { background: 'var(--accent-solid)', color: '#ffffff' }
                      : { background: 'var(--bg-inset)', color: 'var(--text-muted)' }
                }
              >
                {step.done && !active ? <Check className="h-2.5 w-2.5 stroke-[3]" /> : step.num}
              </span>
              <span className="whitespace-nowrap">{step.label}</span>
            </button>
            {idx < steps.length - 1 && (
              <div className="h-px w-3 shrink-0" style={{ background: step.done ? 'var(--emerald-border)' : 'var(--border-hairline)' }} />
            )}
          </div>
        );
      })}
    </div>
  );
}
