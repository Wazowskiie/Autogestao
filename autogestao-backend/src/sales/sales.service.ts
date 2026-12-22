import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSaleDto, EXPENSE_CATEGORY, ReplaceSaleDto, SaleExpenseKind, TRADE_IN_DEBT_NAMES } from './dto/create-sale.dto';
import { hatTricksBySeller } from './hat-trick';
import { commissionBase, commissionFrom, recomputeSaleProfit, vehicleCostsTotal } from './sale-profit';
import { QuerySaleDto } from './dto/query-sale.dto';
import { AuthenticatedUser } from '../auth/types/jwt-payload.type';
import { Prisma } from '../generated/prisma/client';
import { periodRange } from '../common/period';
import { scanWishesForVehicle } from '../crm/crm-helpers';
import { isSeller, saleForSeller } from '../common/seller-view';
import { CancelSaleDto, ChecklistKey, SaleExpenseDto, UpdateChecklistDto, UpdateCommissionDto, UpdateFinancingDto, UpdateSaleExpenseDto, UpdateWarrantyDto } from './dto/sale-extras.dto';

const SALE_INCLUDE = {
  // foto de capa para o cabeçalho da venda
  vehicle: {
    include: {
      photos: { orderBy: { order: 'asc' as const }, take: 1 },
      // Gastos lançados na moto (oficina, peças...) que entram no lucro da venda
      expenses: {
        where: { kind: 'expense', addToCost: true },
        orderBy: { date: 'asc' as const },
        select: { id: true, date: true, description: true, supplier: true, amount: true, status: true, createdByName: true },
      },
    },
  },
  customer: true,
  seller: { select: { id: true, name: true } },
  // Veículos que entraram como parte do pagamento
  tradeIns: { select: { id: true, type: true, brand: true, model: true, version: true, year: true, manufactureYear: true, plate: true, color: true, chassis: true, renavam: true, km: true, fuel: true, engineCc: true, cost: true, tradeInValue: true, tradeInDebts: true, status: true, createdAt: true } },
  // Formas de pagamento (PIX, dinheiro, cartão...)
  payments: { orderBy: { createdAt: 'asc' } },
  expenses: { orderBy: { date: 'asc' } },
} as const;

// Nome de cada forma de pagamento (aparece no Financeiro)
const PAYMENT_NAMES: Record<string, string> = {
  pix: 'PIX', cash: 'Dinheiro', transfer: 'Transferência', card_credit: 'Cartão de crédito',
  card_debit: 'Cartão de débito', financing: 'Financiamento', consortium: 'Consórcio', promissory: 'Promissórias',
  down_rest: 'Restante de entrada',
  deposit: 'Sinal (reserva)',
};

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Formas em que o dinheiro ainda vai entrar depois (ficam "pendentes" no Financeiro)
const RECEIVED_LATER = ['financing', 'consortium', 'promissory', 'down_rest'];

/**
 * Qual comissão do vendedor vale na venda: financiada (financiamento ou consórcio),
 * promissórias, ou à vista (o resto: dinheiro, PIX, cartão, transferência, troca).
 * Se a venda mistura, vale nesta ordem: financiada, promissórias, à vista.
 */
export type CommissionKind = 'financing' | 'promissory' | 'cash';
const FINANCING_METHODS = ['financing', 'consortium'];

export function commissionKind(methods: (string | null | undefined)[]): CommissionKind {
  if (methods.some((m) => m === 'financing' || m === 'consortium')) return 'financing';
  if (methods.includes('promissory')) return 'promissory';
  return 'cash';
}
export function commissionRateFor(
  seller: { commissionRate: number | null; commissionRatePromissory?: number | null; commissionRateFinancing?: number | null },
  kind: CommissionKind,
) {
  const base = seller.commissionRate ?? 0;
  if (kind === 'financing') return seller.commissionRateFinancing ?? base;
  if (kind === 'promissory') return seller.commissionRatePromissory ?? base;
  return base;
}

export { parseCommissionRules, commissionRateByRules } from './commission-rules';
export type { CommissionRules } from './commission-rules';
import { parseCommissionRules, commissionRateByRules } from './commission-rules';

const round2 = (n: number) => Math.round(n * 100) / 100;
const DAY = 24 * 60 * 60 * 1000;
// Prazo legal para o comprador transferir o veículo (CTB art. 123)
const TRANSFER_DEADLINE_DAYS = 30;
const CHECKLIST_LABELS: Record<ChecklistKey, string> = {
  atpv: 'ATPV-e assinado', communication: 'Comunicação de venda', transfer: 'Transferência concluída',
  keys: 'Chave reserva entregue', manual: 'Manual entregue', documents: 'Documentos entregues',
};
type Checklist = Partial<Record<ChecklistKey, { done: boolean; at: string | null }>>;

// "abc-1d23" -> "ABC1D23"
function normalizePlate(plate?: string | null) {
  if (!plate) return null;
  const p = plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return p || null;
}

