import { useCallback, useEffect, useRef, useState } from "react";
import { Search, Plus, Car, Bike, Truck, X, FileText, Edit2, Trash2, ChevronDown, UserPlus, RefreshCw, Wallet, Loader2, Printer, CheckCircle2 } from "lucide-react";
import { openSaleDocument } from "../../lib/sale-documents";
import { SalePrintsPanel } from "./SalePrintsPanel";
import { getSettings, commissionRateByRules, type CommissionRules } from "../../lib/settings-api";
import * as api from "../../lib/api";
import * as sapi from "../../lib/sales-api";
import { useAuth } from "../../lib/auth-context";
import { CancelSaleModal, SaleAfterPanel } from "./SaleAfterPanel";
import { VehicleDetailsModal, VehicleExpensesPanel, C as VC, Badge, Btn, InfoRows } from "./VehicleDetailsModal";
import * as dv from "../../lib/vehicle-details-api";
import { PeriodPicker, monthPeriod, type Period } from "./PeriodPicker";
import { maskMoney, parseMoney, moneyInputText } from "../../lib/money";
import { plateText, vehicleTitle } from "../../lib/vehicle-name";

function currency(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function todayISO() {
  return new Date().toISOString().split("T")[0];
}

function formatCpfCnpj(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 14);
  if (d.length <= 11) return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
}

