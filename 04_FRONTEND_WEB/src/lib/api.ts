const TOKEN = "hr_token";
export const getToken = () => localStorage.getItem(TOKEN);
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN, t) : localStorage.removeItem(TOKEN));

export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  let res: Response;
  try { res = await fetch(API_BASE_URL + "/api" + path, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: { "Content-Type": "application/json", ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}), ...(opts.headers ?? {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }); } catch { throw new ApiError(0, "Không kết nối được API. Kiểm tra mạng và máy chủ rồi thử lại."); }
  if (res.status === 401 && getToken() && !path.startsWith("/auth/login")) { setToken(null); location.href = "/login"; }
  if (!res.ok) {
    let msg = res.statusText || `HTTP ${res.status}: Không thể tải dữ liệu`;
    try { const j = await res.json(); msg = typeof j.detail === "string" ? j.detail : Array.isArray(j.detail) ? j.detail.map((d: any) => (typeof d === "string" ? d : d.msg)).join("\n") : j.detail != null ? JSON.stringify(j.detail) : (typeof j.message === "string" ? j.message : msg); } catch {}
    throw new ApiError(res.status, typeof msg === "string" && msg.trim() ? msg : `HTTP ${res.status}: Không thể tải dữ liệu. Kiểm tra API và thử lại.`);
  }
  try { return await res.json(); } catch { throw new ApiError(res.status, "API trả về dữ liệu không phải JSON. Kiểm tra đường dẫn API và cấu hình Netlify."); }
}
