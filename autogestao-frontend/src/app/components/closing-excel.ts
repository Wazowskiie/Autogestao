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

  const financiadas: Cell[][] = [head(...refHead, "Banco", "Situação", "Venda", "Financiado", "Retorno do banco")];
  r.financed.list.forEach((x) => financiadas.push([...ref(x), txt(x.bank), txt(x.status ? FIN[x.status] ?? x.status : ""), money(x.price), money(x.amount), money(x.bankReturn)]));
  const promissorias: Cell[][] = [head(...refHead, "Venda", "Entrada", "Em promissórias", "Parcelas", "Valor da parcela")];
  r.promissory.list.forEach((x) => promissorias.push([...ref(x), money(x.price), money(x.downPayment), money(x.financed), int(x.notes), x.notes ? money(x.notesTotal / x.notes) : null]));
  const indicacoes: Cell[][] = [head(...refHead, "Quem indicou", "Valor", "Situação")];
  r.referrals.list.forEach((x) => indicacoes.push([...ref(x), txt(x.referrer), money(x.amount), txt(x.paid ? "Paga" : "A pagar")]));
  const promocao: Cell[][] = [head(...refHead, "Brinde", "Custo")];
  r.promo.list.forEach((x) => promocao.push([...ref(x), txt(x.item), money(x.amount)]));
  promocao.push([], head("Brinde", "Vezes", "Total"));
  r.promo.byItem.forEach((g) => promocao.push([txt(g.item), int(g.count), money(g.total)]));
  const descontos: Cell[][] = [head(...refHead, "Preço do anúncio", "Vendida por", "Desconto")];
  r.discounts.list.forEach((x) => descontos.push([...ref(x), money(x.listPrice), money(x.price), money(x.discount)]));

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
