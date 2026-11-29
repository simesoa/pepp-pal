import React, { createContext, useContext, useEffect, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { logSupabaseError } from '@/lib/registration';

interface AuthContextValue {
  session: Session | null;
  userId: string | null;
  isLoading: boolean;
  isBanned: boolean;
  isAdmin: boolean;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  session: null,
  userId: null,
  isLoading: true,
  isBanned: false,
  isAdmin: false,
  refreshProfile: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isBanned, setIsBanned] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  async function loadProfile(userId: string) {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('is_banned, is_admin')
        .eq('id', userId)
        .maybeSingle();

      // A missing row or query error is NOT fatal here: the status screen
      // owns recovery/diagnostics. Just log and default to non-banned.
      if (error) logSupabaseError('select from users (AuthContext.loadProfile)', error);

      setIsBanned(data?.is_banned ?? false);
      setIsAdmin(data?.is_admin ?? false);
    } catch (err) {
      logSupabaseError('AuthContext.loadProfile (thrown)', err);
    }
  }

  async function refreshProfile() {
    if (session?.user?.id) {
      await loadProfile(session.user.id);
    }
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session?.user?.id) {
        loadProfile(session.user.id).finally(() => setIsLoading(false));
      } else {
        setIsLoading(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
        if (session?.user?.id) {
          loadProfile(session.user.id).finally(() => setIsLoading(false));
        } else {
          setIsBanned(false);
          setIsAdmin(false);
          setIsLoading(false);
        }
      },
    );

    return () => subscription.unsubscribe();
  }, []);

  return (
    <AuthContext.Provider
      value={{ session, userId: session?.user?.id ?? null, isLoading, isBanned, isAdmin, refreshProfile }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
