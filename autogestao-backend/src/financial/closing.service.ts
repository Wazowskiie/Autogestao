import { Injectable } from '@nestjs/common';
import { periodBounds, periodRange } from '../common/period';
import { PrismaService } from '../prisma/prisma.service';
import { hatTricksBySeller } from '../sales/hat-trick';

/**
 * Fechamento do mês: junta numa resposta só o que o dono precisa para fechar
 * o mês da loja (vendas, caixa, comissões, promissórias, contas em aberto,
 * financiamentos e estoque). Só leitura — não altera nada.
 *
 * Datas seguem o mesmo padrão do Financeiro e de Vendas: o dia é salvo em UTC
 * meia-noite, então o mês vai de 1º 00:00 UTC até o 1º do mês seguinte.
 */

const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;

function currentMonthBR() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
}

function startOfTodayBrazil() {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  return new Date(`${today}T00:00:00Z`);
}

const vehicleName = (v: { brand: string; model: string; year: number; plate?: string | null }) =>
  `${v.brand} ${v.model} ${v.year}${v.plate ? ` (${v.plate})` : ''}`;

@Injectable()
export class ClosingService {
  constructor(private readonly prisma: PrismaService) {}

  /** Caixas fechados na oficina (integração), só para a loja configurada em OFICINA_LOJA */
  private async workshopClosings(dealershipId: string, slug: string | null, range: { gte: Date; lte?: Date; lt?: Date }) {
    if (!slug || slug !== process.env.OFICINA_LOJA?.trim()) return null;
    const rows = await this.prisma.workshopCashClosing.findMany({ where: { dealershipId, closedAt: range }, orderBy: { closedAt: 'asc' } });
    const counts = new Map<string, number>();
    for (const c of rows) for (const x of ((c.counts as { method: string; counted: number }[] | null) ?? [])) counts.set(x.method, r2((counts.get(x.method) ?? 0) + n(x.counted)));
    return {
      count: rows.length,
      expected: r2(rows.reduce((t, c) => t + n(c.expectedAmount), 0)),
      counted: r2(rows.reduce((t, c) => t + n(c.countedAmount), 0)),
      difference: r2(rows.reduce((t, c) => t + n(c.differenceAmount), 0)),
      byMethod: [...counts.entries()].map(([method, amount]) => ({ method, amount })).sort((a, b) => b.amount - a.amount),
      list: rows.map((c) => ({
        id: c.id, openedByName: c.openedByName, openedAt: c.openedAt?.toISOString() ?? null, closedByName: c.closedByName, closedAt: c.closedAt.toISOString(),
        openingAmount: r2(n(c.openingAmount)), expected: r2(n(c.expectedAmount)), counted: r2(n(c.countedAmount)), difference: r2(n(c.differenceAmount)),
        differenceReason: c.differenceReason, notes: c.notes, counts: (c.counts as { method: string; expected: number; counted: number; difference: number }[] | null) ?? [],
      })),
    };
  }

