import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getPendingLocalSyncSummary,
  loadCaseInfractions,
  loadCaseMessages,
  loadCases,
  saveCase,
  saveInfractionsBatch,
  saveMessagesBatch,
  syncLocalToBase,
} from '../lib/store';
import type { AuthSession } from '../types';

function installMockLocalStorage() {
  const map = new Map<string, string>();
  const mock = {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mock,
    configurable: true,
    writable: true,
  });
}

describe('localStorage fallback & 1-click Hanzo Base sync', () => {
  beforeEach(() => {
    installMockLocalStorage();
  });

  it('persists cases, messages, and infractions locally when signed out and syncs cleanly on sign-in', async () => {
    const { record: localCase, source } = await saveCase(null, {
      case_name: 'Offline Test Case',
      court: 'BC Provincial Court',
      file_number: 'PC-001',
      applicant_name: 'Alex',
      respondent_name: 'Jordan',
      child_name: 'Maya',
      anonymize: true,
      notes: '',
    });
    expect(source).toBe('local');
    expect(localCase.id.startsWith('local_case_')).toBe(true);

    await saveMessagesBatch(
      null,
      localCase.id,
      [
        {
          case_id: localCase.id,
          timestamp_str: '2026-01-15 02:30 PM',
          sender: 'Jordan',
          body: 'No pickup this weekend.',
          source_format: 'whatsapp',
          source_file: 'chat.txt',
        },
      ],
      true,
    );

    await saveInfractionsBatch(
      null,
      localCase.id,
      [
        {
          case_id: localCase.id,
          occurred_at: '2026-01-15 02:30 PM',
          category: 'Parenting Time Denial / Interference (FLA s. 61)',
          fla_section: 'FLA s. 61',
          severity: 'high',
          verbatim_quote: 'No pickup this weekend.',
          objective_summary: 'Denied scheduled pickup.',
          exhibit_label: 'Exhibit A',
          verified: true,
          notes: '',
        },
      ],
      true,
    );

    const pending = getPendingLocalSyncSummary();
    expect(pending.casesCount).toBe(1);
    expect(pending.messagesCount).toBe(1);
    expect(pending.infractionsCount).toBe(1);

    const loadedCases = await loadCases(null);
    const loadedMsgs = await loadCaseMessages(null, localCase.id);
    const loadedInfs = await loadCaseInfractions(null, localCase.id);
    expect(loadedCases.items).toHaveLength(1);
    expect(loadedMsgs.items).toHaveLength(1);
    expect(loadedInfs.items).toHaveLength(1);

    // Simulate signing in with Hanzo IAM and clicking Sync
    const session: AuthSession = {
      access_token: 'hanzo-jwt',
      token_type: 'Bearer',
      expires_at: Date.now() + 3600_000,
      user: { sub: 'u_1', email: 'parent@example.ca' },
    };

    const postedBodies: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      postedBodies.push({ url: String(url), body: parsed });
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: `remote_${postedBodies.length}`, ...parsed }),
      };
    }) as unknown as typeof fetch;

    const synced = await syncLocalToBase(session, mockFetch);
    expect(synced.syncedCases).toBe(1);
    expect(synced.syncedMessages).toBe(1);
    expect(synced.syncedInfractions).toBe(1);
    expect(synced.idMap[localCase.id]).toBe('remote_1');

    // Child records must have been remapped to the new remote case_id!
    expect(postedBodies[1].url).toBe('/v1/base/collections/bccust_messages/records');
    expect(postedBodies[1].body.case_id).toBe('remote_1');
    expect(postedBodies[2].url).toBe('/v1/base/collections/bccust_infractions/records');
    expect(postedBodies[2].body.case_id).toBe('remote_1');

    // Local pending queue should now be empty
    expect(getPendingLocalSyncSummary().total).toBe(0);
  });
});
