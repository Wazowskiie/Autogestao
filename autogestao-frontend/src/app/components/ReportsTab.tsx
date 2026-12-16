import { useEffect, useRef, useState } from "react";
import writeXlsxFile from "write-excel-file";
import { FileSpreadsheet, Printer, Loader2, ShoppingBag, FileText, Package, Wallet } from "lucide-react";
import { request } from "../../lib/api";
import { PeriodPicker, monthPeriod, periodLabel, type Period } from "./PeriodPicker";

// ---------- Tipos das respostas (/reports/*) ----------
type Group = { key: string; count: number; total: number };
type SalesReport = {
  period: { from: string; to: string };
  totals: { count: number; canceled: number; revenue: number; cost: number; vehicleExpenses: number; commission: number; profit: number; averageTicket: number };
  bySeller: (Group & { profit: number; commission: number })[]; byPayment: Group[]; byType: Group[];
  rows: { id: string; date: string; contract: string | null; status: string; vehicle: string; type: string; plate: string | null; customer: string; seller: string; payment: string; price: number; cost: number; vehicleExpenses: number; tradeIn: number; commission: number; profit: number }[];
};
type PromissoryReport = {
  period: { from: string; to: string };
  totals: { received: number; receivedCount: number; receivedLate: number; receivedLateCount: number; dueInPeriod: number; dueInPeriodCount: number; dueInPeriodPaid: number; open: number; openCount: number; overdue: number; overdueCount: number; overdueCustomers: number };
  overdueByCustomer: { customer: string; phone: string | null; count: number; amount: number; oldestDue: string; daysOverdue: number; vehicles: string }[];
  latePayers: { customer: string; paid: number; late: number; avgDays: number; maxDays: number }[];
  received: { paidAt: string; dueDate: string; daysLate: number; customer: string; installment: string; vehicle: string; plate: string | null; amount: number }[];
};
type StockReport = {
  totals: { count: number; motos: number; cars: number; cost: number; expenses: number; invested: number; price: number; expectedProfit: number; averageDays: number; withoutPrice: number; investedWithoutPrice: number };
  byAge: Group[];
  rows: { id: string; vehicle: string; type: string; plate: string | null; status: string; consigned: boolean; entryDate: string; days: number; cost: number; expenses: number; invested: number; price: number; expectedProfit: number | null }[];
};
type FinancialReport = {
  period: { from: string; to: string };
  totals: { revenue: number; expense: number; balance: number; revenuePending: number; expensePending: number };
  revenueByCategory: Group[]; expenseByCategory: Group[];
  rows: { id: string; date: string; type: string; category: string; description: string; vehicle: string; amount: number; paid: boolean }[];
};

// ---------- Formatação ----------
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const PAGAMENTO: Record<string, string> = {
  pix: "PIX", cash: "Dinheiro", transfer: "Transferência", card_credit: "Cartão de crédito", card_debit: "Cartão de débito",
  financing: "Financiamento", consortium: "Consórcio", promissory: "Promissórias", other: "Outro", deposit: "Sinal da reserva", down_rest: "Restante de entrada",
};
const TIPO: Record<string, string> = { moto: "Moto", car: "Carro" };
const lastDay = (ym: string) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const periodQuery = (p: Period) => `from=${p.from}-01&to=${lastDay(p.to)}`;
const fileSlug = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// ---------- Tabela que vira Excel ----------
type Col<T> = { h: string; v: (r: T) => string | number; money?: boolean; right?: boolean; color?: (r: T) => string | undefined };
type Sheet = { name: string; title: string; summary?: [string, string | number, boolean?][]; tables: { title?: string; cols: Col<any>[]; rows: any[]; total?: (string | number | null)[]; wide?: boolean }[] };