// Lê "AAAA-MM-DD" e guarda ao meio-dia UTC (a data não "volta um dia" no Brasil)
function parseDateOnly(value?: string) {
  if (!value) return new Date();
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return new Date(value);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

@Injectable()
export class SalesService {
  constructor(private readonly prisma: PrismaService) {}

  private async generateContractNumber(dealershipId: string): Promise<string> {
    const year = new Date().getFullYear();
    // Pega o maior número do ano (contar as vendas repetiria número depois de excluir alguma)
    const used = await this.prisma.sale.findMany({
      where: { dealershipId, contractNumber: { startsWith: `${year}/` } },
      select: { contractNumber: true },
    });
    const max = used.reduce((m, s) => Math.max(m, Number(s.contractNumber?.split('/')[1]) || 0), 0);
    return `${year}/${String(max + 1).padStart(4, '0')}`;
  }

  /** Tudo o que o contrato e as promissórias precisam, numa chamada só */
  async documents(dealershipId: string, id: string, actor?: AuthenticatedUser) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, dealershipId, ...(actor?.role === 'seller' ? { sellerId: actor.userId } : {}) },
      include: {
        vehicle: { include: { photos: { orderBy: { order: 'asc' }, take: 6 } } },
        customer: true,
        seller: { select: { name: true } },
        payments: { orderBy: { createdAt: 'asc' } },
        tradeIns: {
          select: { brand: true, model: true, version: true, year: true, manufactureYear: true, color: true, plate: true, chassis: true, renavam: true, km: true, cost: true, tradeInValue: true, tradeInDebts: true },
        },
        promissoryNotes: { orderBy: { installmentNumber: 'asc' } },
      },
    });
    if (!sale) throw new NotFoundException('Venda não encontrada');

    // Vendas antigas sem número de contrato ganham um agora
    let contractNumber = sale.contractNumber;
    if (!contractNumber) {
      contractNumber = await this.generateContractNumber(dealershipId);
      await this.prisma.sale.update({ where: { id }, data: { contractNumber } });
    }

    const d = await this.prisma.dealership.findUniqueOrThrow({ where: { id: dealershipId } });
    const restTx = sale.payments.filter((p) => p.method === 'down_rest' && p.financialTransactionId).map((p) => p.financialTransactionId!);
    const paidRest = new Set(restTx.length
      ? (await this.prisma.financialTransaction.findMany({ where: { id: { in: restTx }, dealershipId, paid: true }, select: { id: true } })).map((t) => t.id)
      : []);
    const v = sale.vehicle;
    return {
      id: sale.id,
      contractNumber,
      soldAt: sale.soldAt,
      // Hora do registro da venda (vendas antigas não têm)
      createdAt: sale.createdAt,
      price: Number(sale.price),
      // Taxa de alienação (venda com promissórias): promissória própria
      alienationFee: Number(sale.alienationFee),
      alienationDueDate: sale.alienationDueDate,
      alienationPaid: !!(await this.prisma.financialTransaction.findFirst({ where: { saleId: sale.id, category: 'Taxa de alienação', paid: true }, select: { id: true } })),
      notes: sale.notes,
      transferInfo: sale.transferInfo,
      seller: sale.seller.name,
      status: sale.status,
      canceledAt: sale.canceledAt,
      cancelReason: sale.cancelReason,
      refundAmount: Number(sale.refundAmount),
      warrantyDays: sale.warrantyDays,
      warrantyCoverage: sale.warrantyCoverage,
      checklist: (sale.deliveryChecklist ?? {}) as Record<string, { done: boolean; at: string | null }>,
      dealership: {
        name: d.name, cnpj: d.cnpj, phone: d.phone, logoUrl: d.logoUrl, primaryColor: d.primaryColor,
        street: d.focusNfeLogradouro, number: d.focusNfeNumero, district: d.focusNfeBairro, zip: d.focusNfeCep,
        city: d.focusNfeMunicipio || d.city, state: d.focusNfeUf || d.state,
      },
      customer: {
        name: sale.customer.name, document: sale.customer.document, rg: sale.customer.rg, phone: sale.customer.phone,
        email: sale.customer.email, address: sale.customer.address,
      },
      vehicle: {
        type: v.type, brand: v.brand, model: v.model, version: v.version, year: v.year, manufactureYear: v.manufactureYear,
        color: v.color, plate: v.plate, chassis: v.chassis, renavam: v.renavam, km: v.km, fuel: v.fuel,
        engineCc: v.engineCc, ipvaPaid: v.ipvaPaid, hasSpareKey: v.hasSpareKey, hasManual: v.hasManual,
        photos: v.photos.map((ph) => ph.url),
      },
      payments: sale.payments.map((p) => ({
        method: p.method, amount: Number(p.amount), installments: p.installments, notes: p.notes, bank: p.bank,
        installmentAmount: p.installmentAmount != null ? Number(p.installmentAmount) : null,
        paymentDate: p.paymentDate,
        // Restante de entrada: já recebido? (sai "PAGA" na promissória)
        ...(p.method === 'down_rest' ? { paid: paidRest.has(p.financialTransactionId ?? '') } : {}),
      })),
      // value = quanto foi abatido na venda; evaluation = avaliação cheia; debts = débitos descontados
      tradeIns: sale.tradeIns.map(({ cost, tradeInValue, tradeInDebts, ...t }) => ({
        ...t,
        value: Number(tradeInValue ?? cost),
        evaluation: Number(cost),
        debts: (Array.isArray(tradeInDebts) ? tradeInDebts : []) as { kind: string; label: string; description: string | null; amount: number }[],
      })),
      promissoryNotes: sale.promissoryNotes.map((n) => ({
        id: n.id, number: n.installmentNumber, total: n.totalInstallments, amount: Number(n.amount),
        dueDate: n.dueDate, paid: n.paid, paidAt: n.paidAt,
      })),
    };
  }

  async create(dealershipId: string, userId: string, dto: CreateSaleDto, actor?: AuthenticatedUser) {
    // Venda nova: id de veículo da troca só vale na edição
    for (const t of dto.tradeIns ?? []) delete t.id;
    return this.saveSale(dealershipId, userId, dto, actor);
  }

  /**
   * Edição completa (dono/administrador): refaz a venda com os dados novos, mantendo o número do contrato.
   * Pagamentos, despesas e lançamentos são refeitos; veículos da troca são atualizados no lugar.
   * Fica como estava: sinal da reserva, comissão já paga e débitos da troca já pagos.
   */
  async replace(dealershipId: string, id: string, userId: string, dto: ReplaceSaleDto, actor?: AuthenticatedUser) {
    return this.saveSale(dealershipId, userId, dto, actor, id);
  }

  /**
   * mode 'confirm': a pré-venda vira venda (refaz com os dados guardados e gera financeiro, comissão e estoque da troca).
   * Pré-venda: a venda fica com status 'presale' e a moto 'presale'. As promissórias e o contrato saem (para assinar),
   * mas nada entra no Financeiro, na comissão, no faturamento nem nas listas de promissórias até a confirmação.
   */
  private async saveSale(dealershipId: string, userId: string, dto: ReplaceSaleDto, actor?: AuthenticatedUser, editId?: string, mode?: 'confirm') {
    if(actor?.role==='seller' && dto.sellerId && dto.sellerId!==userId) throw new ForbiddenException('Vendedor pode registrar vendas somente para si');
    const existing = editId
      ? await this.prisma.sale.findFirst({
          where: { id: editId, dealershipId },
          include: {
            tradeIns: { select: { id: true, status: true, brand: true, model: true, cost: true, price: true } },
            promissoryNotes: { select: { paid: true } },
          },
        })
      : null;
    if (editId) {
      if (!existing) throw new NotFoundException('Venda não encontrada');
      if (existing.status !== 'active' && existing.status !== 'presale') throw new BadRequestException('Venda cancelada não pode ser editada.');
      if (mode === 'confirm' && existing.status !== 'presale') throw new BadRequestException('Esta venda já foi confirmada.');
      if (existing.promissoryNotes.some((n) => n.paid)) {
        throw new BadRequestException('Esta venda já tem promissória paga. Estorne o pagamento das parcelas antes de editar.');
      }
      const soldTrade = existing.tradeIns.find((t) => t.status === 'sold');
      if (soldTrade) throw new BadRequestException(`Não é possível editar: o veículo da troca (${soldTrade.brand} ${soldTrade.model}) já foi vendido.`);
      const tradeIds = new Set(existing.tradeIns.map((t) => t.id));
      if ((dto.tradeIns ?? []).some((t) => t.id && !tradeIds.has(t.id))) throw new BadRequestException('Veículo da troca não pertence a esta venda.');
    }
    // Venda nova: vendedor sempre registra pré-venda; dono/admin escolhe (a tela manda presale: true por padrão)
    const presale = mode === 'confirm' ? false : existing ? existing.status === 'presale' : isSeller(actor) || dto.presale === true;
    // Veículo da troca: chassi, renavam e em nome de quem está o documento (obrigatórios nos novos)
    (dto.tradeIns ?? []).forEach((t, i) => {
      if (t.id) return;
      const n = (dto.tradeIns?.length ?? 0) > 1 ? ` ${i + 1}` : '';
      if (!t.chassis?.trim()) throw new BadRequestException(`Informe o chassi do veículo da troca${n}.`);
      if (!t.renavam?.replace(/\D/g, '')) throw new BadRequestException(`Informe o renavam do veículo da troca${n}.`);
      if (!t.documentOwnerName?.trim()) throw new BadRequestException(`Informe em nome de quem está o documento do veículo da troca${n}.`);
    });
    const seller=await this.prisma.user.findFirst({where:{id:dto.sellerId??userId,dealershipId,active:true},select:{id:true,name:true,commissionRate:true,commissionRatePromissory:true,commissionRateFinancing:true}});
    if(!seller) throw new NotFoundException('Vendedor não encontrado');
    const vehicle = await this.prisma.vehicle.findFirst({
      where: { id: dto.vehicleId, dealershipId },
    });
    if (!vehicle) throw new NotFoundException('Veículo não encontrado');
    if (vehicle.status === 'sold' && vehicle.id !== existing?.vehicleId) throw new BadRequestException('Este veículo já foi vendido');
    if (vehicle.status === 'presale' && vehicle.id !== existing?.vehicleId) throw new BadRequestException('Este veículo já está em pré-venda.');
    // O vendedor não vê nem informa o custo: vale sempre o custo cadastrado no veículo
    // e a comissão segue o percentual do cadastro (o vendedor não define a própria comissão).
    // Despesas da venda mexem no Financeiro: também ficam com o dono/admin
    // Vendedor: custo vem do cadastro e a comissão é a automática. Das despesas, só indicação e promoção do mês
    if (isSeller(actor)) {
      dto.cost = Number(vehicle.cost); dto.commissionAmount = undefined;
      dto.expenses = (dto.expenses ?? []).filter((e) => e.kind === 'referral' || e.kind === 'promo');
    }

    // Na edição, vale a reserva que já virou esta venda (o sinal continua nela)
    const reservation =
      (existing
        ? await this.prisma.vehicleReservation.findFirst({
            where: { dealershipId, saleId: existing.id, vehicleId: dto.vehicleId },
            include: { customer: { select: { id: true, name: true } } },
          })
        : null) ??
      (await this.prisma.vehicleReservation.findFirst({
        where: { dealershipId, vehicleId: dto.vehicleId, status: 'active' },
        include: { customer: { select: { id: true, name: true } } },
      }));
    if (reservation && reservation.customerId !== dto.customerId) {
      throw new BadRequestException(`Este veículo está reservado para ${reservation.customer.name}. Cancele a reserva antes de vender para outro cliente.`);
    }

    const customer = await this.prisma.customer.findFirst({
      where: { id: dto.customerId, dealershipId, ...(actor?.role==='seller'?{OR:[{createdById:userId},{leads:{some:{assignedSellerId:userId}}},{sales:{some:{sellerId:userId}}},{reservations:{some:{vehicleId:dto.vehicleId,status:'active'}}}]}:{}) },
    });
    if (!customer) throw new NotFoundException('Cliente não encontrado');

    // Débitos (multas, IPVA...) são descontados da avaliação: o cliente recebe só o que sobra
    const tradeIns = (dto.tradeIns ?? []).map((t, i) => {
      const evaluation = round2(Number(t.value));
      const debts = (t.debts ?? []).map((d) => ({
        kind: d.kind, label: TRADE_IN_DEBT_NAMES[d.kind], description: d.description?.trim() || null, amount: round2(Number(d.amount)),
      }));
      const debtsTotal = round2(debts.reduce((sum, d) => sum + d.amount, 0));
      const credit = round2(evaluation - debtsTotal);
      if (credit < 0.01) {
        throw new BadRequestException(`Os débitos do veículo da troca${(dto.tradeIns?.length ?? 0) > 1 ? ` ${i + 1}` : ''} são iguais ou maiores que a avaliação.`);
      }
      return { ...t, evaluation, debts, credit };
    });
    const tradeInValue = round2(tradeIns.reduce((sum, t) => sum + t.credit, 0));
    if (tradeInValue > dto.price) {
      throw new BadRequestException('O valor dos veículos na troca é maior que o preço da venda.');
    }

    // Formas de pagamento: somadas com a troca, precisam fechar o preço
    const payments = (dto.payments ?? []).map((p) => {
      const amount = round2(Number(p.amount));
      const isCard = p.method === 'card_credit' || p.method === 'card_debit';
      const feePercent = isCard && p.feePercent ? Number(p.feePercent) : null;
      const isFinancing = p.method === 'financing' || p.method === 'consortium';
      const financingStatus = isFinancing ? p.financingStatus ?? 'analysis' : null;
      return {
        method: p.method,
        amount,
        installments: p.method === 'card_credit' ? p.installments ?? 1 : null,
        installmentAmount: p.method === 'card_credit' && p.installmentAmount ? round2(Number(p.installmentAmount)) : null,
        paymentDate: p.paymentDate ? parseDateOnly(p.paymentDate) : null,
        feePercent,
        feeAmount: feePercent ? round2((amount * feePercent) / 100) : 0,
        notes: p.notes?.trim() || null,
        bank: isFinancing ? p.bank?.trim() || null : null,
        financingStatus,
        returnAmount: isFinancing && p.returnAmount ? round2(Number(p.returnAmount)) : 0,
        // Ficha já paga: data em que o banco depositou (sem data = dia da venda)
        receivedAt: financingStatus === 'paid' && p.receivedAt ? parseDateOnly(p.receivedAt) : null,
      };
    });
    // Sinal da reserva: precisa entrar como forma de pagamento (já está no caixa)
    const depositLines = payments.filter((p) => p.method === 'deposit');
    if (depositLines.length > 1) throw new BadRequestException('Use só uma linha de sinal por venda.');
    const reservedDeposit = reservation ? round2(Number(reservation.deposit)) : 0;
    if (depositLines.length && reservedDeposit <= 0) {
      throw new BadRequestException('Não há sinal de reserva para este veículo. Use outra forma de pagamento.');
    }
    if (reservedDeposit > 0) {
      if (!depositLines.length) throw new BadRequestException(`Inclua o sinal de ${brl(reservedDeposit)} pago na reserva nas formas de pagamento.`);
      if (Math.abs(depositLines[0].amount - reservedDeposit) >= 0.01) {
        throw new BadRequestException(`O sinal pago na reserva foi de ${brl(reservedDeposit)}. Use esse valor na linha do sinal.`);
      }
    }
    if (payments.some((p) => p.method === 'down_rest' && !p.paymentDate)) {
      throw new BadRequestException('Informe o vencimento do restante de entrada.');
    }
    if (payments.filter((p) => p.method === 'promissory').length > 1) {
      throw new BadRequestException('Use só uma linha de promissórias por venda.');
    }

    // Entrada mínima da loja (vale para vendas com promissória)
    const promissory = payments.find((p) => p.method === 'promissory');
    if (promissory && dto.price > 0) {
      const shop = await this.prisma.dealership.findUnique({ where: { id: dealershipId }, select: { minDownPaymentPercent: true } });
      const minPct = shop?.minDownPaymentPercent != null ? Number(shop.minDownPaymentPercent) : 0;
      const entry = round2(dto.price - promissory.amount);
      const required = round2((dto.price * minPct) / 100);
      if (minPct > 0 && entry + 0.009 < required) {
        const manager = !actor || actor.role === 'owner' || actor.role === 'admin';
        if (!manager) {
          throw new ForbiddenException(
            `A entrada (${brl(entry)}) está abaixo do mínimo de ${minPct}% (${brl(required)}). Faltam ${brl(round2(required - entry))}. Só o dono ou o administrador pode liberar esta venda.`,
          );
        }
        if (!dto.allowBelowMinDownPayment) {
          throw new BadRequestException(`A entrada está abaixo do mínimo de ${minPct}% (${brl(required)}). Confirme a liberação para continuar.`);
        }
      }
    }
    if (payments.length) {
      const paid = round2(payments.reduce((sum, p) => sum + p.amount, 0) + tradeInValue);
      const diff = round2(dto.price - paid);
      if (Math.abs(diff) >= 0.01) {
        throw new BadRequestException(
          diff > 0
            ? `O pagamento não fecha o preço da venda: faltam ${diff.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.`
            : `O pagamento passa do preço da venda em ${(-diff).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.`,
        );
      }
    }
    const feesTotal = round2(payments.reduce((sum, p) => sum + p.feeAmount, 0));
    const paymentMethod =
      payments.length === 0 ? dto.paymentMethod : payments.length === 1 ? payments[0].method : 'mixed';

    // Despesas da venda e comissão do vendedor também saem do lucro; o retorno do banco entra
    const expenses = (dto.expenses ?? []).map((e) => ({
      description: e.description.trim(), amount: round2(Number(e.amount)),
      date: e.date ? parseDateOnly(e.date) : null, paid: e.paid ?? true, kind: (e.kind ?? 'other') as SaleExpenseKind,
    }));
    const expensesTotal = round2(expenses.reduce((t, e) => t + e.amount, 0));
    // Percentual conforme a forma de pagamento (à vista, promissórias ou financiada).
    // Se a loja definiu a comissão para todos, vale a regra da loja; senão, a do cadastro do vendedor.
    const kind = commissionKind(payments.length ? payments.map((p) => p.method) : [dto.paymentMethod]);
    const shopRules = parseCommissionRules((await this.prisma.dealership.findUnique({ where: { id: dealershipId }, select: { commissionRules: true } }))?.commissionRules);
    const downPercent = promissory && dto.price > 0 ? ((dto.price - promissory.amount) / dto.price) * 100 : 100;
    const commissionRate = shopRules ? commissionRateByRules(shopRules, kind, downPercent) : commissionRateFor(seller, kind);
    // Comissão já paga ao vendedor não muda na edição
    const keepCommission = !!existing?.commissionPaidAt;
    // Gastos lançados na moto (oficina, peças...) saem do lucro e da base da comissão
    const vehicleCosts = await vehicleCostsTotal(this.prisma, dto.vehicleId);
    // Comissão = % (conforme a forma de pagamento) sobre o lucro do veículo: venda − custo − gastos
    const commissionAmount = keepCommission
      ? round2(Number(existing!.commissionAmount))
      : dto.commissionAmount != null
        ? round2(Number(dto.commissionAmount))
        : commissionFrom(commissionBase(dto.price, dto.cost, vehicleCosts), commissionRate);
    // Taxa de alienação: só em venda com promissórias. Vira uma promissória própria, fora do preço do veículo
    const alienationFee = promissory ? round2(Number(dto.alienationFee ?? 0)) : 0;
    if (alienationFee > 0 && !dto.alienationDueDate) throw new BadRequestException('Informe o vencimento da promissória da taxa de alienação.');
    const alienationDueDate = alienationFee > 0 ? parseDateOnly(dto.alienationDueDate) : null;
    const returnsTotal = round2(payments.reduce((t, p) => t + p.returnAmount, 0));

    const profit = round2(dto.price - dto.cost - vehicleCosts - feesTotal - expensesTotal - commissionAmount + returnsTotal);
    const margin = dto.cost > 0 ? (profit / dto.cost) * 100 : 0;
    const soldAt = parseDateOnly(dto.soldAt);
    const contractNumber = existing?.contractNumber ?? (await this.generateContractNumber(dealershipId));
    const customerFirstName = customer.name.split(' ')[0];

    // Débitos da troca já pagos pela loja: continuam como estão na edição
    let paidDebtTxs: { id: string; vehicleId: string | null; amount: Prisma.Decimal; description: string | null }[] = [];
    // Promissória da alienação já recebida: continua como está na edição
    const paidAlienation = existing
      ? await this.prisma.financialTransaction.findFirst({ where: { saleId: existing.id, category: 'Taxa de alienação', paid: true }, select: { id: true, amount: true } })
      : null;
    if (paidAlienation && Math.abs(Number(paidAlienation.amount) - alienationFee) >= 0.01) {
      throw new BadRequestException(`A taxa de alienação (${brl(Number(paidAlienation.amount))}) já foi recebida. Ela não pode mudar de valor nem sair da venda.`);
    }

    const sale = await this.prisma.$transaction(async (tx) => {
      const saleData = {
        vehicleId: dto.vehicleId,
        customerId: dto.customerId,
        sellerId: dto.sellerId ?? (existing ? existing.sellerId : userId),
        price: dto.price,
        cost: dto.cost,
        profit,
        margin,
        tradeInValue,
        paymentMethod,
        notes: dto.notes,
        soldAt,
        alienationFee,
        alienationDueDate,
        warrantyDays: dto.warrantyDays ?? null,
        warrantyCoverage: dto.warrantyCoverage?.trim() || null,
        transferInfo: dto.transferInfo?.trim() || null,
        ...(keepCommission ? {} : { commissionRate: dto.commissionAmount != null ? null : commissionRate, commissionAmount }),
        status: presale ? 'presale' : 'active',
        ...(mode === 'confirm' ? { confirmedAt: new Date(), confirmedById: userId, presaleData: Prisma.DbNull } : {}),
      };
      // Pré-venda: nada vai para o Financeiro (as chamadas abaixo viram "não faz nada")
      const ftx = presale
        ? ({ create: async () => ({ id: null as unknown as string }), updateMany: async () => ({ count: 0 }) } as unknown as typeof tx.financialTransaction)
        : tx.financialTransaction;

      let created;
      if (existing) {
        // Desfaz o que a venda gerou, menos o que precisa continuar (sinal, comissão paga, débitos pagos)
        paidDebtTxs = await tx.financialTransaction.findMany({
          where: { saleId: existing.id, category: 'Débitos de veículo da troca', paid: true },
          select: { id: true, vehicleId: true, amount: true, description: true },
        });
        const movable = [reservation?.financialTransactionId, keepCommission ? existing.commissionTransactionId : null]
          .filter((x): x is string => !!x);
        const keepIds = [...movable, ...paidDebtTxs.map((t) => t.id), ...(paidAlienation ? [paidAlienation.id] : [])];
        await tx.salePayment.deleteMany({ where: { saleId: existing.id } });
        await tx.saleExpense.deleteMany({ where: { saleId: existing.id } });
        await tx.financialTransaction.deleteMany({ where: { saleId: existing.id, id: { notIn: keepIds } } });
        if (dto.keepPromissoryNotes) {
          await tx.promissoryNote.updateMany({ where: { saleId: existing.id }, data: { customerId: dto.customerId } });
        } else {
          await tx.promissoryNote.deleteMany({ where: { saleId: existing.id } });
        }
        const keptTrades = new Set(tradeIns.map((t) => t.id).filter(Boolean));
        const removedTrades = existing.tradeIns.filter((t) => !keptTrades.has(t.id)).map((t) => t.id);
        if (removedTrades.length) await tx.vehicle.deleteMany({ where: { id: { in: removedTrades } } });
        if (existing.vehicleId !== dto.vehicleId) {
          await tx.vehicle.update({ where: { id: existing.vehicleId }, data: { status: 'available' } });
          if (movable.length) await tx.financialTransaction.updateMany({ where: { id: { in: movable } }, data: { vehicleId: dto.vehicleId } });
        }
        created = await tx.sale.update({
          where: { id: existing.id },
          data: { ...saleData, ...(mode === 'confirm' ? {} : { editedAt: new Date(), editedById: userId }), ...(keepCommission ? {} : { commissionTransactionId: null }) },
        });
      } else {
        created = await tx.sale.create({ data: { dealershipId, contractNumber, ...saleData } });
      }

      await tx.vehicle.update({
        where: { id: dto.vehicleId },
        // Km informado na venda atualiza o cadastro da moto (o contrato usa ele)
        data: { status: presale ? 'presale' : 'sold', ...(dto.vehicleKm != null ? { km: dto.vehicleKm } : {}) },
      });

      const saleLabel = `Venda ${contractNumber}: ${vehicle.brand} ${vehicle.model} ${vehicle.year} — ${customer.name}`;

      if (payments.length === 0) {
        // Venda sem formas detalhadas: uma receita com o valor cheio (como antes)
        await ftx.create({
          data: {
            dealershipId, saleId: created.id, vehicleId: dto.vehicleId,
            type: 'revenue', category: 'Venda de veículo', amount: dto.price, date: soldAt,
            description: saleLabel,
          },
        });
      } else {
        // Uma receita para cada forma de pagamento, para o fechamento do mês por PIX, dinheiro, cartão...
        for (const p of payments) {
          const name = PAYMENT_NAMES[p.method] ?? p.method;
          let financialTransactionId: string | null = null;
          let returnTransactionId: string | null = null;

          if (p.method === 'deposit' && reservation) {
            // O sinal já entrou no caixa na reserva: só passa a fazer parte da venda
            if (reservation.financialTransactionId) {
              await ftx.updateMany({
                where: { id: reservation.financialTransactionId, dealershipId },
                data: { saleId: created.id, category: 'Venda de veículo - Sinal', description: `${saleLabel} (sinal pago na reserva)` },
              });
              financialTransactionId = reservation.financialTransactionId;
            }
          } else {
            const financingPaid = p.financingStatus === 'paid';
            const later = RECEIVED_LATER.includes(p.method) && !financingPaid;
            // Data informada na forma de pagamento (PIX, dinheiro, cartão...) vale no Financeiro; financiamento usa a do depósito
            const payDate = p.paymentDate && !FINANCING_METHODS.includes(p.method) ? p.paymentDate : soldAt;
            const depositedAt = financingPaid ? p.receivedAt ?? soldAt : payDate;
            const t = await ftx.create({
              data: {
                dealershipId, saleId: created.id, vehicleId: dto.vehicleId,
                type: 'revenue', category: `Venda de veículo - ${name}`,
                // Restante de entrada: a receber no vencimento combinado
                amount: p.amount, date: payDate,
                paid: !later, paidAt: later ? null : depositedAt,
                description: `${saleLabel} (${name}${p.bank ? ` - ${p.bank}` : ''}${p.installments && p.installments > 1 ? ` em ${p.installments}x` : ''})`,
              },
            });
            financialTransactionId = t.id;
            if (p.returnAmount > 0) {
              const r = await ftx.create({
                data: {
                  dealershipId, saleId: created.id, vehicleId: dto.vehicleId,
                  type: 'revenue', category: 'Retorno de financiamento', amount: p.returnAmount, date: soldAt,
                  paid: financingPaid, paidAt: financingPaid ? depositedAt : null,
                  description: `Retorno ${p.bank ?? 'do banco'} — venda ${contractNumber}`,
                },
              });
              returnTransactionId = r.id;
            }
          }

          await tx.salePayment.create({
            data: {
              dealershipId, saleId: created.id, ...p,
              receivedAt: p.financingStatus === 'paid' ? p.receivedAt ?? soldAt : null,
              financialTransactionId, returnTransactionId,
            },
          });

          // Taxa da maquininha vira uma despesa
          if (p.feeAmount > 0) {
            await ftx.create({
              data: {
                dealershipId, saleId: created.id, vehicleId: dto.vehicleId,
                type: 'expense', category: 'Taxa de cartão',
                amount: p.feeAmount, date: soldAt, paidAt: soldAt,
                description: `Taxa ${p.feePercent}% (${PAYMENT_NAMES[p.method]}) — venda ${contractNumber}`,
              },
            });
          }
        }

        // A parte paga com veículo também conta como receita da venda
        if (tradeInValue > 0) {
          await ftx.create({
            data: {
              dealershipId, saleId: created.id, vehicleId: dto.vehicleId,
              type: 'revenue', category: 'Venda de veículo - Troca', amount: tradeInValue, date: soldAt, paidAt: soldAt,
              description: `${saleLabel} (veículo na troca)`,
            },
          });
        }
      }

      // Taxa de alienação: promissória própria, fica a receber até o vencimento (fora do preço do veículo)
      if (alienationFee > 0 && !paidAlienation) {
        await ftx.create({
          data: {
            dealershipId, saleId: created.id, vehicleId: dto.vehicleId,
            type: 'revenue', category: 'Taxa de alienação', amount: alienationFee, date: alienationDueDate ?? soldAt,
            paid: false, paidAt: null,
            description: `Taxa de alienação (promissória) — venda ${contractNumber} (${customer.name})`,
          },
        });
      }

      // Despesas da venda
      for (const e of expenses) {
        const date = e.date ?? soldAt;
        const t = await ftx.create({
          data: {
            dealershipId, saleId: created.id, vehicleId: dto.vehicleId,
            type: 'expense', category: EXPENSE_CATEGORY[e.kind], amount: e.amount, date,
            paid: e.paid, paidAt: e.paid ? date : null, description: `${e.kind === 'referral' ? `Indicação de ${e.description}` : e.description} — venda ${contractNumber}`,
          },
        });
        await tx.saleExpense.create({
          data: { dealershipId, saleId: created.id, description: e.description, amount: e.amount, date, paid: e.paid, kind: e.kind, financialTransactionId: t.id },
        });
      }

      // Comissão do vendedor: fica a pagar no Financeiro (a já paga continua como está)
      if (commissionAmount > 0 && !keepCommission && !presale) {
        const t = await ftx.create({
          data: {
            dealershipId, saleId: created.id, vehicleId: dto.vehicleId,
            type: 'expense', category: 'Comissão de vendedor', amount: commissionAmount, date: soldAt, paid: false,
            description: `Comissão de ${seller.name} — venda ${contractNumber}`,
          },
        });
        await tx.sale.update({ where: { id: created.id }, data: { commissionTransactionId: t.id } });
      }

      // CRM: o lead deste cliente vai para "Ganhos" ligado à venda (só na venda nova)
      const lead = existing ? null : dto.leadId
        ? await tx.lead.findFirst({ where: { id: dto.leadId, dealershipId } })
        : await tx.lead.findFirst({
            where: { dealershipId, customerId: dto.customerId, archivedAt: null, saleId: null, stage: { in: ['new', 'contacted', 'negotiating'] }, OR: [{ vehicleId: dto.vehicleId }, { vehicleId: null }] },
            orderBy: { updatedAt: 'desc' },
          });
      if (!existing && dto.leadId && (!lead || lead.customerId !== dto.customerId)) throw new BadRequestException('Este lead não é do cliente da venda.');
      if (lead && !lead.saleId) {
        await tx.lead.update({
          where: { id: lead.id },
          data: { saleId: created.id, vehicleId: dto.vehicleId, stage: 'won', closedAt: new Date(), lostReason: null, nextActionDate: null, nextActionNote: null },
        });
        await tx.crmTask.updateMany({ where: { leadId: lead.id, status: 'open' }, data: { status: 'canceled' } });
        await tx.crmActivity.create({
          data: { dealershipId, leadId: lead.id, userId, kind: 'sale', content: `Venda ${contractNumber} registrada: lead marcado como ganho`, metadata: { saleId: created.id } },
        });
      }

      // A reserva vira venda
      if (reservation && reservation.status === 'active') {
        await tx.vehicleReservation.update({
          where: { id: reservation.id },
          data: { status: 'converted', saleId: created.id, closedAt: new Date() },
        });
      }

      // Cada veículo da troca: entra no estoque e vira uma despesa de "Estoque".
      // Assim o saldo do financeiro mostra só o dinheiro que entrou de verdade
      // (preço da venda − valor pago pelos veículos da troca).
      for (const t of tradeIns) {
        const oldTrade = t.id ? existing?.tradeIns.find((x) => x.id === t.id) : undefined;
        const opt = <T,>(v: T | undefined, f: (x: T) => unknown) => (v === undefined ? undefined : f(v));
        const tradeVehicle = oldTrade
          ? await tx.vehicle.update({
              where: { id: oldTrade.id },
              data: {
                type: t.type,
                brand: t.brand.trim(),
                model: t.model.trim(),
                version: t.version?.trim() || null,
                year: t.year,
                manufactureYear: opt(t.manufactureYear, (x) => x ?? null) as number | null | undefined,
                km: t.km ?? 0,
                color: t.color?.trim() || null,
                plate: normalizePlate(t.plate),
                chassis: opt(t.chassis, (x) => x?.trim().toUpperCase() || null) as string | null | undefined,
                renavam: opt(t.renavam, (x) => x?.replace(/\D/g, '') || null) as string | null | undefined,
                fuel: opt(t.fuel, (x) => x?.trim() || null) as string | null | undefined,
                engineCc: opt(t.engineCc, (x) => x ?? null) as number | null | undefined,
                cost: t.evaluation,
                // Preço de venda ainda igual ao custo antigo = não foi ajustado: acompanha a nova avaliação
                ...(Number(oldTrade.price) === Number(oldTrade.cost) ? { price: t.evaluation } : {}),
                tradeInValue: t.credit,
                tradeInDebts: t.debts.length ? t.debts : Prisma.DbNull,
                documentOwnerName: opt(t.documentOwnerName, (x) => x?.trim() || null) as string | null | undefined,
                tradeInNotes: opt(t.notes, (x) => x?.trim() || null) as string | null | undefined,
              },
            })
          : await tx.vehicle.create({
          data: {
            dealershipId,
            createdById: userId,
            tradeInSaleId: created.id,
            type: t.type,
            // Na pré-venda o veículo da troca fica reservado até confirmar
            status: presale ? 'reserved' : 'available',
            brand: t.brand.trim(),
            model: t.model.trim(),
            version: t.version?.trim() || null,
            year: t.year,
            manufactureYear: t.manufactureYear ?? null,
            km: t.km ?? 0,
            color: t.color?.trim() || null,
            plate: normalizePlate(t.plate),
            chassis: t.chassis?.trim().toUpperCase() || null,
            renavam: t.renavam?.replace(/\D/g, '') || null,
            fuel: t.fuel?.trim() || null,
            engineCc: t.engineCc ?? null,
            // Custo = avaliação cheia (crédito dado ao cliente + débitos que a loja quita)
            cost: t.evaluation,
            // Preço de venda começa igual ao custo; a revenda ajusta depois no Estoque
            price: t.evaluation,
            tradeInValue: t.credit,
            tradeInDebts: t.debts.length ? t.debts : Prisma.DbNull,
            documentOwnerName: t.documentOwnerName?.trim() || null,
            tradeInNotes: t.notes?.trim() || null,
            description: `Entrou na troca da venda ${contractNumber} (cliente ${customerFirstName}).`
              + (t.debts.length ? ` Avaliação ${brl(t.evaluation)} com débitos de ${t.debts.map((d) => `${d.label} ${brl(d.amount)}`).join(', ')} descontados: abatido na venda ${brl(t.credit)}.` : ''),
            optionals: [],
          },
        });
        const tradeName = `${tradeVehicle.brand} ${tradeVehicle.model} ${tradeVehicle.year}${tradeVehicle.plate ? ` (${tradeVehicle.plate})` : ''}`;

        await ftx.create({
          data: {
            dealershipId,
            saleId: created.id,
            vehicleId: tradeVehicle.id,
            type: 'expense',
            category: 'Estoque',
            amount: t.credit,
            date: soldAt,
            description: `Troca na venda ${contractNumber}: ${tradeVehicle.brand} ${tradeVehicle.model} ${tradeVehicle.year}`,
          },
        });

        // Débitos descontados do cliente: a loja quita depois (fica a pagar no Financeiro).
        // Na edição, débito que a loja já pagou continua lançado e não é criado de novo.
        const paidPool = paidDebtTxs.filter((x) => x.vehicleId === tradeVehicle.id);
        for (const d of t.debts) {
          const paidIdx = paidPool.findIndex((x) => Math.abs(Number(x.amount) - d.amount) < 0.005 && (x.description ?? '').startsWith(d.label));
          if (paidIdx >= 0) { paidPool.splice(paidIdx, 1); continue; }
          await ftx.create({
            data: {
              dealershipId,
              saleId: created.id,
              vehicleId: tradeVehicle.id,
              type: 'expense',
              category: 'Débitos de veículo da troca',
              amount: d.amount,
              date: soldAt,
              paid: false,
              description: `${d.label}${d.description ? ` (${d.description})` : ''} — ${tradeName}, troca da venda ${contractNumber}`,
            },
          });
        }
      }

      // Confirmação: os veículos da troca entram de vez no estoque
      if (!presale) await tx.vehicle.updateMany({ where: { tradeInSaleId: created.id, status: 'reserved' }, data: { status: 'available' } });

      return created;
    });

    // Veículos da troca entraram no estoque: podem ser o que algum cliente procura
    const trades = await this.prisma.vehicle.findMany({ where: { tradeInSaleId: sale.id }, select: { id: true }, orderBy: { createdAt: 'asc' } });
    if (!presale) for (const t of trades) await scanWishesForVehicle(this.prisma, t.id).catch(() => 0);
    // Pré-venda: guarda os dados (com os veículos da troca já criados) para a confirmação refazer a venda
    if (presale) {
      const data = JSON.parse(JSON.stringify(dto)) as ReplaceSaleDto;
      const known = new Set((data.tradeIns ?? []).map((t) => t.id).filter(Boolean));
      const fresh = trades.map((t) => t.id).filter((id) => !known.has(id));
      for (const t of data.tradeIns ?? []) if (!t.id) t.id = fresh.shift();
      delete data.keepPromissoryNotes; delete data.presale;
      // A confirmação é feita pelo dono/admin: o vendedor (e a comissão) continua o da pré-venda
      data.sellerId = sale.sellerId;
      await this.prisma.sale.update({ where: { id: sale.id }, data: { presaleData: data as unknown as Prisma.InputJsonValue } });
    }

    const result = await this.prisma.sale.findUnique({ where: { id: sale.id }, include: SALE_INCLUDE });
    return isSeller(actor) ? saleForSeller(result) : result;
  }

  // =====================================================================
  // Depois da venda: despesas, financiamento, comissão, pós-venda, garantia e cancelamento
  // =====================================================================

  private async saleFor(dealershipId: string, id: string, actor?: AuthenticatedUser) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, dealershipId, ...(actor?.role === 'seller' ? { sellerId: actor.userId } : {}) },
    });
    if (!sale) throw new NotFoundException('Venda não encontrada');
    if (sale.status === 'canceled') throw new BadRequestException('Esta venda está cancelada.');
    return sale;
  }

  /** Lucro real = preço − custo − taxas de cartão − despesas da venda − comissão + retorno do banco */
  private async recomputeProfit(tx: Prisma.TransactionClient, saleId: string) {
    await recomputeSaleProfit(tx, saleId);
  }

  private label(sale: { contractNumber: string | null }) {
    return sale.contractNumber ? `venda ${sale.contractNumber}` : 'venda';
  }

  async addExpense(dealershipId: string, saleId: string, dto: SaleExpenseDto) {
    const sale = await this.saleFor(dealershipId, saleId);
    const amount = round2(Number(dto.amount));
    const date = dto.date ? parseDateOnly(dto.date) : new Date();
    const paid = dto.paid ?? true;
    await this.prisma.$transaction(async (tx) => {
      const t = await tx.financialTransaction.create({
        data: {
          dealershipId, saleId, vehicleId: sale.vehicleId, type: 'expense', category: EXPENSE_CATEGORY[dto.kind ?? 'other'],
          amount, date, paid, paidAt: paid ? date : null, description: `${dto.kind === 'referral' ? `Indicação de ${dto.description.trim()}` : dto.description.trim()} — ${this.label(sale)}`,
        },
      });
      await tx.saleExpense.create({ data: { dealershipId, saleId, description: dto.description.trim(), amount, date, paid, kind: dto.kind ?? 'other', financialTransactionId: t.id } });
      await this.recomputeProfit(tx, saleId);
    });
    return this.findOne(dealershipId, saleId);
  }

  async updateExpense(dealershipId: string, saleId: string, expenseId: string, dto: UpdateSaleExpenseDto) {
    await this.saleFor(dealershipId, saleId);
    const e = await this.prisma.saleExpense.findFirst({ where: { id: expenseId, saleId, dealershipId } });
    if (!e) throw new NotFoundException('Despesa não encontrada');
    if (dto.paid !== undefined) {
      await this.prisma.$transaction([
        this.prisma.saleExpense.update({ where: { id: e.id }, data: { paid: dto.paid } }),
        ...(e.financialTransactionId
          ? [this.prisma.financialTransaction.updateMany({ where: { id: e.financialTransactionId, dealershipId }, data: { paid: dto.paid, paidAt: dto.paid ? new Date() : null } })]
          : []),
      ]);
    }
    return this.findOne(dealershipId, saleId);
  }

  async removeExpense(dealershipId: string, saleId: string, expenseId: string) {
    await this.saleFor(dealershipId, saleId);
    const e = await this.prisma.saleExpense.findFirst({ where: { id: expenseId, saleId, dealershipId } });
    if (!e) throw new NotFoundException('Despesa não encontrada');
    await this.prisma.$transaction(async (tx) => {
      if (e.financialTransactionId) await tx.financialTransaction.deleteMany({ where: { id: e.financialTransactionId, dealershipId } });
      await tx.saleExpense.delete({ where: { id: e.id } });
      await this.recomputeProfit(tx, saleId);
    });
    return this.findOne(dealershipId, saleId);
  }

  /** Banco, situação da ficha, depósito e retorno do financiamento */
  async updateFinancing(dealershipId: string, saleId: string, paymentId: string, dto: UpdateFinancingDto) {
    const sale = await this.saleFor(dealershipId, saleId);
    const p = await this.prisma.salePayment.findFirst({ where: { id: paymentId, saleId, dealershipId } });
    if (!p) throw new NotFoundException('Forma de pagamento não encontrada');
    if (p.method !== 'financing' && p.method !== 'consortium') throw new BadRequestException('Esta forma de pagamento não é financiamento.');

    const status = dto.status ?? (p.financingStatus as string | null) ?? 'analysis';
    const bank = dto.bank !== undefined ? dto.bank.trim() || null : p.bank;
    const returnAmount = dto.returnAmount !== undefined ? round2(Number(dto.returnAmount)) : Number(p.returnAmount);
    const paid = status === 'paid';
    const receivedAt = paid ? (dto.receivedAt ? parseDateOnly(dto.receivedAt) : p.receivedAt ?? new Date()) : null;
    const name = PAYMENT_NAMES[p.method];

    await this.prisma.$transaction(async (tx) => {
      // Receita do financiamento: fica paga quando o banco deposita
      let revenueId = p.financialTransactionId;
      if (!revenueId) {
        const found = await tx.financialTransaction.findFirst({
          where: { dealershipId, saleId, type: 'revenue', category: `Venda de veículo - ${name}`, amount: p.amount },
        });
        revenueId = found?.id ?? null;
      }
      if (revenueId) {
        await tx.financialTransaction.updateMany({ where: { id: revenueId, dealershipId }, data: { paid, paidAt: receivedAt } });
      }

      // Retorno (comissão do banco para a loja)
      let returnId = p.returnTransactionId;
      if (returnAmount > 0) {
        const data = { amount: returnAmount, paid, paidAt: receivedAt, description: `Retorno ${bank ?? 'do banco'} — ${this.label(sale)}` };
        if (returnId) await tx.financialTransaction.updateMany({ where: { id: returnId, dealershipId }, data });
        else {
          const r = await tx.financialTransaction.create({
            data: { dealershipId, saleId, vehicleId: sale.vehicleId, type: 'revenue', category: 'Retorno de financiamento', date: sale.soldAt, ...data },
          });
          returnId = r.id;
        }
      } else if (returnId) {
        await tx.financialTransaction.deleteMany({ where: { id: returnId, dealershipId } });
        returnId = null;
      }

      await tx.salePayment.update({
        where: { id: p.id },
        data: { bank, financingStatus: status, receivedAt, returnAmount, financialTransactionId: revenueId, returnTransactionId: returnId },
      });
      await this.recomputeProfit(tx, saleId);
    });
    return this.findOne(dealershipId, saleId);
  }

  /** Comissão do vendedor nesta venda: valor e se já foi paga */
  async updateCommission(dealershipId: string, saleId: string, dto: UpdateCommissionDto) {
    const sale = await this.saleFor(dealershipId, saleId);
    const seller = await this.prisma.user.findUnique({ where: { id: sale.sellerId }, select: { name: true } });
    const amount = dto.amount !== undefined ? round2(Number(dto.amount)) : Number(sale.commissionAmount);
    const paid = dto.paid !== undefined ? dto.paid : !!sale.commissionPaidAt;
    const paidAt = paid ? sale.commissionPaidAt ?? new Date() : null;

    await this.prisma.$transaction(async (tx) => {
      let tId = sale.commissionTransactionId;
      if (amount > 0) {
        const data = { amount, paid, paidAt, description: `Comissão de ${seller?.name ?? 'vendedor'} — ${this.label(sale)}` };
        if (tId) await tx.financialTransaction.updateMany({ where: { id: tId, dealershipId }, data });
        else {
          const t = await tx.financialTransaction.create({
            data: { dealershipId, saleId, vehicleId: sale.vehicleId, type: 'expense', category: 'Comissão de vendedor', date: sale.soldAt, ...data },
          });
          tId = t.id;
        }
      } else if (tId) {
        await tx.financialTransaction.deleteMany({ where: { id: tId, dealershipId } });
        tId = null;
      }
      await tx.sale.update({
        where: { id: saleId },
        data: {
          commissionAmount: amount, commissionPaidAt: amount > 0 ? paidAt : null, commissionTransactionId: tId,
          ...(dto.amount !== undefined ? { commissionRate: null } : {}),
        },
      });
      await this.recomputeProfit(tx, saleId);
    });
    return this.findOne(dealershipId, saleId);
  }

  /** Marca/desmarca um item do pós-venda (ATPV-e, transferência, chave reserva...) */
  async updateChecklist(dealershipId: string, saleId: string, dto: UpdateChecklistDto, actor?: AuthenticatedUser) {
    const sale = await this.saleFor(dealershipId, saleId, actor);
    const checklist: Checklist = { ...((sale.deliveryChecklist as Checklist | null) ?? {}) };
    checklist[dto.key] = { done: dto.done, at: dto.done ? new Date().toISOString() : null };
    await this.prisma.sale.update({ where: { id: saleId }, data: { deliveryChecklist: checklist } });
    return this.findOne(dealershipId, saleId, actor);
  }

  async updateWarranty(dealershipId: string, saleId: string, dto: UpdateWarrantyDto) {
    await this.saleFor(dealershipId, saleId);
    await this.prisma.sale.update({
      where: { id: saleId },
      data: {
        ...(dto.days !== undefined ? { warrantyDays: dto.days || null } : {}),
        ...(dto.coverage !== undefined ? { warrantyCoverage: dto.coverage.trim() || null } : {}),
      },
    });
    return this.findOne(dealershipId, saleId);
  }

  /** Financiamentos que ainda não foram pagos pelo banco */
  /** Pré-venda → venda: o dono/admin recebeu o contrato. Refaz a venda com os dados guardados, mantendo as promissórias impressas. */
  async confirm(dealershipId: string, id: string, actor: AuthenticatedUser) {
    const sale = await this.prisma.sale.findFirst({ where: { id, dealershipId }, select: { status: true, presaleData: true, sellerId: true } });
    if (!sale) throw new NotFoundException('Venda não encontrada');
    if (sale.status !== 'presale') throw new BadRequestException(sale.status === 'canceled' ? 'Esta pré-venda foi cancelada.' : 'Esta venda já foi confirmada.');
    if (!sale.presaleData) throw new BadRequestException('Dados da pré-venda não encontrados. Edite a venda e salve de novo.');
    const dto = sale.presaleData as unknown as ReplaceSaleDto;
    dto.keepPromissoryNotes = true;
    dto.sellerId = dto.sellerId ?? sale.sellerId;
    return this.saveSale(dealershipId, actor.userId, dto, actor, id, 'confirm');
  }

  /** Pré-vendas em aberto e as que passaram do prazo de entrega do contrato */
  async presales(dealershipId: string, actor?: AuthenticatedUser) {
    const shop = await this.prisma.dealership.findUnique({ where: { id: dealershipId }, select: { presaleDeadlineDays: true } });
    const days = shop?.presaleDeadlineDays ?? 3;
    const items = await this.prisma.sale.findMany({
      where: { dealershipId, status: 'presale', ...(isSeller(actor) ? { sellerId: actor!.userId } : {}) },
      orderBy: { createdAt: 'asc' },
      select: { id: true, contractNumber: true, createdAt: true, soldAt: true, price: true, seller: { select: { id: true, name: true } }, customer: { select: { name: true } }, vehicle: { select: { brand: true, model: true, year: true, plate: true } } },
    });
    const now = Date.now();
    const out = items.map((s) => {
      const age = Math.floor((now - (s.createdAt ?? s.soldAt).getTime()) / 864e5);
      return { ...s, price: Number(s.price), days: age, overdue: age > days };
    });
    return { deadlineDays: days, count: out.length, overdue: out.filter((s) => s.overdue).length, items: out };
  }

  async financingPending(dealershipId: string, actor?: AuthenticatedUser) {
    const items = await this.prisma.salePayment.findMany({
      where: {
        dealershipId, method: { in: ['financing', 'consortium'] },
        OR: [{ financingStatus: null }, { financingStatus: { in: ['analysis', 'approved', 'rejected'] } }],
        sale: { status: 'active', ...(actor?.role === 'seller' ? { sellerId: actor.userId } : {}) },
      },
      orderBy: { createdAt: 'asc' },
      include: { sale: { select: { id: true, contractNumber: true, soldAt: true, customer: { select: { name: true, phone: true } }, vehicle: { select: { brand: true, model: true, year: true } }, seller: { select: { name: true } } } } },
    });
    const now = Date.now();
    const list = items.map((p) => ({
      paymentId: p.id, saleId: p.sale.id, contractNumber: p.sale.contractNumber, soldAt: p.sale.soldAt,
      customer: p.sale.customer.name, phone: p.sale.customer.phone, seller: p.sale.seller.name,
      vehicle: `${p.sale.vehicle.brand} ${p.sale.vehicle.model} ${p.sale.vehicle.year}`,
      method: p.method, bank: p.bank, status: (p.financingStatus ?? 'analysis') as string,
      amount: Number(p.amount), returnAmount: isSeller(actor) ? 0 : Number(p.returnAmount),
      days: Math.floor((now - p.sale.soldAt.getTime()) / DAY),
    }));
    return {
      items: list,
      analysis: list.filter((i) => i.status === 'analysis').length,
      approved: list.filter((i) => i.status === 'approved').length,
      rejected: list.filter((i) => i.status === 'rejected').length,
      waitingAmount: Math.round(list.filter((i) => i.status !== 'rejected').reduce((t, i) => t + i.amount, 0) * 100) / 100,
    };
  }

  /** Vendas com transferência ainda não concluída (prazo de 30 dias) */
  async afterSales(dealershipId: string, actor?: AuthenticatedUser) {
    const since = new Date(Date.now() - 180 * DAY);
    const sales = await this.prisma.sale.findMany({
      where: { dealershipId, status: 'active', soldAt: { gte: since }, ...(actor?.role === 'seller' ? { sellerId: actor.userId } : {}) },
      orderBy: { soldAt: 'asc' },
      include: {
        customer: { select: { name: true, phone: true } },
        vehicle: { select: { brand: true, model: true, year: true, plate: true } },
      },
    });
    const now = Date.now();
    const items = sales
      .map((s) => {
        const checklist = (s.deliveryChecklist as Checklist | null) ?? {};
        const deadline = new Date(s.soldAt.getTime() + TRANSFER_DEADLINE_DAYS * DAY);
        return {
          id: s.id, contractNumber: s.contractNumber, soldAt: s.soldAt,
          customer: s.customer.name, phone: s.customer.phone,
          vehicle: `${s.vehicle.brand} ${s.vehicle.model} ${s.vehicle.year}`, plate: s.vehicle.plate,
          deadline, daysLeft: Math.ceil((deadline.getTime() - now) / DAY),
          pendingItems: (Object.keys(CHECKLIST_LABELS) as ChecklistKey[]).filter((k) => !checklist[k]?.done).map((k) => CHECKLIST_LABELS[k]),
          transferDone: !!checklist.transfer?.done,
        };
      })
      .filter((s) => !s.transferDone)
      .sort((a, b) => a.daysLeft - b.daysLeft);
    return { items, overdue: items.filter((s) => s.daysLeft < 0).length, dueSoon: items.filter((s) => s.daysLeft >= 0 && s.daysLeft <= 7).length };
  }

  /**
   * Cancelamento (distrato): a venda fica no histórico como cancelada.
   * O veículo volta ao estoque, o que ainda não foi recebido sai do Financeiro,
   * os veículos da troca que ainda não foram vendidos voltam para o cliente
   * e o valor devolvido ao cliente vira uma despesa.
   */
  async cancel(dealershipId: string, id: string, dto: CancelSaleDto) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, dealershipId },
      include: { tradeIns: { select: { id: true, status: true, brand: true, model: true, year: true, cost: true, tradeInValue: true } }, vehicle: { select: { status: true } } },
    });
    if (!sale) throw new NotFoundException('Venda não encontrada');
    if (sale.status === 'canceled') throw new BadRequestException('Esta venda já foi cancelada.');

    const refund = round2(Number(dto.refundAmount ?? 0));
    const returned = sale.tradeIns.filter((t) => t.status !== 'sold');
    const kept = sale.tradeIns.filter((t) => t.status === 'sold');
    const returnedValue = round2(returned.reduce((t, v) => t + Number(v.tradeInValue ?? v.cost), 0));
    const canceledAt = new Date();

    await this.prisma.$transaction(async (tx) => {
      // O que ainda não entrou/saiu do caixa deixa de existir
      await tx.promissoryNote.deleteMany({ where: { saleId: id, paid: false } });
      await tx.financialTransaction.deleteMany({ where: { saleId: id, paid: false } });
      await tx.saleExpense.deleteMany({ where: { saleId: id, paid: false } });

      // Veículos da troca que ainda estão no estoque voltam para o cliente
      if (returned.length) {
        const ids = returned.map((t) => t.id);
        await tx.financialTransaction.deleteMany({ where: { saleId: id, vehicleId: { in: ids }, category: 'Estoque' } });
        const tradeRevenue = await tx.financialTransaction.findFirst({ where: { saleId: id, category: 'Venda de veículo - Troca' } });
        if (tradeRevenue) {
          const left = round2(Number(tradeRevenue.amount) - returnedValue);
          if (left > 0) await tx.financialTransaction.update({ where: { id: tradeRevenue.id }, data: { amount: left } });
          else await tx.financialTransaction.delete({ where: { id: tradeRevenue.id } });
        }
        await tx.vehicle.deleteMany({ where: { id: { in: ids }, dealershipId } });
      }

      if (refund > 0) {
        await tx.financialTransaction.create({
          data: {
            dealershipId, saleId: id, vehicleId: sale.vehicleId, type: 'expense', category: 'Distrato de venda',
            amount: refund, date: canceledAt, paid: true, paidAt: canceledAt,
            description: `Devolução ao cliente — ${this.label(sale)} cancelada`,
          },
        });
      }

      const commissionPaid = !!sale.commissionPaidAt;
      await tx.sale.update({
        where: { id },
        data: {
          status: 'canceled', canceledAt, cancelReason: dto.reason.trim(), refundAmount: refund,
          ...(commissionPaid ? {} : { commissionAmount: 0, commissionTransactionId: null }),
        },
      });
      if (sale.vehicle.status === 'sold' || sale.vehicle.status === 'presale') {
        await tx.vehicle.update({ where: { id: sale.vehicleId }, data: { status: 'available' } });
      }
      // CRM: o lead que tinha virado esta venda passa para "Perdidos"
      const lead = await tx.lead.findFirst({ where: { saleId: id, dealershipId } });
      if (lead) {
        await tx.lead.update({ where: { id: lead.id }, data: { saleId: null, stage: 'lost', lostReason: `Venda cancelada: ${dto.reason.trim()}`.slice(0, 500), closedAt: canceledAt } });
        await tx.crmActivity.create({ data: { dealershipId, leadId: lead.id, kind: 'sale_canceled', content: `Venda ${sale.contractNumber ?? ''} cancelada: ${dto.reason.trim()}` } });
      }
    });

    return {
      sale: await this.findOne(dealershipId, id),
      returnedTradeIns: returned.map((t) => `${t.brand} ${t.model} ${t.year}`),
      keptTradeIns: kept.map((t) => `${t.brand} ${t.model} ${t.year}`),
    };
  }

  async findAll(dealershipId: string, query: QuerySaleDto, actor?: AuthenticatedUser) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: any = { dealershipId };

    const range = periodRange(query);
    if (range) where.soldAt = range;
    if (query.sellerId) where.sellerId = query.sellerId;
    if (query.status) where.status = query.status;
    if(actor?.role==='seller') where.sellerId=actor.userId;

    const [items, total] = await this.prisma.$transaction([
      this.prisma.sale.findMany({
        where,
        include: SALE_INCLUDE,
        orderBy: { soldAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.sale.count({ where }),
    ]);

    return { items: isSeller(actor) ? items.map(saleForSeller) : items, total, page, pageSize };
  }

  async findOne(dealershipId: string, id: string, actor?: AuthenticatedUser) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, dealershipId, ...(actor?.role==='seller'?{sellerId:actor.userId}:{}) },
      include: { ...SALE_INCLUDE, promissoryNotes: true },
    });
    if (!sale) throw new NotFoundException('Venda não encontrada');
    return isSeller(actor) ? saleForSeller(sale) : sale;
  }

  async summary(dealershipId: string, period?: string | { month?: string; from?: string; to?: string }, actor?: AuthenticatedUser, sellerId?: string) {
    const where: any = { dealershipId };
    const range = periodRange(typeof period === 'string' ? { month: period } : period ?? {});
    if (range) where.soldAt = range;
    // Quem vendeu no período (para o filtro por vendedor da tela Vendas)
    const sellerGroups = isSeller(actor) ? [] : await this.prisma.sale.groupBy({ by: ['sellerId'], where: { ...where, status: 'active' }, _count: { _all: true } });
    const sellerNames = sellerGroups.length
      ? await this.prisma.user.findMany({ where: { id: { in: sellerGroups.map((g) => g.sellerId) } }, select: { id: true, name: true } })
      : [];
    const sellers = sellerGroups
      .map((g) => ({ id: g.sellerId, name: sellerNames.find((u) => u.id === g.sellerId)?.name ?? '—', count: g._count._all }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    if (actor?.role === 'seller') where.sellerId = actor.userId;
    else if (sellerId) where.sellerId = sellerId;

    const canceledCount = await this.prisma.sale.count({ where: { ...where, status: 'canceled' } });
    const presaleCount = await this.prisma.sale.count({ where: { ...where, status: 'presale' } });
    const sales = await this.prisma.sale.findMany({ where: { ...where, status: 'active' } });
    const totalRevenue = sales.reduce((sum, s) => sum + Number(s.price), 0);
    const totalCost = sales.reduce((sum, s) => sum + Number(s.cost), 0);
    const totalProfit = sales.reduce((sum, s) => sum + Number(s.profit), 0);
    const avgMargin = sales.length > 0
      ? sales.reduce((sum, s) => sum + Number(s.margin), 0) / sales.length
      : 0;

    const totalCommission = sales.reduce((sum, s) => sum + Number(s.commissionAmount), 0);
    // Hat-trick: bônus por dia com 3 vendas do mesmo vendedor
    const shop = await this.prisma.dealership.findUnique({ where: { id: dealershipId }, select: { hatTrickBonus: true } });
    const tricks = [...hatTricksBySeller(sales, Number(shop?.hatTrickBonus ?? 0)).values()];
    const hatTricks = tricks.reduce((t, x) => t + x.count, 0);
    const hatTrickBonus = Math.round(tricks.reduce((t, x) => t + x.bonus, 0) * 100) / 100;
    // Vendedor: só quantidade, valor vendido e a própria comissão
    if (isSeller(actor)) return { count: sales.length, totalRevenue, totalCost: null, totalProfit: null, avgMargin: null, totalCommission, hatTricks, hatTrickBonus, canceledCount, presaleCount };
    return { count: sales.length, totalRevenue, totalCost, totalProfit, avgMargin, totalCommission, hatTricks, hatTrickBonus, canceledCount, presaleCount, sellers };
  }

  // Só owner/admin podem editar — proteção feita no controller via @Roles
  async update(dealershipId: string, id: string, data: Partial<{ notes: string; paymentMethod: string; transferInfo: string }>) {
    const sale = await this.prisma.sale.findFirst({ where: { id, dealershipId } });
    if (!sale) throw new NotFoundException('Venda não encontrada');
    return this.prisma.sale.update({
      where: { id },
      data: {
        notes: data.notes, paymentMethod: data.paymentMethod,
        transferInfo: data.transferInfo !== undefined ? data.transferInfo.trim() || null : undefined,
      },
    });
  }

  // Só owner/admin podem excluir
  async remove(dealershipId: string, id: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id, dealershipId },
      include: { tradeIns: { select: { id: true, status: true, brand: true, model: true } } },
    });
    if (!sale) throw new NotFoundException('Venda não encontrada');

    // Se algum veículo da troca já foi vendido, não dá pra desfazer esta venda com segurança
    const soldTradeIn = sale.tradeIns.find((t) => t.status === 'sold');
    if (soldTradeIn) {
      throw new BadRequestException(
        `Não é possível excluir: o veículo da troca (${soldTradeIn.brand} ${soldTradeIn.model}) já foi vendido.`,
      );
    }

    const tradeInIds = sale.tradeIns.map((t) => t.id);

    await this.prisma.$transaction([
      this.prisma.promissoryNote.deleteMany({ where: { saleId: id } }),
      this.prisma.financialTransaction.deleteMany({ where: { saleId: id } }),
      // Os veículos que entraram na troca saem do estoque junto com a venda
      this.prisma.vehicle.deleteMany({ where: { id: { in: tradeInIds } } }),
      // Reativa o veículo vendido no estoque
      this.prisma.vehicle.update({ where: { id: sale.vehicleId }, data: { status: 'available' } }),
      this.prisma.sale.delete({ where: { id } }),
    ]);

    return { success: true };
  }
}
