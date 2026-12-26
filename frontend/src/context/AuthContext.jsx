import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, AUTH_REQUIRED_EVENT } from "../lib/api";

const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem("krikbuzz-user")); } catch { return null; }
  });
  const [token, setToken] = useState(() => localStorage.getItem("krikbuzz-token"));
  async function authenticate(action, values) {
    const result = await api[action](values);
    setUser(result.user); setToken(result.token);
    localStorage.setItem("krikbuzz-user", JSON.stringify(result.user));
    localStorage.setItem("krikbuzz-token", result.token);
    return result;
  }
  const logout = useCallback(() => {
    setUser(null); setToken(null);
    localStorage.removeItem("krikbuzz-user"); localStorage.removeItem("krikbuzz-token");
  }, []);

  useEffect(() => {
    window.addEventListener(AUTH_REQUIRED_EVENT, logout);
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, logout);
  }, [logout]);

  return <AuthContext.Provider value={{ user, token, authenticate, logout }}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);