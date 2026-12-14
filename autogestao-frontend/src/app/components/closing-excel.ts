// Fechamento em Excel (.xlsx), uma aba para cada relatório
import writeXlsxFile from "write-excel-file";
import type * as api from "../../lib/api";

type Cell = { value: string | number | null; type?: StringConstructor | NumberConstructor; format?: string; fontWeight?: "bold" } | null;
const MONEY = "#,##0.00";
const txt = (v: string | null | undefined, bold = false): Cell => ({ value: v ?? "", type: String, ...(bold ? { fontWeight: "bold" as const } : {}) });
const money = (v: number, bold = false): Cell => ({ value: Math.round(v * 100) / 100, type: Number, format: MONEY, ...(bold ? { fontWeight: "bold" as const } : {}) });
const int = (v: number): Cell => ({ value: v, type: Number });
const date = (iso: string) => txt(`${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`);
const head = (...h: string[]) => h.map((x) => txt(x, true));
const refHead = ["Data", "Contrato", "Veículo", "Cliente", "Vendedor"];
const ref = (x: api.ClosingSaleRef) => [date(x.soldAt), txt(x.contractNumber), txt(x.vehicle), txt(x.customer), txt(x.seller)];
const KIND: Record<string, string> = { cash: "À vista", financing: "Financiada", promissory: "Promissória" };
const FIN: Record<string, string> = { analysis: "Em análise", approved: "Aprovado", rejected: "Recusado", paid: "Pago pelo banco" };

type Reports = api.MonthClosing["reports"];
export type ReportKind = "financed" | "promissory" | "referrals" | "promo" | "discounts";
export const REPORT_NAMES: Record<ReportKind, string> = {
  financed: "Vendas financiadas", promissory: "Vendas na promissória", referrals: "Comissão por indicação",
  promo: "Promoção do mês", discounts: "Descontos nas motos",
};
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Relatórios só das vendas de um vendedor (totais refeitos) */
export function filterReports(r: Reports, seller: string | null): Reports {
  if (!seller) return r;
  const keep = <T extends api.ClosingSaleRef>(l: T[]) => l.filter((x) => x.seller === seller);
  const financed = keep(r.financed.list), promissory = keep(r.promissory.list), referrals = keep(r.referrals.list);
  const promo = keep(r.promo.list), discounts = keep(r.discounts.list);
  const byItem = new Map<string, { item: string; count: number; total: number }>();
  for (const x of promo) { const g = byItem.get(x.item) ?? { item: x.item, count: 0, total: 0 }; g.count++; g.total = r2(g.total + x.amount); byItem.set(x.item, g); }
  const sum = <T,>(l: T[], f: (x: T) => number) => r2(l.reduce((t, x) => t + f(x), 0));
  return {
    financed: { count: financed.length, total: sum(financed, (x) => x.amount), list: financed },
    promissory: { count: promissory.length, total: sum(promissory, (x) => x.financed), list: promissory },
    referrals: { count: referrals.length, total: sum(referrals, (x) => x.amount), list: referrals },
    promo: { count: promo.length, total: sum(promo, (x) => x.amount), byItem: [...byItem.values()], list: promo },
    discounts: { count: discounts.length, total: sum(discounts, (x) => x.discount), list: discounts },
  };
}