function formatPhone(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

// Formas de pagamento aceitas pelo backend (validação do endpoint /sales).
const PAYMENT_LABELS: Record<string, string> = {
  cash: "À vista", financing: "Financiamento", consortium: "Consórcio",
  pix: "PIX", card: "Cartão", transfer: "Transferência", promissory: "Promissórias",
};

// Nomes das formas usadas no pagamento dividido (inclui as antigas acima)
const PAYMENT_NAMES: Record<string, string> = {
  ...PAYMENT_LABELS, cash: "Dinheiro", card_credit: "Cartão de crédito", card_debit: "Cartão de débito", mixed: "Várias formas",
  deposit: "Sinal (reserva)", down_rest: "Restante de entrada",
};

/** Texto curto da forma de pagamento para a lista (ex.: "PIX + Cartão de crédito + Troca") */
function paymentSummary(sale: api.Sale) {
  const s = sale as sapi.SaleFull;
  const parts = (s.payments ?? []).map(p => PAYMENT_NAMES[p.method] ?? p.method);
  if (s.tradeIns?.length) parts.push("Troca");
  if (parts.length) return Array.from(new Set(parts)).join(" + ");
  return sale.paymentMethod ? (PAYMENT_NAMES[sale.paymentMethod] ?? sale.paymentMethod) : "—";
}

// Autocomplete genérico
function Autocomplete<T extends { id: string }>({
  items, value, onChange, getLabel, getSubLabel, placeholder, onQueryChange, footer,
}: {
  items: T[];
  value: string;
  onChange: (id: string) => void;
  getLabel: (item: T) => string;
  /** Linha menor embaixo do nome (ex.: CPF), que também entra na busca */
  getSubLabel?: (item: T) => string;
  placeholder: string;
  onQueryChange?: (query: string) => void;
  /** Renderizado no rodapé do dropdown, mesmo quando não há resultados. Útil para ações como "cadastrar novo". */
  footer?: (query: string) => React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const selected = items.find(i => i.id === value);

  useEffect(() => {
    if (selected) setQuery(getLabel(selected));
  }, [value, !!selected]); // eslint-disable-line react-hooks/exhaustive-deps

  // Busca por palavras, sem ligar para acento, hífen ou espaço (placa SBG-7D72 = sbg7d72)
  const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const filtered = query
    ? items.filter(i => {
        const q = query.toLowerCase();
        const qDigits = query.replace(/\D/g, "");
        const hay = norm(`${getLabel(i)} ${getSubLabel ? getSubLabel(i) : ""}`);
        const words = query.split(/\s+/).map(norm).filter(Boolean);
        return (words.length > 0 && words.every(w => hay.includes(w)))
          || norm(query).length > 0 && hay.includes(norm(query))
          || (!!getSubLabel && (getSubLabel(i).toLowerCase().includes(q) || (qDigits.length >= 3 && getSubLabel(i).replace(/\D/g, "").includes(qDigits))));
      })
    : items;

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const footerNode = footer ? footer(query) : null;
  const showDropdown = open && (filtered.length > 0 || !!footerNode);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <div style={{ position: "relative" }}>
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            onChange("");
            onQueryChange?.(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          className="w-full rounded-lg px-3 py-2.5 pr-8"
          style={{ border: "0.5px solid rgba(0,0,0,0.12)", fontSize: 13, outline: "none", background: "#FAFAFA" }}
        />
        <ChevronDown size={14} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", color: "#9CA3AF", pointerEvents: "none" }} />
      </div>
      {showDropdown && (
        <div style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#fff", border: "0.5px solid rgba(0,0,0,0.12)", borderRadius: 8, zIndex: 100, maxHeight: 240, overflowY: "auto", boxShadow: "0 4px 12px rgba(0,0,0,0.1)", marginTop: 2 }}>
          {filtered.map(item => (
            <button key={item.id} type="button" onClick={() => { onChange(item.id); setQuery(getLabel(item)); onQueryChange?.(getLabel(item)); setOpen(false); }}
              className="w-full text-left px-3 py-2.5 hover:bg-blue-50"
              style={{ fontSize: 13, color: "#374151", borderBottom: "0.5px solid rgba(0,0,0,0.04)" }}>
              {getLabel(item)}
              {getSubLabel && getSubLabel(item) && <span style={{ display: "block", fontSize: 11, color: "#9CA3AF", marginTop: 1 }}>{getSubLabel(item)}</span>}
            </button>
          ))}
          {filtered.length === 0 && !footerNode && (
            <div style={{ padding: "10px 12px", fontSize: 12, color: "#9CA3AF" }}>Nenhum resultado.</div>
          )}
          {footerNode}
        </div>
      )}
    </div>
  );
}

const PAGE = 200;

/** Mesmo dia no mês seguinte (31/01 → 28/02) */
function nextMonthSameDay(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const t = new Date(Date.UTC(y, m, Math.min(d, last)));
  return t.toISOString().slice(0, 10);
}

export function Sales() {
  const auth = useAuth();
  const canEdit = auth.user?.role === "owner" || auth.user?.role === "admin";
  // Vendedor: vê só as próprias vendas e a própria comissão (sem custo, lucro e margem)
  const isSeller = auth.user?.role === "seller";

  const [sales, setSales] = useState<api.Sale[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<api.SaleSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<Period>(() => monthPeriod(currentMonth()));
  // Filtro por vendedor (dono/admin)
  const [sellerFilter, setSellerFilter] = useState("");
  // Situação: todas, pré-vendas (aguardando o contrato), confirmadas ou canceladas
  const [statusFilter, setStatusFilter] = useState<"" | "presale" | "active" | "canceled">("");
  const [sellerOptions, setSellerOptions] = useState<{ id: string; name: string; count: number }[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [viewingSaleId, setViewingSaleId] = useState<string | null>(null);
  const [justCreated, setJustCreated] = useState(false);
  const [editingSale, setEditingSale] = useState<api.Sale | null>(null);
  const [afterSales, setAfterSales] = useState<{ items: sapi.AfterSaleItem[]; overdue: number; dueSoon: number } | null>(null);
  const [showAfterSales, setShowAfterSales] = useState(false);
  const [financing, setFinancing] = useState<Awaited<ReturnType<typeof sapi.getFinancingPending>> | null>(null);
  const [showFinancing, setShowFinancing] = useState(false);
  const [presales, setPresales] = useState<Awaited<ReturnType<typeof sapi.getPresales>> | null>(null);
  const [showPresales, setShowPresales] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  // Dono/admin recebeu o contrato assinado: confirma a pré-venda
  const confirmPresale = async (id: string, label: string) => {
    if (!window.confirm(`Confirmar a venda ${label}? Confirme só com o contrato assinado em mãos. A venda passa a contar no faturamento, na comissão e nas promissórias.`)) return;
    setConfirming(id);
    try { await sapi.confirmSale(id); await fetchSales(); }
    catch (e) { alert(e instanceof Error ? e.message : "Não foi possível confirmar a venda"); }
    finally { setConfirming(null); }
  };

  const fetchSales = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, sum] = await Promise.all([
        api.listSales({ from: period.from, to: period.to, pageSize: PAGE, sellerId: sellerFilter || undefined, status: statusFilter || undefined }),
        api.getSaleSummary(period, sellerFilter || undefined),
      ]);
      if (sum.sellers) setSellerOptions(sum.sellers);
      setSales(res.items);
      setTotal(res.total);
      setSummary(sum);
      sapi.getAfterSales().then(setAfterSales).catch(() => setAfterSales(null));
      sapi.getFinancingPending().then(setFinancing).catch(() => setFinancing(null));
      sapi.getPresales().then(setPresales).catch(() => setPresales(null));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar vendas");
    } finally {
      setLoading(false);
    }
  }, [period, sellerFilter, statusFilter]);

  useEffect(() => { fetchSales(); }, [fetchSales]);

  // Período grande (ex.: um ano): carrega as vendas em partes
  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const res = await api.listSales({ from: period.from, to: period.to, pageSize: PAGE, page: Math.floor(sales.length / PAGE) + 1, sellerId: sellerFilter || undefined, status: statusFilter || undefined });
      setSales((prev) => [...prev, ...res.items.filter((x) => !prev.some((p) => p.id === x.id))]);
    } catch (e) { window.alert(e instanceof Error ? e.message : "Erro ao carregar mais vendas"); }
    finally { setLoadingMore(false); }
  };

  const filtered = sales.filter((s) => {
    const q = search.toLowerCase();
    return !q || s.customer.name.toLowerCase().includes(q) ||
      `${s.vehicle.brand} ${s.vehicle.model}`.toLowerCase().includes(q) ||
      (s.vehicle.plate ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").includes(q.replace(/[^a-z0-9]/g, "") || "\u0000") ||
      ((s as any).contractNumber ?? "").toLowerCase().includes(q);
  });

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await api.deleteSale(deleteId);
      setDeleteId(null);
      fetchSales();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Erro ao excluir venda");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="size-full flex flex-col overflow-hidden" style={{ background: "var(--background)" }}>
      <div className="px-6 py-4 flex-shrink-0" style={{ background: "#fff", borderBottom: "0.5px solid rgba(0,0,0,0.08)" }}>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <h2>Vendas</h2>
            <span className="px-2 py-0.5 rounded-full" style={{ background: "#EBF2FA", color: "#185FA5", fontSize: 12, fontWeight: 500 }}>{total}</span>
          </div>
          <div className="flex items-center gap-3">
            <PeriodPicker value={period} onChange={(p) => p && setPeriod(p)} />
            <button onClick={() => setShowModal(true)} className="px-4 py-2 rounded-lg flex items-center gap-2"
              style={{ background: "#185FA5", color: "#fff", fontSize: 13 }}>
              <Plus size={16} /> Registrar venda
            </button>
          </div>
        </div>

        {summary && (
          <div className={`grid ${isSeller ? "grid-cols-3" : "grid-cols-4"} gap-4 mb-4`}>
            {[
              { label: [isSeller ? "Minhas vendas" : "Vendas", summary.presaleCount ? `${summary.presaleCount} em pré-venda` : "", summary.canceledCount ? `${summary.canceledCount} cancelada${summary.canceledCount > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · "), value: String(summary.count), color: "#185FA5" },
              { label: isSeller ? "Valor vendido" : "Receita", value: currency(summary.totalRevenue), color: "#27500A" },
              ...(isSeller
                ? [{ label: summary.hatTricks ? `Minha comissão · ${summary.hatTricks} hat-trick${summary.hatTricks > 1 ? "s" : ""}` : "Minha comissão", value: currency(Number(summary.totalCommission ?? 0) + Number(summary.hatTrickBonus ?? 0)), color: "#7C3AED" }]
                : [
                    { label: "Lucro real", value: currency(summary.totalProfit), color: "#7C3AED" },
                    { label: "Margem média", value: `${summary.avgMargin.toFixed(1)}%`, color: "#D97706" },
                  ]),
            ].map(({ label, value, color }) => (
              <div key={label} className="p-4 rounded-xl" style={{ background: "#F4F6F9" }}>
                <div style={{ fontSize: 12, color: "#6B7280", marginBottom: 4 }}>{label}</div>
                <div style={{ fontSize: 18, fontWeight: 600, color }}>{value}</div>
              </div>
            ))}
          </div>
        )}

        {financing && financing.items.length > 0 && (
          <button onClick={() => setShowFinancing(true)} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg mb-3 text-left"
            style={{ background: financing.rejected ? "#FEF2F2" : "#EFF6FF", border: `1px solid ${financing.rejected ? "#FECACA" : "#BFDBFE"}`, fontSize: 13, color: financing.rejected ? "#991B1B" : "#1E40AF" }}>
            <Wallet size={14} />
            <span className="flex-1">
              <b>Financiamentos:</b>{" "}
              {[financing.analysis ? `${financing.analysis} em análise` : null, financing.approved ? `${financing.approved} aprovado${financing.approved > 1 ? "s" : ""} esperando o depósito` : null, financing.rejected ? `${financing.rejected} recusado${financing.rejected > 1 ? "s" : ""}` : null].filter(Boolean).join(" · ")}
              {financing.waitingAmount > 0 ? ` · ${currency(financing.waitingAmount)} a receber dos bancos` : ""}
            </span>
            <span style={{ fontWeight: 600 }}>Ver lista</span>
          </button>
        )}

        {presales && presales.count > 0 && (
          <button onClick={() => setShowPresales(true)} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg mb-3 text-left"
            style={{ background: presales.overdue ? "#FEF2F2" : "#FFF7ED", border: `1px solid ${presales.overdue ? "#FECACA" : "#FED7AA"}`, fontSize: 13, color: presales.overdue ? "#991B1B" : "#9A3412" }}>
            <FileText size={14} />
            <span className="flex-1">
              <b>Pré-vendas:</b> {presales.count} aguardando o vendedor entregar o contrato assinado
              {presales.overdue ? ` · ${presales.overdue} passou do prazo de ${presales.deadlineDays} dia${presales.deadlineDays > 1 ? "s" : ""}` : ` · prazo de ${presales.deadlineDays} dia${presales.deadlineDays > 1 ? "s" : ""}`}
            </span>
            <span style={{ fontWeight: 600 }}>Ver lista</span>
          </button>
        )}

        {afterSales && afterSales.items.length > 0 && (
          <button onClick={() => setShowAfterSales(true)} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg mb-3 text-left"
            style={{ background: afterSales.overdue ? "#FEF2F2" : "#FFFBEB", border: `1px solid ${afterSales.overdue ? "#FECACA" : "#FDE68A"}`, fontSize: 13, color: afterSales.overdue ? "#991B1B" : "#92400E" }}>
            <RefreshCw size={14} />
            <span className="flex-1">
              <b>Pós-venda:</b> {afterSales.items.length} transferência{afterSales.items.length > 1 ? "s" : ""} pendente{afterSales.items.length > 1 ? "s" : ""}
              {afterSales.overdue ? ` · ${afterSales.overdue} atrasada${afterSales.overdue > 1 ? "s" : ""}` : ""}
              {afterSales.dueSoon ? ` · ${afterSales.dueSoon} vence${afterSales.dueSoon > 1 ? "m" : ""} em até 7 dias` : ""}
            </span>
            <span style={{ fontWeight: 600 }}>Ver lista</span>
          </button>
        )}

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg flex-1" style={{ background: "#F4F6F9" }}>
            <Search size={16} style={{ color: "#9CA3AF" }} />
            <input placeholder="Buscar por cliente, veículo, placa ou nº do contrato..." value={search}
              onChange={(e) => setSearch(e.target.value)} className="flex-1 bg-transparent outline-none" style={{ fontSize: 13 }} />
          </div>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className="rounded-lg px-3 py-2"
            style={{ background: statusFilter ? (statusFilter === "presale" ? "#FFEDD5" : "#EBF2FA") : "#F4F6F9", color: statusFilter === "presale" ? "#C2410C" : statusFilter ? "#185FA5" : undefined, fontWeight: statusFilter ? 600 : 400, fontSize: 13, border: "none" }}>
            <option value="">Todas as situações</option>
            <option value="presale">Pré-vendas (aguardando contrato){presales?.count ? ` (${presales.count})` : ""}</option>
            <option value="active">Vendas confirmadas</option>
            <option value="canceled">Canceladas</option>
          </select>
          {!isSeller && (
            <select value={sellerFilter} onChange={(e) => setSellerFilter(e.target.value)} className="rounded-lg px-3 py-2"
              style={{ background: sellerFilter ? "#EBF2FA" : "#F4F6F9", color: sellerFilter ? "#185FA5" : undefined, fontWeight: sellerFilter ? 600 : 400, fontSize: 13, border: "none", maxWidth: 280 }}>
              <option value="">Todos os vendedores</option>
              {sellerOptions.map((o) => <option key={o.id} value={o.id}>{o.name} ({o.count})</option>)}
              {sellerFilter && !sellerOptions.some((o) => o.id === sellerFilter) && <option value={sellerFilter}>Vendedor escolhido (0)</option>}
            </select>
          )}
        </div>
      </div>

      {error && (
        <div className="px-6 pt-4">
          <div className="rounded-lg px-4 py-3 flex items-center justify-between" style={{ background: "#FEE2E2", color: "#991B1B", fontSize: 13 }}>
            <span>{error}</span><button onClick={fetchSales} style={{ fontWeight: 500 }}>Tentar novamente</button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-auto px-6 py-4">
        <div className="rounded-xl overflow-hidden" style={{ background: "#fff", border: "0.5px solid rgba(0,0,0,0.08)" }}>
          <table className="w-full" style={{ borderCollapse: "collapse" }}>
            <thead style={{ background: "#F9FAFB", borderBottom: "0.5px solid rgba(0,0,0,0.08)" }}>
              <tr>
                {["Contrato", "Data", "Veículo", "Cliente", "Vendedor", "Pagamento", "Preço", ...(isSeller ? [] : ["Lucro", "Margem"]), ...(canEdit ? ["Ações"] : [])].map(h => (
                  <th key={h} className="text-left px-4 py-3" style={{ fontSize: 12, color: "#6B7280", fontWeight: 500 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!loading && filtered.length === 0 && (
                <tr><td colSpan={canEdit ? 10 : isSeller ? 7 : 9} style={{ padding: "32px 16px", textAlign: "center", fontSize: 13, color: "#9CA3AF" }}>Nenhuma venda encontrada.</td></tr>
              )}
              {filtered.map((s, i) => {
                const Icon = s.vehicle.type === "moto" ? Bike : s.vehicle.type === "truck" ? Truck : Car;
                const m = Number(s.margin);
                const canceled = (s as sapi.SaleFull).status === "canceled";
                const pre = (s as sapi.SaleFull).status === "presale" ? presales?.items.find((x) => x.id === s.id) : undefined;
                const isPre = (s as sapi.SaleFull).status === "presale";
                return (
                  <tr key={s.id} onClick={() => setViewingSaleId(s.id)}
                    className="cursor-pointer hover:bg-[#F9FAFB]"
                    style={{ borderBottom: i < filtered.length - 1 ? "0.5px solid rgba(0,0,0,0.06)" : "none", opacity: canceled ? 0.6 : 1 }}>
                    <td className="px-4 py-3">
                      <span style={{ fontSize: 12, color: "#185FA5", fontWeight: 500, background: "#EBF2FA", padding: "2px 8px", borderRadius: 99 }}>
                        {s.contractNumber ?? "—"}
                      </span>
                      {canceled && <span style={{ display: "block", marginTop: 4, fontSize: 10, fontWeight: 600, color: "#DC2626" }}>CANCELADA</span>}
                      {isPre && (
                        <span title="Aguardando o vendedor entregar no escritório o contrato assinado pelo cliente" style={{ display: "block", marginTop: 4, fontSize: 10, fontWeight: 700, color: pre?.overdue ? "#DC2626" : "#C2410C" }}>
                          PRÉ-VENDA{pre ? ` · ${pre.days} dia${pre.days === 1 ? "" : "s"}` : ""}{pre?.overdue ? " · ATRASADA" : ""}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3" style={{ fontSize: 13, color: "#6B7280" }}>{new Date(s.soldAt).toLocaleDateString("pt-BR")}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="flex items-center justify-center rounded-lg" style={{ width: 32, height: 32, background: "#F4F6F9", flexShrink: 0 }}>
                          <Icon size={14} style={{ color: "#CBD5E1" }} />
                        </div>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 500 }}>{s.vehicle.brand} {s.vehicle.model}</div>
                          <div style={{ fontSize: 11, color: "#9CA3AF" }}>{s.vehicle.year}{s.vehicle.plate ? <> · <b style={{ color: "#374151", fontWeight: 600 }}>{plateText(s.vehicle.plate)}</b></> : null}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3" style={{ fontSize: 13, color: "#374151" }}>{s.customer.name}</td>
                    <td className="px-4 py-3" style={{ fontSize: 13, color: "#6B7280" }}>{s.seller.name}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-1 rounded" style={{ fontSize: 11, background: "#F4F6F9", color: "#374151" }}>
                        {paymentSummary(s)}
                      </span>
                    </td>
                    <td className="px-4 py-3" style={{ fontSize: 13, fontWeight: 500, textDecoration: canceled ? "line-through" : undefined }}>{currency(Number(s.price))}</td>
                    {!isSeller && <td className="px-4 py-3" style={{ fontSize: 13, color: Number(s.profit) >= 0 ? "#27500A" : "#DC2626", fontWeight: 500 }}>{currency(Number(s.profit))}</td>}
                    {!isSeller && <td className="px-4 py-3" style={{ fontSize: 13, color: m > 20 ? "#27500A" : m > 10 ? "#374151" : "#DC2626", fontWeight: 500 }}>{m.toFixed(1)}%</td>}
                    {canEdit && (
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-2">
                          <button onClick={() => openSaleDocument(s.id, "contract").catch((e) => alert(e instanceof Error ? e.message : "Erro ao gerar contrato"))}
                            className="p-1.5 rounded" style={{ color: "#374151", background: "#F4F6F9" }} title="Imprimir contrato"><Printer size={13} /></button>
                          {isPre && (
                            <button onClick={() => confirmPresale(s.id, s.contractNumber ?? "")} disabled={confirming === s.id} className="p-1.5 rounded"
                              style={{ color: "#15803D", background: "#DCFCE7" }} title="Contrato entregue: confirmar venda">
                              {confirming === s.id ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                            </button>
                          )}
                          {!canceled && (
                            <button onClick={() => setEditingSale(s)} className="p-1.5 rounded"
                              style={{ color: "#185FA5", background: "#EBF2FA" }} title="Editar"><Edit2 size={13} /></button>
                          )}
                          <button onClick={() => setDeleteId(s.id)} className="p-1.5 rounded"
                            style={{ color: "#DC2626", background: "#FEE2E2" }} title="Excluir"><Trash2 size={13} /></button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!loading && sales.length < total && (
            <div className="flex items-center justify-center gap-3 py-4" style={{ borderTop: "0.5px solid rgba(0,0,0,0.06)" }}>
              <span style={{ fontSize: 12, color: "#6B7280" }}>Mostrando {sales.length} de {total} vendas{search ? " (a busca procura só nas que já carregaram)" : ""}</span>
              <button onClick={loadMore} disabled={loadingMore} className="px-3 py-1.5 rounded-lg" style={{ fontSize: 13, fontWeight: 500, color: "#185FA5", border: "1px solid #185FA5", background: "#fff" }}>
                {loadingMore ? "Carregando..." : "Carregar mais"}
              </button>
            </div>
          )}
        </div>
      </div>

      {showPresales && presales && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.45)" }} onClick={(e) => e.target === e.currentTarget && setShowPresales(false)}>
          <div className="bg-white rounded-2xl w-full flex flex-col" style={{ maxWidth: 820, maxHeight: "88vh" }}>
            <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: "0.5px solid rgba(0,0,0,0.08)" }}>
              <div>
                <h3 style={{ fontSize: 17, fontWeight: 600 }}>Pré-vendas: aguardando o vendedor entregar o contrato assinado</h3>
                <p style={{ fontSize: 12, color: "#6B7280" }}>Prazo para entregar o contrato: {presales.deadlineDays} dia{presales.deadlineDays > 1 ? "s" : ""} (muda em Configurações → Promissórias e comissão)</p>
              </div>
              <button onClick={() => setShowPresales(false)} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={18} /></button>
            </div>
            <div className="overflow-y-auto px-6 py-3">
              <table className="w-full" style={{ fontSize: 13, borderCollapse: "collapse" }}>
                <thead><tr style={{ color: "#6B7280", fontSize: 12, textAlign: "left" }}>
                  <th className="py-2">Contrato</th><th>Veículo</th><th>Cliente</th><th>Vendedor</th><th>Há</th><th />
                </tr></thead>
                <tbody>
                  {presales.items.map((p) => (
                    <tr key={p.id} style={{ borderTop: "0.5px solid rgba(0,0,0,0.06)", background: p.overdue ? "#FEF2F2" : undefined }}>
                      <td className="py-2.5">{p.contractNumber ?? "—"}</td>
                      <td>{p.vehicle.brand} {p.vehicle.model} {p.vehicle.year}{p.vehicle.plate ? <span style={{ color: "#6B7280" }}> · {plateText(p.vehicle.plate)}</span> : null}</td>
                      <td>{p.customer.name}</td>
                      <td>{p.seller.name}</td>
                      <td style={{ color: p.overdue ? "#DC2626" : "#374151", fontWeight: p.overdue ? 700 : 400, whiteSpace: "nowrap" }}>{p.days} dia{p.days === 1 ? "" : "s"}{p.overdue ? " · atrasada" : ""}</td>
                      <td className="text-right" style={{ whiteSpace: "nowrap" }}>
                        <button onClick={() => { setShowPresales(false); setViewingSaleId(p.id); }} className="px-2.5 py-1 rounded-lg" style={{ fontSize: 12, color: "#185FA5", background: "#EBF2FA" }}>Abrir</button>
                        {canEdit && (
                          <button onClick={() => confirmPresale(p.id, p.contractNumber ?? "")} disabled={confirming === p.id} className="ml-2 px-2.5 py-1 rounded-lg" style={{ fontSize: 12, fontWeight: 600, color: "#fff", background: "#15803D" }}>
                            {confirming === p.id ? "Confirmando..." : "Confirmar venda"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {presales.items.length === 0 && <p style={{ fontSize: 13, color: "#9CA3AF", padding: "16px 0" }}>Nenhuma pré-venda aguardando.</p>}
            </div>
          </div>
        </div>
      )}

      {showModal && (
        <NewSaleModal onClose={() => setShowModal(false)} onSaved={(saleId) => {
          setShowModal(false); fetchSales();
          // Abre a venda recém-criada já com os botões de contrato e promissórias
          if (saleId) { setJustCreated(true); setViewingSaleId(saleId); }
        }} />
      )}

      {viewingSaleId && (
        <SaleDetailsModal
          saleId={viewingSaleId}
          canEdit={canEdit}
          justCreated={justCreated}
          onClose={() => { setViewingSaleId(null); setJustCreated(false); }}
          onChanged={fetchSales}
          onEdit={(sale) => { setViewingSaleId(null); setEditingSale(sale); }}
        />
      )}

      {editingSale && (
        <EditSaleLoader
          saleId={editingSale.id}
          onClose={() => setEditingSale(null)}
          onSaved={() => { setEditingSale(null); fetchSales(); }}
        />
      )}

      {showFinancing && financing && (
        <div className="fixed inset-0 flex items-center justify-center z-50" style={{ background: "rgba(0,0,0,0.5)" }} onClick={(e) => e.target === e.currentTarget && setShowFinancing(false)}>
          <div className="w-full max-h-[85vh] overflow-y-auto rounded-xl" style={{ background: "#fff", maxWidth: 680, margin: 16 }}>
            <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: "0.5px solid rgba(0,0,0,0.08)" }}>
              <div>
                <h3>Financiamentos aguardando o banco</h3>
                <p style={{ fontSize: 12, color: "#6B7280" }}>Quando o banco aprovar ou depositar, abra a venda e atualize a situação da ficha.</p>
              </div>
              <button onClick={() => setShowFinancing(false)} style={{ color: "#6B7280" }}><X size={20} /></button>
            </div>
            <div className="px-6 py-4 flex flex-col gap-2">
              {financing.items.map((f) => {
                const st = { analysis: ["Em análise", "#FEF3C7", "#92400E"], approved: ["Aprovada · falta o depósito", "#DBEAFE", "#1E40AF"], rejected: ["Recusada", "#FEE2E2", "#991B1B"], paid: ["Paga", "#DCFCE7", "#166534"] }[f.status] ?? ["Em análise", "#FEF3C7", "#92400E"];
                const late = f.status === "analysis" && f.days > 3;
                return (
                  <button key={f.paymentId} onClick={() => { setShowFinancing(false); setViewingSaleId(f.saleId); }}
                    className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-[#F9FAFB]" style={{ border: `0.5px solid ${late ? "#FCA5A5" : "rgba(0,0,0,0.08)"}` }}>
                    <div className="flex-1" style={{ minWidth: 0 }}>
                      <p style={{ fontSize: 13, fontWeight: 500, color: "#0F1923" }}>{f.customer} · {f.vehicle}</p>
                      <p style={{ fontSize: 12, color: "#6B7280" }}>{f.bank || "Banco não informado"} · {currency(f.amount)}{f.returnAmount ? ` + retorno ${currency(f.returnAmount)}` : ""} · venda {f.contractNumber ?? ""} ({f.seller})</p>
                      <p style={{ fontSize: 11, color: late ? "#B91C1C" : "#9CA3AF" }}>{f.days === 0 ? "Vendido hoje" : `Há ${f.days} dia${f.days > 1 ? "s" : ""}`}{late ? " · cobre o banco/correspondente" : ""}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full shrink-0" style={{ fontSize: 11, fontWeight: 600, background: st[1], color: st[2] }}>{st[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {showAfterSales && afterSales && (
        <div className="fixed inset-0 flex items-center justify-center z-50" style={{ background: "rgba(0,0,0,0.5)" }} onClick={(e) => e.target === e.currentTarget && setShowAfterSales(false)}>
          <div className="w-full max-h-[85vh] overflow-y-auto rounded-xl" style={{ background: "#fff", maxWidth: 640, margin: 16 }}>
            <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: "0.5px solid rgba(0,0,0,0.08)" }}>
              <div>
                <h3>Transferências pendentes</h3>
                <p style={{ fontSize: 12, color: "#6B7280" }}>O comprador tem 30 dias para transferir o veículo. Clique para abrir a venda.</p>
              </div>
              <button onClick={() => setShowAfterSales(false)} style={{ color: "#6B7280" }}><X size={20} /></button>
            </div>
            <div className="px-6 py-4 flex flex-col gap-2">
              {afterSales.items.map((a) => (
                <button key={a.id} onClick={() => { setShowAfterSales(false); setViewingSaleId(a.id); }}
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-[#F9FAFB]" style={{ border: "0.5px solid rgba(0,0,0,0.08)" }}>
                  <div className="flex-1" style={{ minWidth: 0 }}>
                    <p style={{ fontSize: 13, fontWeight: 500, color: "#0F1923" }}>{a.vehicle}{a.plate ? ` · ${a.plate}` : ""}</p>
                    <p style={{ fontSize: 12, color: "#6B7280" }}>{a.customer}{a.phone ? ` · ${formatPhone(a.phone)}` : ""} · venda {a.contractNumber ?? ""} de {new Date(a.soldAt).toLocaleDateString("pt-BR")}</p>
                    <p style={{ fontSize: 11, color: "#9CA3AF" }}>Falta: {a.pendingItems.join(", ")}</p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full shrink-0" style={{
                    fontSize: 11, fontWeight: 600,
                    background: a.daysLeft < 0 ? "#FEE2E2" : a.daysLeft <= 7 ? "#FEF3C7" : "#F3F4F6",
                    color: a.daysLeft < 0 ? "#991B1B" : a.daysLeft <= 7 ? "#92400E" : "#374151",
                  }}>{a.daysLeft < 0 ? `${-a.daysLeft}d atrasada` : `${a.daysLeft}d restantes`}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Confirmação de exclusão */}
      {deleteId && (
        <div className="fixed inset-0 flex items-center justify-center z-50" style={{ background: "rgba(0,0,0,0.5)" }}>
          <div className="rounded-xl p-6" style={{ background: "#fff", maxWidth: 360, margin: 16 }}>
            <h3 style={{ marginBottom: 8 }}>Excluir venda?</h3>
            <p style={{ fontSize: 13, color: "#6B7280", marginBottom: 20 }}>
              Isso vai reverter o veículo para disponível, excluir as promissórias e o lançamento financeiro vinculado. Essa ação não pode ser desfeita.
            </p>
            <p style={{ fontSize: 12, color: "#92400E", background: "#FFFBEB", borderRadius: 8, padding: "8px 10px", marginBottom: 20, marginTop: -8 }}>
              Excluir é para venda lançada errado ou de teste. Se o cliente desistiu, abra a venda e use <b>Cancelar venda</b>: o histórico fica guardado.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button onClick={() => setDeleteId(null)} className="px-5 py-2 rounded-lg"
                style={{ border: "0.5px solid rgba(0,0,0,0.1)", fontSize: 13 }}>Cancelar</button>
              <button onClick={handleDelete} disabled={deleting} className="px-5 py-2 rounded-lg"
                style={{ background: "#DC2626", color: "#fff", fontSize: 13, fontWeight: 500, opacity: deleting ? 0.7 : 1 }}>
                {deleting ? "Excluindo..." : "Excluir"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SaleDetailsModal({
  saleId, canEdit, onClose, onEdit, onChanged, justCreated = false,
}: {
  saleId: string;
  canEdit: boolean;
  justCreated?: boolean;
  onClose: () => void;
  onEdit: (sale: api.Sale) => void;
  onChanged?: () => void;
}) {
  const [sale, setSaleState] = useState<sapi.SaleFull | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Ficha do veículo (abas Entrada e Saída), igual à do Estoque
  const [vehicleFull, setVehicleFull] = useState<dv.VehicleFull | null>(null);
  const [openingVehicle, setOpeningVehicle] = useState(false);
  const openVehicle = async (id: string) => {
    setOpeningVehicle(true);
    try { setVehicleFull(await dv.getVehicle(id)); }
    catch (e) { window.alert(e instanceof Error ? e.message : "Não foi possível abrir o veículo"); }
    finally { setOpeningVehicle(false); }
  };
  const dirty = useRef(false);
  // Toda mudança feita aqui (despesa, comissão, pós-venda...) atualiza a lista quando fechar
  const setSale = (s: sapi.SaleFull) => { setSaleState((prev) => ({ ...prev, ...s })); dirty.current = true; };
  const close = () => { if (dirty.current) onChanged?.(); onClose(); };
  const isCanceled = sale?.status === "canceled";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    sapi.getSaleFull(saleId)
      .then((s) => { if (active) setSaleState(s); })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : "Erro ao carregar venda"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [saleId]);

  const [tab, setTab] = useState<SaleTab>("sale");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !vehicleFull && !canceling) close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const v = sale?.vehicle;
  const cover = v?.photos?.[0];
  const VIcon = v?.type === "moto" ? Bike : v?.type === "truck" ? Truck : Car;
  const notes = sale?.promissoryNotes ?? [];
  const payments = sale?.payments ?? [];
  const tradeIns = sale?.tradeIns ?? [];
  const docBR = (d?: string | null) => {
    const x = (d ?? "").replace(/\D/g, "");
    return x.length === 11 ? x.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : x.length === 14 ? x.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : d ?? "";
  };
  const tabs: { id: SaleTab; label: string }[] = [
    { id: "sale", label: "Venda" },
    { id: "payment", label: "Pagamento" },
    ...(!(sale && (sale.profit as unknown) == null) ? [{ id: "expenses" as SaleTab, label: "Despesas" }] : []),
    // Lançamentos da moto (os mesmos da ficha no Estoque): a oficina lança sozinha e entram no lucro
    ...(!(sale && (sale.profit as unknown) == null) ? [{ id: "launches" as SaleTab, label: "Lançamentos" }] : []),
    { id: "commission", label: "Comissão" },
    { id: "postsale", label: "Pós-venda" },
    { id: "prints", label: "Impressos" },
  ];

  return (
    <div onClick={(e) => e.target === e.currentTarget && close()} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 14, width: "100%", maxWidth: 1100, height: "92vh", display: "flex", flexDirection: "column", boxShadow: "0 20px 50px rgba(0,0,0,0.25)", overflow: "hidden" }}>
        {/* Cabeçalho (mesmo padrão da ficha do veículo) */}
        <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 16, padding: "18px 24px", borderBottom: `1px solid ${VC.border}` }}>
          <div style={{ width: 64, height: 64, borderRadius: 10, overflow: "hidden", flexShrink: 0, background: "#F4F6F9", display: "flex", alignItems: "center", justifyContent: "center", color: "#CBD5E1" }}>
            {cover ? <img src={cover.url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <VIcon size={26} />}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 19, fontWeight: 600, color: VC.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {v ? `${v.brand} ${v.model}${v.version ? ` ${v.version}` : ""}` : "Venda"}
            </div>
            {sale && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4, color: VC.muted, fontSize: 14, flexWrap: "wrap" }}>
                {sale.contractNumber && <span style={{ color: VC.text, fontWeight: 500 }}>Venda {sale.contractNumber}</span>}
                <span>· {new Date(sale.soldAt).toLocaleDateString("pt-BR", { timeZone: "UTC" })}</span>
                {v?.plate && <span>· {v.plate}</span>}
                <span>· {sale.customer.name}</span>
                {isCanceled ? <Badge bg={VC.redBg} fg={VC.red}>Cancelada</Badge>
                  : sale.status === "presale" ? <Badge bg="#FFEDD5" fg="#C2410C">Pré-venda · aguardando o vendedor entregar o contrato assinado</Badge>
                  : <Badge bg={VC.greenBg} fg={VC.green}>Vendido</Badge>}
              </div>
            )}
          </div>
          {sale && canEdit && sale.status === "presale" && (
            <button onClick={async () => {
              if (!window.confirm("Confirmar esta venda? Confirme só com o contrato assinado em mãos. A venda passa a contar no faturamento, na comissão e nas promissórias.")) return;
              try { setSale(await sapi.confirmSale(sale.id)); } catch (e) { alert(e instanceof Error ? e.message : "Não foi possível confirmar a venda"); }
            }} className="flex items-center gap-1.5 px-3 py-2 rounded-lg" style={{ fontSize: 13, fontWeight: 600, color: "#fff", background: "#15803D" }}>
              <CheckCircle2 size={15} /> Contrato entregue: confirmar venda
            </button>
          )}
          {sale && <DocButton label="Contrato de venda" onClick={() => openSaleDocument(sale.id, "contract")} />}
          {sale && notes.length > 0 && <DocButton label="Promissórias" onClick={() => openSaleDocument(sale.id, "promissory")} />}
          {sale && canEdit && (
            <Btn variant="outline" onClick={() => openVehicle(sale.vehicle.id)} disabled={openingVehicle}>
              {openingVehicle ? <Loader2 size={15} className="animate-spin" /> : <VIcon size={15} />} Ficha do veículo
            </Btn>
          )}
          {sale && canEdit && !isCanceled && <Btn variant="outline" onClick={() => onEdit(sale)}><Edit2 size={15} /> Editar</Btn>}
          <button onClick={close} aria-label="Fechar" style={{ border: 0, background: "transparent", cursor: "pointer", color: VC.muted, padding: 6 }}><X size={22} /></button>
        </div>

        {/* Abas */}
        <div style={{ flexShrink: 0, display: "flex", gap: 2, padding: "0 16px", borderBottom: `1px solid ${VC.border}`, overflowX: "auto", overflowY: "hidden" }}>
          {tabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} style={{
              flexShrink: 0, padding: "13px 14px", border: 0, background: "transparent", cursor: "pointer", fontSize: 14, fontWeight: 500, whiteSpace: "nowrap",
              color: tab === t.id ? VC.blue : VC.muted, borderBottom: `2px solid ${tab === t.id ? VC.blue : "transparent"}`,
            }}>
              {t.label}{t.id === "payment" && notes.length ? ` (${notes.length})` : ""}
            </button>
          ))}
        </div>

        {/* Conteúdo */}
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 24 }}>
          {loading && <p style={{ fontSize: 13, color: "#9CA3AF", textAlign: "center", padding: "24px 0" }}>Carregando...</p>}
          {error && <div className="rounded-lg px-3 py-2" style={{ background: "#FEE2E2", color: "#991B1B", fontSize: 13 }}>{error}</div>}
          {vehicleFull && <VehicleDetailsModal vehicle={vehicleFull} initialTab="exit" onClose={() => setVehicleFull(null)} />}

          {sale && (
            <div className="flex flex-col gap-6">
              {justCreated && (
                <div className="flex items-center gap-2 rounded-lg px-3 py-2" style={{ background: "#ECFDF5", color: "#047857", fontSize: 13, border: "1px solid #A7F3D0" }}>
                  <CheckCircle2 size={15} /> Venda registrada! Imprima o contrato e as promissórias para o cliente assinar.
                </div>
              )}
              {notice && <div className="rounded-lg px-3 py-2" style={{ background: "#EFF6FF", color: "#1E40AF", fontSize: 13, border: "1px solid #BFDBFE" }}>{notice}</div>}

              {tab === "sale" && (
                <>
                  <div>
                    <SecLabel>Veículo</SecLabel>
                    <InfoRows rows={[
                      ["Veículo", `${sale.vehicle.brand} ${sale.vehicle.model}${sale.vehicle.version ? ` ${sale.vehicle.version}` : ""}`],
                      ["Ano", sale.vehicle.manufactureYear ? `${sale.vehicle.manufactureYear}/${sale.vehicle.year}` : String(sale.vehicle.year)],
                      ["Placa", sale.vehicle.plate ?? ""],
                      ["Cor", sale.vehicle.color ?? ""],
                      ["Km", sale.vehicle.km != null ? `${sale.vehicle.km.toLocaleString("pt-BR")} km` : ""],
                    ]} />
                  </div>
                  <div>
                    <SecLabel>Comprador e vendedor</SecLabel>
                    <InfoRows rows={[
                      ["Cliente", sale.customer.name],
                      ["CPF/CNPJ", docBR(sale.customer.document)],
                      ["Telefone", sale.customer.phone ?? ""],
                      ["E-mail", sale.customer.email ?? ""],
                      ["Endereço", sale.customer.address ?? ""],
                      ["Vendedor", sale.seller.name],
                    ]} />
                  </div>
                  <SaleAfterPanel sale={sale} canEdit={canEdit} onChange={setSale} section="result" />
                  {sale.notes && (
                    <div>
                      <SecLabel>Observações</SecLabel>
                      <InfoRows rows={[["Observações", sale.notes]]} />
                    </div>
                  )}
                </>
              )}

              {tab === "payment" && (
                <>
                  <div>
                    <SecLabel>Formas de pagamento</SecLabel>
                    {payments.length === 0 && tradeIns.length === 0
                      ? <InfoRows rows={[["Forma de pagamento", sale.paymentMethod ? (PAYMENT_NAMES[sale.paymentMethod] ?? sale.paymentMethod) : ""]]} />
                      : <InfoRows rows={[
                          ...payments.map((p): [string, React.ReactNode] => [
                            PAYMENT_NAMES[p.method] ?? p.method,
                            <span key={p.id}><b>{currency(Number(p.amount))}</b>
                              {p.installments && p.installments > 1 ? ` em ${p.installments}x` : ""}
                              {p.bank ? ` · ${p.bank}` : ""}
                              {Number(p.feeAmount) > 0 ? ` · taxa ${currency(Number(p.feeAmount))}` : ""}
                              {Number(p.returnAmount) > 0 ? ` · retorno ${currency(Number(p.returnAmount))}` : ""}
                              {p.notes ? ` · ${p.notes}` : ""}</span>,
                          ]),
                          ...tradeIns.map((t): [string, React.ReactNode] => [
                            "Veículo na troca",
                            <span key={t.id}><b>{currency(sapi.tradeInCredit(t))}</b> · {t.brand} {t.model} {t.year}{t.plate ? ` · ${t.plate}` : ""}
                              {t.tradeInDebts?.length
                                ? ` · avaliação ${currency(Number(t.cost))} − ${t.tradeInDebts.map(d => `${d.label}${d.description ? ` (${d.description})` : ""} ${currency(d.amount)}`).join(", ")}`
                                : ""}</span>,
                          ]),
                          ["Total", <b key="t">{currency(payments.reduce((a, p) => a + Number(p.amount), 0) + tradeIns.reduce((a, t) => a + sapi.tradeInCredit(t), 0))}</b>],
                          ...(Number(sale.alienationFee ?? 0) > 0
                            ? [["Taxa de alienação", <span key="al"><b>{currency(Number(sale.alienationFee))}</b> · promissória própria{sale.alienationDueDate ? `, vence em ${new Date(sale.alienationDueDate).toLocaleDateString("pt-BR", { timeZone: "UTC" })}` : ""}</span>] as [string, React.ReactNode]]
                            : []),
                        ]} />}
                  </div>
                  <SaleAfterPanel sale={sale} canEdit={canEdit} onChange={setSale} section="financing" />
                  {notes.length > 0 && (
                    <div>
                      <SecLabel>Promissórias ({notes.filter((n) => n.paid).length} de {notes.length} pagas)</SecLabel>
                      <InfoRows rows={notes.slice().sort((a, b) => a.installmentNumber - b.installmentNumber).map((n): [string, React.ReactNode] => [
                        `Parcela ${n.installmentNumber}/${n.totalInstallments}`,
                        <span key={n.id} className="flex items-center gap-3 flex-wrap">
                          <b>{currency(Number(n.amount))}</b>
                          <span style={{ color: VC.muted }}>vence {new Date(n.dueDate).toLocaleDateString("pt-BR", { timeZone: "UTC" })}</span>
                          <Badge bg={n.paid ? VC.greenBg : VC.amberBg} fg={n.paid ? VC.green : VC.amber}>{n.paid ? "Paga" : "Pendente"}</Badge>
                        </span>,
                      ])} />
                    </div>
                  )}
                </>
              )}

              {tab === "expenses" && <SaleAfterPanel sale={sale} canEdit={canEdit} onChange={setSale} section="expenses" />}
              {tab === "launches" && (sale.vehicleId ?? sale.vehicle?.id) && (
                <div className="flex flex-col gap-3">
                  <p style={{ fontSize: 12, color: "#6B7280" }}>
                    Gastos e receitas desta moto (os mesmos da ficha no Estoque). As OS da oficina entram aqui sozinhas.
                    O que estiver marcado como <b>soma ao custo</b> sai do lucro desta venda.
                  </p>
                  <VehicleExpensesPanel vehicleId={(sale.vehicleId ?? sale.vehicle?.id)!}
                    onChanged={() => { sapi.getSaleFull(sale.id).then(setSale).catch(() => {}); }} />
                </div>
              )}
              {tab === "commission" && <SaleAfterPanel sale={sale} canEdit={canEdit} onChange={setSale} section="commission" />}
              {tab === "postsale" && <SaleAfterPanel sale={sale} canEdit={canEdit} onChange={setSale} section="postsale" />}
              {tab === "prints" && <SalePrintsPanel saleId={sale.id} />}
            </div>
          )}
        </div>

        {/* Rodapé */}
        <div style={{ flexShrink: 0, padding: "12px 24px", borderTop: `1px solid ${VC.border}`, display: "flex", alignItems: "center", gap: 12 }}>
          {canEdit && sale && !isCanceled && <Btn variant="danger" onClick={() => setCanceling(true)}>Cancelar venda</Btn>}
          <div style={{ marginLeft: "auto" }}><Btn variant="soft" onClick={close}>Fechar</Btn></div>
        </div>
      </div>
      {canceling && sale && (
        <CancelSaleModal sale={sale} onClose={() => setCanceling(false)} onDone={async (msg) => {
          setCanceling(false); setNotice(msg); dirty.current = true;
          setSaleState(await sapi.getSaleFull(sale.id));
        }} />
      )}
    </div>
  );
}

type SaleTab = "sale" | "payment" | "expenses" | "launches" | "commission" | "postsale" | "prints";
function SecLabel({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: 1, color: VC.light, textTransform: "uppercase", marginBottom: 10 }}>{children}</div>;
}

/**
 * Edita uma venda já registrada.
 * O backend (sales.service.ts) só aceita alterar `notes` e `paymentMethod` — preço, custo,
 * veículo e cliente não são editáveis depois de criada a venda (mexeria em estoque, financeiro
 * e cálculo de margem já lançados). Por isso o formulário se limita a esses dois campos.
 */
/** Edição completa: carrega a venda e as promissórias e abre o formulário de venda já preenchido */
function EditSaleLoader({ saleId, onClose, onSaved }: { saleId: string; onClose: () => void; onSaved: () => void }) {
  const [data, setData] = useState<{ sale: sapi.SaleFull; notes: ExistingNotes | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([sapi.getSaleFull(saleId), api.listPromissoryNotes({ saleId })])
      .then(([sale, list]) => {
        const items = list.items;
        if (items.some(n => n.paid)) {
          setError("Esta venda já tem promissória paga. Estorne o pagamento das parcelas antes de editar.");
          return;
        }
        const line = (sale.payments ?? []).find(p => p.method === "promissory");
        const notes: ExistingNotes | null = items.length && line ? {
          count: items.length,
          total: Math.round(items.reduce((t, n) => t + Number(n.amount), 0) * 100) / 100,
          installment: Number(items[0].amount),
          firstDue: items.map(n => n.dueDate).sort()[0],
          promissoryAmount: Number(line.amount),
        } : null;
        setData({ sale, notes });
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Erro ao carregar a venda"));
  }, [saleId]);

  if (data) return <NewSaleModal editSale={data.sale} existingNotes={data.notes} onClose={onClose} onSaved={() => onSaved()} />;
  return (
    <div className="fixed inset-0 flex items-center justify-center z-50" style={{ background: "rgba(0,0,0,0.5)" }} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rounded-xl px-6 py-5" style={{ background: "#fff", maxWidth: 440, margin: 16, fontSize: 14, color: "#374151" }}>
        {error ? (
          <>
            <p style={{ color: "#991B1B" }}>{error}</p>
            <div className="flex justify-end mt-4"><button onClick={onClose} className="px-4 py-2 rounded-lg" style={{ border: "0.5px solid rgba(0,0,0,0.1)" }}>Fechar</button></div>
          </>
        ) : (
          <span className="flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> Carregando a venda...</span>
        )}
      </div>
    </div>
  );
}

// Registrar venda: troca + várias formas de pagamento
// =====================================================================

// Entende "25000", "25.000", "25.000,50", "25000.50" e "R$ 25.000,00"
function parseBRL(value: string) {
  const s = String(value ?? "").trim().replace(/[R$\s]/g, "");
  if (!s) return NaN;
  if (s.includes(",")) return Number(s.replace(/\./g, "").replace(",", "."));
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ""));
  return Number(s);
}
const toMoneyText = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (s: string) => { const n = parseBRL(s); return Number.isFinite(n) ? n : 0; };

// Formas que podem ser combinadas numa venda
const SALE_PAYMENT_OPTIONS: { value: sapi.SalePaymentMethod; label: string }[] = [
  { value: "pix", label: "PIX" },
  { value: "cash", label: "Dinheiro" },
  { value: "transfer", label: "Transferência" },
  { value: "card_credit", label: "Cartão de crédito" },
  { value: "card_debit", label: "Cartão de débito" },
  { value: "financing", label: "Financiamento" },
  { value: "consortium", label: "Consórcio" },
  { value: "promissory", label: "Promissórias" },
  { value: "down_rest", label: "Restante de entrada" },
];
const isCard = (m: string) => m === "card_credit" || m === "card_debit";

// Lembra a última taxa da maquininha usada (só neste navegador)
function lastFee(method: string) {
  try { return localStorage.getItem(`fee_${method}`) ?? ""; } catch { return ""; }
}
function rememberFee(method: string, value: string) {
  try { if (value) localStorage.setItem(`fee_${method}`, value); } catch { /* sem problema */ }
}

// Data do <input type="date">: aceita só AAAA-MM-DD com ano razoável (digitar o ano com 5 dígitos gera "20266-...")
function validDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const y = Number(v.slice(0, 4));
  return y >= 2000 && y <= 2100 && !Number.isNaN(new Date(v + "T12:00:00").getTime());
}

interface PaymentForm { key: number; method: sapi.SalePaymentMethod; amount: string; installments: string; feePercent: string; bank?: string; returnAmount?: string; installmentAmount?: string; paymentDate?: string; financingStatus?: sapi.FinancingStatus; receivedAt?: string }
interface ExpenseForm { key: number; description: string; amount: string; paid: boolean; kind?: sapi.SaleExpenseKind; date?: string }
// Itens comuns da promoção do mês (a loja pode digitar outros)
const PROMO_SUGGESTIONS = ["Tanque cheio", "Troca de óleo grátis", "DUT por conta da loja"];
const isFinancing = (m: string) => m === "financing" || m === "consortium";

// Última taxa de alienação usada (só neste navegador): o valor muda de ano para ano
const ALIENATION_KEY = "autogestao.alienationFee";
function lastAlienationFee() {
  try { return localStorage.getItem(ALIENATION_KEY) ?? ""; } catch { return ""; }
}
function rememberAlienationFee(v: string) {
  try { if (v.trim()) localStorage.setItem(ALIENATION_KEY, v.trim()); } catch { /* sem armazenamento */ }
}

/** Promissórias já geradas da venda que está sendo editada */
interface ExistingNotes { count: number; total: number; installment: number; firstDue: string; promissoryAmount: number }

// Última garantia usada (só neste navegador)
function lastWarranty() {
  try {
    const raw = localStorage.getItem("sale_warranty");
    if (raw) { const w = JSON.parse(raw); return { days: String(w.days ?? ""), coverage: String(w.coverage ?? "") }; }
  } catch { /* sem problema */ }
  return { days: "90", coverage: "Motor e câmbio" };
}
function rememberWarranty(days: string, coverage: string) {
  try { localStorage.setItem("sale_warranty", JSON.stringify({ days, coverage })); } catch { /* sem problema */ }
}
interface TradeInForm {
  /** Edição da venda: veículo da troca que já existe */
  id?: string;
  key: number; type: api.VehicleType; plate: string; brand: string; model: string; version: string;
  year: string; manufactureYear: string; color: string; km: string; engineCc: string; fuel: string; value: string;
  /** Documento: chassi, renavam e em nome de quem está (obrigatórios), observações */
  chassis: string; renavam: string; documentOwnerName: string; notes: string;
  lookup: "idle" | "loading" | "done" | "error"; lookupMessage?: string; fipe?: number | null;
  /** Débitos do veículo (multas, IPVA...) descontados da avaliação */
  debts: TradeInDebtForm[];
}
interface TradeInDebtForm { key: number; kind: sapi.TradeInDebtKind; description: string; amount: string }
const newTradeInDebt = (): TradeInDebtForm => ({ key: formKey++, kind: "fines", description: "", amount: "" });
const debtsTotalOf = (t: TradeInForm) => round2(t.debts.reduce((s, d) => s + num(d.amount), 0));
/** Quanto o veículo abate na venda: avaliação − débitos */
const tradeInCreditOf = (t: TradeInForm) => round2(num(t.value) - debtsTotalOf(t));

let formKey = 1;
const newTradeIn = (): TradeInForm => ({
  key: formKey++, type: "moto", plate: "", brand: "", model: "", version: "", year: "", manufactureYear: "",
  color: "", km: "", engineCc: "", fuel: "", value: "", lookup: "idle", debts: [],
  chassis: "", renavam: "", documentOwnerName: "", notes: "",
});

// Venda aberta a partir de um lead do CRM: cliente, veículo, vendedor e troca já preenchidos
export interface SalePrefill {
  leadId?: string; vehicleId?: string | null; sellerId?: string | null;
  customer?: { id: string; name: string; phone?: string | null; email?: string | null } | null;
  tradeIn?: { type?: string; plate?: string; brand?: string; model?: string; year?: number; km?: number; color?: string; expectedValue?: number; evaluatedValue?: number } | null;
}

export function NewSaleModal({ onClose, onSaved, prefill, editSale, existingNotes }: {
  onClose: () => void; onSaved: (saleId?: string) => void; prefill?: SalePrefill;
  /** Edição completa (dono/administrador): a venda já registrada */
  editSale?: sapi.SaleFull; existingNotes?: ExistingNotes | null;
}) {
  const auth = useAuth();
  const editing = !!editSale;
  const es = editSale;
  const isOwner = auth.user?.role === "owner";
  const isManager = isOwner || auth.user?.role === "admin";
  // Venda nova entra como pré-venda (aguarda o contrato). Dono/admin pode marcar que o contrato já foi entregue.
  const [contractDelivered, setContractDelivered] = useState(false);
  // Vendedor não vê nem informa o custo (o servidor usa o custo cadastrado no veículo)
  const isSeller = auth.user?.role === "seller";
  // Entrada mínima da loja (Configurações → Juros das promissórias)
  const [minDownPct, setMinDownPct] = useState(0);
  const [shopCommission, setShopCommission] = useState<CommissionRules | null>(null);
  useEffect(() => { getSettings().then((d) => { setMinDownPct(Number(d.dealership.minDownPaymentPercent) || 0); setShopCommission(d.dealership.commissionRules ?? null); }).catch(() => {}); }, []);

  const [vehicles, setVehicles] = useState<api.Vehicle[]>([]);
  const [customers, setCustomers] = useState<api.Customer[]>([]);
  const [sellers, setSellers] = useState<api.Seller[]>([]);
  const [interestRates, setInterestRates] = useState<any[]>([]);

  const [vehicleId, setVehicleId] = useState(es?.vehicleId ?? prefill?.vehicleId ?? "");
  const [customerId, setCustomerId] = useState(es?.customerId ?? prefill?.customer?.id ?? "");
  const [sellerId, setSellerId] = useState(es?.sellerId ?? prefill?.sellerId ?? "");
  const [price, setPrice] = useState(es ? toMoneyText(Number(es.price)) : "");
  const [cost, setCost] = useState(es ? toMoneyText(Number(es.cost)) : "");
  const [soldAt, setSoldAt] = useState(es?.soldAt ? String(es.soldAt).slice(0, 10) : todayISO());
  const [notes, setNotes] = useState(es?.notes ?? "");
  // Taxa de alienação (venda com promissórias): vira uma promissória própria, com vencimento escolhido aqui
  const [alienationFee, setAlienationFee] = useState(() =>
    es ? (Number(es.alienationFee ?? 0) > 0 ? toMoneyText(Number(es.alienationFee)) : "") : lastAlienationFee());
  const [alienationDueDate, setAlienationDueDate] = useState(es?.alienationDueDate ? String(es.alienationDueDate).slice(0, 10) : "");
  // Edição: mantém as promissórias já geradas enquanto o valor em promissórias não mudar
  const [keepNotes, setKeepNotes] = useState(!!existingNotes);

  // Cadastro rápido de cliente novo
  const [customerQuery, setCustomerQuery] = useState("");
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newCustomerEmail, setNewCustomerEmail] = useState("");
  const [newCustomerDocument, setNewCustomerDocument] = useState("");
  const [newCustomerAddress, setNewCustomerAddress] = useState("");
  const [newCustomerAltName, setNewCustomerAltName] = useState("");
  const [newCustomerAltPhone, setNewCustomerAltPhone] = useState("");
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [newCustomerError, setNewCustomerError] = useState<string | null>(null);

  // Troca e formas de pagamento
  const [tradeIns, setTradeIns] = useState<TradeInForm[]>(() => {
    if (es) {
      return ((es.tradeIns ?? []) as unknown as sapi.SaleTradeInItem[]).map((t): TradeInForm => ({
        ...newTradeIn(), id: t.id, type: (t.type as api.VehicleType) || "moto", plate: t.plate ?? "", brand: t.brand, model: t.model,
        version: t.version ?? "", year: String(t.year), manufactureYear: t.manufactureYear ? String(t.manufactureYear) : "",
        color: t.color ?? "", km: t.km ? String(t.km) : "", engineCc: t.engineCc ? String(t.engineCc) : "", fuel: t.fuel ?? "",
        value: toMoneyText(Number(t.cost)),
        chassis: t.chassis ?? "", renavam: t.renavam ?? "", documentOwnerName: t.documentOwnerName ?? "", notes: t.tradeInNotes ?? "",
        debts: (t.tradeInDebts ?? []).map(d => ({ key: formKey++, kind: d.kind as sapi.TradeInDebtKind, description: d.description ?? "", amount: toMoneyText(d.amount) })),
      }));
    }
    const t = prefill?.tradeIn;
    if (!t || !(t.brand || t.model || t.plate)) return [];
    const value = t.evaluatedValue || t.expectedValue;
    return [{
      ...newTradeIn(), type: (t.type as api.VehicleType) || "moto", plate: t.plate ?? "", brand: t.brand ?? "", model: t.model ?? "",
      year: t.year ? String(t.year) : "", color: t.color ?? "", km: t.km ? String(t.km) : "", value: value ? toMoneyText(value) : "",
    }];
  });
  const [payments, setPayments] = useState<PaymentForm[]>(() => (es?.payments ?? []).map((p): PaymentForm => ({
    key: formKey++, method: p.method, amount: toMoneyText(Number(p.amount)),
    installments: String(p.installments ?? 1), feePercent: p.feePercent != null && Number(p.feePercent) > 0 ? String(p.feePercent).replace(".", ",") : "",
    bank: p.bank ?? undefined, returnAmount: Number(p.returnAmount ?? 0) > 0 ? toMoneyText(Number(p.returnAmount)) : undefined,
    installmentAmount: (p as { installmentAmount?: number | string | null }).installmentAmount != null ? toMoneyText(Number((p as { installmentAmount?: number | string }).installmentAmount)) : undefined,
    paymentDate: p.paymentDate ? String(p.paymentDate).slice(0, 10) : undefined,
    financingStatus: p.financingStatus ?? undefined,
    receivedAt: p.receivedAt ? String(p.receivedAt).slice(0, 10) : undefined,
  })));

  // Promissórias (quando uma das formas é "Promissórias")
  const [installments, setInstallments] = useState("4");
  const [manualRate, setManualRate] = useState("");
  const [firstDueDate, setFirstDueDate] = useState(todayISO());
  const [useCustomRate, setUseCustomRate] = useState(false);
  // Parcela combinada com o cliente e autorizada pelo gerente (ex.: 900 -> 800). Só dono/administrador.
  const [customInstallment, setCustomInstallment] = useState("");
  const canAuthorize = auth.user?.role === "owner" || auth.user?.role === "admin";
  // Entrada digitada direto no quadro das promissórias (o resto vira promissória)
  const [entryText, setEntryText] = useState("");
  const [entryFocused, setEntryFocused] = useState(false);
  const [entryMethod, setEntryMethod] = useState<sapi.SalePaymentMethod>("cash");
  const [entryKey, setEntryKey] = useState<number | null>(null); // linha de pagamento criada para a entrada
  const [customRate, setCustomRate] = useState("");
  // Exceção: faixa da tabela escolhida pelo dono/admin para outro nº de parcelas (ex.: 36x a 75% da faixa 13–18x)
  const [pickedRateId, setPickedRateId] = useState<string | null>(null);

  // Reserva do veículo (o sinal entra como forma de pagamento)
  const [reservation, setReservation] = useState<sapi.Reservation | null>(null);
  // Despesas da venda, comissão e garantia
  const [saleExpenses, setSaleExpenses] = useState<ExpenseForm[]>(() => (es?.expenses ?? []).map((e): ExpenseForm => ({
    key: formKey++, description: e.description, amount: toMoneyText(Number(e.amount)), paid: e.paid, kind: e.kind, date: String(e.date).slice(0, 10),
  })));
  // null = automática. Edição: comissão digitada à mão (sem %) continua como valor fixo
  const [commissionText, setCommissionText] = useState<string | null>(() =>
    es && es.commissionRate == null ? toMoneyText(Number(es.commissionAmount ?? 0)) : null);
  const [warrantyDays, setWarrantyDays] = useState(() => (es ? (es.warrantyDays ? String(es.warrantyDays) : "") : lastWarranty().days));
  const [warrantyCoverage, setWarrantyCoverage] = useState(() => (es ? es.warrantyCoverage ?? "" : lastWarranty().coverage));
  const [transferInfo, setTransferInfo] = useState(es ? es.transferInfo ?? "" : "Aberto cliente");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedVehicle = vehicles.find(v => v.id === vehicleId) ?? null;
  const selectedCustomer = customers.find(c => c.id === customerId) ?? null;

  useEffect(() => {
    Promise.all([
      api.listVehicles({ status: "available", pageSize: 200 }),
      api.listCustomers({ pageSize: 200 }),
      api.listSellers(),
      api.listInterestRates(),
      api.listVehicles({ status: "reserved", pageSize: 200 }).catch(() => ({ items: [] as api.Vehicle[] })),
    ]).then(([v, c, s, ir, reserved]) => {
      // Edição: o veículo da venda já está vendido, então entra na lista à parte
      const own = es?.vehicle && ![...v.items, ...reserved.items].some(x => x.id === es.vehicleId) ? [es.vehicle as api.Vehicle] : [];
      setVehicles([...own, ...v.items, ...reserved.items]);
      const pc = (es?.customer ?? prefill?.customer) as api.Customer | undefined;
      setCustomers(pc && !c.items.some(x => x.id === pc.id) ? [...c.items, pc as api.Customer] : c.items);
      setSellers(s);
      setInterestRates(ir);
    }).catch(() => {});
  }, []);

  // Km na venda: começa com o do cadastro da moto e pode ser corrigido aqui
  const [kmText, setKmText] = useState("");
  const kmVehicleRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedVehicle || kmVehicleRef.current === selectedVehicle.id) return;
    kmVehicleRef.current = selectedVehicle.id;
    setKmText(selectedVehicle.km ? selectedVehicle.km.toLocaleString("pt-BR") : "");
  }, [selectedVehicle]);
  const kmNum = kmText.replace(/\D/g, "");

  // Edição: ao abrir, mantém preço, custo e pagamentos da venda (só troca se o veículo mudar)
  const keepLoadedSale = useRef(editing);
  useEffect(() => {
    if (keepLoadedSale.current) { keepLoadedSale.current = false; return; }
    if (selectedVehicle) {
      setCost(toMoneyText(Number(selectedVehicle.cost)));
      setPrice(toMoneyText(Number(selectedVehicle.price)));
    }
    // Veículo reservado: já escolhe o cliente da reserva e coloca o sinal no pagamento
    setPayments(prev => prev.filter(p => p.method !== "deposit"));
    setReservation(null);
    if (!vehicleId) return;
    let alive = true;
    sapi.listReservations({ vehicleId, status: "active" }).then((list) => {
      const r = list[0];
      if (!alive || !r) return;
      setReservation(r);
      setCustomers(prev => (prev.some(c => c.id === r.customerId) ? prev : [...prev, { id: r.customerId, name: r.customer.name, phone: r.customer.phone } as api.Customer]));
      setCustomerId(r.customerId);
      const deposit = Number(r.deposit);
      if (deposit > 0) {
        setPayments(prev => [{ key: formKey++, method: "deposit", amount: toMoneyText(deposit), installments: "1", feePercent: "" }, ...prev.filter(p => p.method !== "deposit")]);
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, [vehicleId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Veio do CRM com o veículo escolhido: preenche custo e preço quando a lista carregar
  useEffect(() => {
    if (selectedVehicle && !price) {
      setCost(toMoneyText(Number(selectedVehicle.cost)));
      setPrice(toMoneyText(Number(selectedVehicle.price)));
    }
  }, [vehicles]); // eslint-disable-line react-hooks/exhaustive-deps

  function openNewCustomerForm(name: string) {
    setNewCustomerName(name);
    setNewCustomerPhone("");
    setNewCustomerEmail("");
    setNewCustomerError(null);
    setShowNewCustomerForm(true);
  }

  async function handleCreateCustomer() {
    if (!newCustomerName.trim()) { setNewCustomerError("Informe o nome do cliente"); return; }
    const doc = newCustomerDocument.replace(/\D/g, "");
    if (doc && doc.length !== 11 && doc.length !== 14) { setNewCustomerError("CPF com 11 números ou CNPJ com 14"); return; }
    setCreatingCustomer(true);
    setNewCustomerError(null);
    try {
      const customer = await api.createCustomer({
        name: newCustomerName.trim(),
        phone: newCustomerPhone ? newCustomerPhone.replace(/\D/g, "") : undefined,
        email: newCustomerEmail || undefined,
        document: doc || undefined,
        address: newCustomerAddress.trim() || undefined,
        altContactName: newCustomerAltName.trim() || undefined,
        altPhone: newCustomerAltPhone ? newCustomerAltPhone.replace(/\D/g, "") : undefined,
      });
      setCustomers(prev => [...prev, customer]);
      setCustomerId(customer.id);
      setCustomerQuery(customer.name);
      setShowNewCustomerForm(false);
    } catch (e) {
      setNewCustomerError(e instanceof Error ? e.message : "Erro ao cadastrar cliente");
    } finally {
      setCreatingCustomer(false);
    }
  }

  // Gastos lançados na moto (oficina, peças...): também saem do lucro
  const [vehicleCostsTotal, setVehicleCostsTotal] = useState(0);
  useEffect(() => {
    setVehicleCostsTotal(0);
    if (!vehicleId || isSeller) return;
    let alive = true;
    dv.listExpenses(vehicleId).then((r) => { if (alive) setVehicleCostsTotal(Number(r.totals.addedToCost) || 0); }).catch(() => {});
    return () => { alive = false; };
  }, [vehicleId, isSeller]);

  // ---------- Contas ----------
  const priceNum = parseBRL(price);
  const costNum = parseBRL(cost);
  const tradeInTotal = round2(tradeIns.reduce((s, t) => s + tradeInCreditOf(t), 0));
  const paidTotal = round2(payments.reduce((s, p) => s + num(p.amount), 0));
  const remaining = Number.isFinite(priceNum) ? round2(priceNum - tradeInTotal - paidTotal) : 0;
  const feesTotal = round2(payments.reduce((s, p) => s + (isCard(p.method) ? (num(p.amount) * num(p.feePercent)) / 100 : 0), 0));
  const expensesTotal = round2(saleExpenses.reduce((s, e) => s + num(e.amount), 0));
  const returnsTotal = round2(payments.reduce((s, p) => s + (isFinancing(p.method) ? num(p.returnAmount ?? "") : 0), 0));
  // Comissão: % (pela forma de pagamento) sobre o lucro do veículo = venda − custo − gastos (o dono/admin pode mudar o valor)
  const sellerForCommission = sellers.find(x => x.id === (sellerId || auth.user?.id));
  // Mesma regra do servidor: financiamento/consórcio > promissórias > à vista
  const saleKind: "financing" | "promissory" | "cash" =
    payments.some(p => p.method === "financing" || p.method === "consortium") ? "financing"
    : payments.some(p => p.method === "promissory") ? "promissory" : "cash";
  const baseRate = Number(sellerForCommission?.commissionRate ?? 0);
  // Entrada (tudo que não é promissória) em % do preço, para a faixa da comissão da loja
  const promissoryForRate = num(payments.find(p => p.method === "promissory")?.amount ?? "");
  const downPctForRate = Number.isFinite(priceNum) && priceNum > 0 ? ((priceNum - promissoryForRate) / priceNum) * 100 : 100;
  const commissionRate = shopCommission ? commissionRateByRules(shopCommission, saleKind, downPctForRate) : Number(
    saleKind === "financing" ? sellerForCommission?.commissionRateFinancing ?? baseRate
    : saleKind === "promissory" ? sellerForCommission?.commissionRatePromissory ?? baseRate
    : baseRate);
  const saleKindLabel = { financing: "venda financiada", promissory: "venda com promissórias", cash: "venda à vista" }[saleKind];
  const commissionBase = Number.isFinite(priceNum) && Number.isFinite(costNum) ? Math.max(0, round2(priceNum - costNum - vehicleCostsTotal)) : 0;
  const autoCommission = round2((commissionBase * commissionRate) / 100);
  const commissionAmount = commissionText !== null ? num(commissionText) : autoCommission;
  const profit = Number.isFinite(priceNum) && Number.isFinite(costNum)
    ? round2(priceNum - costNum - vehicleCostsTotal - feesTotal - expensesTotal - commissionAmount + returnsTotal) : null;
  const liveMargin = profit !== null && costNum > 0 ? (profit / costNum) * 100 : null;

  // Promissórias: a taxa incide sobre o valor da linha "Promissórias"
  const promissoryLine = payments.find(p => p.method === "promissory") ?? null;
  const financedAmount = promissoryLine ? num(promissoryLine.amount) : 0;
  // Edição: promissórias já geradas continuam se o valor em promissórias for o mesmo
  const notesKept = !!(editing && keepNotes && existingNotes && promissoryLine && Math.abs(financedAmount - existingNotes.promissoryAmount) < 0.01);

  // Entrada = valor do veículo − promissórias, e quanto ela representa do valor.
  // Ex.: veículo de 20.000 com 10.000 em promissórias = entrada de 10.000 = 50%
  const downPayment = Number.isFinite(priceNum) && priceNum > 0 ? Math.max(0, round2(priceNum - financedAmount)) : 0;
  const downPaymentPct = Number.isFinite(priceNum) && priceNum > 0 ? (downPayment / priceNum) * 100 : 0;
  // Parte da entrada que já foi lançada em alguma forma (troca, PIX, dinheiro, cartão...)
  const downPaymentLaunched = round2(tradeInTotal + payments.filter(p => p.method !== "promissory").reduce((s, p) => s + num(p.amount), 0));
  const pctText = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
  const installmentsNum = Number(installments) || 0;
  const activeRate = interestRates.find(r => installmentsNum >= r.minInstallments && installmentsNum <= r.maxInstallments);
  // Taxa fora da tabela: só dono e administrador (como a parcela autorizada)
  const ownerOverrideActive = canAuthorize && useCustomRate && customRate !== "";
  const rate = ownerOverrideActive
    ? Number(customRate)
    : activeRate ? Number(activeRate.rate) : (canAuthorize && manualRate ? Number(manualRate) : null);

  let totalPromissory = 0;
  let installmentValue = 0;
  let lastInstallmentValue = 0;
  let calculatedPromissory = 0; // total antes de arredondar as parcelas
  if (financedAmount > 0 && installmentsNum > 0 && rate !== null) {
    // Total = valor em promissórias + juros. Ex.: 10.000 a 75% = 17.500
    calculatedPromissory = Math.round(financedAmount * (1 + rate / 100));
    // Parcelas iguais, arredondadas para cima em múltiplos de R$ 10 (699 -> 700), igual ao backend
    const raw = Math.round((calculatedPromissory / installmentsNum) * 100) / 100;
    installmentValue = Math.ceil(raw / 10) * 10;
    lastInstallmentValue = installmentValue;
    totalPromissory = installmentValue * installmentsNum;
  }
  const tableInstallment = installmentValue;
  const authorizedInstallment = canAuthorize && installmentsNum > 0 && rate !== null ? num(customInstallment) : 0;
  if (authorizedInstallment > 0) {
    // As parcelas são sempre múltiplos de R$ 10 (igual ao backend): 815 vira 820
    installmentValue = Math.ceil(round2(authorizedInstallment) / 10) * 10;
    lastInstallmentValue = installmentValue;
    totalPromissory = round2(installmentValue * installmentsNum);
  }
  const roundingAmount = authorizedInstallment > 0 ? 0 : round2(totalPromissory - calculatedPromissory);
  // Juros ao mês como na tabela da loja: taxa da faixa ÷ maior nº de parcelas da faixa
  // (40% em 4x a 6x = 6,66% a.m.). Taxa personalizada/manual: taxa ÷ nº de parcelas.
  const truncPct = (v: number) => `${(Math.floor(v * 100) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  const monthlyOf = (r: { rate: number | string; maxInstallments: number }) => Number(r.rate) / r.maxInstallments;
  const monthlyRate = rate === null || installmentsNum <= 0 ? null
    : !ownerOverrideActive && activeRate ? monthlyOf(activeRate) : rate / installmentsNum;
  const interestAmount = calculatedPromissory > 0 ? round2(calculatedPromissory - financedAmount) : 0;
  const lastInstallmentDiffers = Math.abs(lastInstallmentValue - installmentValue) >= 0.01;

  // ---------- Formas de pagamento ----------
  function addPayment(method: sapi.SalePaymentMethod = "pix") {
    setPayments(prev => [...prev, {
      key: formKey++, method,
      amount: remaining > 0 ? toMoneyText(remaining) : "",
      installments: "1", feePercent: isCard(method) ? lastFee(method) : "",
    }]);
  }
  function updatePayment(key: number, patch: Partial<PaymentForm>) {
    setPayments(prev => prev.map(p => {
      if (p.key !== key) return p;
      const next = { ...p, ...patch };
      if (patch.method && isCard(patch.method) && !p.feePercent) next.feePercent = lastFee(patch.method);
      return next;
    }));
  }
  const removePayment = (key: number) => setPayments(prev => prev.filter(p => p.key !== key));

  // ---------- Entrada x promissórias ----------
  // A pessoa digita quanto o cliente dá de entrada; o que falta do valor do veículo vai para a promissória.
  // A parte da entrada que ainda não foi lançada (troca, PIX...) vira uma linha na forma escolhida (padrão: dinheiro).
  function applyEntry(entry: number, method: sapi.SalePaymentMethod = entryMethod) {
    if (!promissoryLine || !Number.isFinite(priceNum) || priceNum <= 0) return;
    const e = Math.min(Math.max(0, round2(entry)), priceNum);
    // calcula fora do setState (sem efeitos colaterais dentro do updater)
    const prev = payments;
    const linked = prev.find(p => p.key === entryKey && p.method !== "promissory");
    const launchedElsewhere = round2(tradeInTotal + prev
      .filter(p => p.method !== "promissory" && p.key !== linked?.key)
      .reduce((sum, p) => sum + num(p.amount), 0));
    const gap = round2(e - launchedElsewhere);
    let next = prev.map(p => (p.method === "promissory" ? { ...p, amount: toMoneyText(round2(priceNum - e)) } : p));
    if (gap > 0) {
      if (linked) {
        next = next.map(p => (p.key === linked.key ? { ...p, amount: toMoneyText(gap), method } : p));
      } else {
        const key = formKey++;
        setEntryKey(key);
        // a entrada aparece antes da linha das promissórias
        const line: PaymentForm = { key, method, amount: toMoneyText(gap), installments: "1", feePercent: isCard(method) ? lastFee(method) : "" };
        const idx = next.findIndex(p => p.method === "promissory");
        next = [...next.slice(0, idx), line, ...next.slice(idx)];
      }
    } else if (linked) {
      next = next.filter(p => p.key !== linked.key);
      setEntryKey(null);
    }
    setPayments(next);
  }
  const entryLine = payments.find(p => p.key === entryKey && p.method !== "promissory") ?? null;
  const entryMissing = round2(downPayment - downPaymentLaunched);
  // Quanto a entrada precisa ter pela regra da loja e quanto falta para chegar lá
  const requiredEntry = minDownPct > 0 && Number.isFinite(priceNum) ? round2((priceNum * minDownPct) / 100) : 0;
  const belowMinEntry = !!promissoryLine && requiredEntry > 0 && downPayment + 0.009 < requiredEntry;
  const missingToMin = belowMinEntry ? round2(requiredEntry - downPayment) : 0;

  // ---------- Troca ----------
  function updateTradeIn(key: number, patch: Partial<TradeInForm>) {
    setTradeIns(prev => prev.map(t => (t.key === key ? { ...t, ...patch } : t)));
  }

  async function lookupTradeIn(t: TradeInForm) {
    const plate = t.plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(plate)) {
      updateTradeIn(t.key, { lookup: "error", lookupMessage: "Placa inválida. Use ABC1234 ou ABC1D23." });
      return;
    }
    updateTradeIn(t.key, { lookup: "loading", lookupMessage: undefined });
    try {
      const r = await api.lookupPlate(plate);
      updateTradeIn(t.key, {
        plate,
        type: r.type ?? t.type,
        brand: r.brand || t.brand,
        model: r.model || t.model,
        version: r.version ?? t.version,
        year: r.year ? String(r.year) : t.year,
        manufactureYear: r.manufactureYear ? String(r.manufactureYear) : t.manufactureYear,
        color: r.color ?? t.color,
        engineCc: r.engineCc ? String(r.engineCc) : t.engineCc,
        fuel: r.fuel ?? t.fuel,
        fipe: r.fipe?.value ?? null,
        lookup: "done",
        lookupMessage: r.cached ? "Dados preenchidos (já consultada antes, sem custo)." : "Dados preenchidos pela placa.",
      });
    } catch (e) {
      updateTradeIn(t.key, { lookup: "error", lookupMessage: e instanceof Error ? e.message : "Não foi possível consultar a placa." });
    }
  }

  // ---------- Confirmar ----------
  const handleSubmit = async () => {
    setError(null);
    if (!vehicleId || !customerId || !price || (!isSeller && !cost)) {
      setError(
        !customerId && customerQuery.trim()
          ? `Cliente "${customerQuery.trim()}" não está cadastrado. Clique em "Cadastrar como novo cliente" no campo Cliente.`
          : isSeller ? "Preencha veículo, cliente e preço" : "Preencha veículo, cliente, preço e entrada do veículo",
      );
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) { setError("Preço de venda inválido. Ex: 28.000,00"); return; }
    if (!isSeller && (!Number.isFinite(costNum) || costNum < 0)) { setError("Valor de entrada do veículo inválido. Ex: 25.000,00"); return; }

    for (const [i, t] of tradeIns.entries()) {
      const label = tradeIns.length > 1 ? ` (veículo ${i + 1})` : "";
      if (!t.brand.trim() || !t.model.trim()) { setError(`Informe marca e modelo do veículo da troca${label}.`); return; }
      const y = Number(t.year);
      if (!y || y < 1950 || y > new Date().getFullYear() + 1) { setError(`Ano do veículo da troca inválido${label}.`); return; }
      if (!(num(t.value) > 0)) { setError(`Informe o valor da avaliação do veículo da troca${label}.`); return; }
      if (!t.id && !t.chassis.trim()) { setError(`Informe o chassi do veículo da troca${label}.`); return; }
      if (!t.id && !t.renavam.replace(/\D/g, "")) { setError(`Informe o renavam do veículo da troca${label}.`); return; }
      if (!t.id && !t.documentOwnerName.trim()) { setError(`Informe em nome de quem está o documento do veículo da troca${label}.`); return; }
      if (t.debts.some(d => !(num(d.amount) > 0))) { setError(`Informe o valor de cada débito do veículo da troca${label}.`); return; }
      if (t.debts.length && tradeInCreditOf(t) < 0.01) { setError(`Os débitos do veículo da troca${label} são iguais ou maiores que a avaliação.`); return; }
    }

    if (payments.length === 0 && tradeIns.length === 0) {
      setError("Adicione pelo menos uma forma de pagamento.");
      return;
    }
    if (payments.some(p => !(num(p.amount) > 0))) { setError("Informe o valor de cada forma de pagamento."); return; }
    for (const e of saleExpenses) {
      if (!e.description.trim() && !e.amount.trim()) continue;
      if (!e.description.trim()) { setError("Descreva cada despesa da venda."); return; }
      if (!(num(e.amount) > 0)) { setError(`Informe o valor da despesa "${e.description}".`); return; }
    }
    if (commissionText !== null && !(Number.isFinite(parseBRL(commissionText)) && parseBRL(commissionText) >= 0)) { setError("Valor da comissão inválido."); return; }
    if (payments.filter(p => p.method === "promissory").length > 1) { setError("Use só uma linha de promissórias."); return; }
    if (payments.some(p => p.method === "down_rest" && !p.paymentDate)) { setError("Informe o vencimento do restante de entrada."); return; }
    const badDate = payments.findIndex(p => p.paymentDate && !validDate(p.paymentDate));
    if (badDate >= 0) {
      setError(`A data da ${badDate + 1}ª forma de pagamento está errada ou incompleta (confira o ano). Corrija ou apague a data.`);
      return;
    }
    if (Math.abs(remaining) >= 0.01) {
      setError(remaining > 0
        ? `O pagamento não fecha: faltam ${currency(remaining)}.`
        : `O pagamento passa do preço em ${currency(-remaining)}. Confira os valores.`);
      return;
    }
    if (promissoryLine && num(alienationFee) > 0 && !alienationDueDate) {
      setError("Informe o vencimento da promissória da taxa de alienação.");
      return;
    }
    if (promissoryLine && !notesKept && num(alienationFee) > 0 && alienationDueDate && firstDueDate.slice(0, 7) <= alienationDueDate.slice(0, 7)) {
      setError(`A 1ª parcela tem que vencer no mês seguinte ao da alienação (a partir de ${nextMonthSameDay(alienationDueDate).slice(0, 7).split("-").reverse().join("/")}).`);
      return;
    }
    if (promissoryLine && !notesKept && (installmentsNum <= 0 || rate === null || totalPromissory <= 0)) {
      setError("Confira as promissórias: número de parcelas e taxa.");
      return;
    }
    let allowBelowMin = false;
    if (belowMinEntry) {
      if (!isManager) {
        setError(`A entrada está abaixo do mínimo de ${pctText(minDownPct)} (faltam ${currency(missingToMin)}). Só o dono ou o administrador pode liberar esta venda.`);
        return;
      }
      if (!window.confirm(`A entrada (${currency(downPayment)}) está abaixo do mínimo de ${pctText(minDownPct)} (${currency(requiredEntry)}). Liberar esta venda mesmo assim?`)) return;
      allowBelowMin = true;
    }

    setSaving(true);
    try {
      payments.filter(p => isCard(p.method)).forEach(p => rememberFee(p.method, p.feePercent));
      const input: sapi.CreateSaleFullInput = {
        vehicleId,
        vehicleKm: kmNum ? Number(kmNum) : undefined,
        customerId,
        sellerId: sellerId || undefined,
        price: round2(priceNum),
        cost: isSeller ? 0 : round2(costNum),
        soldAt: soldAt || undefined,
        notes: notes || undefined,
        allowBelowMinDownPayment: allowBelowMin || undefined,
        tradeIns: tradeIns.map(t => ({
          id: t.id,
          type: t.type,
          brand: t.brand.trim(), model: t.model.trim(), version: t.version.trim() || undefined,
          year: Number(t.year),
          manufactureYear: t.manufactureYear ? Number(t.manufactureYear) : undefined,
          color: t.color.trim() || undefined,
          plate: t.plate.trim() || undefined,
          fuel: t.fuel.trim() || undefined,
          km: t.km ? Number(t.km.replace(/\D/g, "")) : undefined,
          engineCc: t.engineCc ? Number(t.engineCc.replace(/\D/g, "")) : undefined,
          chassis: t.chassis.trim().toUpperCase() || undefined,
          renavam: t.renavam.replace(/\D/g, "") || undefined,
          documentOwnerName: t.documentOwnerName.trim() || undefined,
          notes: t.notes.trim() || undefined,
          value: round2(num(t.value)),
          debts: t.debts.length
            ? t.debts.map(d => ({ kind: d.kind, description: d.description.trim() || undefined, amount: round2(num(d.amount)) }))
            : undefined,
        })),
        payments: payments.map(p => ({
          method: p.method,
          amount: round2(num(p.amount)),
          installments: p.method === "card_credit" ? Number(p.installments) || 1 : undefined,
          feePercent: isCard(p.method) && p.feePercent ? num(p.feePercent) : undefined,
          installmentAmount: p.method === "card_credit" && num(p.installmentAmount ?? "") > 0 ? round2(num(p.installmentAmount ?? "")) : undefined,
          paymentDate: p.paymentDate || undefined,
          bank: isFinancing(p.method) && p.bank?.trim() ? p.bank.trim() : undefined,
          returnAmount: isFinancing(p.method) && num(p.returnAmount ?? "") > 0 ? round2(num(p.returnAmount ?? "")) : undefined,
          financingStatus: isFinancing(p.method) ? p.financingStatus ?? "analysis" : undefined,
          receivedAt: isFinancing(p.method) && p.financingStatus === "paid" && p.receivedAt ? p.receivedAt : undefined,
        })),
        // Vendedor também lança indicação e promoção; as demais despesas são só do dono/administrador
        expenses: saleExpenses.filter(e => e.description.trim() && (!isSeller || e.kind === "referral" || e.kind === "promo")).map(e => ({ description: e.description.trim(), amount: round2(num(e.amount)), paid: e.paid, kind: e.kind ?? "other", date: e.date || undefined })),
        commissionAmount: commissionText !== null ? round2(num(commissionText)) : undefined,
        leadId: editing ? undefined : prefill?.leadId,
        alienationFee: promissoryLine && num(alienationFee) > 0 ? round2(num(alienationFee)) : undefined,
        alienationDueDate: promissoryLine && num(alienationFee) > 0 ? alienationDueDate : undefined,
        warrantyDays: Number(warrantyDays) > 0 ? Number(warrantyDays) : undefined,
        warrantyCoverage: Number(warrantyDays) > 0 ? warrantyCoverage.trim() || undefined : undefined,
        transferInfo: transferInfo.trim() || undefined,
        presale: editing ? undefined : !(isManager && contractDelivered),
      };
      const sale = editing
        ? await sapi.replaceSaleFull(es!.id, { ...input, keepPromissoryNotes: notesKept })
        : await sapi.createSaleFull(input);
      if (!editing) rememberWarranty(warrantyDays, warrantyCoverage);
      if (promissoryLine) rememberAlienationFee(alienationFee);

      if (promissoryLine && !notesKept && totalPromissory > 0) {
        await api.createPromissoryNotes({
          saleId: sale.id,
          customerId,
          totalInstallments: installmentsNum,
          totalAmount: totalPromissory,
          firstDueDate,
        });
      }
      onSaved(sale.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao registrar venda");
    } finally {
      setSaving(false);
    }
  };

  const inputStyle = { border: "0.5px solid rgba(0,0,0,0.12)", fontSize: 13, outline: "none" as const, background: "#FAFAFA" };
  const selectStyle = { ...inputStyle, background: "#fff" };
  const smallLabel = { fontSize: 12, color: "#6B7280", display: "block", marginBottom: 4 } as const;
  const sectionTitle = { fontSize: 13, fontWeight: 600, color: "#0F1923" } as const;

  const trimmedCustomerQuery = customerQuery.trim();
  const customerExists = customers.some(c => c.name.toLowerCase() === trimmedCustomerQuery.toLowerCase());

  return (
    <div className="fixed inset-0 flex items-center justify-center z-50" style={{ background: "rgba(0,0,0,0.5)" }}
      onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-h-[94vh] overflow-y-auto" style={{ background: "#fff", borderRadius: 16, maxWidth: 1040, margin: 16 }}>
        <div className="flex items-center justify-between px-6 py-4 sticky top-0"
          style={{ background: "#fff", borderBottom: "0.5px solid rgba(0,0,0,0.08)", zIndex: 2 }}>
          <h3>{editing ? `Editar venda${es?.contractNumber ? ` ${es.contractNumber}` : ""}` : "Registrar Venda"}</h3>
          <button onClick={onClose} style={{ color: "#6B7280" }}><X size={20} /></button>
        </div>

        <div className="px-6 py-5 space-y-5">
          {editing && (
            <div className="rounded-lg px-3 py-2.5" style={{ background: "#FEF3C7", border: "0.5px solid #FCD34D", fontSize: 12, color: "#92400E" }}>
              Você está editando uma venda já registrada. Ao salvar, os pagamentos, despesas e lançamentos no Financeiro desta venda são refeitos com os dados novos.
              O número do contrato continua o mesmo{es?.commissionPaidAt ? ", e a comissão já paga ao vendedor não muda" : ""}.
            </div>
          )}
          {/* Veículo */}
          <div>
            <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Veículo *</label>
            <Autocomplete
              items={vehicles}
              value={vehicleId}
              onChange={setVehicleId}
              getLabel={v => `${vehicleTitle(v as any)} ${v.year}${v.plate ? ` · ${plateText(v.plate)}` : ""}`}
              placeholder="Digite modelo ou placa..."
            />
            {selectedVehicle && (
              <div className="mt-2 px-3 py-2 rounded-lg flex items-center gap-3" style={{ background: "#F4F6F9", fontSize: 12, color: "#6B7280" }}>
                <Car size={14} style={{ color: "#9CA3AF" }} />
                <span>{selectedVehicle.year}{selectedVehicle.color ? ` · ${selectedVehicle.color}` : ""} ·</span>
                <label className="flex items-center gap-1.5" title="Km da moto na hora da venda (atualiza o cadastro e sai no contrato)">
                  <input inputMode="numeric" value={kmText} placeholder="0"
                    onChange={(e) => { const d = e.target.value.replace(/\D/g, "").slice(0, 7); setKmText(d ? Number(d).toLocaleString("pt-BR") : ""); }}
                    className="rounded-md px-2 py-1" style={{ width: 92, fontSize: 12, border: "0.5px solid rgba(0,0,0,0.15)", background: "#fff", color: "#111827", textAlign: "right" }} />
                  <span>km</span>
                </label>
                <span style={{ marginLeft: "auto", fontWeight: 500, color: "#374151" }}>Tabela: {currency(Number(selectedVehicle.price))}</span>
              </div>
            )}
            {reservation && (
              <div className="mt-2 px-3 py-2 rounded-lg" style={{ background: "#EFF6FF", border: "1px solid #BFDBFE", fontSize: 12, color: "#1E40AF" }}>
                Reservado para <b>{reservation.customer.name}</b>
                {Number(reservation.deposit) > 0 ? <> com sinal de <b>{currency(Number(reservation.deposit))}</b> (já está nas formas de pagamento)</> : ""}
                {reservation.expiresAt ? ` · até ${new Date(reservation.expiresAt).toLocaleDateString("pt-BR")}` : ""}.
                {" "}Para vender a outro cliente, cancele a reserva no Estoque.
              </div>
            )}
          </div>

          {/* Cliente */}
          <div>
            <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Cliente *</label>
            {!showNewCustomerForm ? (
              <>
                <Autocomplete
                  items={customers}
                  value={customerId}
                  onChange={setCustomerId}
                  getLabel={c => c.name}
                  // CPF embaixo do nome: separa clientes com o mesmo nome e permite buscar pelo CPF
                  getSubLabel={c => [c.document ? `CPF/CNPJ ${formatCpfCnpj(c.document)}` : "sem CPF", c.phone ? formatPhone(c.phone) : null].filter(Boolean).join(" · ")}
                  placeholder="Digite o nome ou o CPF para buscar ou cadastrar..."
                  onQueryChange={setCustomerQuery}
                  footer={(query) => {
                    const trimmed = query.trim();
                    if (!trimmed) return null;
                    if (customers.some(c => c.name.toLowerCase() === trimmed.toLowerCase())) return null;
                    return (
                      <button type="button" onClick={() => openNewCustomerForm(trimmed)}
                        className="w-full text-left px-3 py-2.5 flex items-center gap-2"
                        style={{ fontSize: 13, color: "#185FA5", fontWeight: 500, background: "#F0F7FF" }}>
                        <UserPlus size={14} /> Cadastrar "{trimmed}" como novo cliente
                      </button>
                    );
                  }}
                />
                {selectedCustomer && (
                  <div className="mt-2 px-3 py-2 rounded-lg grid grid-cols-2 gap-x-4 gap-y-1" style={{ background: "#F4F6F9", fontSize: 12, color: "#4B5563" }}>
                    <span><b style={{ color: "#6B7280", fontWeight: 500 }}>CPF/CNPJ:</b> {selectedCustomer.document ? formatCpfCnpj(selectedCustomer.document) : <span style={{ color: "#B45309" }}>não cadastrado</span>}</span>
                    <span><b style={{ color: "#6B7280", fontWeight: 500 }}>Telefone:</b> {selectedCustomer.phone ? formatPhone(selectedCustomer.phone) : "—"}</span>
                    <span><b style={{ color: "#6B7280", fontWeight: 500 }}>Recado:</b> {selectedCustomer.altPhone ? `${selectedCustomer.altContactName ? `${selectedCustomer.altContactName} · ` : ""}${formatPhone(selectedCustomer.altPhone)}` : "—"}</span>
                    <span className="col-span-2"><b style={{ color: "#6B7280", fontWeight: 500 }}>Endereço:</b> {selectedCustomer.address || <span style={{ color: "#B45309" }}>não cadastrado</span>}</span>
                    {(!selectedCustomer.document || !selectedCustomer.address) && (
                      <span className="col-span-2" style={{ color: "#B45309" }}>Complete o CPF e o endereço em Clientes: eles saem no contrato.</span>
                    )}
                  </div>
                )}
                {!customerId && trimmedCustomerQuery && !customerExists && (
                  <p style={{ fontSize: 11, color: "#D97706", marginTop: 6 }}>
                    Esse cliente ainda não está cadastrado. Use a opção "Cadastrar como novo cliente" acima.
                  </p>
                )}
              </>
            ) : (
              <div className="rounded-lg p-4" style={{ background: "#F0F7FF", border: "1px solid #185FA5" }}>
                <div className="flex items-center justify-between mb-3">
                  <p className="flex items-center gap-2" style={{ fontSize: 13, fontWeight: 600, color: "#185FA5" }}>
                    <UserPlus size={14} /> Novo cliente
                  </p>
                  <button type="button" onClick={() => setShowNewCustomerForm(false)} style={{ color: "#6B7280" }}><X size={16} /></button>
                </div>
                {newCustomerError && (
                  <div className="rounded-lg px-3 py-2 mb-3" style={{ background: "#FEE2E2", color: "#991B1B", fontSize: 12 }}>{newCustomerError}</div>
                )}
                <div className="space-y-3">
                  <div>
                    <label style={smallLabel}>Nome *</label>
                    <input value={newCustomerName} onChange={(e) => setNewCustomerName(e.target.value)}
                      className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label style={smallLabel}>Telefone</label>
                      <input value={newCustomerPhone} onChange={(e) => setNewCustomerPhone(formatPhone(e.target.value))} placeholder="(85) 99999-9999"
                        className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                    </div>
                    <div>
                      <label style={smallLabel}>E-mail</label>
                      <input value={newCustomerEmail} onChange={(e) => setNewCustomerEmail(e.target.value)} placeholder="cliente@email.com"
                        className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label style={smallLabel}>CPF/CNPJ</label>
                      <input value={newCustomerDocument} onChange={(e) => setNewCustomerDocument(formatCpfCnpj(e.target.value))} inputMode="numeric" placeholder="000.000.000-00"
                        className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                    </div>
                    <div>
                      <label style={smallLabel}>Endereço</label>
                      <input value={newCustomerAddress} onChange={(e) => setNewCustomerAddress(e.target.value)} placeholder="Rua, número, bairro, cidade"
                        className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label style={smallLabel}>Contato de recado</label>
                      <input value={newCustomerAltName} onChange={(e) => setNewCustomerAltName(e.target.value)} placeholder="Nome (ex.: Maria, esposa)"
                        className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                    </div>
                    <div>
                      <label style={smallLabel}>Telefone do recado</label>
                      <input value={newCustomerAltPhone} onChange={(e) => setNewCustomerAltPhone(formatPhone(e.target.value))} placeholder="(85) 99999-9999"
                        className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                    </div>
                  </div>
                  <button type="button" onClick={handleCreateCustomer} disabled={creatingCustomer}
                    className="w-full rounded-lg py-2.5" style={{ background: "#185FA5", color: "#fff", fontSize: 13, fontWeight: 500, opacity: creatingCustomer ? 0.7 : 1 }}>
                    {creatingCustomer ? "Cadastrando..." : "Cadastrar e usar este cliente"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Vendedor e data */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Vendedor responsável</label>
              {isSeller ? (
                <div className="w-full rounded-lg px-3 py-2.5" style={{ ...inputStyle, background: "#F3F4F6", color: "#374151" }}>{auth.user?.name} (você)</div>
              ) : (
              <Autocomplete
                items={[{ id: "", name: "Usuário logado (padrão)" } as any, ...sellers]}
                value={sellerId}
                onChange={setSellerId}
                getLabel={s => s.name}
                placeholder="Usuário logado (padrão)"
              />
              )}
            </div>
            <div>
              <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Data da venda</label>
              <input type="date" value={soldAt} onChange={(e) => setSoldAt(e.target.value)}
                className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
            </div>
          </div>

          {/* Preços */}
          <div className={`grid ${isSeller ? "grid-cols-1" : "grid-cols-2"} gap-4`}>
            {!isSeller && (
            <div>
              <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Entrada do veículo *</label>
              <input placeholder="0,00" value={cost} onChange={(e) => setCost(maskMoney(e.target.value))} inputMode="decimal"
                className="w-full rounded-lg px-3 py-2.5" style={{ ...inputStyle, background: "#FEF3C7" }} />
            </div>
            )}
            <div>
              <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Preço de venda *</label>
              <input placeholder="0,00" value={price} onChange={(e) => setPrice(maskMoney(e.target.value))} inputMode="decimal"
                className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
            </div>
          </div>

          {/* ================= Veículo na troca ================= */}
          <div className="rounded-xl" style={{ border: "0.5px solid rgba(0,0,0,0.1)" }}>
            <div className="flex items-center justify-between px-4 py-3" style={{ background: "#F9FAFB", borderRadius: tradeIns.length ? "12px 12px 0 0" : 12 }}>
              <div className="flex items-center gap-2">
                <RefreshCw size={15} style={{ color: "#185FA5" }} />
                <span style={sectionTitle}>Veículo na troca</span>
                {tradeInTotal > 0 && <span style={{ fontSize: 12, color: "#6B7280" }}>· {currency(tradeInTotal)}</span>}
              </div>
              {tradeIns.length < 5 && (
                <button type="button" onClick={() => setTradeIns(prev => [...prev, newTradeIn()])}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg" style={{ fontSize: 12, fontWeight: 500, color: "#185FA5", background: "#EBF2FA" }}>
                  <Plus size={13} /> {tradeIns.length ? "Outro veículo" : "Adicionar"}
                </button>
              )}
            </div>

            {tradeIns.map((t, i) => (
              <div key={t.key} className="px-4 py-4 space-y-3" style={{ borderTop: "0.5px solid rgba(0,0,0,0.08)" }}>
                <div className="flex items-center justify-between">
                  <span style={{ fontSize: 12, fontWeight: 600, color: "#6B7280" }}>VEÍCULO {i + 1}</span>
                  <button type="button" onClick={() => setTradeIns(prev => prev.filter(x => x.key !== t.key))}
                    className="flex items-center gap-1" style={{ fontSize: 12, color: "#DC2626" }}><Trash2 size={13} /> Remover</button>
                </div>

                <div className="flex gap-2">
                  {(["moto", "car", "truck", "other"] as api.VehicleType[]).map(tp => (
                    <button key={tp} type="button" onClick={() => updateTradeIn(t.key, { type: tp })}
                      className="px-3 py-1.5 rounded-lg" style={{
                        fontSize: 12, fontWeight: t.type === tp ? 600 : 400,
                        border: t.type === tp ? "1.5px solid #185FA5" : "0.5px solid rgba(0,0,0,0.12)",
                        background: t.type === tp ? "#EBF2FA" : "#fff", color: t.type === tp ? "#185FA5" : "#374151",
                      }}>
                      {{ moto: "Moto", car: "Carro", truck: "Utilitário", other: "Outros" }[tp]}
                    </button>
                  ))}
                </div>

                <div>
                  <label style={smallLabel}>Placa</label>
                  <div className="flex gap-2">
                    <input value={t.plate} maxLength={8} placeholder="ABC1D23"
                      onChange={(e) => updateTradeIn(t.key, { plate: e.target.value.toUpperCase() })}
                      onKeyDown={(e) => { if (e.key === "Enter") lookupTradeIn(t); }}
                      className="flex-1 rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff", textTransform: "uppercase", letterSpacing: 1.5, fontWeight: 600 }} />
                    <button type="button" onClick={() => lookupTradeIn(t)} disabled={t.lookup === "loading"}
                      className="flex items-center gap-1.5 px-3 rounded-lg" style={{ background: "#185FA5", color: "#fff", fontSize: 12, fontWeight: 500, opacity: t.lookup === "loading" ? 0.7 : 1 }}>
                      {t.lookup === "loading" ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Buscar
                    </button>
                  </div>
                  {t.lookupMessage && (
                    <p style={{ fontSize: 11, marginTop: 4, color: t.lookup === "error" ? "#DC2626" : "#27500A" }}>{t.lookupMessage}</p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div><label style={smallLabel}>Marca *</label>
                    <input value={t.brand} onChange={(e) => updateTradeIn(t.key, { brand: e.target.value })} placeholder="Ex: Honda"
                      className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} /></div>
                  <div><label style={smallLabel}>Modelo *</label>
                    <input value={t.model} onChange={(e) => updateTradeIn(t.key, { model: e.target.value })} placeholder="Ex: CG 160"
                      className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} /></div>
                </div>
                <div className="grid grid-cols-4 gap-3">
                  <div><label style={smallLabel}>Ano modelo *</label>
                    <input value={t.year} maxLength={4} inputMode="numeric" onChange={(e) => updateTradeIn(t.key, { year: e.target.value.replace(/\D/g, "") })} placeholder="2020"
                      className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} /></div>
                  <div><label style={smallLabel}>Cor</label>
                    <input value={t.color} onChange={(e) => updateTradeIn(t.key, { color: e.target.value })} placeholder="Preta"
                      className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} /></div>
                  <div><label style={smallLabel}>Km</label>
                    <input value={t.km} inputMode="numeric" onChange={(e) => updateTradeIn(t.key, { km: e.target.value })} placeholder="0"
                      className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} /></div>
                  <div><label style={smallLabel}>Avaliação *</label>
                    <input value={t.value} inputMode="decimal" onChange={(e) => updateTradeIn(t.key, { value: maskMoney(e.target.value) })} placeholder="0,00"
                      className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#FEF3C7" }} /></div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div><label style={smallLabel}>Chassi *</label>
                    <input value={t.chassis} maxLength={20} onChange={(e) => updateTradeIn(t.key, { chassis: e.target.value.toUpperCase().replace(/\s/g, "") })} placeholder="9C2KC0810KR000000"
                      className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff", letterSpacing: 0.5 }} /></div>
                  <div><label style={smallLabel}>Renavam *</label>
                    <input value={t.renavam} maxLength={11} inputMode="numeric" onChange={(e) => updateTradeIn(t.key, { renavam: e.target.value.replace(/\D/g, "") })} placeholder="00000000000"
                      className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} /></div>
                  <div><label style={smallLabel}>Documento em nome de *</label>
                    <input value={t.documentOwnerName} onChange={(e) => updateTradeIn(t.key, { documentOwnerName: e.target.value })} placeholder="Nome no documento"
                      className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} /></div>
                </div>
                <div><label style={smallLabel}>Observações</label>
                  <textarea value={t.notes} rows={2} onChange={(e) => updateTradeIn(t.key, { notes: e.target.value })} placeholder="Ex: documento no nome da mãe, chave reserva com o cliente..."
                    className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff", resize: "vertical" }} /></div>
                {t.fipe ? (
                  <p style={{ fontSize: 11, color: "#6B7280" }}>
                    Tabela FIPE: <strong>{currency(t.fipe)}</strong>{" "}
                    <button type="button" onClick={() => updateTradeIn(t.key, { value: toMoneyText(t.fipe!) })} style={{ color: "#185FA5", fontWeight: 600 }}>usar como avaliação</button>
                  </p>
                ) : null}

                {/* Débitos do veículo: descontados da avaliação, a loja quita depois */}
                <div className="rounded-lg" style={{ border: "0.5px solid rgba(0,0,0,0.1)", background: "#FAFAFA" }}>
                  <div className="flex items-center justify-between px-3 py-2">
                    <span style={{ fontSize: 12, fontWeight: 600, color: "#374151" }}>
                      Débitos do veículo
                      <span style={{ fontWeight: 400, color: "#9CA3AF" }}> · multas, IPVA, licenciamento...</span>
                    </span>
                    {t.debts.length < 10 && (
                      <button type="button" onClick={() => updateTradeIn(t.key, { debts: [...t.debts, newTradeInDebt()] })}
                        className="flex items-center gap-1" style={{ fontSize: 12, fontWeight: 500, color: "#185FA5" }}>
                        <Plus size={13} /> Adicionar débito
                      </button>
                    )}
                  </div>
                  {t.debts.map(d => {
                    const setDebt = (patch: Partial<TradeInDebtForm>) =>
                      updateTradeIn(t.key, { debts: t.debts.map(x => (x.key === d.key ? { ...x, ...patch } : x)) });
                    return (
                      <div key={d.key} className="flex items-center gap-2 px-3 pb-2">
                        <select value={d.kind} onChange={(e) => setDebt({ kind: e.target.value as sapi.TradeInDebtKind })}
                          className="rounded-lg px-2 py-2" style={{ ...inputStyle, background: "#fff", width: 190 }}>
                          {(Object.keys(sapi.TRADE_IN_DEBT_LABELS) as sapi.TradeInDebtKind[]).map(k => (
                            <option key={k} value={k}>{sapi.TRADE_IN_DEBT_LABELS[k]}</option>
                          ))}
                        </select>
                        <input value={d.description} onChange={(e) => setDebt({ description: e.target.value })} maxLength={150}
                          placeholder="Descrição (opcional)" className="flex-1 rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                        <input value={d.amount} onChange={(e) => setDebt({ amount: maskMoney(e.target.value) })} inputMode="decimal" placeholder="0,00"
                          className="rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff", width: 120 }} />
                        <button type="button" aria-label="Remover débito" onClick={() => updateTradeIn(t.key, { debts: t.debts.filter(x => x.key !== d.key) })}
                          style={{ color: "#DC2626" }}><Trash2 size={14} /></button>
                      </div>
                    );
                  })}
                  {t.debts.length > 0 && (
                    <div className="px-3 py-2 space-y-0.5" style={{ borderTop: "0.5px solid rgba(0,0,0,0.08)", fontSize: 12 }}>
                      <div className="flex justify-between" style={{ color: "#6B7280" }}><span>Avaliação</span><span>{currency(num(t.value))}</span></div>
                      <div className="flex justify-between" style={{ color: "#DC2626" }}><span>(−) Débitos</span><span>{currency(debtsTotalOf(t))}</span></div>
                      <div className="flex justify-between" style={{ fontWeight: 600, color: tradeInCreditOf(t) > 0 ? "#111827" : "#DC2626" }}>
                        <span>Abatido na venda</span><span>{currency(tradeInCreditOf(t))}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {tradeIns.length > 0 && (
              <p className="px-4 pb-3" style={{ fontSize: 11, color: "#9CA3AF" }}>
                Ao confirmar, cada veículo entra no Estoque com custo = avaliação. Os débitos são descontados do cliente e ficam a pagar no Financeiro. O resto dos dados você completa depois, no painel dele.
              </p>
            )}
          </div>

          {/* ================= Formas de pagamento ================= */}
          <div className="rounded-xl" style={{ border: "0.5px solid rgba(0,0,0,0.1)" }}>
            <div className="flex items-center justify-between px-4 py-3" style={{ background: "#F9FAFB", borderRadius: "12px 12px 0 0" }}>
              <div className="flex items-center gap-2">
                <Wallet size={15} style={{ color: "#185FA5" }} />
                <span style={sectionTitle}>Formas de pagamento</span>
              </div>
              <button type="button" onClick={() => addPayment()}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg" style={{ fontSize: 12, fontWeight: 500, color: "#185FA5", background: "#EBF2FA" }}>
                <Plus size={13} /> Adicionar forma
              </button>
            </div>

            <div className="px-4 py-3 space-y-3" style={{ borderTop: "0.5px solid rgba(0,0,0,0.08)" }}>
              {payments.length === 0 && (
                <p style={{ fontSize: 12, color: "#9CA3AF" }}>
                  Adicione como o cliente pagou. Dá pra combinar várias formas, por exemplo PIX + dinheiro + cartão.
                </p>
              )}

              {payments.map(p => {
                const fee = isCard(p.method) ? (num(p.amount) * num(p.feePercent)) / 100 : 0;
                const perInstallment = p.method === "card_credit" && Number(p.installments) > 1 ? num(p.amount) / Number(p.installments) : 0;
                return (
                  <div key={p.key} className="rounded-lg p-3" style={{ background: "#FAFBFC", border: "0.5px solid rgba(0,0,0,0.06)" }}>
                    <div className="flex items-end gap-2">
                      <div style={{ flex: 1.2 }}>
                        <label style={smallLabel}>Forma</label>
                        {p.method === "deposit" ? (
                          <div className="w-full rounded-lg px-3 py-2" style={{ ...selectStyle, background: "#EFF6FF", color: "#1E40AF", fontWeight: 500 }}>Sinal pago na reserva</div>
                        ) : (
                          <select value={p.method} onChange={(e) => updatePayment(p.key, { method: e.target.value as sapi.SalePaymentMethod })}
                            className="w-full rounded-lg px-3 py-2" style={selectStyle}>
                            {SALE_PAYMENT_OPTIONS.map(o => (
                              <option key={o.value} value={o.value}
                                disabled={o.value === "promissory" && p.method !== "promissory" && !!promissoryLine}>{o.label}</option>
                            ))}
                          </select>
                        )}
                      </div>
                      <div style={{ flex: 1 }}>
                        <label style={smallLabel}>{p.method === "promissory" ? "Valor parcelado" : p.key === entryKey ? "Valor (entrada)" : "Valor"}</label>
                        <input value={p.amount} inputMode="decimal" placeholder="0,00" onChange={(e) => updatePayment(p.key, { amount: maskMoney(e.target.value) })}
                          readOnly={p.method === "deposit"}
                          className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: p.method === "deposit" ? "#F3F4F6" : "#fff" }} />
                      </div>
                      {p.method === "card_credit" && (
                        <div style={{ width: 82 }}>
                          <label style={smallLabel}>Parcelas</label>
                          <select value={p.installments} onChange={(e) => updatePayment(p.key, { installments: e.target.value })}
                            className="w-full rounded-lg px-2 py-2" style={selectStyle}>
                            {Array.from({ length: 21 }, (_, n) => n + 1).map(n => <option key={n} value={n}>{n}x</option>)}
                          </select>
                        </div>
                      )}
                      {isCard(p.method) && (
                        <div style={{ width: 82 }}>
                          <label style={smallLabel}>Taxa %</label>
                          <input value={p.feePercent} inputMode="decimal" placeholder="0" onChange={(e) => updatePayment(p.key, { feePercent: e.target.value })}
                            className="w-full rounded-lg px-2 py-2" style={{ ...inputStyle, background: "#fff" }} />
                        </div>
                      )}
                      {!["card_credit", "down_rest", "deposit", "promissory"].includes(p.method) && (
                        <div style={{ width: 150 }}>
                          <label style={smallLabel}>{isFinancing(p.method) ? "Data da ficha" : "Data"}</label>
                          <input type="date" min="2000-01-01" max="2100-12-31" value={p.paymentDate ?? ""} onChange={(e) => updatePayment(p.key, { paymentDate: e.target.value })}
                            className="w-full rounded-lg px-2 py-2" style={{ ...inputStyle, background: "#fff" }} />
                        </div>
                      )}
                      {p.method !== "deposit" ? (
                        <button type="button" title="Remover" onClick={() => removePayment(p.key)} className="p-2 rounded-lg" style={{ color: "#DC2626" }}>
                          <Trash2 size={15} />
                        </button>
                      ) : <span style={{ width: 31 }} />}
                    </div>
                    {p.method === "card_credit" && (
                      <div className="grid grid-cols-2 gap-2 mt-2">
                        <div>
                          <label style={smallLabel}>Parcela cobrada do cliente</label>
                          <input value={p.installmentAmount ?? ""} inputMode="decimal" placeholder={perInstallment > 0 ? toMoneyText(round2(perInstallment)) : "0,00"}
                            onChange={(e) => updatePayment(p.key, { installmentAmount: maskMoney(e.target.value) })}
                            className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                        </div>
                        <div>
                          <label style={smallLabel}>Data em que passou o cartão</label>
                          <input type="date" min="2000-01-01" max="2100-12-31" value={p.paymentDate ?? ""} onChange={(e) => updatePayment(p.key, { paymentDate: e.target.value })}
                            className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                        </div>
                        {num(p.installmentAmount ?? "") > 0 && Number(p.installments) > 0 && (
                          <p className="col-span-2" style={{ fontSize: 11, color: "#6B7280" }}>
                            Total pago pelo cliente: {p.installments}x de {currency(num(p.installmentAmount ?? ""))} = <b>{currency(round2(num(p.installmentAmount ?? "") * Number(p.installments)))}</b>. Sai assim no contrato.
                          </p>
                        )}
                      </div>
                    )}
                    {p.method === "down_rest" && (
                      <div className="grid grid-cols-2 gap-2 mt-2">
                        <div>
                          <label style={smallLabel}>Vencimento (quando o cliente vai pagar) *</label>
                          <input type="date" min="2000-01-01" max="2100-12-31" value={p.paymentDate ?? ""} onChange={(e) => updatePayment(p.key, { paymentDate: e.target.value })}
                            className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                        </div>
                        <p style={{ fontSize: 11, color: "#6B7280", alignSelf: "end" }}>
                          Fica a receber no Financeiro. Depois de salvar, imprima a <b>Promissória do restante de entrada</b> nos impressos da venda.
                        </p>
                      </div>
                    )}
                    {isFinancing(p.method) && (
                      <div className="grid grid-cols-2 gap-2 mt-2">
                        <div>
                          <label style={smallLabel}>Banco / financeira</label>
                          <input value={p.bank ?? ""} placeholder="Ex: Banco Pan, Santander..." onChange={(e) => updatePayment(p.key, { bank: e.target.value })}
                            className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                        </div>
                        <div>
                          <label style={smallLabel}>Retorno (o banco paga à loja)</label>
                          <input value={p.returnAmount ?? ""} inputMode="decimal" placeholder="0,00" onChange={(e) => updatePayment(p.key, { returnAmount: maskMoney(e.target.value) })}
                            className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                        </div>
                        <div>
                          <label style={smallLabel}>Situação da ficha</label>
                          <select value={p.financingStatus ?? "analysis"} onChange={(e) => updatePayment(p.key, { financingStatus: e.target.value as sapi.FinancingStatus })}
                            className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }}>
                            {(Object.keys(sapi.FINANCING_STATUS_LABELS) as sapi.FinancingStatus[]).map((k) => <option key={k} value={k}>{sapi.FINANCING_STATUS_LABELS[k]}</option>)}
                          </select>
                        </div>
                        {p.financingStatus === "paid" ? (
                          <div>
                            <label style={smallLabel}>Data do depósito</label>
                            <input type="date" value={p.receivedAt ?? soldAt} onChange={(e) => updatePayment(p.key, { receivedAt: e.target.value })}
                              className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                          </div>
                        ) : <div />}
                        {p.financingStatus === "rejected" && (
                          <p className="col-span-2" style={{ fontSize: 11, color: "#991B1B" }}>Ficha recusada: o valor não vai entrar. Combine outra forma de pagamento.</p>
                        )}
                        <p className="col-span-2" style={{ fontSize: 11, color: "#9CA3AF" }}>
                          Retorno é só a comissão que o banco paga à loja (não é o valor financiado). "Paga pelo banco" já entra como recebido no Financeiro.
                        </p>
                      </div>
                    )}
                    {(fee > 0 || perInstallment > 0 || (remaining !== 0 && Math.abs(remaining) >= 0.01)) && (
                      <div className="flex items-center gap-3 mt-2 flex-wrap" style={{ fontSize: 11, color: "#6B7280" }}>
                        {perInstallment > 0 && <span>{p.installments}x de {currency(perInstallment)}</span>}
                        {fee > 0 && <span style={{ color: "#B45309" }}>Taxa da maquininha: {currency(fee)} · a loja recebe {currency(num(p.amount) - fee)}</span>}
                        {remaining > 0 && (
                          <button type="button" onClick={() => updatePayment(p.key, { amount: toMoneyText(round2(num(p.amount) + remaining)) })}
                            style={{ color: "#185FA5", fontWeight: 600 }}>+ completar o que falta</button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Promissórias: configuração quando a forma "Promissórias" está na lista */}
              {promissoryLine && (
                <div className="rounded-lg p-4 space-y-4" style={{ background: "#fff", border: "1px solid rgba(24,95,165,0.25)" }}>
                  <div className="flex items-center gap-2">
                    <FileText size={15} style={{ color: "#185FA5" }} />
                    <span style={{ fontSize: 13, fontWeight: 600, color: "#185FA5" }}>Promissórias sobre {currency(financedAmount)}</span>
                  </div>

                  {/* Taxa de alienação: condição da venda na promissória. Vira uma promissória própria */}
                  <div className="flex items-center gap-3 rounded-lg px-3 py-2" style={{ background: "#F9FAFB", border: "0.5px solid rgba(0,0,0,0.06)" }}>
                    <div className="flex-1">
                      <div style={{ fontSize: 12, fontWeight: 600, color: "#374151" }}>Taxa de alienação</div>
                      <div style={{ fontSize: 11, color: "#9CA3AF" }}>Gera uma promissória própria, impressa depois da capa. Não entra no preço do veículo.</div>
                    </div>
                    <label style={{ fontSize: 11, color: "#6B7280" }}>Valor (R$)
                      <input inputMode="decimal" placeholder="0,00" value={alienationFee} onChange={(e) => setAlienationFee(maskMoney(e.target.value))}
                        className="block rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff", width: 120 }} />
                    </label>
                    <label style={{ fontSize: 11, color: "#6B7280" }}>Vencimento
                      <input type="date" value={alienationDueDate} onChange={(e) => { setAlienationDueDate(e.target.value); if (e.target.value) setFirstDueDate(nextMonthSameDay(e.target.value)); }}
                        className="block rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                    </label>
                  </div>

                  {notesKept && existingNotes && (
                    <div className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5" style={{ background: "#F7FAFD", border: "0.5px solid rgba(24,95,165,0.2)", fontSize: 12 }}>
                      <span style={{ color: "#374151" }}>
                        Promissórias atuais mantidas: <b>{existingNotes.count}x de {currency(existingNotes.installment)}</b> · total {currency(existingNotes.total)} · 1º vencimento {new Date(existingNotes.firstDue).toLocaleDateString("pt-BR", { timeZone: "UTC" })}
                      </span>
                      <button type="button" onClick={() => setKeepNotes(false)} style={{ color: "#185FA5", fontWeight: 600, whiteSpace: "nowrap" }}>Recalcular promissórias</button>
                    </div>
                  )}
                  {editing && existingNotes && !notesKept && (
                    <div className="rounded-lg px-3 py-2" style={{ background: "#FEF3C7", fontSize: 12, color: "#92400E" }}>
                      As {existingNotes.count} promissórias atuais serão apagadas e geradas de novo com os valores abaixo.
                      {keepNotes ? "" : <> <button type="button" onClick={() => setKeepNotes(true)} style={{ fontWeight: 600, textDecoration: "underline" }}>Manter as atuais</button></>}
                    </div>
                  )}

                  {/* Entrada e porcentagem dela sobre o valor do veículo */}
                  {Number.isFinite(priceNum) && priceNum > 0 && (
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-lg px-3 py-2" style={{ background: "#F9FAFB", border: "0.5px solid rgba(0,0,0,0.06)" }}>
                        <div style={{ fontSize: 11, color: "#6B7280" }}>Valor do veículo</div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "#0F1923" }}>{currency(priceNum)}</div>
                      </div>
                      <label className="rounded-lg px-3 py-2" style={{ background: "#fff", border: "1px solid #185FA5", cursor: "text" }}>
                        <div style={{ fontSize: 11, color: "#185FA5", fontWeight: 600 }}>Entrada do cliente (R$)</div>
                        <input inputMode="decimal" placeholder="0,00"
                          value={entryFocused ? entryText : (downPayment > 0 ? toMoneyText(downPayment) : "")}
                          onFocus={() => { setEntryFocused(true); setEntryText(downPayment > 0 ? toMoneyText(downPayment) : ""); }}
                          onBlur={() => setEntryFocused(false)}
                          onChange={(e) => { const t = maskMoney(e.target.value); setEntryText(t); applyEntry(num(t)); }}
                          style={{ width: "100%", fontSize: 13, fontWeight: 700, color: "#0F1923", border: "none", outline: "none", padding: 0, background: "transparent" }} />
                      </label>
                      <div className="rounded-lg px-3 py-2" style={{ background: "#EBF2FA", border: "1px solid #185FA5" }}>
                        <div style={{ fontSize: 11, color: "#6B7280" }}>Entrada (%)</div>
                        <div style={{ fontSize: 16, fontWeight: 700, color: "#185FA5" }}>{pctText(downPaymentPct)}</div>
                      </div>
                    </div>
                  )}
                  {Number.isFinite(priceNum) && financedAmount > priceNum && (
                    <p style={{ fontSize: 11, color: "#DC2626" }}>O valor em promissórias passou do valor do veículo. Confira.</p>
                  )}
                  <p style={{ fontSize: 11, color: "#6B7280", marginTop: -6 }}>
                    Digite a entrada do cliente: o que falta para o valor do veículo vai automaticamente para as promissórias.
                  </p>
                  {requiredEntry > 0 && (
                    belowMinEntry ? (
                      <div className="rounded-lg px-3 py-2" style={{ background: "#FEF2F2", border: "1px solid #FECACA", fontSize: 12, color: "#991B1B" }}>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span>
                            Entrada mínima da loja: <b>{pctText(minDownPct)}</b> = <b>{currency(requiredEntry)}</b>.
                            {" "}Faltam <b>{currency(missingToMin)}</b> para atingir.
                          </span>
                          <button type="button" onClick={() => applyEntry(requiredEntry)}
                            className="px-3 py-1 rounded-lg" style={{ background: "#fff", border: "1px solid #FCA5A5", color: "#991B1B", fontWeight: 600 }}>
                            Usar entrada mínima
                          </button>
                        </div>
                        <div style={{ marginTop: 4 }}>
                          {isManager
                            ? "Você pode liberar esta venda: vamos pedir confirmação ao finalizar."
                            : "Com essa entrada só o dono ou o administrador pode fechar a venda."}
                        </div>
                      </div>
                    ) : (
                      <p style={{ fontSize: 12, color: "#27500A" }}>✓ Entrada acima do mínimo da loja ({pctText(minDownPct)} = {currency(requiredEntry)}).</p>
                    )
                  )}
                  {(entryLine || (downPayment > 0 && entryMissing >= 0.01)) && (
                    <div className="flex items-center gap-2 flex-wrap rounded-lg px-3 py-2"
                      style={{ background: entryMissing >= 0.01 ? "#FFFBEB" : "#F9FAFB", border: `0.5px solid ${entryMissing >= 0.01 ? "#FCD34D" : "rgba(0,0,0,0.06)"}`, fontSize: 12 }}>
                      <span style={{ color: entryMissing >= 0.01 ? "#92400E" : "#374151" }}>
                        {entryMissing >= 0.01 ? `Entrada de ${currency(entryMissing)} ainda sem forma de pagamento.` : "Entrada paga em"}
                      </span>
                      <select value={entryLine?.method ?? entryMethod}
                        onChange={(e) => {
                          const m = e.target.value as sapi.SalePaymentMethod;
                          setEntryMethod(m);
                          if (entryLine) updatePayment(entryLine.key, { method: m });
                        }}
                        className="rounded-lg px-2 py-1" style={{ ...selectStyle, width: "auto" }}>
                        {SALE_PAYMENT_OPTIONS.filter(o => o.value !== "promissory" && o.value !== "financing" && o.value !== "consortium").map(o => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                      {entryMissing >= 0.01 && (
                        <button type="button" onClick={() => applyEntry(downPayment)}
                          className="px-3 py-1 rounded-lg" style={{ background: "#185FA5", color: "#fff", fontWeight: 600 }}>
                          Lançar entrada
                        </button>
                      )}
                    </div>
                  )}
                  {!notesKept && (<>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label style={smallLabel}>Nº de parcelas</label>
                      <input type="number" min="1" max="36" value={installments} onChange={(e) => setInstallments(e.target.value)}
                        className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                    </div>
                    <div>
                      <label style={smallLabel}>1º vencimento</label>
                      <input type="date" value={firstDueDate} onChange={(e) => setFirstDueDate(e.target.value)}
                        className="w-full rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff" }} />
                      {num(alienationFee) > 0 && alienationDueDate && (
                        <p style={{ fontSize: 11, marginTop: 4, color: firstDueDate.slice(0, 7) <= alienationDueDate.slice(0, 7) ? "#B91C1C" : "#6B7280" }}>
                          Alienação vence em {alienationDueDate.slice(0, 7).split("-").reverse().join("/")}: a 1ª parcela fica no mês seguinte.
                        </p>
                      )}
                    </div>
                  </div>

                  {interestRates.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between" style={{ marginBottom: 6 }}>
                        <span style={{ fontSize: 12, color: "#6B7280" }}>
                          Taxa por faixa de parcelas{canAuthorize && <span style={{ color: "#9CA3AF" }}> · clique numa faixa para usar a taxa dela</span>}
                        </span>
                        {canAuthorize && !useCustomRate && (
                          <button type="button" onClick={() => { setUseCustomRate(true); setPickedRateId(null); setCustomRate(String(rate ?? "")); }}
                            style={{ fontSize: 11, color: "#185FA5", fontWeight: 600 }}>Digitar outra taxa</button>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {interestRates.map(r => {
                          const inRange = installmentsNum >= r.minInstallments && installmentsNum <= r.maxInstallments;
                          // Destacada: a faixa escolhida na exceção ou, sem exceção, a da quantidade de parcelas
                          const active = ownerOverrideActive ? pickedRateId === r.id : inRange;
                          const pick = () => {
                            if (!canAuthorize) return;
                            if (inRange) { setUseCustomRate(false); setCustomRate(""); setPickedRateId(null); return; }
                            setUseCustomRate(true); setCustomRate(String(Number(r.rate))); setPickedRateId(r.id);
                          };
                          return (
                            <button type="button" key={r.id} onClick={pick} disabled={!canAuthorize}
                              className="flex items-center justify-between px-2.5 py-2 rounded-lg text-left"
                              title={canAuthorize ? (inRange ? "Taxa da tabela para esta quantidade de parcelas" : `Usar ${Number(r.rate)}% em ${installmentsNum || "—"}x (exceção)`) : undefined}
                              style={{ background: active ? "#EBF2FA" : "#F9FAFB", border: active ? "1.5px solid #185FA5" : "0.5px solid rgba(0,0,0,0.08)", cursor: canAuthorize ? "pointer" : "default" }}>
                              <span style={{ fontSize: 11, color: active ? "#185FA5" : "#6B7280" }}>{r.minInstallments}–{r.maxInstallments}x</span>
                              <span className="text-right" style={{ lineHeight: 1.2 }}>
                                <span style={{ fontSize: 12, fontWeight: 700, color: active ? "#185FA5" : "#374151", display: "block" }}>{Number(r.rate)}%</span>
                                <span style={{ fontSize: 10, color: active ? "#185FA5" : "#9CA3AF" }}>{truncPct(monthlyOf(r))} a.m.</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {canAuthorize && useCustomRate && (
                    <div className="rounded-lg p-3 space-y-2" style={{ background: "#FEF3C7" }}>
                      <div className="flex items-center gap-2">
                        <input type="number" min="0" max="500" step="0.01" value={customRate} onChange={(e) => { setCustomRate(e.target.value); setPickedRateId(null); }}
                          className="rounded-lg px-3 py-2" style={{ ...inputStyle, background: "#fff", width: 110 }} />
                        <span style={{ fontSize: 12, color: "#92400E" }}>% sobre o valor em promissórias</span>
                        <button type="button" onClick={() => { setUseCustomRate(false); setCustomRate(""); setPickedRateId(null); }} style={{ fontSize: 11, color: "#92400E", fontWeight: 600, marginLeft: "auto" }}>Voltar para a tabela</button>
                      </div>
                      <p style={{ fontSize: 11, color: "#92400E" }}>
                        Exceção: {installmentsNum || "—"}x {(() => { const r = interestRates.find(x => x.id === pickedRateId); return r ? `com a taxa da faixa ${r.minInstallments}–${r.maxInstallments}x` : "com taxa digitada"; })()}
                        {activeRate ? ` (a tabela daria ${Number(activeRate.rate)}%)` : ""}.
                      </p>
                    </div>
                  )}

                  {!activeRate && installmentsNum > 0 && !useCustomRate && (
                    canAuthorize ? (
                      <div className="flex items-center gap-2 rounded-lg p-3" style={{ background: "#FEF3C7" }}>
                        <span style={{ fontSize: 12, color: "#92400E" }}>Sem taxa para {installmentsNum}x. Informe:</span>
                        <input type="number" min="0" max="500" step="0.01" value={manualRate} onChange={(e) => setManualRate(e.target.value)}
                          className="rounded-lg px-3 py-1.5" style={{ ...inputStyle, background: "#fff", width: 90 }} />
                        <span style={{ fontSize: 12, color: "#92400E" }}>%</span>
                      </div>
                    ) : (
                      <div className="rounded-lg p-3" style={{ background: "#FEF3C7", fontSize: 12, color: "#92400E" }}>
                        Não há taxa configurada para {installmentsNum}x. Peça para o dono da loja definir a taxa.
                      </div>
                    )
                  )}

                  {rate !== null && financedAmount > 0 && installmentsNum > 0 && (
                    <div className="rounded-lg px-3 py-2.5 space-y-1" style={{ background: "#F7FAFD", fontSize: 12 }}>
                      <div className="flex justify-between"><span style={{ color: "#6B7280" }}>Valor em promissórias</span><span>{currency(financedAmount)}</span></div>
                      <div className="flex justify-between"><span style={{ color: "#6B7280" }}>Taxa ({installmentsNum}x){ownerOverrideActive ? " · personalizada" : ""}</span><span>{rate}%{monthlyRate !== null ? ` · ${truncPct(monthlyRate)} ao mês` : ""}</span></div>
                      <div className="flex justify-between"><span style={{ color: "#6B7280" }}>Juros</span><span>+ {currency(interestAmount)}</span></div>
                      {roundingAmount >= 0.01 && (
                        <div className="flex justify-between"><span style={{ color: "#6B7280" }}>Arredondamento das parcelas</span><span>+ {currency(roundingAmount)}</span></div>
                      )}
                      <div className="flex justify-between pt-1" style={{ borderTop: "0.5px solid rgba(24,95,165,0.15)" }}><span style={{ color: "#185FA5", fontWeight: 600 }}>Total das promissórias</span><span style={{ color: "#185FA5", fontWeight: 700 }}>{currency(totalPromissory)}</span></div>
                      {authorizedInstallment > 0 && (
                        <div className="flex justify-between" style={{ color: "#92400E" }}><span>Parcela autorizada (tabela: {currency(tableInstallment)})</span><span>{authorizedInstallment < tableInstallment ? "− " : "+ "}{currency(Math.abs(round2((tableInstallment - authorizedInstallment) * installmentsNum)))} no total</span></div>
                      )}
                      {lastInstallmentDiffers ? (
                        <div className="flex justify-between"><span style={{ color: "#6B7280" }}>{installmentsNum - 1}x de {currency(installmentValue)} + última</span><span>{currency(lastInstallmentValue)}</span></div>
                      ) : (
                        <div className="flex justify-between"><span style={{ color: "#6B7280" }}>{installmentsNum}x de</span><span style={{ fontWeight: 600 }}>{currency(installmentValue)}</span></div>
                      )}
                    </div>
                  )}
                  {canAuthorize && rate !== null && financedAmount > 0 && installmentsNum > 0 && (
                    <div className="rounded-lg px-3 py-2.5 mt-2 flex items-center gap-3 flex-wrap" style={{ background: "#FFFBEB", border: "0.5px solid #FCD34D", fontSize: 12 }}>
                      <span style={{ color: "#92400E" }}>Parcela autorizada pelo gerente</span>
                      <input value={customInstallment} inputMode="decimal" placeholder={toMoneyText(tableInstallment)}
                        onChange={(e) => setCustomInstallment(maskMoney(e.target.value))}
                        className="rounded-lg px-2 py-1.5" style={{ ...inputStyle, background: "#fff", width: 120, textAlign: "right" }} />
                      {customInstallment && <button type="button" onClick={() => setCustomInstallment("")} style={{ color: "#6B7280", fontSize: 11 }}>Voltar para a tabela</button>}
                      <span style={{ color: "#6B7280", flexBasis: "100%" }}>
                        Deixe vazio para usar a tabela. Se preencher, todas as {installmentsNum} parcelas saem com esse valor (arredondado para múltiplo de R$ 10).
                        {authorizedInstallment > 0 && totalPromissory < financedAmount ? <b style={{ color: "#B91C1C" }}> Atenção: o total ({currency(totalPromissory)}) fica abaixo do valor parcelado.</b> : null}
                      </span>
                    </div>
                  )}
                  </>)}
                </div>
              )}
            </div>
          </div>

          {/* Comissão (automática pela regra da loja/vendedor) e garantia (padrão da loja) não aparecem aqui:
              o dono ajusta depois, na própria venda (abas Comissão e Pós-venda). */}
          <div>
            <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Dados da transferência</label>
            <input value={transferInfo} onChange={(e) => setTransferInfo(e.target.value)} placeholder="Ex: Aberto cliente, Despachante da loja"
              className="w-full rounded-lg px-3 py-2.5" style={inputStyle} />
            <p style={{ fontSize: 11, color: "#9CA3AF", marginTop: 4 }}>Sai em "Documentação" no contrato.</p>
          </div>

          {/* Indicação e promoção do mês: custos da venda que aparecem no Fechamento (o vendedor também lança) */}
          {(() => {
            const ref = saleExpenses.find(e => e.kind === "referral");
            const promos = saleExpenses.filter(e => e.kind === "promo");
            const setExp = (key: number, patch: Partial<ExpenseForm>) => setSaleExpenses(xs => xs.map(x => x.key === key ? { ...x, ...patch } : x));
            const addExp = (kind: sapi.SaleExpenseKind, description = "") => setSaleExpenses(xs => [...xs, { key: Date.now() + Math.random(), description, amount: "", paid: false, kind }]);
            const removeExp = (key: number) => setSaleExpenses(xs => xs.filter(x => x.key !== key));
            return (
              <div className="rounded-xl p-4 flex flex-col gap-4" style={{ border: "1px solid #E6E9EE", background: "#FAFBFC" }}>
                <div>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label style={{ fontSize: 13, color: "#374151", fontWeight: 600 }}>Comissão por indicação</label>
                    {!ref && <button type="button" onClick={() => addExp("referral")} style={{ fontSize: 12, color: "#185FA5", fontWeight: 500 }}>+ Teve indicação</button>}
                  </div>
                  {ref && (
                    <div className="grid gap-2 mt-2" style={{ gridTemplateColumns: "1fr 130px auto" }}>
                      <input value={ref.description} onChange={(e) => setExp(ref.key, { description: e.target.value })} placeholder="Quem indicou" className="rounded-lg px-3 py-2.5" style={inputStyle} />
                      <input value={ref.amount} onChange={(e) => setExp(ref.key, { amount: maskMoney(e.target.value) })} placeholder="Valor (R$)" inputMode="decimal" className="rounded-lg px-3 py-2.5" style={inputStyle} />
                      <button type="button" onClick={() => removeExp(ref.key)} style={{ fontSize: 12, color: "#DC2626" }}>Remover</button>
                    </div>
                  )}
                </div>
                <div>
                  <label style={{ fontSize: 13, color: "#374151", fontWeight: 600 }}>Promoção do mês</label>
                  <p style={{ fontSize: 11, color: "#9CA3AF", marginTop: 2 }}>O que a loja deu de brinde nesta venda e quanto custou. O desconto no preço da moto o Fechamento calcula sozinho.</p>
                  <div className="flex gap-2 flex-wrap mt-2">
                    {PROMO_SUGGESTIONS.filter(p => !promos.some(x => x.description === p)).map(p => (
                      <button key={p} type="button" onClick={() => addExp("promo", p)} className="rounded-full px-3 py-1.5" style={{ fontSize: 12, background: "#EBF2FA", color: "#185FA5", fontWeight: 500 }}>+ {p}</button>
                    ))}
                    <button type="button" onClick={() => addExp("promo")} className="rounded-full px-3 py-1.5" style={{ fontSize: 12, background: "#F1F3F6", color: "#374151", fontWeight: 500 }}>+ Outro</button>
                  </div>
                  {promos.map(x => (
                    <div key={x.key} className="grid gap-2 mt-2" style={{ gridTemplateColumns: "1fr 130px auto" }}>
                      <input value={x.description} onChange={(e) => setExp(x.key, { description: e.target.value })} placeholder="Ex.: Capacete de brinde" className="rounded-lg px-3 py-2.5" style={inputStyle} />
                      <input value={x.amount} onChange={(e) => setExp(x.key, { amount: maskMoney(e.target.value) })} placeholder="Custo (R$)" inputMode="decimal" className="rounded-lg px-3 py-2.5" style={inputStyle} />
                      <button type="button" onClick={() => removeExp(x.key)} style={{ fontSize: 12, color: "#DC2626" }}>Remover</button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* ================= Resumo ================= */}
          {Number.isFinite(priceNum) && priceNum > 0 && (
            <div className="rounded-xl overflow-hidden" style={{ border: `1px solid ${Math.abs(remaining) < 0.01 ? "#27500A" : "#185FA5"}` }}>
              <div className="px-4 py-3 space-y-1.5" style={{ background: "#F7FAFD", fontSize: 13 }}>
                <div className="flex justify-between"><span style={{ color: "#6B7280" }}>Preço da venda</span><span style={{ fontWeight: 600 }}>{currency(priceNum)}</span></div>
                {tradeIns.map((t, i) => num(t.value) > 0 && (
                  <div key={t.key} className="flex justify-between">
                    <span style={{ color: "#6B7280" }}>
                      (−) Troca: {[t.brand, t.model, t.year].filter(Boolean).join(" ") || `veículo ${i + 1}`}
                      {t.debts.length > 0 && ` (avaliação ${currency(num(t.value))} − débitos ${currency(debtsTotalOf(t))})`}
                    </span>
                    <span>{currency(tradeInCreditOf(t))}</span>
                  </div>
                ))}
                {payments.map(p => num(p.amount) > 0 && (
                  <div key={p.key} className="flex justify-between">
                    <span style={{ color: "#6B7280" }}>
                      (−) {PAYMENT_NAMES[p.method] ?? p.method}
                      {p.method === "card_credit" && Number(p.installments) > 1 ? ` em ${p.installments}x` : ""}
                    </span>
                    <span>{currency(num(p.amount))}</span>
                  </div>
                ))}
                {promissoryLine && num(alienationFee) > 0 && (
                  <div className="flex justify-between" style={{ borderTop: "0.5px dashed rgba(0,0,0,0.1)", paddingTop: 6 }}>
                    <span style={{ color: "#6B7280" }}>+ Taxa de alienação (promissória própria{alienationDueDate ? `, vence ${alienationDueDate.split("-").reverse().join("/")}` : ""})</span>
                    <span>{currency(num(alienationFee))}</span>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between px-4 py-3" style={{
                background: Math.abs(remaining) < 0.01 ? "#EAF3DE" : remaining > 0 ? "#FEF3C7" : "#FEE2E2",
                color: Math.abs(remaining) < 0.01 ? "#27500A" : remaining > 0 ? "#92400E" : "#991B1B",
                fontSize: 14, fontWeight: 600,
              }}>
                <span>{Math.abs(remaining) < 0.01 ? "✓ Pagamento fechado" : remaining > 0 ? "Falta" : "Passou do preço"}</span>
                <span>{Math.abs(remaining) < 0.01 ? currency(priceNum) : currency(Math.abs(remaining))}</span>
              </div>
            </div>
          )}

          {!isSeller && liveMargin !== null && profit !== null && (
            <div className="px-3 py-2 rounded-lg" style={{ background: profit >= 0 ? "#EAF3DE" : "#FEE2E2", fontSize: 13, color: profit >= 0 ? "#27500A" : "#DC2626" }}>
              Margem: <strong>{liveMargin.toFixed(1)}%</strong> · Lucro real: {currency(profit)}
              {(vehicleCostsTotal > 0 || feesTotal > 0 || expensesTotal > 0 || commissionAmount > 0 || returnsTotal > 0) && (
                <span style={{ color: "#6B7280" }}> ({[
                  vehicleCostsTotal > 0 ? `− gastos na moto ${currency(vehicleCostsTotal)}` : null,
                  feesTotal > 0 ? `− taxa cartão ${currency(feesTotal)}` : null,
                  expensesTotal > 0 ? `− despesas ${currency(expensesTotal)}` : null,
                  commissionAmount > 0 ? `− comissão ${currency(commissionAmount)}` : null,
                  returnsTotal > 0 ? `+ retorno ${currency(returnsTotal)}` : null,
                ].filter(Boolean).join(" ")})</span>
              )}
            </div>
          )}

          {/* Observações */}
          <div>
            <label style={{ fontSize: 13, color: "#374151", display: "block", marginBottom: 6 }}>Observações</label>
            <textarea placeholder="Alguma informação extra sobre a negociação..." rows={2}
              value={notes} onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg px-3 py-2.5" style={{ ...inputStyle, resize: "vertical" as const }} />
          </div>

          {!editing && (
            <div className="rounded-lg px-3 py-2.5" style={{ background: "#FFFBEB", border: "0.5px solid #FDE68A" }}>
              <p style={{ fontSize: 12, color: "#92400E" }}>
                <b>Pré-venda:</b> a moto sai da vitrine e fica em pré-venda. Imprima o contrato e as promissórias para assinar.
                A venda só conta (faturamento, comissão e promissórias) quando o contrato assinado for entregue e o dono ou o administrador confirmar.
              </p>
              {isManager && (
                <label className="flex items-center gap-2 mt-2" style={{ fontSize: 12, color: "#374151", cursor: "pointer" }}>
                  <input type="checkbox" checked={contractDelivered} onChange={(e) => setContractDelivered(e.target.checked)} />
                  Contrato já assinado e entregue: registrar direto como venda
                </label>
              )}
            </div>
          )}

          {error && <div className="rounded-lg px-3 py-2" style={{ background: "#FEE2E2", color: "#991B1B", fontSize: 13 }}>{error}</div>}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 sticky bottom-0" style={{ borderTop: "0.5px solid rgba(0,0,0,0.08)", background: "#fff" }}>
          <button onClick={onClose} className="px-5 py-2 rounded-lg"
            style={{ border: "0.5px solid rgba(0,0,0,0.1)", fontSize: 13, color: "#374151" }}>Cancelar</button>
          <button onClick={handleSubmit} disabled={saving || (belowMinEntry && !isManager)} className="px-6 py-2 rounded-lg"
            title={belowMinEntry && !isManager ? "Entrada abaixo do mínimo: peça ao dono ou administrador" : undefined}
            style={{ background: "#185FA5", color: "#fff", fontSize: 13, fontWeight: 500, opacity: saving || (belowMinEntry && !isManager) ? 0.5 : 1 }}>
            {saving ? (editing ? "Salvando..." : "Registrando...") : editing ? "Salvar alterações" : isManager && contractDelivered ? (belowMinEntry ? "Liberar e confirmar venda" : "Confirmar venda") : (belowMinEntry && isManager ? "Liberar e registrar pré-venda" : "Registrar pré-venda")}
          </button>
        </div>
      </div>
    </div>
  );
}

function DocButton({ label, onClick }: { label: string; onClick: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <button disabled={busy}
        onClick={async () => { setErr(null); setBusy(true); try { await onClick(); } catch (e) { setErr(e instanceof Error ? e.message : "Erro ao gerar documento"); } finally { setBusy(false); } }}
        className="flex items-center gap-2 px-3 py-2 rounded-lg"
        style={{ background: "#185FA5", color: "#fff", fontSize: 13, fontWeight: 500, opacity: busy ? 0.7 : 1 }}>
        <Printer size={14} /> {busy ? "Gerando..." : label}
      </button>
      {err && <p style={{ fontSize: 12, color: "#DC2626", marginTop: 4 }}>{err}</p>}
    </div>
  );
}
