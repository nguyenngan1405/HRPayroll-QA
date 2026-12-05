import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, getToken, setToken } from "./api";

export type User = { id: number; username: string; full_name: string; role: string; role_label: string; employee_id: number | null; employee_code?: string | null; department?: string | null; position?: string | null; permissions: string[]; avatar_url?: string | null };
const Ctx = createContext<{ user: User | null; ready: boolean; login: (u: string, p: string) => Promise<void>; logout: () => void; updateAvatar: (avatar: string) => void; can: (...perms: string[]) => boolean }>(null as any);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { (getToken() ? api<User>("/auth/me").then(setUser).catch(() => setToken(null)) : Promise.resolve()).finally(() => setReady(true)); }, []);
  const login = async (username: string, password: string) => {
    const r = await api("/auth/login", { body: { username, password } });
    await qc.cancelQueries(); qc.clear();
    setToken(r.access_token); setUser(r.user);
  };
  const updateAvatar = (avatar_url: string) => setUser(old => old ? { ...old, avatar_url } : old);
  const logout = () => { setToken(null); setUser(null); void qc.cancelQueries(); qc.clear(); };
  const can = (...perms: string[]) => !!user && perms.some((p) => user.permissions.includes(p)); // có ÍT NHẤT một quyền
  return <Ctx.Provider value={{ user, ready, login, logout, updateAvatar, can }}>{children}</Ctx.Provider>;
}
