import { useCallback, useEffect, useState } from 'react';
import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  serverTimestamp,
} from '../firebase';
import type { UserPreferences, UserProfile } from '../types/bouni';

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'light',
  language: 'en',
  voiceName: 'Zephyr',
  thinkingLevel: 'HIGH',
  proactiveSuggestions: true,
};

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(
      auth,
      async (firebaseUser) => {
        setUser(firebaseUser);
        setAuthError(null);
        if (!firebaseUser) {
          setProfile(null);
          setAuthReady(true);
          return;
        }

        const userPath = `users/${firebaseUser.uid}`;
        try {
          const ref = doc(db, 'users', firebaseUser.uid);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            const data = snap.data() as UserProfile;
            setProfile({
              ...data,
              preferences: { ...DEFAULT_PREFERENCES, ...(data.preferences || {}) },
            });
          } else {
            const newProfile: UserProfile = {
              userId: firebaseUser.uid,
              name: (firebaseUser.displayName || 'Bouni User').slice(0, 120),
              email: (firebaseUser.email || 'user@bouni.ai').slice(0, 254),
              ...(firebaseUser.photoURL
                ? { profileImage: firebaseUser.photoURL.slice(0, 1000) }
                : {}),
              subscriptionPlan: 'free',
              preferences: DEFAULT_PREFERENCES,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            await setDoc(ref, newProfile);
            setProfile(newProfile);
          }
        } catch (err) {
          console.error('Failed to load user profile:', userPath, err);
          setAuthError('Could not load your profile right now. Please refresh or try again.');
        } finally {
          setAuthReady(true);
        }
      },
      (err) => {
        const code = (err as { code?: string })?.code;
        setAuthError(
          code === 'auth/network-request-failed'
            ? 'Could not reach Google Sign-In. Check your connection or ad-blocker and try again.'
            : err.message || 'Authentication error occurred.'
        );
        setAuthReady(true);
      }
    );

    return unsub;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    const attemptSignIn = () => signInWithPopup(auth, provider, browserPopupRedirectResolver);

    try {
      await attemptSignIn();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/network-request-failed') {
        // Retry once after allowing the cross-origin auth iframe to finish warming up
        await new Promise((r) => window.setTimeout(r, 800));
        try {
          await attemptSignIn();
          return;
        } catch (retryErr) {
          const retryCode = (retryErr as { code?: string })?.code;
          if (retryCode === 'auth/popup-closed-by-user') return;
          setAuthError(
            'Could not reach Google Sign-In (network request failed). Please check your connection, pause any ad-blocker/tracking shield for this site, and try again.'
          );
          return;
        }
      }
      if (code === 'auth/popup-closed-by-user') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        setAuthError('Your browser blocked the sign-in popup. Please allow popups for this site and try again.');
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `This domain (${window.location.hostname}) is not authorized in Firebase Auth yet. Add it under Firebase Console → Authentication → Settings → Authorized domains.`
        );
        return;
      }
      const msg = err instanceof Error ? err.message : 'Sign-in failed';
      setAuthError(msg);
    }
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Not authenticated');
    try {
      return await auth.currentUser.getIdToken();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/network-request-failed' && auth.currentUser) {
        await new Promise((r) => window.setTimeout(r, 600));
        return await auth.currentUser.getIdToken();
      }
      throw err;
    }
  }, []);

  const updatePreferences = useCallback(
    async (partial: Partial<UserPreferences>) => {
      if (!auth.currentUser || !profile) return;
      const merged: UserPreferences = {
        ...profile.preferences,
        ...partial,
      };
      const path = `users/${auth.currentUser.uid}`;
      try {
        await updateDoc(doc(db, 'users', auth.currentUser.uid), {
          preferences: merged,
          updatedAt: serverTimestamp(),
        });
        setProfile((prev) => (prev ? { ...prev, preferences: merged } : prev));
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [profile]
  );

  return {
    user,
    profile,
    authReady,
    authError,
    signInWithGoogle,
    logout,
    getIdToken,
    updatePreferences,
  };
}