  async monthClosing(dealershipId: string, period: { month?: string; from?: string; to?: string } = {}) {
    const p = period.month || period.from || period.to ? period : { month: currentMonthBR() };
    const bounds = periodBounds(p)!;
    const range = periodRange(p)!;
    const month = bounds.from === bounds.to ? bounds.from : `${bounds.from}..${bounds.to}`;
    const today = startOfTodayBrazil();

    const [activeSellers, sales, canceledSales, transactions, notesPaidInMonth, notesDueInMonth, notesOverdue, notesFuture, financingOpen, stock, parts, entries] =
      await Promise.all([
        this.prisma.user.findMany({
          where: { dealershipId, role: 'seller', active: true },
          select: { id: true, name: true, salary: true },
        }),
        this.prisma.sale.findMany({
          where: { dealershipId, status: 'active', soldAt: range },
          orderBy: { soldAt: 'asc' },
          include: {
            vehicle: { select: { brand: true, model: true, year: true, plate: true, type: true, price: true, expenses: { select: { amount: true } } } },
            customer: { select: { name: true } },
            seller: { select: { id: true, name: true, salary: true } },
            payments: { select: { method: true, amount: true, feeAmount: true, returnAmount: true, bank: true, financingStatus: true, installments: true } },
            expenses: { select: { amount: true, kind: true, description: true, paid: true } },
            promissoryNotes: { select: { amount: true } },
          },
        }),
        this.prisma.sale.findMany({
          where: { dealershipId, status: 'canceled', canceledAt: range },
          select: { refundAmount: true },
        }),
        this.prisma.financialTransaction.findMany({
          where: { dealershipId, date: range },
          select: { type: true, category: true, amount: true, paid: true, date: true },
        }),
        this.prisma.promissoryNote.findMany({
          where: { dealershipId, sale: { status: { not: 'presale' } }, paid: true, paidAt: range },
          select: { amount: true },
        }),
        this.prisma.promissoryNote.findMany({
          where: { dealershipId, sale: { status: { not: 'presale' } }, dueDate: range },
          select: { amount: true, paid: true },
        }),
        this.prisma.promissoryNote.findMany({
          where: { dealershipId, sale: { status: { not: 'presale' } }, paid: false, dueDate: { lt: today } },
          select: { amount: true },
        }),
        this.prisma.promissoryNote.findMany({
          where: { dealershipId, sale: { status: { not: 'presale' } }, paid: false, dueDate: { gte: today } },
          select: { amount: true },
        }),
        this.prisma.salePayment.findMany({
          where: {
            dealershipId,
            method: { in: ['financing', 'consortium'] },
            OR: [{ financingStatus: null }, { financingStatus: { in: ['analysis', 'approved'] } }],
            sale: { status: 'active' },
          },
          select: { amount: true },
        }),
        this.prisma.vehicle.findMany({
          where: { dealershipId, status: { in: ['available', 'reserved'] } },
          select: { status: true, cost: true, price: true },
        }),
        this.prisma.part.findMany({ where: { dealershipId }, select: { cost: true, price: true, stockQty: true } }),
        this.prisma.vehicle.findMany({
          where: {
            dealershipId,
            OR: [{ acquisition: { entryDate: range } }, { acquisition: null, createdAt: range }],
          },
          select: {
            brand: true, model: true, year: true, plate: true, cost: true, tradeInSaleId: true, createdAt: true,
            acquisition: { select: { entryDate: true, purchaseValue: true, ownershipType: true } },
          },
        }),
      ]);

    // ---- Vendas ----
    const revenue = sales.reduce((t, s) => t + n(s.price), 0);
    const cost = sales.reduce((t, s) => t + n(s.cost), 0);
    const profit = sales.reduce((t, s) => t + n(s.profit), 0);
    const cardFees = sales.reduce((t, s) => t + s.payments.reduce((a, p) => a + n(p.feeAmount), 0), 0);
    const bankReturn = sales.reduce((t, s) => t + s.payments.reduce((a, p) => a + n(p.returnAmount), 0), 0);
    const saleExpenses = sales.reduce((t, s) => t + s.expenses.reduce((a, e) => a + n(e.amount), 0), 0);

    // Como o dinheiro das vendas entrou (o veículo na troca conta à parte)
    const byMethod: Record<string, number> = {};
    for (const s of sales) {
      if (s.payments.length) s.payments.forEach((p) => (byMethod[p.method] = (byMethod[p.method] ?? 0) + n(p.amount)));
      else if (s.paymentMethod) byMethod[s.paymentMethod] = (byMethod[s.paymentMethod] ?? 0) + n(s.price) - n(s.tradeInValue);
      if (n(s.tradeInValue) > 0) byMethod.trade_in = (byMethod.trade_in ?? 0) + n(s.tradeInValue);
    }

    // ---- Vendedores: vendas, despesas das motos, comissão por tipo e salário ----
    type Kind = 'cash' | 'financing' | 'promissory';
    // Mesma regra da tela de venda: financiamento/consórcio > promissórias > à vista
    const kindOf = (s: (typeof sales)[number]): Kind =>
      s.payments.some((p) => p.method === 'financing' || p.method === 'consortium') ? 'financing'
        : s.payments.some((p) => p.method === 'promissory') || s.paymentMethod === 'promissory' ? 'promissory'
        : s.paymentMethod === 'financing' || s.paymentMethod === 'consortium' ? 'financing' : 'cash';
    const expensesOf = (s: (typeof sales)[number]) =>
      s.vehicle.expenses.reduce((a, e) => a + n(e.amount), 0) + s.expenses.reduce((a, e) => a + n(e.amount), 0);

    type KindTotals = { count: number; value: number; commission: number };
    const emptyKinds = (): Record<Kind, KindTotals> => ({
      cash: { count: 0, value: 0, commission: 0 },
      financing: { count: 0, value: 0, commission: 0 },
      promissory: { count: 0, value: 0, commission: 0 },
    });
    type SellerRow = {
      sellerId: string; name: string; salary: number; count: number; revenue: number; expenses: number; profit: number;
      commission: number; commissionPaid: number; byKind: Record<Kind, KindTotals>;
      sales: { id: string; soldAt: string; contractNumber: string | null; vehicle: string; customer: string; kind: Kind; price: number; expenses: number; total: number; rate: number | null; commission: number; paid: boolean }[];
    };
    const sellers = new Map<string, SellerRow>();
    const rowFor = (id: string, name: string, salary: unknown) => {
      let row = sellers.get(id);
      if (!row) {
        row = { sellerId: id, name, salary: n(salary), count: 0, revenue: 0, expenses: 0, profit: 0, commission: 0, commissionPaid: 0, byKind: emptyKinds(), sales: [] };
        sellers.set(id, row);
      }
      return row;
    };
    for (const u of activeSellers) rowFor(u.id, u.name, u.salary);
    for (const s of sales) {
      const row = rowFor(s.seller.id, s.seller.name, s.seller.salary);
      const kind = kindOf(s);
      const exp = expensesOf(s);
      row.count += 1;
      row.revenue += n(s.price);
      row.expenses += exp;
      row.profit += n(s.profit);
      row.commission += n(s.commissionAmount);
      if (s.commissionPaidAt) row.commissionPaid += n(s.commissionAmount);
      row.byKind[kind].count += 1;
      row.byKind[kind].value += n(s.price);
      row.byKind[kind].commission += n(s.commissionAmount);
      row.sales.push({
        id: s.id, soldAt: s.soldAt.toISOString(), contractNumber: s.contractNumber, vehicle: vehicleName(s.vehicle), customer: s.customer.name,
        kind, price: r2(n(s.price)), expenses: r2(exp), total: r2(n(s.price) + exp),
        rate: s.commissionRate != null ? n(s.commissionRate) : null, commission: r2(n(s.commissionAmount)), paid: !!s.commissionPaidAt,
      });
    }
    const roundKinds = (k: Record<Kind, KindTotals>) =>
      Object.fromEntries(Object.entries(k).map(([key, v]) => [key, { count: v.count, value: r2(v.value), commission: r2(v.commission) }])) as Record<Kind, KindTotals>;
    const shop = await this.prisma.dealership.findUnique({ where: { id: dealershipId }, select: { hatTrickBonus: true, slug: true } });
    const hatTrickValue = n(shop?.hatTrickBonus);
    const tricks = hatTricksBySeller(sales.map((s) => ({ sellerId: s.seller.id, soldAt: s.soldAt })), hatTrickValue);
    const bySeller = [...sellers.values()]
      .map((x) => ({
        sellerId: x.sellerId, name: x.name, count: x.count,
        revenue: r2(x.revenue), expenses: r2(x.expenses), total: r2(x.revenue + x.expenses), profit: r2(x.profit),
        commission: r2(x.commission), commissionPaid: r2(x.commissionPaid), commissionPending: r2(x.commission - x.commissionPaid),
        hatTricks: tricks.get(x.sellerId)?.count ?? 0, hatTrickDays: tricks.get(x.sellerId)?.days ?? [],
        hatTrickBonus: tricks.get(x.sellerId)?.bonus ?? 0,
        salary: r2(x.salary), toReceive: r2(x.salary + x.commission + (tricks.get(x.sellerId)?.bonus ?? 0)),
        byKind: roundKinds(x.byKind), sales: x.sales,
      }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    const commissionTotal = bySeller.reduce((t, x) => t + x.commission, 0);
    const commissionPaid = bySeller.reduce((t, x) => t + x.commissionPaid, 0);
    const salaryTotal = bySeller.reduce((t, x) => t + x.salary, 0);
    const hatTrickTotal = bySeller.reduce((t, x) => t + x.hatTrickBonus, 0);

    // ---- Relatórios: financiadas, promissórias, indicações, promoção do mês e descontos ----
    const head = (s: (typeof sales)[number]) => ({
      saleId: s.id, contractNumber: s.contractNumber, soldAt: s.soldAt.toISOString().slice(0, 10),
      vehicle: vehicleName(s.vehicle), customer: s.customer.name, seller: s.seller.name, price: r2(n(s.price)),
    });
    const financed = sales.filter((s) => s.payments.some((p) => p.method === 'financing' || p.method === 'consortium')).map((s) => {
      const fin = s.payments.filter((p) => p.method === 'financing' || p.method === 'consortium');
      return {
        ...head(s), amount: r2(fin.reduce((t, p) => t + n(p.amount), 0)), bank: fin.map((p) => p.bank).filter(Boolean).join(', ') || null,
        status: fin[0]?.financingStatus ?? null, bankReturn: r2(fin.reduce((t, p) => t + n(p.returnAmount), 0)),
      };
    });
    const onPromissory = sales.filter((s) => s.payments.some((p) => p.method === 'promissory') || s.promissoryNotes.length).map((s) => ({
      ...head(s), downPayment: r2(n(s.price) - s.payments.filter((p) => p.method === 'promissory').reduce((t, p) => t + n(p.amount), 0)),
      financed: r2(s.payments.filter((p) => p.method === 'promissory').reduce((t, p) => t + n(p.amount), 0)),
      notes: s.promissoryNotes.length, notesTotal: r2(s.promissoryNotes.reduce((t, x) => t + n(x.amount), 0)),
    }));
    const referrals = sales.flatMap((s) => s.expenses.filter((e) => e.kind === 'referral').map((e) => ({ ...head(s), referrer: e.description, amount: r2(n(e.amount)), paid: e.paid })));
    const promoItems = sales.flatMap((s) => s.expenses.filter((e) => e.kind === 'promo').map((e) => ({ ...head(s), item: e.description, amount: r2(n(e.amount)) })));
    const promoByItem = new Map<string, { item: string; count: number; total: number }>();
    for (const x of promoItems) {
      const key = x.item.trim().toLowerCase();
      const g = promoByItem.get(key) ?? { item: x.item.trim(), count: 0, total: 0 };
      g.count++; g.total = r2(g.total + x.amount); promoByItem.set(key, g);
    }
    // Desconto: preço do anúncio da moto menos o preço da venda
    const discounts = sales.map((s) => ({ ...head(s), listPrice: r2(n(s.vehicle.price)), discount: r2(Math.max(0, n(s.vehicle.price) - n(s.price))) })).filter((x) => x.discount > 0);

    // ---- Caixa (Financeiro): só o que foi pago/recebido de verdade ----
    const paid = transactions.filter((t) => t.paid);
    const open = transactions.filter((t) => !t.paid);
    const sum = (list: typeof transactions) => list.reduce((t, x) => t + n(x.amount), 0);
    const cashIn = sum(paid.filter((t) => t.type === 'revenue'));
    const cashOut = sum(paid.filter((t) => t.type === 'expense'));
    const expensesByCategory: Record<string, number> = {};
    const revenueByCategory: Record<string, number> = {};
    for (const t of paid) {
      const bucket = t.type === 'expense' ? expensesByCategory : revenueByCategory;
      bucket[t.category] = (bucket[t.category] ?? 0) + n(t.amount);
    }
    const toList = (o: Record<string, number>) =>
      Object.entries(o).map(([category, amount]) => ({ category, amount: r2(amount) })).sort((a, b) => b.amount - a.amount);

    const openExpenses = open.filter((t) => t.type === 'expense');
    const openRevenues = open.filter((t) => t.type === 'revenue');

    // ---- Estoque (posição de hoje) ----
    const stockCost = stock.reduce((t, v) => t + n(v.cost), 0);
    const stockPrice = stock.reduce((t, v) => t + n(v.price), 0);
    const partsCost = parts.reduce((t, p) => t + n(p.cost) * p.stockQty, 0);
    const partsPrice = parts.reduce((t, p) => t + n(p.price) * p.stockQty, 0);

    const entryList = entries.map((v) => ({
      vehicle: vehicleName(v),
      date: (v.acquisition?.entryDate ?? v.createdAt).toISOString(),
      value: r2(v.acquisition && n(v.acquisition.purchaseValue) > 0 ? n(v.acquisition.purchaseValue) : n(v.cost)),
      origin: v.tradeInSaleId ? 'trade_in' : v.acquisition?.ownershipType === 'consigned' ? 'consigned' : 'purchase',
    })).sort((a, b) => a.date.localeCompare(b.date));

    return {
      month,
      from: bounds.from,
      to: bounds.to,
      generatedAt: new Date().toISOString(),
      sales: {
        count: sales.length,
        revenue: r2(revenue),
        cost: r2(cost),
        profit: r2(profit),
        avgMargin: sales.length ? r2(sales.reduce((t, s) => t + n(s.margin), 0) / sales.length) : 0,
        avgTicket: sales.length ? r2(revenue / sales.length) : 0,
        cardFees: r2(cardFees),
        bankReturn: r2(bankReturn),
        saleExpenses: r2(saleExpenses),
        canceledCount: canceledSales.length,
        refunds: r2(canceledSales.reduce((t, s) => t + n(s.refundAmount), 0)),
        byMethod: Object.entries(byMethod).map(([method, amount]) => ({ method, amount: r2(amount) })).sort((a, b) => b.amount - a.amount),
        list: sales.map((s) => ({
          id: s.id,
          contractNumber: s.contractNumber,
          soldAt: s.soldAt.toISOString(),
          vehicle: vehicleName(s.vehicle),
          customer: s.customer.name,
          seller: s.seller.name,
          price: r2(n(s.price)),
          cost: r2(n(s.cost)),
          profit: r2(n(s.profit)),
          commission: r2(n(s.commissionAmount)),
        })),
      },
      commissions: {
        total: r2(commissionTotal),
        paid: r2(commissionPaid),
        pending: r2(commissionTotal - commissionPaid),
        salaries: r2(salaryTotal),
        hatTrickValue: r2(hatTrickValue),
        hatTrickTotal: r2(hatTrickTotal),
        payroll: r2(salaryTotal + commissionTotal + hatTrickTotal),
        bySeller,
      },
      cash: {
        in: r2(cashIn),
        out: r2(cashOut),
        balance: r2(cashIn - cashOut),
        revenueByCategory: toList(revenueByCategory),
        expensesByCategory: toList(expensesByCategory),
      },
      open: {
        payable: r2(sum(openExpenses)),
        payableCount: openExpenses.length,
        payableOverdue: r2(sum(openExpenses.filter((t) => t.date < today))),
        receivable: r2(sum(openRevenues)),
        receivableCount: openRevenues.length,
        financingWaiting: r2(financingOpen.reduce((t, p) => t + n(p.amount), 0)),
        financingWaitingCount: financingOpen.length,
      },
      workshop: await this.workshopClosings(dealershipId, shop?.slug ?? null, range),
      reports: {
        financed: { count: financed.length, total: r2(financed.reduce((t, x) => t + x.amount, 0)), list: financed },
        promissory: { count: onPromissory.length, total: r2(onPromissory.reduce((t, x) => t + x.financed, 0)), list: onPromissory },
        referrals: { count: referrals.length, total: r2(referrals.reduce((t, x) => t + x.amount, 0)), list: referrals },
        promo: { count: promoItems.length, total: r2(promoItems.reduce((t, x) => t + x.amount, 0)), byItem: [...promoByItem.values()].sort((a, b) => b.total - a.total), list: promoItems },
        discounts: { count: discounts.length, total: r2(discounts.reduce((t, x) => t + x.discount, 0)), list: discounts },
      },
      promissory: {
        receivedInMonth: r2(notesPaidInMonth.reduce((t, x) => t + n(x.amount), 0)),
        receivedInMonthCount: notesPaidInMonth.length,
        dueInMonth: r2(notesDueInMonth.reduce((t, x) => t + n(x.amount), 0)),
        dueInMonthUnpaid: r2(notesDueInMonth.filter((x) => !x.paid).reduce((t, x) => t + n(x.amount), 0)),
        overdue: r2(notesOverdue.reduce((t, x) => t + n(x.amount), 0)),
        overdueCount: notesOverdue.length,
        future: r2(notesFuture.reduce((t, x) => t + n(x.amount), 0)),
        futureCount: notesFuture.length,
      },
      stock: {
        count: stock.length,
        available: stock.filter((v) => v.status === 'available').length,
        reserved: stock.filter((v) => v.status === 'reserved').length,
        cost: r2(stockCost),
        price: r2(stockPrice),
        partsCost: r2(partsCost),
        partsPrice: r2(partsPrice),
        entriesCount: entryList.length,
        entriesValue: r2(entryList.reduce((t, e) => t + e.value, 0)),
        entries: entryList,
      },
    };
  }
}
