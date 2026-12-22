// Gastos dos carros: o que foi lançado nos veículos (por período, para o fechamento)
// e o histórico da planilha de custos da loja. Só aparece para quem o dono marcar.
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Edit2, Loader2, Plus, Search, Trash2, X } from "lucide-react";
import { PeriodPicker, monthPeriod, type Period } from "./PeriodPicker";
import * as vc from "../../lib/vehicle-costs-api";
import { vehicleTitle } from "../../lib/vehicle-name";
import { maskMoney, moneyInputText, parseMoney } from "../../lib/money";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
const lastDay = (ym: string) => { const [y, m] = ym.split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`; };
const STATUS: Record<string, string> = { available: "Em estoque", reserved: "Reservado", sold: "Vendido", presale: "Pré-venda" };

const card = { background: "#fff", borderRadius: 12, border: "0.5px solid rgba(0,0,0,0.08)" } as const;
const input = { background: "#F4F6F9", border: "0.5px solid rgba(0,0,0,0.08)", fontSize: 13 } as const;

export function VehicleCosts() {
  const [tab, setTab] = useState<"system" | "archive">("system");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(search), 300); return () => clearTimeout(t); }, [search]);

  return (
    <div className="flex flex-col h-full overflow-auto" style={{ background: "var(--background)" }}>
      <div className="px-6 py-4 flex-shrink-0" style={{ background: "#fff", borderBottom: "0.5px solid rgba(0,0,0,0.08)" }}>
        <h2>Gastos dos carros</h2>
        <p style={{ fontSize: 12, color: "#6B7280", marginTop: 2 }}>O que foi gasto em cada veículo: lançado no sistema e o histórico da planilha de custos.</p>
        <div className="flex items-center gap-3 mt-3 flex-wrap">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg" style={input}>
            {([["system", "Lançados no sistema"], ["archive", "Planilha (histórico)"]] as const).map(([id, label]) => (
              <button key={id} onClick={() => setTab(id)} className="px-3 py-1.5 rounded-md"
                style={{ fontSize: 13, fontWeight: 500, background: tab === id ? "#fff" : "transparent", color: tab === id ? "#185FA5" : "#6B7280", boxShadow: tab === id ? "0 1px 2px rgba(0,0,0,0.08)" : "none" }}>{label}</button>
            ))}
          </div>
          <div className="flex items-center gap-2 rounded-lg px-3 py-2 flex-1 min-w-48" style={input}>
            <Search size={15} style={{ color: "#9CA3AF" }} />
            <input placeholder="Buscar por placa, modelo ou gasto..." value={search} onChange={(e) => setSearch(e.target.value)}
              style={{ border: "none", outline: "none", fontSize: 13, background: "transparent", width: "100%" }} />
          </div>
        </div>
      </div>
      <div className="flex-1 px-6 py-4">
        {tab === "system" ? <SystemTab search={debounced} /> : <ArchiveTab search={debounced} />}
      </div>
    </div>
  );
}

function SystemTab({ search }: { search: string }) {
  const [period, setPeriod] = useState<Period | null>(monthPeriod());
  const [data, setData] = useState<{ vehicles: vc.CostGroup[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState<FormState | null>(null);
  useEffect(() => {
    let alive = true;
    setError(null);
    vc.listVehicleExpenses({ from: period ? `${period.from}-01` : undefined, to: period ? lastDay(period.to) : undefined, search: search || undefined })
      .then((r) => { if (alive) setData(r); })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : "Erro ao carregar"); });
    return () => { alive = false; };
  }, [period, search, reload]);
  const remove = async (vehicleId: string, id: string, desc: string) => {
    if (!window.confirm(`Apagar o gasto "${desc}"? Sai também do Financeiro e do custo do veículo.`)) return;
    try { await vc.deleteCostExpense(vehicleId, id); setReload((n) => n + 1); }
    catch (e) { window.alert(e instanceof Error ? e.message : "Não foi possível apagar"); }
  };
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <>
      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <span style={{ fontSize: 12, color: "#6B7280" }}>Data do gasto:</span>
        <PeriodPicker value={period} onChange={setPeriod} allowAll />
        {data && <span className="ml-auto" style={{ fontSize: 13, color: "#374151" }}>{data.vehicles.length} veículo(s) · total <b>{brl(data.total)}</b></span>}
        <button onClick={() => setForm({ vehicle: null })} className="flex items-center gap-1.5 px-3 py-2 rounded-lg"
          style={{ background: "#185FA5", color: "#fff", fontSize: 13, fontWeight: 500 }}><Plus size={15} /> Lançar gasto</button>
      </div>
      {form && <ExpenseForm state={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); setReload((n) => n + 1); }} />}
      {error && <p style={{ color: "#B91C1C", fontSize: 13 }}>{error}</p>}
      {!data && !error && <Loader2 className="animate-spin" size={18} style={{ color: "#9CA3AF" }} />}
      {data && data.vehicles.length === 0 && <p style={{ padding: "32px 0", textAlign: "center", fontSize: 13, color: "#9CA3AF" }}>Nenhum gasto lançado nesse período.</p>}
      <div className="flex flex-col gap-2">
        {data?.vehicles.map((g) => (
          <div key={g.vehicle.id} style={card}>
            <button onClick={() => toggle(g.vehicle.id)} className="flex items-center gap-3 w-full text-left px-4 py-3">
              {open.has(g.vehicle.id) ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              <div className="flex-1">
                <div style={{ fontSize: 14, fontWeight: 600 }}>{vehicleTitle(g.vehicle)} {g.vehicle.year}</div>
                <div style={{ fontSize: 12, color: "#6B7280" }}>{g.vehicle.plate ?? "sem placa"} · {STATUS[g.vehicle.status] ?? g.vehicle.status} · {g.items.length} gasto(s)</div>
              </div>
              <b style={{ fontSize: 14 }}>{brl(g.total)}</b>
            </button>
            {open.has(g.vehicle.id) && (
              <>
                <ItemsTable rows={g.items.map((i) => ({
                  key: i.id, date: day(i.date), desc: i.description, extra: [i.orderNumber ? `OS ${i.orderNumber}` : null, i.supplier, i.status === "pending" ? "a pagar" : null].filter(Boolean).join(" · "), amount: i.amount,
                  actions: (
                    <span className="inline-flex gap-1">
                      <button title="Editar" onClick={() => setForm({ vehicle: g.vehicle, expense: i })} className="p-1 rounded" style={{ color: "#6B7280", background: "#F4F6F9" }}><Edit2 size={12} /></button>
                      <button title="Apagar" onClick={() => remove(g.vehicle.id, i.id, i.description)} className="p-1 rounded" style={{ color: "#DC2626", background: "#FEE2E2" }}><Trash2 size={12} /></button>
                    </span>
                  ),
                }))} />
                <button onClick={() => setForm({ vehicle: g.vehicle })} className="flex items-center gap-1 px-4 py-2" style={{ fontSize: 12, fontWeight: 600, color: "#185FA5", paddingLeft: 44 }}>
                  <Plus size={13} /> Lançar gasto neste veículo
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function ArchiveTab({ search }: { search: string }) {
  const [group, setGroup] = useState("");
  const [data, setData] = useState<{ sheets: vc.CostSheet[]; groups: string[]; total: number } | null>(null);
  const [groups, setGroups] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  useEffect(() => {
    let alive = true;
    setData(null); setError(null);
    vc.listCostArchive({ search: search || undefined, group: group || undefined })
      .then((r) => { if (!alive) return; setData(r); if (r.groups.length) setGroups(r.groups); })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : "Erro ao carregar"); });
    return () => { alive = false; };
  }, [search, group]);
  const byGroup = useMemo(() => {
    const m = new Map<string, vc.CostSheet[]>();
    for (const s of data?.sheets ?? []) m.set(s.group, [...(m.get(s.group) ?? []), s]);
    return [...m.entries()];
  }, [data]);
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <>
      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <select value={group} onChange={(e) => setGroup(e.target.value)} className="rounded-lg px-3 py-2" style={input}>
          <option value="">Todas as seções</option>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        {data && <span className="ml-auto" style={{ fontSize: 13, color: "#374151" }}>{data.sheets.length} entrada(s) · total <b>{brl(data.total)}</b></span>}
      </div>
      {error && <p style={{ color: "#B91C1C", fontSize: 13 }}>{error}</p>}
      {!data && !error && <Loader2 className="animate-spin" size={18} style={{ color: "#9CA3AF" }} />}
      {data && data.sheets.length === 0 && <p style={{ padding: "32px 0", textAlign: "center", fontSize: 13, color: "#9CA3AF" }}>{groups.length ? "Nada encontrado." : "A planilha ainda não foi importada."}</p>}
      {byGroup.map(([g, sheets]) => (
        <div key={g} className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <h3 style={{ fontSize: 13, fontWeight: 700, color: "#185FA5", textTransform: "uppercase", letterSpacing: 0.5 }}>{g}</h3>
            <span style={{ fontSize: 12, color: "#6B7280" }}>{brl(sheets.reduce((t, s) => t + s.total, 0))}</span>
          </div>
          <div className="flex flex-col gap-2">
            {sheets.map((s) => (
              <div key={s.id} style={card}>
                <button onClick={() => toggle(s.id)} className="flex items-center gap-3 w-full text-left px-4 py-3">
                  {open.has(s.id) ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <div className="flex-1">
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{s.title}</div>
                    <div style={{ fontSize: 12, color: "#6B7280" }}>{s.plate ?? "sem placa"} · {s.items.length} gasto(s)</div>
                  </div>
                  <b style={{ fontSize: 14 }}>{brl(s.total)}</b>
                </button>
                {open.has(s.id) && <ItemsTable rows={s.items.map((i, k) => ({ key: String(k), date: day(i.date), desc: i.desc, extra: "", amount: i.amount }))} />}
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function ItemsTable({ rows }: { rows: { key: string; date: string; desc: string; extra: string; amount: number; actions?: React.ReactNode }[] }) {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", borderTop: "0.5px solid rgba(0,0,0,0.06)" }}>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} style={{ borderBottom: "0.5px solid rgba(0,0,0,0.04)" }}>
            <td style={{ padding: "7px 16px 7px 44px", fontSize: 12, color: "#6B7280", width: 110, whiteSpace: "nowrap" }}>{r.date}</td>
            <td style={{ padding: "7px 8px", fontSize: 13 }}>{r.desc}{r.extra ? <span style={{ color: "#9CA3AF" }}> · {r.extra}</span> : null}</td>
            <td style={{ padding: "7px 16px", fontSize: 13, textAlign: "right", whiteSpace: "nowrap" }}>{brl(r.amount)}</td>
            {r.actions !== undefined && <td style={{ padding: "7px 16px 7px 0", width: 70, textAlign: "right" }}>{r.actions}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type FormState = { vehicle: vc.CostVehicle | null; expense?: vc.CostGroup["items"][number] };
const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/** Lançar ou editar um gasto de veículo */
function ExpenseForm({ state, onClose, onSaved }: { state: FormState; onClose: () => void; onSaved: () => void }) {
  const editing = !!state.expense;
  const [vehicle, setVehicle] = useState<vc.CostVehicle | null>(state.vehicle);
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<vc.CostVehicle[]>([]);
  const [date, setDate] = useState(state.expense ? state.expense.date.slice(0, 10) : todayIso());
  const [description, setDescription] = useState(state.expense?.description ?? "");
  const [supplier, setSupplier] = useState(state.expense?.supplier ?? "");
  const [orderNumber, setOrderNumber] = useState(state.expense?.orderNumber ?? "");
  const [amount, setAmount] = useState(state.expense ? moneyInputText(state.expense.amount) : "");
  const [status, setStatus] = useState<"paid" | "pending">(state.expense?.status === "pending" ? "pending" : "paid");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (vehicle) return;
    let alive = true;
    const t = setTimeout(() => { vc.searchCostVehicles(q).then((r) => { if (alive) setOptions(r); }).catch(() => {}); }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [q, vehicle]);
  const save = async () => {
    const value = parseMoney(amount);
    if (!vehicle) return setError("Escolha o veículo.");
    if (!description.trim()) return setError("Informe a descrição.");
    if (!(value > 0)) return setError("Informe o valor.");
    setSaving(true); setError(null);
    const body = { description: description.trim(), amount: value, date, supplier: supplier.trim() || undefined, orderNumber: editing ? orderNumber.trim() : orderNumber.trim() || undefined, status };
    try {
      if (state.expense) await vc.updateCostExpense(vehicle.id, state.expense.id, body);
      else await vc.createCostExpense(vehicle.id, body);
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível salvar"); }
    finally { setSaving(false); }
  };
  const field = { ...input, background: "#fff", width: "100%", borderRadius: 8, padding: "8px 10px" } as const;
  const label = { fontSize: 12, color: "#6B7280", display: "block", marginBottom: 4 } as const;
  return (
    <div onClick={(e) => e.target === e.currentTarget && onClose()} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", zIndex: 70, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "#fff", borderRadius: 14, width: "min(760px, 100%)", maxHeight: "92vh", overflowY: "auto" }}>
        <div className="flex items-center justify-between" style={{ padding: "14px 18px", borderBottom: "1px solid #EEF0F3" }}>
          <h3 style={{ fontSize: 16, fontWeight: 600 }}>{editing ? "Editar gasto" : "Lançar gasto"}</h3>
          <button onClick={onClose}><X size={18} /></button>
        </div>
        <div className="flex flex-col gap-4" style={{ padding: "20px 24px" }}>
          <div>
            <span style={label}>Veículo</span>
            {vehicle ? (
              <div className="flex items-center justify-between rounded-lg px-3 py-2" style={{ background: "#F4F6F9" }}>
                <span style={{ fontSize: 13 }}><b>{vehicleTitle(vehicle)} {vehicle.year}</b> · {vehicle.plate ?? "sem placa"}</span>
                {!editing && <button onClick={() => setVehicle(null)} style={{ fontSize: 12, color: "#185FA5", fontWeight: 600 }}>Trocar</button>}
              </div>
            ) : (
              <>
                <input autoFocus placeholder="Digite a placa ou o modelo..." value={q} onChange={(e) => setQ(e.target.value)} style={field} />
                <div style={{ maxHeight: 300, overflowY: "auto", marginTop: 4, border: "0.5px solid rgba(0,0,0,0.08)", borderRadius: 8 }}>
                  {options.map((v) => (
                    <button key={v.id} onClick={() => setVehicle(v)} className="block w-full text-left px-3 py-2 hover:bg-gray-50" style={{ fontSize: 13, borderBottom: "0.5px solid rgba(0,0,0,0.04)" }}>
                      {vehicleTitle(v)} {v.year} · <b>{v.plate ?? "sem placa"}</b> <span style={{ color: "#9CA3AF" }}>· {STATUS[v.status] ?? v.status}</span>
                    </button>
                  ))}
                  {!options.length && <p style={{ fontSize: 12, color: "#9CA3AF", padding: 10 }}>Nenhum veículo encontrado.</p>}
                </div>
              </>
            )}
          </div>
          {/* Um campo embaixo do outro */}
          <label><span style={label}>Nº do pedido (OS)</span><input value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} placeholder="Ex: 1234" maxLength={40} style={field} /></label>
          <label><span style={label}>Data</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={field} /></label>
          <label><span style={label}>Valor (R$)</span><input inputMode="decimal" value={amount} onChange={(e) => setAmount(maskMoney(e.target.value))} placeholder="0,00" style={field} /></label>
          <label><span style={label}>Descrição</span><input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: Pintura, Taxas DETRAN, Gasolina" style={field} /></label>
          <label><span style={label}>Fornecedor (opcional)</span><input value={supplier} onChange={(e) => setSupplier(e.target.value)} style={field} /></label>
          <label><span style={label}>Situação</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as "paid" | "pending")} style={field}>
              <option value="paid">Pago</option>
              <option value="pending">A pagar</option>
            </select>
          </label>
          <p style={{ fontSize: 11, color: "#6B7280" }}>O gasto soma no custo do veículo, entra no Financeiro e, se o veículo já foi vendido, no lucro da venda.</p>
          {error && <p style={{ fontSize: 13, color: "#B91C1C" }}>{error}</p>}
        </div>
        <div className="flex justify-end gap-2" style={{ padding: "12px 18px", borderTop: "1px solid #EEF0F3" }}>
          <button onClick={onClose} className="px-4 py-2 rounded-lg" style={{ fontSize: 13, border: "1px solid #E5E7EB" }}>Cancelar</button>
          <button onClick={save} disabled={saving} className="px-4 py-2 rounded-lg" style={{ fontSize: 13, fontWeight: 600, background: "#185FA5", color: "#fff", opacity: saving ? 0.6 : 1 }}>{saving ? "Salvando..." : "Salvar"}</button>
        </div>
      </div>
    </div>
  );
}