type Cell = { value: string | number | null; type?: StringConstructor | NumberConstructor; format?: string; fontWeight?: "bold" } | null;
const xTxt = (v: string | number | null, bold = false): Cell => ({ value: v == null ? "" : String(v), type: String, ...(bold ? { fontWeight: "bold" as const } : {}) });
const xNum = (v: number, money: boolean, bold = false): Cell => ({ value: money ? Math.round(v * 100) / 100 : v, type: Number, ...(money ? { format: "#,##0.00" } : {}), ...(bold ? { fontWeight: "bold" as const } : {}) });

async function downloadExcel(file: string, sheets: Sheet[]) {
  const data = sheets.map((s) => {
    const rows: Cell[][] = [[xTxt(s.title, true)], []];
    for (const [k, v, m] of s.summary ?? []) rows.push([xTxt(k), typeof v === "number" ? xNum(v, !!m) : xTxt(v)]);
    for (const t of s.tables) {
      rows.push([]);
      if (t.title) rows.push([xTxt(t.title, true)]);
      rows.push(t.cols.map((c) => xTxt(c.h, true)));
      for (const r of t.rows) rows.push(t.cols.map((c) => { const v = c.v(r); return typeof v === "number" ? xNum(v, !!c.money) : xTxt(v); }));
      if (t.total) rows.push(t.total.map((v, i) => (typeof v === "number" ? xNum(v, !!t.cols[i]?.money, true) : xTxt(v, true))));
    }
    return rows;
  });
  await writeXlsxFile(data as never, {
    sheets: sheets.map((s) => s.name.slice(0, 31)),
    columns: data.map((rows) => Array.from({ length: Math.max(2, ...rows.map((r) => r.length)) }, (_, i) => ({ width: i === 0 ? 24 : 18 }))) as never,
    fileName: `${file}.xlsx`,
  });
}

function printElement(el: HTMLElement | null, title: string) {
  if (!el) return;
  const w = window.open("", "_blank");
  if (!w) { window.alert("Libere as janelas pop-up deste site para imprimir."); return; }
  w.document.write(`<!doctype html><html><head><base href="${window.location.origin}/">${document.head.innerHTML}
    <title>${title}</title>
    <style>html,body{height:auto!important;overflow:visible!important;background:#fff}body{padding:20px}.no-print{display:none!important}
    table{font-size:11px}th,td{padding:4px 6px!important}.rep-block{break-inside:avoid}@page{size:A4 landscape;margin:10mm}</style>
    </head><body><h2 style="margin-bottom:8px">${title}</h2>${el.innerHTML}</body></html>`);
  w.document.close();
  let printed = false;
  const go = () => { if (!printed && !w.closed) { printed = true; w.focus(); w.print(); } };
  w.onload = go;
  setTimeout(go, 1200);
}