/** Planilha de um relatório (com linha de total) */
function reportSheet(r: Reports, kind: ReportKind): Cell[][] {
  const pad = Array.from({ length: refHead.length - 1 }, () => null);
  if (kind === "financed") {
    const rows: Cell[][] = [head(...refHead, "Banco", "Situação", "Venda", "Financiado", "Retorno do banco")];
    r.financed.list.forEach((x) => rows.push([...ref(x), txt(x.bank), txt(x.status ? FIN[x.status] ?? x.status : ""), money(x.price), money(x.amount), money(x.bankReturn)]));
    rows.push([txt("Total", true), ...pad, null, null, null, money(r.financed.total, true), null]);
    return rows;
  }
  if (kind === "promissory") {
    const rows: Cell[][] = [head(...refHead, "Venda", "Entrada", "Em promissórias", "Parcelas", "Valor da parcela")];
    r.promissory.list.forEach((x) => rows.push([...ref(x), money(x.price), money(x.downPayment), money(x.financed), int(x.notes), x.notes ? money(x.notesTotal / x.notes) : null]));
    rows.push([txt("Total", true), ...pad, null, null, money(r.promissory.total, true)]);
    return rows;
  }
  if (kind === "referrals") {
    const rows: Cell[][] = [head(...refHead, "Quem indicou", "Valor", "Situação")];
    r.referrals.list.forEach((x) => rows.push([...ref(x), txt(x.referrer), money(x.amount), txt(x.paid ? "Paga" : "A pagar")]));
    rows.push([txt("Total", true), ...pad, null, money(r.referrals.total, true)]);
    return rows;
  }
  if (kind === "promo") {
    const rows: Cell[][] = [head(...refHead, "Brinde", "Custo")];
    r.promo.list.forEach((x) => rows.push([...ref(x), txt(x.item), money(x.amount)]));
    rows.push([txt("Total", true), ...pad, null, money(r.promo.total, true)]);
    rows.push([], head("Brinde", "Vezes", "Total"));
    r.promo.byItem.forEach((g) => rows.push([txt(g.item), int(g.count), money(g.total)]));
    return rows;
  }
  const rows: Cell[][] = [head(...refHead, "Preço do anúncio", "Vendida por", "Desconto")];
  r.discounts.list.forEach((x) => rows.push([...ref(x), money(x.listPrice), money(x.price), money(x.discount)]));
  rows.push([txt("Total", true), ...pad, null, null, money(r.discounts.total, true)]);
  return rows;
}

const fileSlug = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Excel de um relatório só (opcionalmente de um vendedor) */
export async function downloadReportExcel(d: api.MonthClosing, kind: ReportKind, seller: string | null) {
  const rows = reportSheet(filterReports(d.reports, seller), kind);
  const period = d.from === d.to ? d.from : `${d.from}_a_${d.to}`;
  await writeXlsxFile([rows] as never, {
    sheets: [REPORT_NAMES[kind].slice(0, 31)],
    columns: [Array.from({ length: Math.max(...rows.map((x) => x.length)) }, (_, i) => ({ width: i < 5 ? 18 : 16 }))] as never,
    fileName: `${fileSlug(REPORT_NAMES[kind])}${seller ? `-${fileSlug(seller)}` : ""}-${period}.xlsx`,
  });
}

/** Excel com todos os relatórios de um vendedor (uma aba por relatório) */
export async function downloadSellerReportsExcel(d: api.MonthClosing, seller: string) {
  const r = filterReports(d.reports, seller);
  const kinds = Object.keys(REPORT_NAMES) as ReportKind[];
  const sheets = kinds.map((k) => reportSheet(r, k));
  const period = d.from === d.to ? d.from : `${d.from}_a_${d.to}`;
  await writeXlsxFile(sheets as never, {
    sheets: kinds.map((k) => REPORT_NAMES[k].slice(0, 31)),
    columns: sheets.map((rows) => Array.from({ length: Math.max(...rows.map((x) => x.length)) }, (_, i) => ({ width: i < 5 ? 18 : 16 }))) as never,
    fileName: `relatorios-${fileSlug(seller)}-${period}.xlsx`,
  });
}

