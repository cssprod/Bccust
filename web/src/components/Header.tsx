import { Scale, ShieldCheck, ShieldAlert, LogIn, LogOut, Cloud, HardDrive } from 'lucide-react';
import type { AuthSession, CaseRecord } from '../types';

interface HeaderProps {
  cases: CaseRecord[];
  activeCase: CaseRecord | null;
  onSelectCase: (caseId: string) => void;
  session: AuthSession | null;
  storageSource: 'base' | 'local';
  onSignIn: () => void;
  onSignOut: () => void;
}

export function Header({
  cases,
  activeCase,
  onSelectCase,
  session,
  storageSource,
  onSignIn,
  onSignOut,
}: HeaderProps) {
  const anonymizeOn = activeCase ? activeCase.anonymize : true;

  return (
    <header className="app-header no-print">
      <div className="header-inner">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <Scale size={20} />
          </div>
          <div>
            <div className="brand-title">BC Parenting Log</div>
            <div className="brand-subtitle">
              BC Family Law Act (ss. 1, 37, 41, 61) Evidence Organizer
            </div>
          </div>
        </div>

        <div className="header-controls">
          {cases.length > 0 && (
            <select
              aria-label="Active Case"
              className="case-picker"
              value={activeCase?.id ?? ''}
              onChange={(e) => onSelectCase(e.target.value)}
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.case_name} {c.file_number ? `(${c.file_number})` : ''}
                </option>
              ))}
            </select>
          )}

          <span
            className={`privacy-pill ${anonymizeOn ? 'active' : 'inactive'}`}
            title={
              anonymizeOn
                ? 'Client-side PII redaction replaces real names before AI analysis and export'
                : 'Anonymization is off for this case — real names will be preserved'
            }
          >
            {anonymizeOn ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
            {anonymizeOn ? 'PII Redaction ON' : 'PII Redaction OFF'}
          </span>

          <span
            className="privacy-pill active"
            style={{
              background: storageSource === 'base' ? 'rgba(59,130,246,0.18)' : 'rgba(148,163,184,0.18)',
              color: storageSource === 'base' ? '#93c5fd' : '#cbd5e1',
              borderColor: storageSource === 'base' ? 'rgba(59,130,246,0.4)' : 'rgba(148,163,184,0.35)',
            }}
            title={
              storageSource === 'base'
                ? 'Persisting directly to Hanzo Base collections'
                : 'Stored locally in browser (sign in to sync to Hanzo Base)'
            }
          >
            {storageSource === 'base' ? <Cloud size={14} /> : <HardDrive size={14} />}
            {storageSource === 'base' ? 'Hanzo Base' : 'Local Mode'}
          </span>

          {session ? (
            <div className="auth-chip">
              <span className="auth-user-email" title={session.user.email || session.user.name || session.user.sub}>
                {session.user.name || session.user.email || 'Signed in'}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={onSignOut}
                title="Sign out of Hanzo IAM"
              >
                <LogOut size={13} />
                Sign out
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-sm btn-accent" onClick={onSignIn}>
              <LogIn size={14} />
              Sign in with Hanzo
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
