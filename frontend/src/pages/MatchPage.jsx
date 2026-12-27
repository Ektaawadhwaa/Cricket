import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { AlertCircle, Send, Sparkles, Zap } from "lucide-react";
import Header from "../components/Header";
import { Empty, ErrorState, Loading } from "../components/Status";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { useMatchSocket } from "../hooks/useMatchSocket";
import VoiceButton from "../components/VoiceButton.jsx";

const tabs = ["Live", "Predict", "Leaderboard", "Chat", "Ask"];
const buckets = ["0-5", "6-10", "11+"];

function InningsScorecard({ scorecard, error }) {
  const innings = scorecard?.innings;
  return <details className="mb-5 overflow-hidden rounded-xl border border-line bg-panel">
    <summary className="cursor-pointer px-3 py-3 text-sm font-semibold">
      Innings scorecard
      <span className="float-right text-xs font-normal text-muted">
        {innings ? `${innings.runs}/${innings.wickets} · ${innings.overs} ov` : "Current innings"}
      </span>
    </summary>
    {error ? <p role="alert" className="border-t border-line px-3 py-3 text-xs text-rose-200">{error}</p>
      : !scorecard ? <p role="status" className="border-t border-line px-3 py-3 text-xs text-muted">Loading scorecard…</p>
        : !innings ? <p className="border-t border-line px-3 py-3 text-xs text-muted">No innings data yet.</p>
          : <div className="border-t border-line px-3 py-3">
            <p className="mb-3 text-xs text-muted">{innings.battingTeam} batting · {innings.bowlingTeam} bowling</p>
            <div className="grid grid-cols-[minmax(0,1fr)_repeat(4,1.75rem)_3.5rem] gap-1 text-[9px] uppercase text-muted">
              <span>Batter</span><span className="text-right">R</span><span className="text-right">B</span><span className="text-right">4s</span><span className="text-right">6s</span><span className="text-right">Status</span>
            </div>
            {scorecard.batting.map(batter => <div key={batter.name} className="grid grid-cols-[minmax(0,1fr)_repeat(4,1.75rem)_3.5rem] gap-1 border-t border-line/60 py-1.5 text-xs">
              <span className="truncate">{batter.name}</span><span className="text-right tabular-nums">{batter.runs}</span><span className="text-right tabular-nums">{batter.balls}</span><span className="text-right tabular-nums">{batter.fours}</span><span className="text-right tabular-nums">{batter.sixes}</span><span className={`text-right text-[10px] ${batter.out ? "text-muted" : "text-lime"}`}>{batter.out ? "Out" : "Not out"}</span>
            </div>)}
            <div className="mb-3 mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-line pt-2 text-[10px] text-muted">
              <span>Extras <strong className="text-white">{scorecard.extras.total}</strong></span>
              <span>W {scorecard.extras.wides}</span><span>NB {scorecard.extras.noBalls}</span><span>B {scorecard.extras.byes}</span><span>LB {scorecard.extras.legByes}</span><span>Pen {scorecard.extras.penalty}</span>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_3rem_2.5rem_2rem] gap-1 text-[9px] uppercase text-muted">
              <span>Bowler</span><span className="text-right">Overs</span><span className="text-right">Runs</span><span className="text-right">Wkts</span>
            </div>
            {scorecard.bowling.map(bowler => <div key={bowler.name} className="grid grid-cols-[minmax(0,1fr)_3rem_2.5rem_2rem] gap-1 border-t border-line/60 py-1.5 text-xs">
              <span className="truncate">{bowler.name}</span><span className="text-right tabular-nums">{bowler.overs}</span><span className="text-right tabular-nums">{bowler.runs}</span><span className="text-right tabular-nums">{bowler.wickets}</span>
            </div>)}
          </div>}
  </details>;
}

