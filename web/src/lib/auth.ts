import type { AuthSession, AuthUser } from '../types';

export const OIDC_CONFIG = {
  issuer: 'https://hanzo.ai',
  authorization_endpoint: 'https://hanzo.ai/v1/iam/oauth/authorize',
  token_endpoint: 'https://hanzo.ai/v1/iam/oauth/token',
  userinfo_endpoint: 'https://hanzo.ai/v1/iam/oauth/userinfo',
  client_id: 'mvee85560-apps',
  scope: 'openid profile email',
} as const;

const SESSION_STORAGE_KEY = 'bccust_hanzo_session_v1';
const PKCE_STATE_KEY = 'bccust_pkce_state_v1';

interface PkceState {
  verifier: string;
  state: string;
  returnTo: string;
  createdAt: number;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateRandomString(byteLength = 48): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function deriveCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(verifier));
  return bytesToBase64Url(new Uint8Array(digest));
}

export function getRedirectUri(): string {
  return `${window.location.origin}/auth/callback`;
}

/** Decode JWT payload safely without external dependencies. */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function userFromClaims(claims: Record<string, unknown> | null): AuthUser {
  return {
    sub: String(claims?.sub ?? 'hanzo-user'),
    name:
      typeof claims?.name === 'string'
        ? claims.name
        : typeof claims?.preferred_username === 'string'
          ? claims.preferred_username
          : undefined,
    email: typeof claims?.email === 'string' ? claims.email : undefined,
    picture: typeof claims?.picture === 'string' ? claims.picture : undefined,
  };
}

export function saveSession(session: AuthSession): void {
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_STORAGE_KEY);
}

export function getStoredSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.access_token) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isSessionExpired(session: AuthSession | null, bufferMs = 60_000): boolean {
  if (!session) return true;
  return Date.now() >= session.expires_at - bufferMs;
}

/** Initiate Hanzo IAM OIDC PKCE (S256) authorization redirect. */
export async function startHanzoLogin(): Promise<void> {
  const verifier = generateRandomString(48);
  const state = generateRandomString(24);
  const challenge = await deriveCodeChallenge(verifier);

  const pkce: PkceState = {
    verifier,
    state,
    returnTo: window.location.pathname === '/auth/callback' ? '/' : window.location.pathname,
    createdAt: Date.now(),
  };
  const serialized = JSON.stringify(pkce);
  sessionStorage.setItem(PKCE_STATE_KEY, serialized);
  localStorage.setItem(PKCE_STATE_KEY, serialized);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: OIDC_CONFIG.client_id,
    redirect_uri: getRedirectUri(),
    scope: OIDC_CONFIG.scope,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });

  window.location.assign(`${OIDC_CONFIG.authorization_endpoint}?${params.toString()}`);
}

function readAndClearPkceState(): PkceState | null {
  const raw = sessionStorage.getItem(PKCE_STATE_KEY) ?? localStorage.getItem(PKCE_STATE_KEY);
  sessionStorage.removeItem(PKCE_STATE_KEY);
  localStorage.removeItem(PKCE_STATE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PkceState;
  } catch {
    return null;
  }
}

/** Handle `/auth/callback?code=...&state=...` OIDC PKCE token exchange. */
export async function handleHanzoCallback(
  search: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ session: AuthSession; returnTo: string }> {
  const params = new URLSearchParams(search);
  const error = params.get('error');
  if (error) {
    const desc = params.get('error_description') || error;
    throw new Error(`Hanzo IAM sign-in cancelled or denied: ${desc}`);
  }

  const code = params.get('code');
  const state = params.get('state');
  if (!code || !state) {
    throw new Error('Missing authorization code or state in OAuth callback.');
  }

  const pkce = readAndClearPkceState();
  if (!pkce || pkce.state !== state) {
    throw new Error('OAuth state mismatch. Please retry signing in with Hanzo.');
  }

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: getRedirectUri(),
    client_id: OIDC_CONFIG.client_id,
    code_verifier: pkce.verifier,
  });

  const tokenRes = await fetchImpl(OIDC_CONFIG.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    throw new Error(`Token exchange failed (${tokenRes.status}): ${errText.slice(0, 200)}`);
  }

  const tokens = (await tokenRes.json()) as {
    access_token: string;
    id_token?: string;
    refresh_token?: string;
    token_type?: string;
    expires_in?: number;
  };

  if (!tokens.access_token) {
    throw new Error('Token response did not include an access_token.');
  }

  const idClaims = tokens.id_token ? decodeJwtPayload(tokens.id_token) : null;
  const accessClaims = decodeJwtPayload(tokens.access_token);
  let user = userFromClaims(idClaims ?? accessClaims);

  // Best-effort userinfo lookup if name/email absent from JWT
  if (!user.email && !user.name) {
    try {
      const uiRes = await fetchImpl(OIDC_CONFIG.userinfo_endpoint, {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (uiRes.ok) {
        const ui = (await uiRes.json()) as Record<string, unknown>;
        user = userFromClaims(ui);
      }
    } catch {
      // Ignore optional userinfo failure
    }
  }

  const expiresInSec = typeof tokens.expires_in === 'number' ? tokens.expires_in : 3600;
  const session: AuthSession = {
    access_token: tokens.access_token,
    id_token: tokens.id_token,
    refresh_token: tokens.refresh_token,
    token_type: tokens.token_type ?? 'Bearer',
    expires_at: Date.now() + expiresInSec * 1000,
    user,
  };

  saveSession(session);
  return { session, returnTo: pkce.returnTo || '/' };
}

export async function refreshHanzoSession(
  session: AuthSession,
  fetchImpl: typeof fetch = fetch,
): Promise<AuthSession | null> {
  if (!session.refresh_token) return null;

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: session.refresh_token,
    client_id: OIDC_CONFIG.client_id,
  });

  const res = await fetchImpl(OIDC_CONFIG.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) return null;

  const tokens = (await res.json()) as {
    access_token?: string;
    id_token?: string;
    refresh_token?: string;
    token_type?: string;
    expires_in?: number;
  };
  if (!tokens.access_token) return null;

  const updated: AuthSession = {
    ...session,
    access_token: tokens.access_token,
    id_token: tokens.id_token ?? session.id_token,
    refresh_token: tokens.refresh_token ?? session.refresh_token,
    token_type: tokens.token_type ?? session.token_type,
    expires_at: Date.now() + (tokens.expires_in ?? 3600) * 1000,
  };
  saveSession(updated);
  return updated;
}
