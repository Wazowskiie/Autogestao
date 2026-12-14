import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PgWorkshopSource, SourceWorkOrder, WorkshopSource } from './workshop.source';
import { recomputeProfitForVehicle } from '../sales/sale-profit';

const r2 = (v: number) => Math.round(v * 100) / 100;
/** ABC-1D23, abc1d23 e ABC 1D23 viram ABC1D23 */
export const normalizePlate = (p?: string | null) => (p ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const EVERY_MS = 10 * 60 * 1000;
const LOOKBACK_DAYS = 120;

/** Itens da OS que viram custo da moto: peças pelo custo, serviços (mecânico ou parceiro) pelo valor da OS */
export function workOrderLines(wo: SourceWorkOrder) {
  const lines: { kind: 'part' | 'service'; description: string; amount: number }[] = [];
  for (const p of wo.parts) {
    if (p.status === 'cancelled' || p.status === 'returned' || p.unitCost == null) continue;
    const qty = p.consumedQuantity > 0 ? p.consumedQuantity : p.quantity;
    const amount = r2(p.unitCost * qty);
    if (amount > 0) lines.push({ kind: 'part', description: `Peça: ${p.description}${qty !== 1 ? ` (${qty}×)` : ''}`, amount });
  }
  for (const s of wo.services) {
    if (s.status === 'cancelled' || !(s.total > 0)) continue;
    lines.push({ kind: 'service', description: `Serviço: ${s.description}`, amount: r2(s.total) });
  }
  if ((wo.mechanicAmount ?? 0) > 0) lines.push({ kind: 'service', description: 'Mão de obra (mecânico)', amount: r2(wo.mechanicAmount!) });
  return lines;
}

/**
 * Integração com o sistema da oficina. A cada 10 minutos lê, só para consulta, os caixas fechados e as OS
 * concluídas, e grava na loja configurada (OFICINA_LOJA):
 * - caixa fechado → registro travado, mostrado no Fechamento;
 * - OS de moto do estoque (pela placa) → lançamentos de despesa da moto, que entram no custo dela.
 * - motos/carros (no estoque e vendidos, com o comprador) → lista na oficina, para escolher na Nova OS.
 * OS cancelada depois → os lançamentos dela são desfeitos.
 */
@Injectable()
export class WorkshopService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Oficina');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  lastSyncAt: Date | null = null;
  lastError: string | null = null;
  /** Trocável nos testes */
  sourceFactory: () => WorkshopSource | null = () =>
    process.env.OFICINA_DATABASE_URL ? new PgWorkshopSource(process.env.OFICINA_DATABASE_URL) : null;

  constructor(private readonly prisma: PrismaService) {}

  private get slug() { return process.env.OFICINA_LOJA?.trim() || null; }
  get siteUrl() { return process.env.OFICINA_SITE_URL?.trim() || null; }

  onModuleInit() {
    if (!process.env.OFICINA_DATABASE_URL || !this.slug) return;
    const tick = () => { this.sync().catch(() => undefined); };
    setTimeout(tick, 15_000).unref();
    this.timer = setInterval(tick, EVERY_MS);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** A integração vale só para a loja configurada */
  async isEnabledFor(dealershipId: string) {
    if (!this.slug) return false;
    const d = await this.prisma.dealership.findUnique({ where: { id: dealershipId }, select: { slug: true } });
    return d?.slug === this.slug;
  }

  async status(dealershipId: string) {
    const enabled = await this.isEnabledFor(dealershipId);
    if (!enabled) return { enabled: false };
    return { enabled: true, siteUrl: this.siteUrl, connected: !!process.env.OFICINA_DATABASE_URL, lastSyncAt: this.lastSyncAt, lastError: this.lastError };
  }

  async syncFor(dealershipId: string) {
    if (!(await this.isEnabledFor(dealershipId))) throw new BadRequestException('A integração com a oficina não está ligada para esta loja.');
    const busy = this.running;
    const r = await this.sync();
    if ('skipped' in r && r.skipped) {
      throw new BadRequestException(busy ? 'A oficina já está sendo lida agora. Tente de novo em alguns segundos.' : 'A ligação com o banco da oficina ainda não foi configurada no servidor (OFICINA_DATABASE_URL).');
    }
    return r;
  }

  async sync() {
    if (this.running) return { skipped: true };
    const source = this.sourceFactory();
    if (!source || !this.slug) return { skipped: true };
    this.running = true;
    try {
      const shop = await this.prisma.dealership.findUnique({ where: { slug: this.slug }, select: { id: true } });
      if (!shop) throw new Error(`Loja "${this.slug}" não encontrada (OFICINA_LOJA)`);
      const closings = await this.importClosings(shop.id, source);
      const orders = await this.importWorkOrders(shop.id, source);
      const stock = await this.pushStock(shop.id, source);
      this.lastSyncAt = new Date();
      this.lastError = null;
      return { closings, ...orders, stock };
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
      this.log.error(`Falha ao ler a oficina: ${this.lastError}`);
      throw e;
    } finally {
      this.running = false;
      await source.close().catch(() => undefined);
    }
  }

  /** Manda para a oficina as motos/carros da loja (no estoque e vendidos, com o comprador), para escolher na Nova OS */
  private async pushStock(dealershipId: string, source: WorkshopSource) {
    if (!source.pushStock) return null;
    const vehicles = await this.prisma.vehicle.findMany({
      where: { dealershipId },
      select: {
        id: true, type: true, brand: true, model: true, version: true, year: true, color: true, plate: true, km: true, chassis: true, status: true,
        sales: { where: { status: 'active' }, orderBy: { soldAt: 'desc' }, take: 1, select: { customer: { select: { name: true, phone: true, document: true } } } },
      },
      orderBy: [{ brand: 'asc' }, { model: 'asc' }],
    });
    try {
      return await source.pushStock(vehicles.map(({ sales, ...v }) => ({
        ...v, type: String(v.type), status: String(v.status),
        ...(v.status === 'sold' && sales[0]?.customer
          ? { customerName: sales[0].customer.name, customerPhone: sales[0].customer.phone, customerDocument: sales[0].customer.document }
          : { customerName: null, customerPhone: null, customerDocument: null }),
      })));
    } catch (e) {
      // Sem a função no banco da oficina, o resto da leitura continua valendo
      this.log.warn(`Estoque não enviado para a oficina: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }

  private async importClosings(dealershipId: string, source: WorkshopSource) {
    const sessions = await source.closedSessions(LOOKBACK_DAYS);
    if (!sessions.length) return 0;
    const res = await this.prisma.workshopCashClosing.createMany({
      skipDuplicates: true,
      data: sessions.map((s) => ({
        dealershipId, externalId: s.id, openedByName: s.openedByName, openedAt: s.openedAt, closedByName: s.closedByName, closedAt: s.closedAt,
        openingAmount: s.openingAmount, expectedAmount: s.expectedAmount, countedAmount: s.countedAmount, differenceAmount: s.differenceAmount,
        differenceReason: s.differenceReason, notes: s.notes, counts: s.counts as unknown as Prisma.InputJsonValue,
      })),
    });
    return res.count;
  }

  private async importWorkOrders(dealershipId: string, source: WorkshopSource) {
    const orders = await source.workOrders(LOOKBACK_DAYS);
    if (!orders.length) return { workOrders: 0, reverted: 0 };
    const known = new Map((await this.prisma.workshopWorkOrder.findMany({
      where: { dealershipId, externalId: { in: orders.map((o) => o.id) } }, select: { id: true, externalId: true, expenseIds: true, revertedAt: true },
    })).map((w) => [w.externalId, w]));
    const vehicles = await this.prisma.vehicle.findMany({ where: { dealershipId, plate: { not: null } }, select: { id: true, plate: true, brand: true, model: true, year: true, color: true, createdAt: true }, orderBy: { createdAt: 'desc' } });
    const byPlate = new Map<string, (typeof vehicles)[number]>();
    for (const v of vehicles) { const k = normalizePlate(v.plate); if (k && !byPlate.has(k)) byPlate.set(k, v); }

    let imported = 0, reverted = 0;
    for (const wo of orders) {
      const prev = known.get(wo.id);
      // OS cancelada depois de importada: desfaz os lançamentos da moto
      if (wo.status === 'cancelled') {
        if (prev && !prev.revertedAt) { await this.revert(dealershipId, prev.id, (prev.expenseIds as string[] | null) ?? []); reverted++; }
        continue;
      }
      if (prev) continue;
      const vehicle = byPlate.get(normalizePlate(wo.plate));
      if (!vehicle) continue; // moto de cliente de fora: fica só na oficina
      const lines = workOrderLines(wo);
      const code = wo.code ?? 'OS';
      const date = wo.finishedAt ?? new Date();
      const label = [vehicle.brand, vehicle.model, vehicle.color, vehicle.year, vehicle.plate].filter(Boolean).join(' ').toUpperCase();
      await this.prisma.$transaction(async (tx) => {
        const expenseIds: string[] = [];
        for (const l of lines) {
          const t = await tx.financialTransaction.create({
            data: { dealershipId, vehicleId: vehicle.id, type: 'expense', category: 'Oficina', amount: l.amount, date, description: `${code} · ${l.description} - ${label}`, paid: true, paidAt: date },
          });
          const e = await tx.vehicleExpense.create({
            data: { dealershipId, vehicleId: vehicle.id, kind: 'expense', date, description: `${code} · ${l.description}`, supplier: 'Oficina', requester: code,
              amount: l.amount, status: 'paid', addToCost: true, financialTransactionId: t.id, createdByName: 'Oficina (automático)' },
          });
          expenseIds.push(e.id);
        }
        await tx.workshopWorkOrder.create({
          data: { dealershipId, externalId: wo.id, code: wo.code, vehicleId: vehicle.id, plate: wo.plate, finishedAt: wo.finishedAt,
            total: r2(lines.reduce((t, l) => t + l.amount, 0)), lines: lines as unknown as Prisma.InputJsonValue, expenseIds },
        });
        // OS de moto já vendida (ex.: voltou para um ajuste): o lucro da venda é recalculado
        await recomputeProfitForVehicle(tx, vehicle.id);
      });
      imported++;
    }
    return { workOrders: imported, reverted };
  }

  private async revert(dealershipId: string, workOrderId: string, expenseIds: string[]) {
    await this.prisma.$transaction(async (tx) => {
      const exps = await tx.vehicleExpense.findMany({ where: { id: { in: expenseIds }, dealershipId }, select: { id: true, financialTransactionId: true } });
      await tx.vehicleExpense.deleteMany({ where: { id: { in: exps.map((e) => e.id) } } });
      const txIds = exps.map((e) => e.financialTransactionId).filter((x): x is string => !!x);
      if (txIds.length) await tx.financialTransaction.deleteMany({ where: { id: { in: txIds }, dealershipId } });
      const wo = await tx.workshopWorkOrder.update({ where: { id: workOrderId }, data: { revertedAt: new Date() } });
      // OS cancelada: o lucro da venda da moto volta a não contar esses gastos
      if (wo.vehicleId) await recomputeProfitForVehicle(tx, wo.vehicleId);
    });
  }
}
