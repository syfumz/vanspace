import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, signInGuestAnonymously, signInWithGoogle, signOutFirebase, testConnection } from '../firebase';

interface FirebaseAuthContextValue {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  signInGoogle: () => Promise<User | null>;
  signInAnonymous: () => Promise<User | null>;
  signOut: () => Promise<void>;
  clearAuthError: () => void;
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(null);

export function FirebaseAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void testConnection();
      }
    });
    return unsub;
  }, []);

  const signInGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const signedIn = await signInWithGoogle();
      return signedIn;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login Google gagal.';
      setAuthError(msg.includes('popup-closed') ? 'Login dibatalkan.' : 'Login Google gagal. Pastikan popup diizinkan.');
      return null;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signInAnonymous = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      return await signInGuestAnonymously();
    } catch {
      setAuthError(
        'Anonymous Auth belum aktif di Firebase Console. Gunakan Login Google atau aktifkan Anonymous Sign-In di Firebase Console > Authentication.',
      );
      return null;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signOutFirebase();
    } finally {
      setAuthBusy(false);
    }
  }, []);

  return (
    <FirebaseAuthContext.Provider
      value={{
        user,
        authReady,
        authBusy,
        authError,
        signInGoogle,
        signInAnonymous,
        signOut: handleSignOut,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </FirebaseAuthContext.Provider>
  );
}

export function useFirebaseAuth(): FirebaseAuthContextValue {
  const ctx = useContext(FirebaseAuthContext);
  if (!ctx) {
    throw new Error('useFirebaseAuth must be used inside FirebaseAuthProvider');
  }
  return ctx;
}