function Kpis({ items }: { items: { label: string; value: string; sub?: string; tone?: "red" | "green" | "blue" }[] }) {
  const tones = { red: ["#FEF2F2", "#B91C1C"], green: ["#F0FDF4", "#15803D"], blue: ["#EBF2FA", "#185FA5"] } as const;
  return (
    <div className="grid gap-3 rep-block" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(170px, 1fr))` }}>
      {items.map((i) => {
        const [bg, c] = i.tone ? tones[i.tone] : ["#F4F6F9", "#111827"];
        return (
          <div key={i.label} className="rounded-xl px-4 py-3" style={{ background: bg }}>
            <p style={{ fontSize: 12, color: i.tone ? c : "#6B7280" }}>{i.label}</p>
            <p style={{ fontSize: 18, fontWeight: 600, color: c }}>{i.value}</p>
            {i.sub && <p style={{ fontSize: 11, color: "#6B7280" }}>{i.sub}</p>}
          </div>
        );
      })}
    </div>
  );
}

function Table<T>({ title, cols, rows, total, empty = "Nada no período." }: { title?: string; cols: Col<T>[]; rows: T[]; total?: (string | number | null)[]; empty?: string }) {
  return (
    <div className="rep-block">
      {title && <p style={{ fontSize: 14, fontWeight: 600, color: "#374151", margin: "4px 0 8px" }}>{title}</p>}
      {rows.length === 0 ? <p style={{ fontSize: 13, color: "#9CA3AF" }}>{empty}</p> : (
        <div className="rounded-xl overflow-x-auto" style={{ border: "0.5px solid rgba(0,0,0,0.08)", background: "#fff" }}>
          <table className="w-full" style={{ borderCollapse: "collapse", fontSize: 13 }}>
            <thead><tr style={{ background: "#F9FAFB" }}>
              {cols.map((c) => <th key={c.h} style={{ padding: "8px 12px", textAlign: c.right || c.money ? "right" : "left", fontSize: 12, fontWeight: 500, color: "#6B7280", whiteSpace: "nowrap" }}>{c.h}</th>)}
            </tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} style={{ borderTop: "0.5px solid rgba(0,0,0,0.06)", opacity: (r as { status?: string }).status === "canceled" ? 0.55 : 1 }}>
                  {cols.map((c) => { const v = c.v(r); return (
                    <td key={c.h} style={{ padding: "7px 12px", textAlign: c.right || c.money ? "right" : "left", color: c.color?.(r) ?? "#374151", whiteSpace: "nowrap" }}>
                      {typeof v === "number" && c.money ? brl(v) : v}
                    </td>); })}
                </tr>
              ))}
              {total && (
                <tr style={{ borderTop: "1px solid rgba(0,0,0,0.15)", background: "#F9FAFB", fontWeight: 600 }}>
                  {total.map((v, i) => <td key={i} style={{ padding: "8px 12px", whiteSpace: "nowrap", textAlign: cols[i]?.right || cols[i]?.money ? "right" : "left" }}>{typeof v === "number" && cols[i]?.money ? brl(v) : v}</td>)}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const groupCols = (h: string, name: (k: string) => string = (k) => k): Col<Group>[] => [
  { h, v: (g) => name(g.key) }, { h: "Qtd.", v: (g) => g.count, right: true }, { h: "Total", v: (g) => g.total, money: true },
];

// ---------- Montagem de cada relatório (mesma definição para tela, Excel e impressão) ----------
function salesSheets(d: SalesReport): Sheet[] {
  const t = d.totals;
  return [
    {
      name: "Resumo", title: `Vendas de ${dia(d.period.from)} a ${dia(d.period.to)}`,
      summary: [["Vendas", t.count], ["Canceladas", t.canceled], ["Faturamento", t.revenue, true], ["Custo de compra", t.cost, true], ["Gastos nos veículos", t.vehicleExpenses, true], ["Comissões", t.commission, true], ["Lucro", t.profit, true], ["Ticket médio", t.averageTicket, true]],
      tables: [
        { title: "Por vendedor", cols: [{ h: "Vendedor", v: (g: any) => g.key }, { h: "Vendas", v: (g: any) => g.count, right: true }, { h: "Faturamento", v: (g: any) => g.total, money: true }, { h: "Lucro", v: (g: any) => g.profit, money: true }, { h: "Comissão", v: (g: any) => g.commission, money: true }], rows: d.bySeller },
        { title: "Por forma de pagamento", cols: groupCols("Pagamento", (k) => PAGAMENTO[k] ?? k), rows: d.byPayment },
        { title: "Por tipo de veículo", cols: groupCols("Tipo", (k) => TIPO[k] ?? k), rows: d.byType },
      ],
    },
    {
      name: "Vendas", title: "Vendas",
      tables: [{
        cols: [
          { h: "Data", v: (r: SalesReport["rows"][number]) => dia(r.date) }, { h: "Contrato", v: (r) => r.contract ?? "" },
          { h: "Veículo", v: (r) => r.vehicle }, { h: "Placa", v: (r) => r.plate ?? "" }, { h: "Cliente", v: (r) => r.customer }, { h: "Vendedor", v: (r) => r.seller },
          { h: "Pagamento", v: (r) => PAGAMENTO[r.payment] ?? r.payment }, { h: "Venda", v: (r) => r.price, money: true }, { h: "Custo", v: (r) => r.cost, money: true },
          { h: "Gastos", v: (r) => r.vehicleExpenses, money: true }, { h: "Comissão", v: (r) => r.commission, money: true },
          { h: "Lucro", v: (r) => r.profit, money: true, color: (r) => (r.profit < 0 ? "#B91C1C" : undefined) }, { h: "Situação", v: (r) => (r.status === "canceled" ? "Cancelada" : "") , color: () => "#B91C1C" },
        ] as Col<any>[],
        rows: d.rows, wide: true,
        total: ["Total", "", `${t.count} vendas`, "", "", "", "", t.revenue, t.cost, t.vehicleExpenses, t.commission, t.profit, ""],
      }],
    },
  ];
}

function promissorySheets(d: PromissoryReport): Sheet[] {
  const t = d.totals;
  return [
    {
      name: "Resumo", title: `Promissórias de ${dia(d.period.from)} a ${dia(d.period.to)}`,
      summary: [["Recebido no período", t.received, true], ["Parcelas recebidas", t.receivedCount], ["Recebido com atraso", t.receivedLate, true], ["Parcelas pagas com atraso", t.receivedLateCount], ["Vencendo no período", t.dueInPeriod, true], ["Já pago do que venceu no período", t.dueInPeriodPaid, true], ["Em aberto (hoje)", t.open, true], ["Vencido (hoje)", t.overdue, true], ["Clientes com parcela vencida", t.overdueCustomers]],
      tables: [
        {
          title: "Vencidas por cliente (cobrança)",
          cols: [{ h: "Cliente", v: (r: any) => r.customer }, { h: "Telefone", v: (r: any) => r.phone ?? "" }, { h: "Parcelas", v: (r: any) => r.count, right: true }, { h: "Valor", v: (r: any) => r.amount, money: true }, { h: "Mais antiga", v: (r: any) => dia(r.oldestDue) }, { h: "Dias de atraso", v: (r: any) => r.daysOverdue, right: true, color: () => "#B91C1C" }, { h: "Veículo", v: (r: any) => r.vehicles }],
          rows: d.overdueByCustomer, wide: true, total: ["Total", "", t.overdueCount, t.overdue, "", "", ""],
        },
        {
          title: "Clientes que mais atrasam",
          cols: [{ h: "Cliente", v: (r: any) => r.customer }, { h: "Parcelas pagas", v: (r: any) => r.paid, right: true }, { h: "Pagas com atraso", v: (r: any) => r.late, right: true }, { h: "Atraso médio (dias)", v: (r: any) => r.avgDays, right: true }, { h: "Maior atraso (dias)", v: (r: any) => r.maxDays, right: true }],
          rows: d.latePayers,
        },
      ],
    },
    {
      name: "Recebidas", title: "Parcelas recebidas no período",
      tables: [{
        cols: [{ h: "Pago em", v: (r: any) => dia(r.paidAt) }, { h: "Vencimento", v: (r: any) => dia(r.dueDate) }, { h: "Dias de atraso", v: (r: any) => r.daysLate || "", right: true, color: (r: any) => (r.daysLate ? "#B91C1C" : undefined) }, { h: "Cliente", v: (r: any) => r.customer }, { h: "Parcela", v: (r: any) => r.installment }, { h: "Veículo", v: (r: any) => r.vehicle }, { h: "Placa", v: (r: any) => r.plate ?? "" }, { h: "Valor", v: (r: any) => r.amount, money: true }],
        rows: d.received, wide: true, total: ["Total", "", "", `${t.receivedCount} parcelas`, "", "", "", t.received],
      }],
    },
  ];
}

function stockSheets(d: StockReport): Sheet[] {
  const t = d.totals;
  const hoje = new Date().toLocaleDateString("pt-BR");
  return [{
    name: "Estoque", title: `Estoque em ${hoje}`,
    summary: [["Veículos", t.count], ["Motos", t.motos], ["Carros", t.cars], ["Custo de compra", t.cost, true], ["Gastos", t.expenses, true], ["Investido", t.invested, true], ["Valor de venda", t.price, true], ["Lucro esperado (com preço)", t.expectedProfit, true], ["Sem preço de venda", t.withoutPrice], ["Investido nos sem preço", t.investedWithoutPrice, true], ["Dias parado (média)", t.averageDays]],
    tables: [
      { title: "Tempo parado", cols: [{ h: "Faixa", v: (g: any) => g.key }, { h: "Veículos", v: (g: any) => g.count, right: true }, { h: "Investido", v: (g: any) => g.total, money: true }], rows: d.byAge },
      {
        title: "Veículos (parados há mais tempo primeiro)",
        cols: [
          { h: "Veículo", v: (r: StockReport["rows"][number]) => r.vehicle }, { h: "Placa", v: (r) => r.plate ?? "" }, { h: "Tipo", v: (r) => TIPO[r.type] ?? r.type },
          { h: "Situação", v: (r) => `${r.status === "reserved" ? "Reservado" : "Disponível"}${r.consigned ? " · consignado" : ""}` },
          { h: "Entrada", v: (r) => dia(r.entryDate) }, { h: "Dias parado", v: (r) => r.days, right: true, color: (r) => (r.days > 90 ? "#B91C1C" : r.days > 60 ? "#B45309" : undefined) },
          { h: "Custo", v: (r) => r.cost, money: true }, { h: "Gastos", v: (r) => r.expenses, money: true }, { h: "Investido", v: (r) => r.invested, money: true },
          { h: "Preço", v: (r) => (r.price > 0 ? r.price : "sem preço"), money: true, color: (r) => (r.price > 0 ? undefined : "#B45309") },
          { h: "Lucro esperado", v: (r) => r.expectedProfit ?? "—", money: true, color: (r) => ((r.expectedProfit ?? 0) < 0 ? "#B91C1C" : undefined) },
        ] as Col<any>[],
        rows: d.rows, wide: true, total: ["Total", "", "", "", "", "", t.cost, t.expenses, t.invested, t.price, t.expectedProfit],
      },
    ],
  }];
}

function financialSheets(d: FinancialReport): Sheet[] {
  const t = d.totals;
  return [
    {
      name: "Resumo", title: `Financeiro de ${dia(d.period.from)} a ${dia(d.period.to)}`,
      summary: [["Entradas", t.revenue, true], ["Saídas", t.expense, true], ["Saldo", t.balance, true], ["Entradas a receber", t.revenuePending, true], ["Saídas a pagar", t.expensePending, true]],
      tables: [
        { title: "Entradas por categoria", cols: groupCols("Categoria"), rows: d.revenueByCategory, total: ["Total", "", t.revenue] },
        { title: "Saídas por categoria", cols: groupCols("Categoria"), rows: d.expenseByCategory, total: ["Total", "", t.expense] },
      ],
    },
    {
      name: "Lançamentos", title: "Lançamentos do período",
      tables: [{
        cols: [{ h: "Data", v: (r: any) => dia(r.date) }, { h: "Tipo", v: (r: any) => (r.type === "revenue" ? "Entrada" : "Saída"), color: (r: any) => (r.type === "revenue" ? "#15803D" : "#B91C1C") }, { h: "Categoria", v: (r: any) => r.category }, { h: "Descrição", v: (r: any) => r.description }, { h: "Veículo", v: (r: any) => r.vehicle }, { h: "Situação", v: (r: any) => (r.paid ? "Pago" : "Pendente") }, { h: "Valor", v: (r: any) => r.amount, money: true }],
        rows: d.rows, wide: true,
      }],
    },
  ];
}

// ---------- Aba ----------
type Kind = "sales" | "promissory" | "stock" | "financial";
const KINDS: { id: Kind; label: string; icon: typeof ShoppingBag }[] = [
  { id: "sales", label: "Vendas", icon: ShoppingBag },
  { id: "promissory", label: "Promissórias", icon: FileText },
  { id: "stock", label: "Estoque", icon: Package },
  { id: "financial", label: "Financeiro", icon: Wallet },
];
const btn: React.CSSProperties = { fontSize: 13, fontWeight: 500, padding: "7px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "#fff", display: "inline-flex", alignItems: "center", gap: 6 };

export function ReportsTab() {
  const [kind, setKind] = useState<Kind>("sales");
  const [period, setPeriod] = useState<Period>(monthPeriod());
  // Todos, só motos ou só carros (vale para tela, Excel e impressão)
  const [vtype, setVtype] = useState<"all" | "moto" | "car">("all");
  const hasType = kind !== "financial";
  // Guarda de qual relatório são os dados: ao trocar de aba, os do anterior não são usados no novo
  const [loaded, setLoaded] = useState<{ key: string; data: unknown } | null>(null);
  const key = `${kind}|${kind === "financial" ? "all" : vtype}`;
  const data = loaded?.key === key ? loaded.data : null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const printRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true); setError(null);
    const typeQ = kind === "financial" || vtype === "all" ? "" : `type=${vtype}`;
    const url = kind === "stock" ? `/reports/stock${typeQ ? `?${typeQ}` : ""}` : `/reports/${kind}?${periodQuery(period)}${typeQ ? `&${typeQ}` : ""}`;
    request<unknown>(url).then((d) => alive && setLoaded({ key, data: d })).catch((e) => alive && setError(e instanceof Error ? e.message : "Erro ao gerar o relatório")).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [kind, period, vtype]); // eslint-disable-line react-hooks/exhaustive-deps

  const label = KINDS.find((k) => k.id === kind)!.label;
  const sheets: Sheet[] | null = !data ? null
    : kind === "sales" ? salesSheets(data as SalesReport)
    : kind === "promissory" ? promissorySheets(data as PromissoryReport)
    : kind === "stock" ? stockSheets(data as StockReport)
    : financialSheets(data as FinancialReport);
  const typeLabel = hasType && vtype !== "all" ? (vtype === "moto" ? " (motos)" : " (carros)") : "";
  const title = kind === "stock" ? `Relatório de estoque${typeLabel} - ${new Date().toLocaleDateString("pt-BR")}` : `Relatório de ${label.toLowerCase()}${typeLabel} - ${periodLabel(period)}`;

  const kpis = (): { label: string; value: string; sub?: string; tone?: "red" | "green" | "blue" }[] => {
    if (kind === "sales") { const t = (data as SalesReport).totals; return [
      { label: "Vendas", value: String(t.count), sub: t.canceled ? `${t.canceled} cancelada(s) fora da conta` : undefined },
      { label: "Faturamento", value: brl(t.revenue), tone: "blue" }, { label: "Lucro", value: brl(t.profit), tone: t.profit < 0 ? "red" : "green" },
      { label: "Comissões", value: brl(t.commission) }, { label: "Ticket médio", value: brl(t.averageTicket) },
    ]; }
    if (kind === "promissory") { const t = (data as PromissoryReport).totals; return [
      { label: "Recebido no período", value: brl(t.received), sub: `${t.receivedCount} parcela(s)`, tone: "green" },
      { label: "Pago com atraso", value: brl(t.receivedLate), sub: `${t.receivedLateCount} parcela(s)` },
      { label: "Vencendo no período", value: brl(t.dueInPeriod), sub: `${brl(t.dueInPeriodPaid)} já pago` },
      { label: "Em aberto hoje", value: brl(t.open), sub: `${t.openCount} parcela(s)`, tone: "blue" },
      { label: "Vencido hoje", value: brl(t.overdue), sub: `${t.overdueCustomers} cliente(s)`, tone: t.overdue ? "red" : undefined },
    ]; }
    if (kind === "stock") { const t = (data as StockReport).totals; return [
      { label: "Veículos", value: String(t.count), sub: `${t.motos} motos · ${t.cars} carros` },
      { label: "Investido", value: brl(t.invested), sub: `custo + ${brl(t.expenses)} de gastos`, tone: "blue" },
      { label: "Valor de venda", value: brl(t.price), sub: t.withoutPrice ? `${t.withoutPrice} sem preço cadastrado` : undefined },
      { label: "Lucro esperado", value: brl(t.expectedProfit), sub: t.withoutPrice ? `não conta os ${t.withoutPrice} sem preço` : undefined, tone: t.expectedProfit < 0 ? "red" : "green" },
      { label: "Parado em média", value: `${t.averageDays} dias` },
    ]; }
    const t = (data as FinancialReport).totals; return [
      { label: "Entradas", value: brl(t.revenue), sub: t.revenuePending ? `${brl(t.revenuePending)} a receber` : undefined, tone: "green" },
      { label: "Saídas", value: brl(t.expense), sub: t.expensePending ? `${brl(t.expensePending)} a pagar` : undefined, tone: "red" },
      { label: "Saldo", value: brl(t.balance), tone: t.balance < 0 ? "red" : "blue" },
    ];
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-xl p-1" style={{ background: "#F4F6F9" }}>
          {KINDS.map((k) => (
            <button key={k.id} onClick={() => setKind(k.id)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg"
              style={{ fontSize: 13, fontWeight: 500, background: kind === k.id ? "#fff" : "transparent", color: kind === k.id ? "#185FA5" : "#6B7280", boxShadow: kind === k.id ? "0 1px 2px rgba(0,0,0,.08)" : "none" }}>
              <k.icon size={15} /> {k.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasType && (
            <div className="flex gap-1 rounded-lg p-1" style={{ background: "#F4F6F9" }} title="Filtra a tela, o Excel e a impressão">
              {([["all", "Todos"], ["moto", "Motos"], ["car", "Carros"]] as const).map(([v, t]) => (
                <button key={v} onClick={() => setVtype(v)} className="px-3 py-1 rounded-md"
                  style={{ fontSize: 13, fontWeight: 500, background: vtype === v ? "#fff" : "transparent", color: vtype === v ? "#185FA5" : "#6B7280", boxShadow: vtype === v ? "0 1px 2px rgba(0,0,0,.08)" : "none" }}>
                  {t}
                </button>
              ))}
            </div>
          )}
          {kind !== "stock" ? <PeriodPicker value={period} onChange={(p) => p && setPeriod(p)} /> : <span style={{ fontSize: 13, color: "#6B7280" }}>Como está hoje</span>}
          <button style={btn} disabled={!sheets} onClick={() => sheets && downloadExcel(fileSlug(title), sheets)}><FileSpreadsheet size={15} style={{ color: "#15803D" }} /> Excel</button>
          <button style={btn} disabled={!sheets} onClick={() => printElement(printRef.current, title)}><Printer size={15} /> Imprimir</button>
        </div>
      </div>

      {loading && <p className="flex items-center gap-2" style={{ fontSize: 13, color: "#6B7280" }}><Loader2 size={14} className="animate-spin" /> Gerando relatório...</p>}
      {error && <p style={{ fontSize: 13, color: "#DC2626" }}>{error}</p>}

      {sheets && (
        <div ref={printRef} className="space-y-5">
          <Kpis items={kpis()} />
          {sheets.map((s) => {
            const small = s.tables.filter((t) => !t.wide), wide = s.tables.filter((t) => t.wide);
            return (
              <div key={s.name} className="space-y-5">
                {small.length > 0 && (
                  <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", alignItems: "start" }}>
                    {small.map((t, i) => <Table key={i} title={t.title} cols={t.cols} rows={t.rows} total={t.total} />)}
                  </div>
                )}
                {wide.map((t, i) => <Table key={i} title={t.title ?? s.title} cols={t.cols} rows={t.rows} total={t.total} />)}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
