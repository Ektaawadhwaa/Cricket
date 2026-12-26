import { Activity, LogOut } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function Header() {
  const { user, logout } = useAuth();
  return <header className="border-b border-line bg-ink/90">
    <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
      <Link to="/" className="flex items-center gap-2 font-black tracking-tight"><span className="grid h-9 w-9 place-items-center rounded-xl bg-lime text-ink"><Activity size={20}/></span><span>KRIKBUZZ <span className="text-lime">LIVE</span></span></Link>
      <div className="flex items-center gap-3 text-sm text-muted"><span className="hidden sm:inline">{user?.name}</span><button onClick={logout} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 hover:border-lime hover:text-white" aria-label="Log out"><LogOut size={16}/><span className="hidden sm:inline">Logout</span></button></div>
    </div>
  </header>;
}