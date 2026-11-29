import { Check } from 'lucide-react';
import type { WorkflowStep } from '../types';

interface StepperProps {
  currentStep: WorkflowStep;
  onSelectStep: (step: WorkflowStep) => void;
  hasCase: boolean;
  messageCount: number;
  infractionCount: number;
  verifiedCount: number;
}

export function Stepper({
  currentStep,
  onSelectStep,
  hasCase,
  messageCount,
  infractionCount,
  verifiedCount,
}: StepperProps) {
  const steps: Array<{
    id: WorkflowStep;
    num: number;
    label: string;
    sub: string;
    completed: boolean;
    disabled: boolean;
  }> = [
    {
      id: 'setup',
      num: 1,
      label: 'Case Setup',
      sub: hasCase ? 'Case configured' : 'Create matter',
      completed: hasCase,
      disabled: false,
    },
    {
      id: 'import',
      num: 2,
      label: 'Import Messages',
      sub: messageCount > 0 ? `${messageCount} messages` : 'Paste or upload',
      completed: messageCount > 0,
      disabled: !hasCase,
    },
    {
      id: 'analyze',
      num: 3,
      label: 'BC FLA Analysis',
      sub: infractionCount > 0 ? `${infractionCount} flagged` : 'AI or Pre-Scan',
      completed: infractionCount > 0,
      disabled: !hasCase || messageCount === 0,
    },
    {
      id: 'review',
      num: 4,
      label: 'Review & Verify',
      sub: infractionCount > 0 ? `${verifiedCount}/${infractionCount} verified` : 'Edit exhibits',
      completed: infractionCount > 0 && verifiedCount > 0,
      disabled: !hasCase,
    },
    {
      id: 'export',
      num: 5,
      label: 'Court Exhibits',
      sub: infractionCount > 0 ? 'PDF / CSV / JSON' : 'Export package',
      completed: false,
      disabled: !hasCase || infractionCount === 0,
    },
  ];

  return (
    <nav className="stepper-bar no-print" aria-label="Evidence workflow steps">
      <div className="stepper-inner">
        {steps.map((s) => {
          const isActive = currentStep === s.id;
          return (
            <button
              key={s.id}
              type="button"
              className={`step-btn ${isActive ? 'active' : ''} ${s.completed ? 'completed' : ''}`}
              disabled={s.disabled}
              aria-current={isActive ? 'step' : undefined}
              onClick={() => onSelectStep(s.id)}
            >
              <span className="step-num">
                {s.completed && !isActive ? <Check size={13} /> : s.num}
              </span>
              <span className="step-meta">
                <span className="step-label">{s.label}</span>
                <span className="step-sub">{s.sub}</span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
