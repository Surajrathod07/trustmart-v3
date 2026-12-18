import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiRequest } from '../services/api';
import type { AuthUser, UserRole } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  login: (email: string, password: string, expectedRole: UserRole) => Promise<AuthUser>;
  registerCompany: (payload: {
    companyName: string;
    companyDescription?: string;
    name?: string;
    email: string;
    password: string;
  }) => Promise<AuthUser>;
  registerCustomer: (payload: {
    name: string;
    email: string;
    password: string;
  }) => Promise<AuthUser>;
  signInWithGoogle: (role: UserRole, companyName?: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: AuthUser | null }>('/api/auth/me');
      setUser(data.user ?? null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string, expectedRole: UserRole) => {
    const data = await apiRequest<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, expectedRole }),
    });
    setUser(data.user);
    return data.user;
  };

  const registerCompany = async (payload: {
    companyName: string;
    companyDescription?: string;
    name?: string;
    email: string;
    password: string;
  }) => {
    const data = await apiRequest<{ user: AuthUser }>('/api/auth/company/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setUser(data.user);
    return data.user;
  };

  const registerCustomer = async (payload: {
    name: string;
    email: string;
    password: string;
  }) => {
    const data = await apiRequest<{ user: AuthUser }>('/api/auth/customer/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setUser(data.user);
    return data.user;
  };

  const signInWithGoogle = async (role: UserRole, companyName?: string) => {
    if (!auth || !googleAuthProvider) {
      throw new Error('Google Sign-In is not configured in this environment.');
    }
    const credential = await signInWithPopup(auth, googleAuthProvider);
    const idToken = await credential.user.getIdToken();
    const data = await apiRequest<{ user: AuthUser }>('/api/auth/firebase', {
      method: 'POST',
      bearerToken: idToken,
      body: JSON.stringify({ role, ...(companyName ? { companyName } : {}) }),
    });
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      if (auth) {
        try {
          await signOut(auth);
        } catch {
          // Ignore Firebase signout error when session was cookie-only
        }
      }
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        refreshUser,
        login,
        registerCompany,
        registerCustomer,
        signInWithGoogle,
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