export default function MatchPage() {
  const { id } = useParams();
  const { token, user } = useAuth();
  const [details, setDetails] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [scorecardError, setScorecardError] = useState("");
  const [balls, setBalls] = useState([]);
  const [chat, setChat] = useState([]);
  const [tab, setTab] = useState("Live");
  const [pageStatus, setPageStatus] = useState("loading");
  const [error, setError] = useState("");
  const [leaderboard, setLeaderboard] = useState([]);
  const [bucket, setBucket] = useState("");
  const [chatText, setChatText] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [actionError, setActionError] = useState("");
  const [chatError, setChatError] = useState("");
  const [chatModeration, setChatModeration] = useState("");
  const [busy, setBusy] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [askBusy, setAskBusy] = useState(false);

  const load = useCallback(async () => {
    setPageStatus("loading"); setError("");
    try {
      const data = await api.getMatch(id, token);
      setDetails(data); setBalls(data.recentBalls || []); setChat(data.recentChat || []);
      setBucket(data.prediction?.myBucket || ""); setPageStatus("ready");
    } catch (err) { setError(err.message); setPageStatus("error"); }
  }, [id, token]);

  useEffect(() => { load(); }, [load]);

  const onEvent = useCallback((event) => {
    if (event.type === "ball") {
      setBalls(prev => prev.some(b => b.seq === event.seq) ? prev : [event, ...prev].slice(0, 40));
      if (event.score) setDetails(prev => prev ? { ...prev, score: event.score, lastSeq: event.seq } : prev);
    } else if (event.type === "commentary") {
      setBalls(prev => prev.map(b => b.seq === event.seq ? { ...b, commentary: event.text, commentaryIsAi: Boolean(event.commentaryIsAi) } : b));
    } else if (event.type === "inningsSummary") {
      setDetails(prev => prev ? {
        ...prev,
        lastSummary: {
          inningsNumber: event.inningsNumber,
          battingTeam: event.battingTeam,
          summary: event.summary
        }
      } : prev);
    } else if (event.type === "chat") {
      setChat(prev => prev.some(m => m.id === event.id) ? prev : [...prev, event]);
    } else if (event.type === "prediction") {
      setBucket("");
      setActionError("");
      setDetails(prev => prev ? {
        ...prev,
        prediction: { ...prev.prediction, ...event, myBucket: "" }
      } : prev);
    } else if (event.type === "predictionResult") {
      api.getMatch(id, token)
        .then(data => {
          setDetails(data);
          setBucket(data.prediction?.myBucket || "");
        })
        .catch(err => setActionError(err.message));
    }
  }, [id, token]);
  const { reconnecting } = useMatchSocket(details ? id : null, details?.lastSeq || 0, token, onEvent);

  useEffect(() => {
    if (tab === "Leaderboard" && details) api.getLeaderboard(id, token).then(d => setLeaderboard(d.entries || [])).catch(err => setActionError(err.message));
  }, [tab, details, id, token]);

  useEffect(() => {
    if (tab !== "Live" || !details) return;
    let active = true;
    setScorecardError("");
    api.getScorecard(id, token)
      .then(data => {
        if (active) setScorecard(data);
      })
      .catch(err => {
        if (active) setScorecardError(err.message);
      });
    return () => { active = false; };
  }, [tab, details?.lastSeq, id, token]);

  async function submitPrediction(e) {
    e.preventDefault(); if (!bucket || !details?.prediction?.open) return;
    setBusy(true); setActionError("");
    try { await api.predict(id, { innings: details.prediction.innings, over: details.prediction.over, bucket }, token); setDetails(prev => ({ ...prev, prediction: { ...prev.prediction, myBucket: bucket } })); }
    catch (err) { setActionError(err.message); } finally { setBusy(false); }
  }
  async function submitChat(e) {
    e.preventDefault();
    if (chatBusy || !chatText.trim()) return;
    setChatBusy(true); setChatError("");
    try {
      const result = await api.sendChat(id, chatText.trim(), token);
      setChatModeration(result.moderation || "");
      if (result.message) {
        setChat(prev => prev.some(m => m.id === result.message.id) ? prev : [...prev, result.message]);
      }
      setChatText("");
    } catch (err) {
      setChatModeration(err.moderation || "");
      if (err.status === 422) {
        setChatError("Your message was blocked by chat moderation. Please keep it respectful.");
      } else if (err.status === 429) {
        setChatError("You're sending messages too quickly. Please wait a moment.");
      } else if (!err.status) {
        setChatError("Unable to send message. Please check your connection and try again.");
      } else {
        setChatError(err.message);
      }
    } finally {
      setChatBusy(false);
    }
  }
  async function submitAsk(e) {
    e.preventDefault(); if (!question.trim()) return;
    setAskBusy(true); setActionError(""); setAnswer("");
    try { const result = await api.ask(id, question.trim(), token); setAnswer(result.answer); }
    catch (err) { setActionError(err.message); } finally { setAskBusy(false); }
  }
  async function simulate() {
    setBusy(true); setActionError("");
    try { await api.simulate(id, token); }
    catch (err) { setActionError(err.message); } finally { setBusy(false); }
  }

  if (pageStatus === "loading") return <><Header /><main className="mx-auto max-w-5xl px-4"><Loading label="Loading match centre…" /></main></>;
  if (pageStatus === "error") return <><Header /><main className="mx-auto max-w-5xl px-4 py-8"><ErrorState message={error} onRetry={load} /></main></>;
  const score = details.score || {};
  return <><Header /><main className="mx-auto max-w-5xl px-4 pb-12">
    <div className="pt-6"><a href="/" className="text-sm text-muted hover:text-lime">← All matches</a></div>
    <section className="relative z-20 -mx-4 mt-2 border-y border-line bg-[#0c1524]/95 px-3 py-3 backdrop-blur sm:sticky sm:top-0 sm:mt-4 sm:px-4 sm:py-5">
      <div className="mx-auto max-w-5xl">
        <div className="mb-2 flex items-center justify-between gap-3 sm:mb-4"><p className="text-[10px] font-bold uppercase tracking-widest text-lime sm:text-xs">{details.match.status} MATCH</p><div className="flex items-center gap-2">{reconnecting && <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-xs text-amber-200" role="status">Reconnecting</span>}{user?.role?.toUpperCase() === "ADMIN" && <button onClick={simulate} disabled={busy} className="rounded-lg border border-lime/50 px-3 py-1.5 text-xs font-semibold text-lime hover:bg-lime/10"><Zap size={13} className="mr-1 inline" />Simulate</button>}</div></div>
        <div className="mb-2 flex items-center justify-between gap-2 sm:mb-4"><div className="min-w-0 max-w-[48%] sm:max-w-none"><p className="truncate text-base font-bold sm:whitespace-normal sm:overflow-visible sm:text-clip sm:text-2xl">{details.match.teamA}</p><p className="mt-0.5 text-[10px] text-muted sm:mt-1 sm:text-xs">{score.battingTeam === details.match.teamA ? "Batting" : score.bowlingTeam === details.match.teamA ? "Bowling" : ""}</p></div><div className="min-w-0 max-w-[48%] text-right sm:max-w-none"><p className="truncate text-base font-bold sm:whitespace-normal sm:overflow-visible sm:text-clip sm:text-2xl">{details.match.teamB}</p><p className="mt-0.5 text-[10px] text-muted sm:mt-1 sm:text-xs">{score.battingTeam === details.match.teamB ? "Batting" : score.bowlingTeam === details.match.teamB ? "Bowling" : ""}</p></div></div>
        <div aria-live="polite" aria-atomic="true" className="grid grid-cols-4 gap-1 rounded-xl bg-panel p-2 text-center sm:gap-2 sm:p-3">
          <div><p className="text-lg font-black tabular-nums sm:text-2xl">{score.runs ?? "—"}/{score.wickets ?? "—"}</p><p className="text-[9px] uppercase tracking-wide text-muted sm:text-[10px] sm:tracking-wider">Score</p></div>
          <div><p className="text-lg font-bold tabular-nums sm:text-2xl">{score.overs ?? "—"}</p><p className="text-[9px] uppercase tracking-wide text-muted sm:text-[10px] sm:tracking-wider">Overs</p></div>
          <div><p className="text-lg font-bold tabular-nums sm:text-2xl">{score.runRate ?? "—"}</p><p className="text-[9px] uppercase tracking-wide text-muted sm:text-[10px] sm:tracking-wider">Run rate</p></div>
          <div><p className="text-lg font-bold tabular-nums sm:text-2xl">{details.lastSeq ?? "—"}</p><p className="text-[9px] uppercase tracking-wide text-muted sm:text-[10px] sm:tracking-wider">Seq</p></div>
        </div>
      </div>
    </section>
    <nav aria-label="Match sections" className="relative z-10 -mx-4 border-b border-line bg-ink px-4 sm:sticky sm:top-[194px]">
      <div className="mx-auto flex max-w-5xl gap-0 sm:gap-6">{tabs.map(item => <button key={item} onClick={() => { setTab(item); setActionError(""); }} className={`min-w-0 flex-1 whitespace-nowrap border-b-2 px-0.5 py-3 text-[10px] font-semibold sm:flex-none sm:px-0 sm:py-4 sm:text-sm ${tab === item ? "border-lime text-lime" : "border-transparent text-muted hover:text-white"}`} aria-current={tab === item ? "page" : undefined}>{item}</button>)}</div>
    </nav>
    <section className="py-6">
      {actionError && <div className="mb-4"><ErrorState message={actionError} /></div>}
      {tab === "Live" && <div>
        {details.lastSummary?.summary && <div className="mb-5 rounded-2xl border border-lime/30 bg-lime/5 p-4"><p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-lime">Innings {details.lastSummary.inningsNumber} Summary · {details.lastSummary.battingTeam}</p><p className="text-sm leading-relaxed text-white">{details.lastSummary.summary}</p></div>}
        <InningsScorecard scorecard={scorecard} error={scorecardError} />
        <div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-bold">Ball-by-ball</h2><span className="text-xs text-muted">Newest first</span></div>
        {balls.length ? <div className="space-y-3">{balls.map(ball => <article key={ball.seq} className="flex gap-4 rounded-2xl border border-line bg-panel p-4"><div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-ink text-sm font-black text-lime">{ball.wicket ? "W" : ball.runs}</div><div className="min-w-0 flex-1"><div className="flex flex-wrap justify-between gap-2"><p className="text-sm font-semibold">{Math.max(0, ball.over - 1)}.{ball.ball} · {ball.batter}</p><span className="text-xs text-muted">{ball.bowler}</span></div><p className="mt-1 text-sm leading-relaxed text-muted">{ball.commentary || (ball.wicket ? "Wicket!" : `${ball.runs} run${ball.runs === 1 ? "" : "s"}.`)}</p></div></article>)}</div> : <Empty>No deliveries yet.</Empty>}
      </div>}
      {tab === "Predict" && <div className="mx-auto max-w-xl rounded-2xl border border-line bg-panel p-5 sm:p-7"><div className="mb-5"><p className="text-xs font-bold uppercase tracking-widest text-lime">Fan prediction</p><h2 className="mt-2 text-xl font-bold">{details.prediction?.open ? `Runs in over ${details.prediction.over}?` : "No open over to predict"}</h2><p aria-live="polite" className="mt-1 text-sm text-muted">{details.prediction?.open ? `Choose a bucket for over ${details.prediction.over}.` : "Predictions are locked for this innings."}</p></div>{details.prediction?.open ? <form onSubmit={submitPrediction}><fieldset disabled={Boolean(details.prediction?.myBucket) || busy}><legend className="sr-only">Choose predicted runs</legend><div className="grid grid-cols-3 gap-2">{buckets.map(value => <button type="button" key={value} onClick={() => setBucket(value)} aria-pressed={bucket === value} disabled={Boolean(details.prediction?.myBucket) || busy} className={`rounded-xl border px-2 py-4 text-sm font-bold disabled:opacity-60 ${bucket === value ? "border-lime bg-lime/10 text-lime" : "border-line hover:border-muted"}`}>{value}</button>)}</div></fieldset><button disabled={!bucket || busy || Boolean(details.prediction?.myBucket)} className="mt-5 w-full rounded-xl bg-lime py-3 font-bold text-ink disabled:opacity-50">{details.prediction?.myBucket ? "Prediction locked" : busy ? "Submitting…" : "Lock prediction"}</button></form> : <div className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-4 text-sm text-amber-100">Predictions are locked for this over.</div>}{details.prediction?.myBucket && <p className="mt-4 text-sm text-muted">Your prediction: <strong className="text-white">{details.prediction.myBucket}</strong></p>}{details.prediction?.result && <p className="mt-3 rounded-xl border border-line p-3 text-sm text-muted">Innings {details.prediction.result.innings} · Over {details.prediction.result.over} · Pick: <strong className="text-white">{details.prediction.result.bucket}</strong> · Actual runs: <strong className="text-white">{details.prediction.result.actualRuns ?? "—"}</strong> · <strong className="text-lime">{details.prediction.result.points} pt{details.prediction.result.points === 1 ? "" : "s"}</strong></p>}</div>}
      {tab === "Leaderboard" && <div><h2 className="mb-4 text-xl font-bold">Leaderboard</h2>{leaderboard.length ? <div className="overflow-hidden rounded-2xl border border-line">{leaderboard.map(entry => <div key={entry.userId} className="flex items-center justify-between border-b border-line bg-panel px-4 py-4 last:border-0"><div className="flex items-center gap-4"><span className="w-6 text-sm font-bold text-lime">#{entry.rank}</span><span className="font-semibold">{entry.name}</span></div><span className="text-sm tabular-nums text-muted">{entry.points} pts</span></div>)}</div> : <Empty>Leaderboard is not available yet.</Empty>}</div>}
      {tab === "Chat" && <div className="mx-auto max-w-2xl"><h2 className="mb-4 text-xl font-bold">Fan chat</h2>{chatModeration === "basic" && <p role="status" className="mb-3 rounded-xl border border-amber-400/30 bg-amber-400/5 px-3 py-2 text-xs text-amber-100">AI moderation is unavailable. Basic filtering is on.</p>}<div className="mb-4 min-h-48 space-y-3 rounded-2xl border border-line bg-panel p-4">{chat.length ? chat.map(item => <div key={item.id}><p className="text-xs font-bold text-lime">{item.name}</p><p className="mt-1 text-sm">{item.text}</p></div>) : <Empty>No messages yet. Start the conversation.</Empty>}</div><form onSubmit={submitChat} className="flex gap-2"><label className="sr-only" htmlFor="chat-message">Write a chat message</label><input id="chat-message" value={chatText} onChange={e => setChatText(e.target.value)} maxLength={300} className="field flex-1" placeholder="Say something about the match…" /><button type="submit" disabled={chatBusy || !chatText.trim()} aria-label={chatBusy ? "Sending chat message" : "Send chat message"} className="rounded-xl bg-lime px-4 text-ink disabled:opacity-50">{chatBusy ? <span className="text-xs font-bold">Sending…</span> : <Send size={18} />}</button></form>{chatError && <div role="alert" className="mt-2 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"><AlertCircle size={14} className="shrink-0 text-rose-400" /><span>{chatError}</span></div>}<p className="mt-2 text-xs text-muted">Keep it respectful. Messages may be moderated.</p></div>}
      {tab === "Ask" && <div className="mx-auto max-w-xl rounded-2xl border border-line bg-panel p-5 sm:p-7"><div className="mb-5 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-lime/10 text-lime"><Sparkles /></span><div><h2 className="font-bold">Ask about the match</h2><p className="text-xs text-muted">Get a quick answer based on match information.</p></div></div><form onSubmit={submitAsk} className="space-y-3"><label htmlFor="question" className="text-sm">Your question</label><div className="flex items-center gap-2"><textarea id="question" rows="3" value={question} onChange={e => setQuestion(e.target.value)} className="field min-w-0 flex-1 resize-y" placeholder="How many runs have India scored?" /><VoiceButton onText={setQuestion} /></div>
        <button type="submit" disabled={askBusy || !question.trim()} className="w-full rounded-xl bg-lime py-3 font-bold text-ink disabled:opacity-50">{askBusy ? "Thinking…" : "Ask question"}</button></form>{answer && <div className="mt-5 rounded-xl border border-lime/30 bg-lime/5 p-4"><p className="mb-2 text-xs font-bold uppercase tracking-wider text-lime">Answer</p><p className="text-sm leading-relaxed">{answer}</p></div>}</div>}
    </section>
  </main></>;
}