"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  fetchCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
  sendOtpApi,
  verifyOtpApi,
  updateProfile,
  deleteAccount as deleteAccountApi,
} from "@/lib/api";
import { clearLegacyToken, type AuthUser, type Designation } from "@/lib/auth-storage";
import GlobalLoader from "@/components/GlobalLoader";

type ProfileUpdateInput = {
  name?: string;
  designation?: Designation | null;
};

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string, captchaToken?: string) => Promise<void>;
  sendOtp: (email: string, purpose?: "LOGIN" | "REGISTRATION" | "PASSWORD_RESET") => Promise<void>;
  loginWithOtp: (email: string, code: string) => Promise<void>;
  register: (name: string, email: string, password: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  updateProfile: (input: ProfileUpdateInput) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;

    clearLegacyToken();
    fetchCurrentUser()
      .then((current) => {
        if (active) setUser(current);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string, captchaToken?: string) => {
    const data = await loginUser({ email, password, captchaToken });
    setUser(data.user);
  }, []);

  const sendOtp = useCallback(
    async (email: string, purpose: "LOGIN" | "REGISTRATION" | "PASSWORD_RESET" = "REGISTRATION") => {
      await sendOtpApi({ email, purpose });
    },
    []
  );

  const loginWithOtp = useCallback(async (email: string, code: string) => {
    const data = await verifyOtpApi({ email, code, purpose: "LOGIN" });
    setUser(data.user);
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string, code: string) => {
      const data = await registerUser({ name, email, password, code });
      setUser(data.user);
    },
    []
  );

  const logout = useCallback(async () => {
    setIsLoggingOut(true);
    try {
      await logoutUser();
      setUser(null);
    } finally {
      if (typeof window !== "undefined") {
        window.location.href = "/login";
      }
    }
  }, []);

  const deleteAccount = useCallback(async () => {
    setIsLoggingOut(true);
    try {
      await deleteAccountApi();
      setUser(null);
    } finally {
      if (typeof window !== "undefined") {
        window.location.href = "/login";
      }
    }
  }, []);

  const updateProfileFields = useCallback(async (input: ProfileUpdateInput) => {
    const updated = await updateProfile(input);
    setUser(updated);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        sendOtp,
        loginWithOtp,
        register,
        logout,
        deleteAccount,
        updateProfile: updateProfileFields,
      }}
    >
      {isLoggingOut && (
        <GlobalLoader
          fullScreen
          label="CellsInVitro"
          sublabel="Logging out..."
          showProgressBar={false}
        />
      )}
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
