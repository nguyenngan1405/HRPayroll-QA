import { useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { useAuth } from "../lib/auth";

export default function Login() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể đăng nhập. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-shell">
      {/* Decorative background only; no icon/logo/check symbol beside the wordmark. */}
      <svg className="login-waves" viewBox="0 0 1600 300" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 30 C270 90 380 282 760 238 C1030 207 1330 105 1600 118 L1600 300 L0 300 Z" fill="#64c6ff" opacity=".45" />
        <path d="M0 108 C310 74 440 304 805 272 C1075 248 1270 185 1600 180 L1600 300 L0 300 Z" fill="#009bf1" opacity=".38" />
        <path d="M0 168 C245 70 425 322 770 293 C1130 267 1360 198 1600 210 L1600 300 L0 300 Z" fill="#bbecff" opacity=".39" />
      </svg>

      <section className="login-brand" aria-label="Giới thiệu HRPayroll">
        <div className="login-brand-content">
          <h1 className="login-wordmark">HRPayroll</h1>
          <p className="login-brand-subtitle">HỆ THỐNG QUẢN LÝ NHÂN SỰ</p>
        </div>
      </section>

      <section className="login-form-section" aria-label="Đăng nhập">
        <div className="login-card">
          <header className="login-card-header">
            <h2>Đăng nhập hệ thống</h2>
            <p>Vui lòng đăng nhập để sử dụng</p>
          </header>

          <form onSubmit={handleSubmit} className="login-form">
            <div className="login-field-group">
              <label htmlFor="hr-login-username">Tên đăng nhập</label>
              <div className="login-field">
                <UserRound className="login-field-icon" size={27} strokeWidth={1.9} aria-hidden="true" />
                <input
                  id="hr-login-username"
                  className="login-input"
                  name="username"
                  type="text"
                  placeholder="Nhập tên đăng nhập"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  required
                  autoFocus
                />
              </div>
            </div>

            <div className="login-field-group">
              <label htmlFor="hr-login-password">Mật khẩu</label>
              <div className="login-field">
                <LockKeyhole className="login-field-icon" size={27} strokeWidth={1.9} aria-hidden="true" />
                <input
                  id="hr-login-password"
                  className="login-input login-password-input"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Nhập mật khẩu"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
                <button
                  className="login-password-toggle"
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  aria-pressed={showPassword}
                  title={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                >
                  {showPassword ? <EyeOff size={26} strokeWidth={1.9} /> : <Eye size={26} strokeWidth={1.9} />}
                </button>
              </div>
            </div>

            {error && <p role="alert" className="login-error">{error}</p>}

            <button type="submit" className="login-submit" disabled={submitting}>
              <span>{submitting ? "Đang xác thực..." : "Đăng nhập"}</span>
              {!submitting && <ArrowRight size={28} strokeWidth={2.2} aria-hidden="true" />}
            </button>
          </form>


        </div>
      </section>
    </main>
  );
}
