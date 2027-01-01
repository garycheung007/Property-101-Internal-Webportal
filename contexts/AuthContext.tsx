
import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User, Permission } from '../types';
import { collection, query, where, getDocs, getDoc, doc } from 'firebase/firestore';
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'firebase/auth';
import { db, auth } from '../firebase';
import { getFallbackPermissions } from '../constants/permissions';

interface AuthContextType {
  user: User | null;
  permissions: Set<Permission>;
  hasPermission: (key: Permission) => boolean;
  login: (username: string, password: string) => Promise<boolean>;
  logout: () => void;
  /** True after someone pressed Sign Out, so the next person starts on the Dashboard. */
  signedOut: boolean;
  isAuthenticated: boolean;
  isAuthReady: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const fetchUserProfile = async (email: string): Promise<User | null> => {
  const q = query(collection(db, 'users'), where('email', '==', email));
  const snapshot = await getDocs(q);
  if (!snapshot.empty) {
    const data = snapshot.docs[0].data() as User;
    return { ...data, id: snapshot.docs[0].id };
  }
  return null;
};

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [permissions, setPermissions] = useState<Set<Permission>>(new Set());
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      try {
        if (firebaseUser && firebaseUser.email) {
          const profile = await fetchUserProfile(firebaseUser.email);
          const resolvedProfile = profile ?? {
            id: firebaseUser.uid,
            email: firebaseUser.email,
            name: firebaseUser.displayName || firebaseUser.email,
            role: 'support',
          };

          let perms: Set<Permission>;
          try {
            const roleSnap = await getDoc(doc(db, 'roles', resolvedProfile.role));
            perms = roleSnap.exists()
              ? new Set<Permission>(roleSnap.data().permissions as Permission[])
              : getFallbackPermissions(resolvedProfile.role);
          } catch {
            perms = getFallbackPermissions(resolvedProfile.role);
          }

          setUser(resolvedProfile as User);
          setPermissions(perms);
        } else {
          setUser(null);
          setPermissions(new Set());
        }
      } catch {
        setUser(null);
        setPermissions(new Set());
      } finally {
        setIsAuthReady(true);
      }
    });
    return () => unsubscribe();
  }, []);

  const login = async (username: string, password: string): Promise<boolean> => {
    const email = username.includes('@')
      ? username.toLowerCase().trim()
      : `${username.toLowerCase().trim()}@prop101.co.nz`;
    try {
      await signInWithEmailAndPassword(auth, email, password);
      return true;
    } catch {
      return false;
    }
  };

  const logout = async () => {
    setSignedOut(true);
    await signOut(auth);
    setUser(null);
    setPermissions(new Set());
  };

  const hasPermission = (key: Permission): boolean => permissions.has(key);

  return (
    <AuthContext.Provider value={{ user, permissions, hasPermission, login, logout, signedOut, isAuthenticated: !!user, isAuthReady }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
};
