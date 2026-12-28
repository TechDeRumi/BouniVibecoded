import { useCallback, useEffect, useState } from 'react';
import {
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
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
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
        handleFirestoreError(err, OperationType.WRITE, userPath);
      } finally {
        setAuthReady(true);
      }
    });

    return unsub;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed';
      setAuthError(msg);
    }
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Not authenticated');
    return auth.currentUser.getIdToken();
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