export async function downloadClosingExcel(d: api.MonthClosing) {
  const period = d.from === d.to ? d.from : `${d.from} a ${d.to}`;
  const c = d.commissions, r = d.reports;

  const resumo: Cell[][] = [
    [txt(`Fechamento ${period}`, true)], [],
    [txt("Vendas"), int(d.sales.count)],
    [txt("Receita"), money(d.sales.revenue)],
    [txt("Custo"), money(d.sales.cost)],
    [txt("Lucro"), money(d.sales.profit)],
    [txt("Despesas das vendas"), money(d.sales.saleExpenses)],
    [], [txt("Comissões"), money(c.total)],
    [txt("Hat-tricks"), money(c.hatTrickTotal)],
    [txt("Salários fixos"), money(c.salaries)],
    [txt("Total a pagar aos vendedores", true), money(c.payroll, true)],
    [], [txt("Vendas financiadas"), int(r.financed.count), money(r.financed.total)],
    [txt("Vendas na promissória"), int(r.promissory.count), money(r.promissory.total)],
    [txt("Comissão por indicação"), int(r.referrals.count), money(r.referrals.total)],
    [txt("Promoção do mês (brindes)"), int(r.promo.count), money(r.promo.total)],
    [txt("Descontos nas motos"), int(r.discounts.count), money(r.discounts.total)],
    [], [txt("Entradas no caixa"), money(d.cash.in)], [txt("Saídas do caixa"), money(d.cash.out)], [txt("Saldo", true), money(d.cash.balance, true)],
    [], [txt(`Gerado em ${new Date(d.generatedAt).toLocaleString("pt-BR")}`)],
  ];

  const vendedores: Cell[][] = [head("Vendedor", "Vendas", "Valor vendido", "Comissão", "Hat-tricks", "Dias", "Bônus hat-trick", "Salário fixo", "Total a receber", "Comissão já paga", "Falta pagar")];
  for (const x of c.bySeller) {
    vendedores.push([txt(x.name), int(x.count), money(x.revenue), money(x.commission), int(x.hatTricks), txt(x.hatTrickDays.map((s) => `${s.slice(8, 10)}/${s.slice(5, 7)}`).join(", ")), money(x.hatTrickBonus), money(x.salary), money(x.toReceive, true), money(x.commissionPaid), money(x.commissionPending)]);
  }
  vendedores.push([txt("Total", true), int(c.bySeller.reduce((t, x) => t + x.count, 0)), null, money(c.total, true), null, null, money(c.hatTrickTotal, true), money(c.salaries, true), money(c.payroll, true), money(c.paid), money(c.pending)]);

  const vendas: Cell[][] = [head("Data", "Contrato", "Vendedor", "Veículo", "Cliente", "Tipo", "Valor da venda", "Despesas", "Comissão %", "Comissão R$", "Paga?")];
  for (const x of c.bySeller) for (const v of x.sales) {
    vendas.push([date(v.soldAt), txt(v.contractNumber), txt(x.name), txt(v.vehicle), txt(v.customer), txt(KIND[v.kind]), money(v.price), money(v.expenses), v.rate == null ? null : { value: v.rate, type: Number }, money(v.commission), txt(v.paid ? "Sim" : "Não")]);
  }

  const financiadas = reportSheet(r, "financed"), promissorias = reportSheet(r, "promissory"), indicacoes = reportSheet(r, "referrals");
  const promocao = reportSheet(r, "promo"), descontos = reportSheet(r, "discounts");

  const sheets = [resumo, vendedores, vendas, financiadas, promissorias, indicacoes, promocao, descontos];
  const names = ["Resumo", "Vendedores", "Vendas", "Financiadas", "Promissórias", "Indicações", "Promoção do mês", "Descontos"];
  if (d.workshop) {
    const w = d.workshop;
    const oficina: Cell[][] = [head("Fechado em", "Aberto por", "Fechado por", "Forma de pagamento", "Esperado", "Contado", "Diferença", "Justificativa")];
    for (const c of w.list) {
      const when = txt(new Date(c.closedAt).toLocaleString("pt-BR"));
      for (const x of c.counts) oficina.push([when, txt(c.openedByName), txt(c.closedByName), txt(x.method), money(x.expected), money(x.counted), money(x.difference), txt("")]);
      oficina.push([when, txt(c.openedByName), txt(c.closedByName), txt("Total do caixa", true), money(c.expected, true), money(c.counted, true), money(c.difference, true), txt([c.differenceReason, c.notes].filter(Boolean).join(" · "))]);
    }
    oficina.push([], [txt("Total do período", true), null, null, txt(`${w.count} caixa(s)`), money(w.expected, true), money(w.counted, true), money(w.difference, true)]);
    resumo.splice(resumo.length - 2, 0, [], [txt("Caixa da oficina (contado)"), int(w.count), money(w.counted)], [txt("Diferença no caixa da oficina"), money(w.difference)]);
    sheets.push(oficina);
    names.push("Caixa da oficina");
  }
  const width = (n: number) => Array.from({ length: n }, (_, i) => ({ width: i < 5 ? 18 : 16 }));
  await writeXlsxFile(sheets as never, {
    sheets: names,
    columns: sheets.map((s) => width(Math.max(2, ...s.map((r) => r.length)))) as never,
    fileName: `fechamento-${d.from === d.to ? d.from : `${d.from}_a_${d.to}`}.xlsx`,
  });
}
