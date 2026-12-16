import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { QueryCustomerDto } from './dto/query-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { AuthenticatedUser } from '../auth/types/jwt-payload.type';

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dealershipId: string, dto: CreateCustomerDto, user?: AuthenticatedUser) {
    return this.prisma.customer.create({
      data: {
        dealershipId,
        createdById: user?.userId,
        name: dto.name,
        document: dto.document,
        rg: dto.rg,
        phone: dto.phone,
        altContactName: dto.altContactName?.trim() || undefined,
        altPhone: dto.altPhone ? dto.altPhone.replace(/\D/g, '') || undefined : undefined,
        email: dto.email,
        address: dto.address,
        birthDate: dto.birthDate ? new Date(dto.birthDate) : undefined,
        gender: dto.gender,
        howMet: dto.howMet,
        tags: dto.tags,
        notes: dto.notes,
      },
    });
  }

  async findAll(dealershipId: string, query: QueryCustomerDto, user?: AuthenticatedUser) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const where: any = {
      dealershipId,
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
              { phone: { contains: query.search, mode: 'insensitive' } },
              { document: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    if (user?.role === 'seller') where.AND = [{ OR: [{ createdById: user.userId }, { leads: { some: { assignedSellerId: user.userId } } }, { sales: { some: { sellerId: user.userId } } }] }];

    const [items, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.customer.count({ where }),
    ]);

    return { items, total, page, pageSize };
  }

  async findOne(dealershipId: string, id: string, user?: AuthenticatedUser) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, dealershipId, ...(user?.role === 'seller' ? { OR: [{ createdById: user.userId }, { leads: { some: { assignedSellerId: user.userId } } }, { sales: { some: { sellerId: user.userId } } }] } : {}) },
      include: {
        leads: { where: { ...(user?.role==='seller'?{assignedSellerId:user.userId}:{}) }, orderBy: { createdAt: 'desc' }, take: 5 },
        sales: { where: { ...(user?.role==='seller'?{sellerId:user.userId}:{}) }, orderBy: { soldAt: 'desc' }, take: 5 },
      },
    });

    if (!customer) throw new NotFoundException('Cliente não encontrado');
    return customer;
  }

  /**
   * Histórico do cliente com a revenda: compras (com promissórias e trocas), reservas e atendimentos do CRM.
   * Vendedor vê só o que é dele (mesma regra de findOne) e nunca custo/lucro.
   */
  async history(dealershipId: string, id: string, user?: AuthenticatedUser) {
    await this.findOne(dealershipId, id, user);
    const seller = user?.role === 'seller' ? user.userId : null;
    const vehicleSel = { id: true, type: true, brand: true, model: true, version: true, year: true, color: true, plate: true } as const;
    const [sales, reservations, leads] = await Promise.all([
      this.prisma.sale.findMany({
        where: { dealershipId, customerId: id, ...(seller ? { sellerId: seller } : {}) },
        orderBy: { soldAt: 'desc' },
        select: {
          id: true, soldAt: true, price: true, paymentMethod: true, contractNumber: true, status: true, canceledAt: true, cancelReason: true,
          tradeInValue: true, warrantyDays: true,
          vehicle: { select: vehicleSel },
          seller: { select: { id: true, name: true } },
          tradeIns: { select: vehicleSel },
          payments: { select: { method: true, amount: true } },
        },
      }),
      this.prisma.vehicleReservation.findMany({
        where: { dealershipId, customerId: id, ...(seller ? { sellerId: seller } : {}) },
        orderBy: { createdAt: 'desc' },
        select: { id: true, createdAt: true, status: true, deposit: true, expiresAt: true, closedAt: true, vehicle: { select: vehicleSel } },
      }),
      this.prisma.lead.findMany({
        where: { dealershipId, customerId: id, ...(seller ? { assignedSellerId: seller } : {}) },
        orderBy: { createdAt: 'desc' },
        select: { id: true, createdAt: true, stage: true, source: true, lostReason: true, closedAt: true, vehicle: { select: vehicleSel } },
      }),
    ]);
    const notes = sales.length
      ? await this.prisma.promissoryNote.findMany({
          where: { dealershipId, customerId: id, saleId: { in: sales.map((x) => x.id) } },
          select: { saleId: true, amount: true, dueDate: true, paid: true, paidAt: true },
        })
      : [];
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const num = (v: unknown) => Number(v ?? 0);
    // Dias entre duas datas (contando o dia do calendário, sem a hora)
    const dayNum = (d: Date) => Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 864e5);
    const daysBetween = (from: Date, to: Date) => dayNum(to) - dayNum(from);
    const allLate: number[] = []; let paidWithDate = 0;
    const salesOut = sales.map((x) => {
      const ns = notes.filter((n) => n.saleId === x.id);
      const open = ns.filter((n) => !n.paid);
      const overdue = open.filter((n) => n.dueDate < today);
      const next = open.map((n) => n.dueDate).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
      // Atraso: cada parcela paga com data → dias depois do vencimento
      const paidDated = ns.filter((n) => n.paid && n.paidAt);
      const late = paidDated.map((n) => daysBetween(n.dueDate, n.paidAt!)).filter((d) => d > 0);
      if (x.status !== 'canceled') { allLate.push(...late); paidWithDate += paidDated.length; }
      const expectedEnd = ns.length ? new Date(Math.max(...ns.map((n) => n.dueDate.getTime()))) : null;
      const allPaid = ns.length > 0 && open.length === 0;
      const paidOffAt = allPaid && paidDated.length === ns.length ? new Date(Math.max(...ns.map((n) => n.paidAt!.getTime()))) : null;
      const oldestOverdue = overdue.map((n) => n.dueDate).sort((a, b) => a.getTime() - b.getTime())[0];
      return {
        ...x, price: num(x.price), tradeInValue: num(x.tradeInValue),
        payments: x.payments.map((p) => ({ method: p.method, amount: num(p.amount) })),
        promissory: ns.length ? {
          total: ns.length, paid: ns.length - open.length,
          openAmount: open.reduce((t, n) => t + num(n.amount), 0),
          overdueCount: overdue.length, overdueAmount: overdue.reduce((t, n) => t + num(n.amount), 0),
          nextDue: next,
          lateCount: late.length,
          maxDaysLate: late.length ? Math.max(...late) : 0,
          avgDaysLate: late.length ? Math.round(late.reduce((t, d) => t + d, 0) / late.length) : 0,
          paidWithoutDate: ns.filter((n) => n.paid && !n.paidAt).length,
          expectedEnd,
          paidOffAt,
          // Quitou depois do previsto: quantos dias além da última parcela
          payoffDelayDays: paidOffAt && expectedEnd ? Math.max(0, daysBetween(expectedEnd, paidOffAt)) : null,
          // Ainda em aberto: há quantos dias está atrasada a parcela mais antiga
          currentDaysOverdue: oldestOverdue ? daysBetween(oldestOverdue, today) : 0,
        } : null,
      };
    });
    const active = salesOut.filter((x) => x.status !== 'canceled');
    return {
      summary: {
        purchases: active.length,
        totalSpent: active.reduce((t, x) => t + x.price, 0),
        firstPurchase: active.length ? active[active.length - 1].soldAt : null,
        lastPurchase: active.length ? active[0].soldAt : null,
        openPromissory: active.reduce((t, x) => t + (x.promissory?.openAmount ?? 0), 0),
        overduePromissory: active.reduce((t, x) => t + (x.promissory?.overdueAmount ?? 0), 0),
        // Pontualidade nas promissórias (parcelas pagas com data)
        paidNotes: paidWithDate,
        lateNotes: allLate.length,
        maxDaysLate: allLate.length ? Math.max(...allLate) : 0,
        avgDaysLate: allLate.length ? Math.round(allLate.reduce((t, d) => t + d, 0) / allLate.length) : 0,
      },
      sales: salesOut,
      reservations: reservations.map((r) => ({ ...r, deposit: num(r.deposit) })),
      leads,
    };
  }

  async update(dealershipId: string, id: string, dto: UpdateCustomerDto, user?: AuthenticatedUser) {
    await this.findOne(dealershipId, id, user);
    // Recado vazio apaga; telefone do recado guardado só com números
    const data = {
      ...dto,
      ...(dto.altContactName !== undefined ? { altContactName: dto.altContactName.trim() || null } : {}),
      ...(dto.altPhone !== undefined ? { altPhone: dto.altPhone.replace(/\D/g, '') || null } : {}),
    };
    return this.prisma.customer.update({ where: { id }, data });
  }

  async remove(dealershipId: string, id: string) {
    await this.findOne(dealershipId, id);
    await this.prisma.customer.delete({ where: { id } });
    return { success: true };
  }
}
