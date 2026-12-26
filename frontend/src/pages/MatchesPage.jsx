import { useEffect, useState } from "react";
import { ArrowUpRight, Radio } from "lucide-react";
import { Link } from "react-router-dom";
import Header from "../components/Header";
import { Empty, ErrorState, Loading } from "../components/Status";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";

export default function MatchesPage() {
  const { token } = useAuth();
  const [matches, setMatches] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  async function load() {
    setStatus("loading"); setError("");
    try { const data = await api.getMatches(token); setMatches(data.matches || []); setStatus("ready"); }
    catch (err) { setError(err.message); setStatus("error"); }
  }
  useEffect(() => { load(); }, []);
  return <><Header/><main className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
    <div className="mb-8 flex items-end justify-between"><div><p className="mb-2 text-xs font-bold uppercase tracking-[.25em] text-lime">Match centre</p><h1 className="text-3xl font-black sm:text-4xl">The game, live.</h1><p className="mt-2 text-sm text-muted">Follow the action ball by ball.</p></div><span className="hidden items-center gap-2 rounded-full border border-line px-3 py-2 text-xs text-muted sm:flex"><Radio size={14} className="text-lime"/> LIVE UPDATES</span></div>
    {status === "loading" && <Loading label="Loading matches…"/>}
    {status === "error" && <ErrorState message={error} onRetry={load}/>}
    {status === "ready" && matches.length === 0 && <Empty>No matches are available right now.</Empty>}
    {status === "ready" && <div className="grid gap-4 md:grid-cols-2">{matches.map(match => <Link key={match.id} to={`/match/${match.id}`} className="group rounded-2xl border border-line bg-panel p-5 transition hover:-translate-y-0.5 hover:border-lime/60">
      <div className="mb-5 flex items-center justify-between"><span className={`flex items-center gap-2 text-xs font-bold ${match.status === "LIVE" ? "text-lime" : "text-muted"}`}><span className={`h-2 w-2 rounded-full ${match.status === "LIVE" ? "animate-pulse bg-lime" : "bg-slate-500"}`}/>{match.status}</span><ArrowUpRight size={18} className="text-muted transition group-hover:text-lime"/></div>
      <div className="flex items-center justify-between gap-3"><p className="text-xl font-bold">{match.teamA}</p><span className="text-xs font-black text-muted">VS</span><p className="text-right text-xl font-bold">{match.teamB}</p></div>
      <p className="mt-5 border-t border-line pt-4 text-xs text-muted">Open match centre <span className="text-lime">→</span></p>
    </Link>)}</div>}
  </main></>;
}