import { useCallback, useEffect, useState } from 'react';
import { CloudUpload, RefreshCw } from 'lucide-react';
import type {
  AnalysisEngine,
  AnalysisOutcome,
  AuthSession,
  CaseInput,
  CaseRecord,
  InfractionInput,
  InfractionRecord,
  MessageInput,
  MessageRecord,
  WorkflowStep,
} from './types';
import {
  clearSession,
  getStoredSession,
  handleHanzoCallback,
  isSessionExpired,
  refreshHanzoSession,
  startHanzoLogin,
} from './lib/auth';
import {
  clearCaseMessages,
  createInfraction,
  deleteCase,
  deleteInfraction,
  getPendingLocalSyncSummary,
  loadCaseInfractions,
  loadCaseMessages,
  loadCases,
  saveCase,
  saveInfractionsBatch,
  saveMessagesBatch,
  syncLocalToBase,
  updateInfraction,
  type LocalSyncSummary,
} from './lib/store';
import { indexToExhibitLabel } from './lib/analyzer';
import { parseMessages } from './lib/parser';
import { LEGAL_DISCLAIMER } from './lib/prompts';
import { SAMPLE_CASE, SAMPLE_CUSTODY_THREAD } from './data/sampleThread';
import { Header } from './components/Header';
import { Stepper } from './components/Stepper';
import { DisclaimerBanner } from './components/DisclaimerBanner';
import { CaseSetupStep } from './components/CaseSetupStep';
import { MessageImportStep } from './components/MessageImportStep';
import { AnalysisStep } from './components/AnalysisStep';
import { EvidenceReviewStep } from './components/EvidenceReviewStep';
import { ExhibitExportStep } from './components/ExhibitExportStep';

