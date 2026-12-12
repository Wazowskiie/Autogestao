// Formato de exibição (lista ou cards) escolhido por cada usuário, guardado no navegador
import { useState } from "react";
import { LayoutGrid, List } from "lucide-react";
import { useAuth } from "./auth-context";

export type ViewMode = "list" | "cards";

export function useViewMode(page: string, initial: ViewMode): [ViewMode, (m: ViewMode) => void] {
  const auth = useAuth();
  const key = `autogestao:view:${page}:${auth.user?.id ?? auth.user?.email ?? "anon"}`;
  const [mode, setMode] = useState<ViewMode>(() => {
    try { const v = localStorage.getItem(key); return v === "list" || v === "cards" ? v : initial; } catch { return initial; }
  });
  const set = (m: ViewMode) => { setMode(m); try { localStorage.setItem(key, m); } catch { /* sem armazenamento */ } };
  return [mode, set];
}

export function ViewToggle({ value, onChange }: { value: ViewMode; onChange: (m: ViewMode) => void }) {
  const btn = (m: ViewMode, label: string, Icon: typeof List) => (
    <button type="button" title={label} onClick={() => onChange(m)} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md"
      style={{ fontSize: 12, fontWeight: 500, background: value === m ? "#fff" : "transparent", color: value === m ? "#185FA5" : "#6B7280",
        boxShadow: value === m ? "0 1px 2px rgba(0,0,0,0.08)" : "none" }}>
      <Icon size={14} /> {label}
    </button>
  );
  return (
    <div className="flex items-center gap-0.5 p-0.5 rounded-lg" style={{ background: "#F4F6F9", border: "0.5px solid rgba(0,0,0,0.08)" }}>
      {btn("list", "Lista", List)}
      {btn("cards", "Cards", LayoutGrid)}
    </div>
  );
}
