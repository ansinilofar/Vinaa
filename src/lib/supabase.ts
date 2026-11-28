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
async function authRequest(path: string, body?: unknown, token?: string) {
  if (!url || !anonKey) throw new Error('Supabase is not configured.');
  const response = await fetch(`${url}/auth/v1/${path}`, {
    method: 'POST',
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
      try { await authRequest('recover', { email, redirect_to: window.location.origin }); return { error: null }; }
      catch (error) { return { error: error as Error }; }
    },
  },
} : null;
