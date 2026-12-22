import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const num = (v: unknown) => Number(v ?? 0);
const r2 = (n: number) => Math.round(n * 100) / 100;
const DAY = 864e5;
const dayNum = (d: Date) => Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / DAY);
const daysBetween = (a: Date, b: Date) => dayNum(b) - dayNum(a);

/** Agrupa somando: [{ key, count, total }] do maior para o menor */
function group<T>(items: T[], key: (i: T) => string, value: (i: T) => number) {
  const m = new Map<string, { key: string; count: number; total: number }>();
  for (const i of items) {
    const k = key(i) || '—';
    const g = m.get(k) ?? { key: k, count: 0, total: 0 };
    g.count++; g.total = r2(g.total + value(i));
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

/** Período: AAAA-MM-DD a AAAA-MM-DD (dias inteiros, UTC). Sem datas: mês atual. */
export function reportPeriod(from?: string, to?: string) {
  const ok = (s?: string) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (!ok(from) || !ok(to)) throw new BadRequestException('Datas no formato AAAA-MM-DD');
  const now = new Date();
  const start = from ? new Date(`${from}T00:00:00.000Z`) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = to ? new Date(`${to}T23:59:59.999Z`) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));
  if (start > end) throw new BadRequestException('A data inicial é depois da final');
  return { start, end, from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

/** Filtro de tipo: moto, carro (car) ou todos */
export function typeFilter(type?: string): { type?: 'moto' | 'car' } {
  if (!type || type === 'all') return {};
  if (type === 'moto' || type === 'car') return { type };
  throw new BadRequestException('Tipo inválido (use moto, car ou all)');
}

const vehicleName = (v: { brand: string; model: string; version?: string | null; year: number }) =>
  `${v.brand} ${v.model}${v.version ? ` ${v.version}` : ''} ${v.year}`.replace(/\s+/g, ' ').trim();

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Vendas do período: lista, totais e agrupados por vendedor, forma de pagamento e tipo de veículo */
  async sales(dealershipId: string, from?: string, to?: string, type?: string) {
    const p = reportPeriod(from, to);
    const t = typeFilter(type);
    const sales = await this.prisma.sale.findMany({
      where: { dealershipId, soldAt: { gte: p.start, lte: p.end }, status: { not: 'presale' }, ...(t.type ? { vehicle: { type: t.type } } : {}) },
      orderBy: { soldAt: 'asc' },
      select: {
        id: true, soldAt: true, contractNumber: true, price: true, cost: true, profit: true, commissionAmount: true, tradeInValue: true,
        paymentMethod: true, status: true,
        vehicle: { select: { id: true, type: true, brand: true, model: true, version: true, year: true, plate: true } },
        customer: { select: { name: true } },
        seller: { select: { name: true } },
      },
    });
    const ids = [...new Set(sales.map((s) => s.vehicle.id))];
    const exp = ids.length
      ? await this.prisma.vehicleExpense.groupBy({ by: ['vehicleId'], where: { vehicleId: { in: ids }, kind: 'expense', addToCost: true }, _sum: { amount: true } })
      : [];
    const expBy = new Map(exp.map((e) => [e.vehicleId, num(e._sum.amount)]));
    const rows = sales.map((s) => ({
      id: s.id, date: s.soldAt, contract: s.contractNumber, status: s.status,
      vehicle: vehicleName(s.vehicle), type: String(s.vehicle.type), plate: s.vehicle.plate,
      customer: s.customer?.name ?? '', seller: s.seller?.name ?? '', payment: s.paymentMethod ?? 'other',
      price: num(s.price), cost: num(s.cost), vehicleExpenses: expBy.get(s.vehicle.id) ?? 0,
      tradeIn: num(s.tradeInValue), commission: num(s.commissionAmount), profit: num(s.profit),
    }));
    const active = rows.filter((r) => r.status === 'active');
    const sum = (f: (r: (typeof rows)[number]) => number) => r2(active.reduce((t, r) => t + f(r), 0));
    return {
      period: { from: p.from, to: p.to },
      totals: {
        count: active.length, canceled: rows.length - active.length,
        revenue: sum((r) => r.price), cost: sum((r) => r.cost), vehicleExpenses: sum((r) => r.vehicleExpenses),
        commission: sum((r) => r.commission), profit: sum((r) => r.profit),
        averageTicket: active.length ? r2(sum((r) => r.price) / active.length) : 0,
      },
      bySeller: group(active, (r) => r.seller, (r) => r.price).map((g) => ({
        ...g, profit: r2(active.filter((r) => (r.seller || '—') === g.key).reduce((t, r) => t + r.profit, 0)),
        commission: r2(active.filter((r) => (r.seller || '—') === g.key).reduce((t, r) => t + r.commission, 0)),
      })),
      byPayment: group(active, (r) => r.payment, (r) => r.price),
      byType: group(active, (r) => r.type, (r) => r.price),
      rows,
    };
  }

  /** Promissórias: recebido e vencendo no período, em aberto e vencidas hoje, e quem mais atrasa */
  async promissory(dealershipId: string, from?: string, to?: string, type?: string) {
    const p = reportPeriod(from, to);
    const t = typeFilter(type);
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    const notes = await this.prisma.promissoryNote.findMany({
      where: { dealershipId, sale: { status: 'active', ...(t.type ? { vehicle: { type: t.type } } : {}) } },
      select: {
        id: true, amount: true, dueDate: true, paid: true, paidAt: true, installmentNumber: true, totalInstallments: true,
        customer: { select: { id: true, name: true, phone: true } },
        sale: { select: { contractNumber: true, vehicle: { select: { brand: true, model: true, version: true, year: true, plate: true } } } },
      },
    });
    const inP = (d: Date | null) => !!d && d >= p.start && d <= p.end;
    const received = notes.filter((n) => n.paid && inP(n.paidAt));
    const dueInPeriod = notes.filter((n) => inP(n.dueDate));
    const open = notes.filter((n) => !n.paid);
    const overdue = open.filter((n) => n.dueDate < today);
    const late = received.filter((n) => daysBetween(n.dueDate, n.paidAt!) > 0);
    const total = (l: typeof notes) => r2(l.reduce((t, n) => t + num(n.amount), 0));

    // Vencidas por cliente (cobrança)
    const byCustomer = new Map<string, { customer: string; phone: string | null; count: number; amount: number; oldestDue: Date; vehicles: Set<string> }>();
    for (const n of overdue) {
      const g = byCustomer.get(n.customer.id) ?? { customer: n.customer.name, phone: n.customer.phone, count: 0, amount: 0, oldestDue: n.dueDate, vehicles: new Set<string>() };
      g.count++; g.amount = r2(g.amount + num(n.amount));
      if (n.dueDate < g.oldestDue) g.oldestDue = n.dueDate;
      g.vehicles.add(`${vehicleName(n.sale.vehicle)}${n.sale.vehicle.plate ? ` (${n.sale.vehicle.plate})` : ''}`);
      byCustomer.set(n.customer.id, g);
    }
    // Quem mais atrasa (todas as parcelas pagas com data)
    const lateBy = new Map<string, { customer: string; paid: number; late: number; days: number; max: number }>();
    for (const n of notes) {
      if (!n.paid || !n.paidAt) continue;
      const d = daysBetween(n.dueDate, n.paidAt);
      const g = lateBy.get(n.customer.id) ?? { customer: n.customer.name, paid: 0, late: 0, days: 0, max: 0 };
      g.paid++;
      if (d > 0) { g.late++; g.days += d; g.max = Math.max(g.max, d); }
      lateBy.set(n.customer.id, g);
    }
    return {
      period: { from: p.from, to: p.to },
      totals: {
        received: total(received), receivedCount: received.length,
        receivedLate: total(late), receivedLateCount: late.length,
        dueInPeriod: total(dueInPeriod), dueInPeriodCount: dueInPeriod.length,
        dueInPeriodPaid: total(dueInPeriod.filter((n) => n.paid)),
        open: total(open), openCount: open.length,
        overdue: total(overdue), overdueCount: overdue.length, overdueCustomers: byCustomer.size,
      },
      overdueByCustomer: [...byCustomer.values()]
        .map((g) => ({ customer: g.customer, phone: g.phone, count: g.count, amount: g.amount, oldestDue: g.oldestDue, daysOverdue: daysBetween(g.oldestDue, today), vehicles: [...g.vehicles].join(', ') }))
        .sort((a, b) => b.amount - a.amount),
      latePayers: [...lateBy.values()].filter((g) => g.late > 0)
        .map((g) => ({ customer: g.customer, paid: g.paid, late: g.late, avgDays: Math.round(g.days / g.late), maxDays: g.max }))
        .sort((a, b) => b.late - a.late || b.avgDays - a.avgDays).slice(0, 50),
      received: received.sort((a, b) => a.paidAt!.getTime() - b.paidAt!.getTime()).map((n) => ({
        paidAt: n.paidAt, dueDate: n.dueDate, daysLate: Math.max(0, daysBetween(n.dueDate, n.paidAt!)), customer: n.customer.name,
        installment: `${n.installmentNumber}/${n.totalInstallments}`, vehicle: vehicleName(n.sale.vehicle), plate: n.sale.vehicle.plate, amount: num(n.amount),
      })),
    };
  }

  /** Estoque hoje: valor investido, dias parado e gastos por veículo */
  async stock(dealershipId: string, type?: string) {
    const today = new Date();
    const t = typeFilter(type);
    const vehicles = await this.prisma.vehicle.findMany({
      where: { dealershipId, status: { in: ['available', 'reserved'] }, ...(t.type ? { type: t.type } : {}) },
      select: {
        id: true, type: true, brand: true, model: true, version: true, year: true, plate: true, status: true, cost: true, price: true, createdAt: true,
        acquisition: { select: { entryDate: true, ownershipType: true } },
        expenses: { where: { kind: 'expense' }, select: { amount: true, addToCost: true } },
      },
    });
    const rows = vehicles.map((v) => {
      const entry = v.acquisition?.entryDate ?? v.createdAt;
      const expenses = r2(v.expenses.filter((e) => e.addToCost).reduce((t, e) => t + num(e.amount), 0));
      const cost = num(v.cost), price = num(v.price);
      return {
        id: v.id, vehicle: vehicleName(v), type: String(v.type), plate: v.plate, status: String(v.status),
        consigned: v.acquisition?.ownershipType === 'consigned',
        entryDate: entry, days: Math.max(0, daysBetween(entry, today)),
        // Sem preço de venda cadastrado não há lucro esperado (senão o custo inteiro entra como prejuízo)
        cost, expenses, invested: r2(cost + expenses), price, expectedProfit: price > 0 ? r2(price - cost - expenses) : null,
      };
    }).sort((a, b) => b.days - a.days);
    const sum = (f: (r: (typeof rows)[number]) => number) => r2(rows.reduce((t, r) => t + f(r), 0));
    const bucket = (d: number) => (d <= 30 ? 'Até 30 dias' : d <= 60 ? '31 a 60 dias' : d <= 90 ? '61 a 90 dias' : d <= 180 ? '91 a 180 dias' : 'Mais de 180 dias');
    const order = ['Até 30 dias', '31 a 60 dias', '61 a 90 dias', '91 a 180 dias', 'Mais de 180 dias'];
    return {
      totals: {
        count: rows.length, motos: rows.filter((r) => r.type === 'moto').length, cars: rows.filter((r) => r.type !== 'moto').length,
        cost: sum((r) => r.cost), expenses: sum((r) => r.expenses), invested: sum((r) => r.invested), price: sum((r) => r.price),
        expectedProfit: sum((r) => r.expectedProfit ?? 0),
        withoutPrice: rows.filter((r) => r.price <= 0).length,
        investedWithoutPrice: sum((r) => (r.price > 0 ? 0 : r.invested)),
        averageDays: rows.length ? Math.round(rows.reduce((t, r) => t + r.days, 0) / rows.length) : 0,
      },
      byAge: order.map((k) => { const l = rows.filter((r) => bucket(r.days) === k); return { key: k, count: l.length, total: r2(l.reduce((t, r) => t + r.invested, 0)) }; }),
      rows,
    };
  }

  /** Financeiro do período: entradas e saídas por categoria, pago e a pagar */
  async financial(dealershipId: string, from?: string, to?: string) {
    const p = reportPeriod(from, to);
    const tx = await this.prisma.financialTransaction.findMany({
      where: { dealershipId, date: { gte: p.start, lte: p.end } },
      orderBy: { date: 'asc' },
      select: { id: true, date: true, type: true, category: true, description: true, amount: true, paid: true, vehicle: { select: { brand: true, model: true, version: true, year: true, plate: true } } },
    });
    const rows = tx.map((t) => ({
      id: t.id, date: t.date, type: String(t.type), category: t.category, description: t.description ?? '',
      vehicle: t.vehicle ? `${vehicleName(t.vehicle)}${t.vehicle.plate ? ` (${t.vehicle.plate})` : ''}` : '', amount: num(t.amount), paid: t.paid,
    }));
    const rev = rows.filter((r) => r.type === 'revenue'), exp = rows.filter((r) => r.type === 'expense');
    const sum = (l: typeof rows) => r2(l.reduce((t, r) => t + r.amount, 0));
    return {
      period: { from: p.from, to: p.to },
      totals: {
        revenue: sum(rev), expense: sum(exp), balance: r2(sum(rev) - sum(exp)),
        revenuePending: sum(rev.filter((r) => !r.paid)), expensePending: sum(exp.filter((r) => !r.paid)),
      },
      revenueByCategory: group(rev, (r) => r.category, (r) => r.amount),
      expenseByCategory: group(exp, (r) => r.category, (r) => r.amount),
      rows,
    };
  }
}
