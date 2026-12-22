import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

const plateKey = (p?: string | null) => String(p ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Tela "Gastos dos carros": gastos lançados nos veículos do sistema + histórico da planilha */
@Injectable()
export class VehicleCostsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Gastos lançados nos veículos (Lançamentos), por período, agrupados por veículo */
  async expenses(dealershipId: string, q: { from?: string; to?: string; search?: string }) {
    const date: { gte?: Date; lte?: Date } = {};
    if (q.from) date.gte = new Date(`${q.from}T00:00:00Z`);
    if (q.to) date.lte = new Date(`${q.to}T23:59:59Z`);
    const items = await this.prisma.vehicleExpense.findMany({
      where: { dealershipId, kind: 'expense', ...(q.from || q.to ? { date } : {}) },
      include: { vehicle: { select: { id: true, brand: true, model: true, version: true, year: true, plate: true, type: true, status: true } } },
      orderBy: [{ date: 'asc' }],
    });
    const s = (q.search ?? '').trim().toLowerCase();
    const sk = plateKey(q.search);
    const groups = new Map<string, { vehicle: (typeof items)[number]['vehicle']; items: { id: string; date: Date; description: string; supplier: string | null; orderNumber: string | null; amount: number; status: string }[]; total: number }>();
    for (const e of items) {
      const v = e.vehicle;
      if (s && !(`${v.brand} ${v.model} ${v.version ?? ''}`.toLowerCase().includes(s) || (sk.length >= 3 && plateKey(v.plate).includes(sk)) || e.description.toLowerCase().includes(s) || (e.orderNumber ?? '').toLowerCase().includes(s))) continue;
      const g = groups.get(v.id) ?? { vehicle: v, items: [], total: 0 };
      g.items.push({ id: e.id, date: e.date, description: e.description, supplier: e.supplier, orderNumber: e.orderNumber, amount: Number(e.amount), status: e.status });
      g.total = Math.round((g.total + Number(e.amount)) * 100) / 100;
      groups.set(v.id, g);
    }
    const vehicles = [...groups.values()].sort((a, b) => b.total - a.total);
    return { vehicles, total: Math.round(vehicles.reduce((t, g) => t + g.total, 0) * 100) / 100 };
  }

  /** Veículos da loja para lançar gasto (busca por placa ou modelo) */
  async vehicles(dealershipId: string, search?: string) {
    const items = await this.prisma.vehicle.findMany({
      where: { dealershipId },
      select: { id: true, brand: true, model: true, version: true, year: true, plate: true, type: true, status: true },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 2000,
    });
    const s = (search ?? '').trim().toLowerCase();
    const sk = plateKey(search);
    return items.filter((v) => !s || `${v.brand} ${v.model} ${v.version ?? ''}`.toLowerCase().includes(s) || (sk.length >= 3 && plateKey(v.plate).includes(sk))).slice(0, 50);
  }

  /** Histórico da planilha (cada entrada de carro) */
  async archive(dealershipId: string, q: { search?: string; group?: string }) {
    const rows = await this.prisma.vehicleCostSheet.findMany({
      where: { dealershipId, ...(q.group ? { group: q.group } : {}) },
      orderBy: { position: 'asc' },
    });
    const s = (q.search ?? '').trim().toLowerCase();
    const sk = plateKey(q.search);
    const sheets = rows
      .filter((r) => !s || r.title.toLowerCase().includes(s) || (sk.length >= 3 && plateKey(r.plate).includes(sk))
        || (r.items as { desc: string }[]).some((i) => i.desc.toLowerCase().includes(s)))
      .map((r) => ({ id: r.id, group: r.group, title: r.title, plate: r.plate, items: r.items as { date: string | null; desc: string; amount: number }[], total: Number(r.total) }));
    const groups = [...new Set(rows.map((r) => r.group))];
    return { sheets, groups, total: Math.round(sheets.reduce((t, x) => t + x.total, 0) * 100) / 100 };
  }
}
