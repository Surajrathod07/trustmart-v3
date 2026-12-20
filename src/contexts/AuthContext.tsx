import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import {
  auth,
  googleAuthProvider,
  isFirebaseClientConfigured,
  formatFirebaseAuthError,
} from '../lib/firebase';
import { apiRequest } from '../services/api';
import type {
  AuthScope,
  AuthUser,
  PendingCompanyApplication,
  PortalKind,
  V4Role,
} from '../types';

export interface GoogleSignInResult {
  user: AuthUser;
  scopes: AuthScope[];
  pendingApplications: PendingCompanyApplication[];
}

interface AuthContextValue {
  user: AuthUser | null;
  scopes: AuthScope[];
  pendingApplications: PendingCompanyApplication[];
  loading: boolean;
  isGoogleConfigured: boolean;
  scopeEpoch: number;
  refreshUser: () => Promise<void>;
  signInWithGoogle: (
    portal: PortalKind,
    preferredCheckpoint?: 'CP1' | 'CP2' | 'CP3' | 'CP4'
  ) => Promise<GoogleSignInResult>;
  activateScope: (payload: {
    portal: PortalKind;
    membershipId?: string;
    role?: V4Role;
  }) => Promise<AuthUser>;
  switchScope: (payload: {
    portal: PortalKind;
    membershipId?: string;
    role?: V4Role;
  }) => Promise<AuthUser>;
  acceptInvitation: (inviteToken: string) => Promise<{
    accepted: boolean;
    membershipId: string;
    role: V4Role;
    scopes: AuthScope[];
    message: string;
  }>;
  submitCompanyApplication: (payload: {
    companyName: string;
    companyDescription?: string;
    requestedCheckpoint?: 'CP1' | 'CP2' | 'CP3' | 'CP4';
  }) => Promise<{ application: PendingCompanyApplication; message: string }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [scopes, setScopes] = useState<AuthScope[]>([]);
  const [pendingApplications, setPendingApplications] = useState<PendingCompanyApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [scopeEpoch, setScopeEpoch] = useState(0);

  const clearLocalPrivateState = useCallback(() => {
    setScopeEpoch((prev) => prev + 1);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest<{
        user: AuthUser | null;
        scopes?: AuthScope[];
        pendingApplications?: PendingCompanyApplication[];
      }>('/api/auth/me');
      setUser(data.user ?? null);
      setScopes(data.scopes ?? []);
      setPendingApplications(data.pendingApplications ?? []);
    } catch {
      setUser(null);
      setScopes([]);
      setPendingApplications([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const signInWithGoogle = async (
    portal: PortalKind,
    preferredCheckpoint?: 'CP1' | 'CP2' | 'CP3' | 'CP4'
  ): Promise<GoogleSignInResult> => {
    if (!auth || !googleAuthProvider) {
      throw new Error(
        'Google Sign-In is not configured in this environment. Set VITE_FIREBASE_* variables or firebase-applet-config.json.'
      );
    }

    let idToken: string;
    try {
      const credential = await signInWithPopup(auth, googleAuthProvider);
      idToken = await credential.user.getIdToken(true);
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    }

    // Exchange ID token server-side for opaque HttpOnly DB session cookie;
    // sign out Firebase client memory immediately after exchange.
    const data = await apiRequest<{
      user: AuthUser;
      scopes: AuthScope[];
      pendingApplications: PendingCompanyApplication[];
    }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({
        idToken,
        portal,
        ...(preferredCheckpoint ? { preferredCheckpoint } : {}),
      }),
    });

    try {
      await signOut(auth);
    } catch {
      // Ignore cleanup error
    }

    clearLocalPrivateState();
    setUser(data.user);
    setScopes(data.scopes ?? []);
    setPendingApplications(data.pendingApplications ?? []);
    return data;
  };

  const activateOrSwitchScope = async (
    endpoint: '/api/auth/activate-scope' | '/api/auth/switch-scope',
    payload: {
      portal: PortalKind;
      membershipId?: string;
      role?: V4Role;
    }
  ): Promise<AuthUser> => {
    const data = await apiRequest<{ user: AuthUser; scopes?: AuthScope[] }>(endpoint, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    clearLocalPrivateState();
    setUser(data.user);
    if (data.scopes) {
      setScopes(data.scopes);
    }
    return data.user;
  };

  const activateScope = (payload: {
    portal: PortalKind;
    membershipId?: string;
    role?: V4Role;
  }) => activateOrSwitchScope('/api/auth/activate-scope', payload);

  const switchScope = (payload: {
    portal: PortalKind;
    membershipId?: string;
    role?: V4Role;
  }) => activateOrSwitchScope('/api/auth/switch-scope', payload);

  const acceptInvitation = async (inviteToken: string) => {
    const data = await apiRequest<{
      accepted: boolean;
      membershipId: string;
      role: V4Role;
      scopes: AuthScope[];
      message: string;
    }>('/api/auth/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ inviteToken: inviteToken.trim() }),
    });
    setScopes(data.scopes ?? []);
    return data;
  };

  const submitCompanyApplication = async (payload: {
    companyName: string;
    companyDescription?: string;
    requestedCheckpoint?: 'CP1' | 'CP2' | 'CP3' | 'CP4';
  }) => {
    const data = await apiRequest<{
      application: PendingCompanyApplication;
      message: string;
    }>('/api/auth/company-application', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setPendingApplications((prev) => [data.application, ...prev]);
    return data;
  };

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      if (auth) {
        try {
          await signOut(auth);
        } catch {
          // Ignore Firebase signout error
        }
      }
      clearLocalPrivateState();
      setUser(null);
      setScopes([]);
      setPendingApplications([]);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        scopes,
        pendingApplications,
        loading,
        isGoogleConfigured: isFirebaseClientConfigured,
        scopeEpoch,
        refreshUser,
        signInWithGoogle,
        activateScope,
        switchScope,
        acceptInvitation,
        submitCompanyApplication,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
