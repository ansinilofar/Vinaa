type AuthUser = { id: string; email?: string; user_metadata: Record<string, unknown> };
type AuthSession = { access_token: string; refresh_token: string; expires_at?: number; user: AuthUser };
type AuthResult = { data: { session: AuthSession | null; user: AuthUser | null }; error: Error | null };

const url = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const storageKey = url ? `vinaa-auth-${new URL(url).hostname.split('.')[0]}` : 'vinaa-auth';
export const supabaseConfigured = Boolean(url && anonKey);
const listeners = new Set<(event: string, session: AuthSession | null) => void>();

function readSession(): AuthSession | null {
  try { return JSON.parse(localStorage.getItem(storageKey) || 'null') as AuthSession | null; }
  catch { return null; }
}
function setSession(session: AuthSession | null, event: string) {
  if (session) localStorage.setItem(storageKey, JSON.stringify(session));
  else localStorage.removeItem(storageKey);
  listeners.forEach(listener => listener(event, session));
}
async function authRequest(path: string, body?: unknown, token?: string, method = 'POST') {
  if (!url || !anonKey) throw new Error('Supabase is not configured.');
  const response = await fetch(`${url}/auth/v1/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', apikey: anonKey, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.msg || payload.message || payload.error_description || 'Authentication request failed.');
  return payload;
}
function asSession(value: any): AuthSession | null {
  if (!value?.access_token || !value?.user) return null;
  return { access_token: value.access_token, refresh_token: value.refresh_token, expires_at: value.expires_at || Math.floor(Date.now() / 1000) + (value.expires_in || 3600), user: value.user };
}

export const supabase = supabaseConfigured ? {
  auth: {
    async getSession(): Promise<{ data: { session: AuthSession | null } }> {
      let session = readSession();
      if (session && session.expires_at && session.expires_at < Math.floor(Date.now() / 1000) + 30) {
        try {
          session = asSession(await authRequest('token?grant_type=refresh_token', { refresh_token: session.refresh_token }));
          setSession(session, 'TOKEN_REFRESHED');
        } catch { setSession(null, 'SIGNED_OUT'); session = null; }
      }
      return { data: { session } };
    },
    async consumeRecoveryLink(): Promise<boolean> {
      if (!url || !anonKey || !window.location.hash) return false;
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      if (fragment.get('type') !== 'recovery') return false;
      const accessToken = fragment.get('access_token');
      const refreshToken = fragment.get('refresh_token');
      if (!accessToken || !refreshToken) throw new Error('This password reset link is incomplete or expired. Request a new reset email.');
      const response = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` } });
      const user = await response.json().catch(() => null) as AuthUser | null;
      if (!response.ok || !user?.id) throw new Error('This password reset link is invalid or expired. Request a new reset email.');
      const expiresIn = Number(fragment.get('expires_in') || 3600);
      const session: AuthSession = { access_token: accessToken, refresh_token: refreshToken, expires_at: Math.floor(Date.now() / 1000) + expiresIn, user };
      setSession(session, 'PASSWORD_RECOVERY');
      const cleanUrl = new URL(window.location.href);
      cleanUrl.hash = '';
      cleanUrl.searchParams.delete('password-reset');
      window.history.replaceState({}, document.title, `${cleanUrl.pathname}${cleanUrl.search}`);
      return true;
    },
    onAuthStateChange(callback: (event: string, session: AuthSession | null) => void) {
      listeners.add(callback);
      return { data: { subscription: { unsubscribe: () => listeners.delete(callback) } } };
    },
    async signUp({ email, password, options }: { email: string; password: string; options: { data: Record<string, unknown> } }): Promise<AuthResult> {
      try {
        const result = await authRequest('signup', { email, password, data: options.data });
        const session = asSession(result);
        if (session) setSession(session, 'SIGNED_IN');
        return { data: { session, user: result.user || session?.user || null }, error: null };
      } catch (error) { return { data: { session: null, user: null }, error: error as Error }; }
    },
    async signInWithPassword({ email, password }: { email: string; password: string }): Promise<AuthResult> {
      try {
        const result = await authRequest('token?grant_type=password', { email, password });
        const session = asSession(result);
        setSession(session, 'SIGNED_IN');
        return { data: { session, user: result.user || null }, error: null };
      } catch (error) { return { data: { session: null, user: null }, error: error as Error }; }
    },
    async signOut() {
      const session = readSession();
      try { if (session) await authRequest('logout', undefined, session.access_token); }
      catch { /* Clear the local session even when the auth server cannot be reached. */ }
      finally { setSession(null, 'SIGNED_OUT'); }
      return { error: null };
    },
    async resetPasswordForEmail(email: string) {
      try { await authRequest('recover', { email, redirect_to: `${window.location.origin}/?password-reset=1` }); return { error: null }; }
      catch (error) { return { error: error as Error }; }
    },
    async updateUser({ password }: { password: string }) {
      const session = readSession();
      if (!session) return { error: new Error('Open your password reset link before choosing a new password.') };
      try {
        await authRequest('user', { password }, session.access_token, 'PUT');
        return { error: null };
      } catch (error) { return { error: error as Error }; }
    },
  },
} : null;
