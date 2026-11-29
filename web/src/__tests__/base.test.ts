import { describe, expect, it, vi } from 'vitest';
import {
  buildCaseIdFilter,
  COLLECTIONS,
  HanzoBaseClient,
  HanzoBaseError,
  toCasePayload,
  toInfractionPayload,
  toMessagePayload,
} from '../lib/base';
import { decodeJwtPayload, deriveCodeChallenge, OIDC_CONFIG } from '../lib/auth';

describe('Hanzo Base client & IAM helpers', () => {
  it('uses exact provisioned collection names and same-origin /v1/base/collections path', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (init?.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 'rec_123', case_name: 'Smith v. Smith' }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: [{ id: 'rec_123', case_name: 'Smith v. Smith' }],
          page: 1,
          perPage: 200,
          totalItems: 1,
          totalPages: 1,
        }),
      };
    }) as unknown as typeof fetch;

    const client = new HanzoBaseClient({
      accessToken: 'jwt-abc',
      fetchImpl: mockFetch,
    });

    const cases = await client.listCases();
    expect(cases).toHaveLength(1);
    expect(calls[0].url).toContain(`/v1/base/collections/${COLLECTIONS.CASES}/records`);
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer jwt-abc');

    await client.listMessages('case"42');
    expect(calls[1].url).toContain(`/v1/base/collections/${COLLECTIONS.MESSAGES}/records`);
    expect(decodeURIComponent(calls[1].url)).toContain(buildCaseIdFilter('case"42'));

    await client.createInfraction({
      case_id: 'rec_123',
      occurred_at: '2026-01-15 02:42 PM',
      category: 'Parenting Time Denial / Interference (FLA s. 61)',
      fla_section: 'FLA s. 61',
      severity: 'high',
      verbatim_quote: 'No pickup.',
      objective_summary: 'Denied pickup.',
      exhibit_label: 'Exhibit A',
      verified: true,
      notes: 'Screenshot archived',
    });
    expect(calls[2].url).toBe(`/v1/base/collections/${COLLECTIONS.INFRACTIONS}/records`);
    expect(calls[2].init?.method).toBe('POST');
  });

  it('strips non-schema keys from Base payloads', () => {
    const casePayload = toCasePayload({
      case_name: 'Test',
      court: 'BC Provincial Court',
      anonymize: true,
      ...({ _localOnly: true, extra_bad_field: 123 } as Record<string, unknown>),
    });
    expect(Object.keys(casePayload).sort()).toEqual(['anonymize', 'case_name', 'court']);

    const msgPayload = toMessagePayload({
      case_id: 'c1',
      body: 'hi',
      ...({ _localOnly: true } as Record<string, unknown>),
    });
    expect(Object.keys(msgPayload).sort()).toEqual(['body', 'case_id']);

    const infPayload = toInfractionPayload({
      case_id: 'c1',
      verified: false,
      ...({ id: 'local_1' } as Record<string, unknown>),
    });
    expect(Object.keys(infPayload).sort()).toEqual(['case_id', 'verified']);
  });

  it('throws HanzoBaseError on non-2xx responses', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: false,
      status: 403,
      text: async () => '{"message":"Forbidden"}',
    })) as unknown as typeof fetch;

    const client = new HanzoBaseClient({ fetchImpl: mockFetch });
    await expect(client.listCases()).rejects.toBeInstanceOf(HanzoBaseError);
  });

  it('configures Hanzo IAM OIDC PKCE endpoints & computes S256 challenge / JWT claims', async () => {
    expect(OIDC_CONFIG.issuer).toBe('https://hanzo.ai');
    expect(OIDC_CONFIG.authorization_endpoint).toBe('https://hanzo.ai/v1/iam/oauth/authorize');
    expect(OIDC_CONFIG.token_endpoint).toBe('https://hanzo.ai/v1/iam/oauth/token');
    expect(OIDC_CONFIG.client_id).toBe('mvee85560-apps');
    expect(OIDC_CONFIG.scope).toBe('openid profile email');

    // RFC 7636 Appendix B test vector for S256 PKCE code challenge
    const challenge = await deriveCodeChallenge(
      'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
    );
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');

    const payloadB64 = btoa(
      JSON.stringify({ sub: 'u_1', email: 'parent@example.ca', name: 'Alex' }),
    )
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const decoded = decodeJwtPayload(`eyJhbGciOiJSUzI1NiJ9.${payloadB64}.sig`);
    expect(decoded?.email).toBe('parent@example.ca');
  });
});