export function App() {
  const [session, setSession] = useState<AuthSession | null>(() => getStoredSession());
  const [authBusy, setAuthBusy] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [step, setStep] = useState<WorkflowStep>('setup');
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [infractions, setInfractions] = useState<InfractionRecord[]>([]);
  const [storageSource, setStorageSource] = useState<'base' | 'local'>('local');
  const [lastEngine, setLastEngine] = useState<AnalysisEngine | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pendingSync, setPendingSync] = useState<LocalSyncSummary>(() =>
    getPendingLocalSyncSummary(),
  );

  const activeCase = cases.find((c) => c.id === activeCaseId) ?? null;

  // Handle OIDC PKCE callback on /auth/callback and refresh expiring tokens
  useEffect(() => {
    const runAuthInit = async () => {
      if (window.location.pathname === '/auth/callback') {
        setAuthBusy(true);
        try {
          const { session: newSession, returnTo } = await handleHanzoCallback(
            window.location.search,
          );
          setSession(newSession);
          setAuthNotice(`Signed in as ${newSession.user.email || newSession.user.name || 'Hanzo user'}.`);
          window.history.replaceState({}, '', returnTo || '/');
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'OAuth sign-in failed.');
          window.history.replaceState({}, '', '/');
        } finally {
          setAuthBusy(false);
        }
        return;
      }

      const existing = getStoredSession();
      if (existing && isSessionExpired(existing)) {
        const refreshed = await refreshHanzoSession(existing);
        if (refreshed) {
          setSession(refreshed);
        } else {
          clearSession();
          setSession(null);
        }
      }
    };
    void runAuthInit();
  }, []);

  const refreshCases = useCallback(
    async (preferredCaseId?: string | null) => {
      const res = await loadCases(session);
      setCases(res.items);
      setStorageSource(res.source);
      setPendingSync(getPendingLocalSyncSummary());
      if (preferredCaseId && res.items.some((c) => c.id === preferredCaseId)) {
        setActiveCaseId(preferredCaseId);
      } else if (res.items.length > 0) {
        setActiveCaseId((prev) =>
          prev && res.items.some((c) => c.id === prev) ? prev : res.items[0].id,
        );
      } else {
        setActiveCaseId(null);
      }
    },
    [session],
  );

  useEffect(() => {
    if (!authBusy) {
      void refreshCases();
    }
  }, [authBusy, refreshCases]);

  // Load messages & infractions when active case changes
  useEffect(() => {
    if (!activeCaseId) {
      setMessages([]);
      setInfractions([]);
      return;
    }
    let cancelled = false;
    const loadCaseData = async () => {
      const [msgRes, infRes] = await Promise.all([
        loadCaseMessages(session, activeCaseId),
        loadCaseInfractions(session, activeCaseId),
      ]);
      if (cancelled) return;
      setMessages(msgRes.items);
      setInfractions(infRes.items);
    };
    void loadCaseData();
    return () => {
      cancelled = true;
    };
  }, [activeCaseId, session]);

  const handleSignIn = () => {
    setAuthError(null);
    void startHanzoLogin();
  };

  const handleSignOut = () => {
    clearSession();
    setSession(null);
    setAuthNotice('Signed out. Local browser storage remains available.');
  };

  const handleSyncLocal = async () => {
    if (!session) return;
    setSyncing(true);
    setAuthError(null);
    try {
      const result = await syncLocalToBase(session);
      const mappedActive = activeCaseId && result.idMap[activeCaseId] ? result.idMap[activeCaseId] : activeCaseId;
      await refreshCases(mappedActive);
      setAuthNotice(
        `Synced ${result.syncedCases} case(s), ${result.syncedMessages} message(s), and ${result.syncedInfractions} exhibit(s) to Hanzo Base.`,
      );
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? `Sync to Hanzo Base failed: ${err.message}`
          : 'Sync to Hanzo Base failed.',
      );
    } finally {
      setSyncing(false);
      setPendingSync(getPendingLocalSyncSummary());
    }
  };

  const handleSaveCase = async (input: CaseInput, existingId?: string) => {
    setSaving(true);
    try {
      const { record, source } = await saveCase(session, input, existingId);
      setStorageSource(source);
      await refreshCases(record.id);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCase = async (caseId: string) => {
    setSaving(true);
    try {
      await deleteCase(session, caseId);
      await refreshCases(null);
      setStep('setup');
    } finally {
      setSaving(false);
    }
  };

  const handleLoadSampleCase = async () => {
    setSaving(true);
    try {
      const { record } = await saveCase(session, SAMPLE_CASE);
      const parsed = parseMessages(SAMPLE_CUSTODY_THREAD, {
        filename: 'sample-bc-custody-thread.txt',
      });
      const msgInputs: MessageInput[] = parsed.map((m) => ({
        case_id: record.id,
        timestamp_str: m.timestamp_str,
        sender: m.sender,
        body: m.body,
        source_format: m.source_format,
        source_file: 'sample-bc-custody-thread.txt',
      }));
      const saved = await saveMessagesBatch(session, record.id, msgInputs, true);
      await refreshCases(record.id);
      setMessages(saved.items);
      setInfractions([]);
      setStep('analyze');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMessages = async (inputs: MessageInput[], replaceExisting: boolean) => {
    if (!activeCase) return;
    setSaving(true);
    try {
      const res = await saveMessagesBatch(session, activeCase.id, inputs, replaceExisting);
      setMessages(res.items);
      setPendingSync(getPendingLocalSyncSummary());
    } finally {
      setSaving(false);
    }
  };

  const handleClearMessages = async () => {
    if (!activeCase) return;
    setSaving(true);
    try {
      await clearCaseMessages(session, activeCase.id);
      setMessages([]);
      setPendingSync(getPendingLocalSyncSummary());
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInfractions = async (
    inputs: InfractionInput[],
    replaceExisting: boolean,
    outcome: AnalysisOutcome,
  ) => {
    if (!activeCase) return;
    setSaving(true);
    try {
      const res = await saveInfractionsBatch(session, activeCase.id, inputs, replaceExisting);
      setInfractions(res.items);
      setLastEngine(outcome.engine);
      setPendingSync(getPendingLocalSyncSummary());
    } finally {
      setSaving(false);
    }
  };

  const handleCreateInfraction = async (input: InfractionInput) => {
    setSaving(true);
    try {
      const created = await createInfraction(session, input);
      setInfractions((prev) => [...prev, created]);
      setPendingSync(getPendingLocalSyncSummary());
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateInfraction = async (id: string, patch: Partial<InfractionInput>) => {
    setSaving(true);
    try {
      const updated = await updateInfraction(session, id, patch);
      setInfractions((prev) => prev.map((inf) => (inf.id === id ? updated : inf)));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteInfraction = async (id: string) => {
    setSaving(true);
    try {
      await deleteInfraction(session, id);
      setInfractions((prev) => prev.filter((inf) => inf.id !== id));
      setPendingSync(getPendingLocalSyncSummary());
    } finally {
      setSaving(false);
    }
  };

  const handleResequenceLabels = async () => {
    setSaving(true);
    try {
      const sorted = [...infractions].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
      const updatedList: InfractionRecord[] = [];
      for (let i = 0; i < sorted.length; i++) {
        const label = indexToExhibitLabel(i);
        if (sorted[i].exhibit_label !== label) {
          updatedList.push(await updateInfraction(session, sorted[i].id, { exhibit_label: label }));
        } else {
          updatedList.push(sorted[i]);
        }
      }
      setInfractions(updatedList);
    } finally {
      setSaving(false);
    }
  };

  const verifiedCount = infractions.filter((i) => i.verified).length;

  return (
    <div className="app-shell">
      <Header
        cases={cases}
        activeCase={activeCase}
        onSelectCase={(id) => setActiveCaseId(id)}
        session={session}
        storageSource={storageSource}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      <Stepper
        currentStep={step}
        onSelectStep={setStep}
        hasCase={Boolean(activeCase)}
        messageCount={messages.length}
        infractionCount={infractions.length}
        verifiedCount={verifiedCount}
      />

      <main className="main-content">
        <DisclaimerBanner />

        {authBusy && (
          <div className="alert alert-info no-print">
            <RefreshCw size={16} />
            Completing Hanzo IAM sign-in…
          </div>
        )}

        {authError && (
          <div className="alert alert-error no-print" style={{ justifyContent: 'space-between' }}>
            <span>{authError}</span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAuthError(null)}>
              Dismiss
            </button>
          </div>
        )}

        {authNotice && (
          <div className="alert alert-success no-print" style={{ justifyContent: 'space-between' }}>
            <span>{authNotice}</span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAuthNotice(null)}>
              Dismiss
            </button>
          </div>
        )}

        {/* 1-Click Local-to-Base Sync Banner when signed in with unsynced local records */}
        {session && pendingSync.total > 0 && (
          <div className="sync-banner no-print">
            <div>
              <strong>Unsynced local work detected:</strong> {pendingSync.casesCount} case(s),{' '}
              {pendingSync.messagesCount} message(s), and {pendingSync.infractionsCount} exhibit(s) stored in this browser.
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={syncing}
              onClick={() => void handleSyncLocal()}
            >
              <CloudUpload size={14} />
              {syncing ? 'Syncing to Hanzo Base…' : 'Sync Local Work to Hanzo Base'}
            </button>
          </div>
        )}

        {step === 'setup' && (
          <CaseSetupStep
            cases={cases}
            activeCase={activeCase}
            saving={saving}
            onSelectCase={(id) => setActiveCaseId(id)}
            onSaveCase={handleSaveCase}
            onDeleteCase={handleDeleteCase}
            onLoadSampleCase={handleLoadSampleCase}
            onContinue={() => setStep('import')}
          />
        )}

        {step === 'import' && activeCase && (
          <MessageImportStep
            activeCase={activeCase}
            savedMessages={messages}
            saving={saving}
            onSaveMessages={handleSaveMessages}
            onClearMessages={handleClearMessages}
            onBack={() => setStep('setup')}
            onContinue={() => setStep('analyze')}
          />
        )}

        {step === 'analyze' && activeCase && (
          <AnalysisStep
            activeCase={activeCase}
            messages={messages}
            existingInfractionsCount={infractions.length}
            session={session}
            onSignIn={handleSignIn}
            onSaveInfractions={handleSaveInfractions}
            onBack={() => setStep('import')}
            onContinue={() => setStep('review')}
          />
        )}

        {step === 'review' && activeCase && (
          <EvidenceReviewStep
            activeCase={activeCase}
            infractions={infractions}
            lastEngine={lastEngine}
            saving={saving}
            onCreateInfraction={handleCreateInfraction}
            onUpdateInfraction={handleUpdateInfraction}
            onDeleteInfraction={handleDeleteInfraction}
            onResequenceLabels={handleResequenceLabels}
            onBack={() => setStep('analyze')}
            onContinue={() => setStep('export')}
          />
        )}

        {step === 'export' && activeCase && (
          <ExhibitExportStep
            activeCase={activeCase}
            infractions={infractions}
            onBack={() => setStep('review')}
          />
        )}
      </main>

      <footer className="app-footer no-print">
        <div className="footer-inner">
          <span>
            <strong>BC Parenting Log</strong> — Privacy-first evidence organizer backed by Hanzo Base, Hanzo IAM &amp; Hanzo AI (plus 100% offline Ollama &amp; browser pre-scan).
          </span>
          <span>{LEGAL_DISCLAIMER}</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
