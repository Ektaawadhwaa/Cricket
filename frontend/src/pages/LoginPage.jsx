import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Activity } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ErrorState } from "../components/Status";

export default function LoginPage() {
  const { user, authenticate } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to="/" replace />;
  const update = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  async function submit(e) {
    e.preventDefault(); setError(""); setBusy(true);
    try { await authenticate(mode, form); navigate("/", { replace: true }); }
    catch (err) { setError(err.message || "Unable to authenticate."); }
    finally { setBusy(false); }
  }
  return <main className="grid min-h-screen place-items-center px-4 py-10">
    <div className="w-full max-w-md">
      <div className="mb-8 text-center"><div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-lime text-ink"><Activity size={28}/></div><p className="text-2xl font-black">KRIKBUZZ <span className="text-lime">LIVE</span></p><p className="mt-2 text-sm text-muted">Every ball. Every moment.</p></div>
      <section className="rounded-3xl border border-line bg-panel p-6 shadow-glow sm:p-8">
        <div className="mb-6 grid grid-cols-2 rounded-xl bg-ink p-1"><button onClick={() => setMode("login")} className={`rounded-lg py-2 text-sm font-semibold ${mode === "login" ? "bg-lime text-ink" : "text-muted"}`}>Login</button><button onClick={() => setMode("signup")} className={`rounded-lg py-2 text-sm font-semibold ${mode === "signup" ? "bg-lime text-ink" : "text-muted"}`}>Sign up</button></div>
        <form onSubmit={submit} className="space-y-4">
          {mode === "signup" && <div><label className="mb-1 block text-sm" htmlFor="name">Name</label><input id="name" name="name" value={form.name} onChange={update} required autoComplete="name" className="field" placeholder="Your name"/></div>}
          <div><label className="mb-1 block text-sm" htmlFor="email">Email</label><input id="email" name="email" type="email" value={form.email} onChange={update} required autoComplete="email" className="field" placeholder="you@example.com"/></div>
          <div><label className="mb-1 block text-sm" htmlFor="password">Password</label><input id="password" name="password" type="password" value={form.password} onChange={update} required minLength={8} maxLength={128} autoComplete={mode === "login" ? "current-password" : "new-password"} className="field" placeholder="At least 8 characters"/></div>
          {error && <ErrorState message={error}/>}
          <button disabled={busy} className="w-full rounded-xl bg-lime py-3 font-bold text-ink disabled:opacity-60">{busy ? "Please wait…" : mode === "login" ? "Login" : "Create account"}</button>
        </form>
      </section>
    </div>
  </main>;
}