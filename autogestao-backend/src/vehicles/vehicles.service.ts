import { periodRange } from '../common/period';
import { scanWishesForVehicle } from '../crm/crm-helpers';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException, Optional } from '@nestjs/common';
import { PlansService } from '../plans/plans.service';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { sanitizeDocStatus } from './doc-status';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { QueryVehicleDto } from './dto/query-vehicle.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { AuthenticatedUser } from '../auth/types/jwt-payload.type';
import { isSeller, vehicleForSeller } from '../common/seller-view';

// "abc-1d23" -> "ABC1D23"
function normalizePlate(plate?: string | null) {
  if (!plate) return null;
  const p = plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return p || null;
}

@Injectable()
export class VehiclesService {
  constructor(private readonly prisma: PrismaService, @Optional() private readonly plans?: PlansService) {}

  async create(dealershipId: string, userId: string, dto: CreateVehicleDto) {
    await this.assertWithinPlanLimit(dealershipId);

    const type = dto.type ?? 'car';

    // ANTES: só alguns campos eram salvos (placa, cor, combustível etc. se perdiam).
    // AGORA: salva tudo que veio do formulário.
    const created = await this.prisma.vehicle.create({
      data: {
        dealershipId,
        createdById: userId,
        type,
        category: type === 'other' ? dto.category ?? null : null,
        status: dto.status ?? 'available',

        brand: dto.brand,
        model: dto.model,
        version: dto.version ?? null,
        year: dto.year,
        manufactureYear: dto.manufactureYear ?? null,
        km: dto.km,

        color: dto.color ?? null,
        plate: normalizePlate(dto.plate),
        chassis: dto.chassis ? dto.chassis.toUpperCase().trim() : null,
        renavam: dto.renavam ? dto.renavam.replace(/\D/g, '') : null,

        engineCc: dto.engineCc ?? null,
        motorPower: dto.motorPower ?? null,
        fuel: dto.fuel ?? null,
        transmission: dto.transmission ?? null,
        doors: dto.doors ?? null,
        origin: dto.origin ?? null,
        ownerCount: dto.ownerCount ?? null,

        ipvaPaid: dto.ipvaPaid ?? false,
        acceptsTrade: dto.acceptsTrade ?? false,
        hasSpareKey: dto.hasSpareKey ?? false,
        hasManual: dto.hasManual ?? false,
        docStatus: (sanitizeDocStatus(dto.docStatus) ?? undefined) as Prisma.InputJsonValue | undefined,

        cost: dto.cost,
        price: dto.price,
        description: dto.description ?? null,
        optionals: dto.optionals ?? [],
      },
    });
    // Lista de desejos do CRM: avisa quem procurava um veículo assim
    await scanWishesForVehicle(this.prisma, created.id).catch(() => 0);
    return created;
  }

  async findAll(dealershipId: string, query: QueryVehicleDto, actor?: AuthenticatedUser) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    const where: Prisma.VehicleWhereInput = {
      dealershipId,
      ...(query.status ? { status: query.status } : query.inStock ? { status: { in: ['available', 'reserved', 'presale'] } } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.search?.trim() ? { AND: vehicleSearchTerms(query.search) } : {}),
    };

    // Período de entrada no estoque (data da Entrada; sem Entrada, a data do cadastro)
    const entry = periodRange(query);
    if (entry) where.AND = [{ OR: [{ acquisition: { entryDate: entry } }, { acquisition: null, createdAt: entry }] }];

    const [items, total] = await this.prisma.$transaction([
      this.prisma.vehicle.findMany({
        where,
        include: { photos: true, web: { select: { published: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.vehicle.count({ where }),
    ]);

    // Vendedor não vê o custo de compra
    return { items: isSeller(actor) ? items.map(vehicleForSeller) : items, total, page, pageSize };
  }

  async findOne(dealershipId: string, id: string, actor?: AuthenticatedUser) {
    // O filtro por dealershipId aqui é o que garante o isolamento entre
    // revendas: mesmo sabendo o id de um veículo de outra revenda, a busca
    // simplesmente não o encontra.
    const vehicle = await this.prisma.vehicle.findFirst({
      where: { id, dealershipId },
      include: {
        photos: true,
        // Venda ativa ou em pré-venda (aba Saída e impressos: o vendedor precisa do contrato antes da confirmação)
        sales: { where: { status: { in: ['active', 'presale'] } }, select: { id: true, contractNumber: true, status: true }, orderBy: { soldAt: 'desc' }, take: 1 },
      },
    });

    if (!vehicle) {
      throw new NotFoundException('Veículo não encontrado');
    }

    return isSeller(actor) ? vehicleForSeller(vehicle) : vehicle;
  }

  async update(dealershipId: string, id: string, dto: UpdateVehicleDto) {
    await this.findOne(dealershipId, id);

    const { docStatus, ...rest } = dto;
    const data: Prisma.VehicleUpdateInput = { ...rest } as Prisma.VehicleUpdateInput;
    const doc = sanitizeDocStatus(docStatus);
    if (doc !== undefined) data.docStatus = doc === null ? Prisma.DbNull : (doc as Prisma.InputJsonValue);
    if (dto.plate !== undefined) data.plate = normalizePlate(dto.plate);
    if (dto.chassis) data.chassis = dto.chassis.toUpperCase().trim();
    if (dto.renavam) data.renavam = dto.renavam.replace(/\D/g, '');
    // Se deixou de ser "Outros", limpa o subtipo
    if (dto.type && dto.type !== 'other') data.category = null;

    const updated = await this.prisma.vehicle.update({ where: { id }, data });
    // Preço baixou ou voltou a ficar disponível: pode combinar com algum desejo
    await scanWishesForVehicle(this.prisma, id).catch(() => 0);
    return updated;
  }

  async remove(dealershipId: string, id: string) {
    await this.findOne(dealershipId, id);

    // Veículo vendido: a venda aponta para ele, então o banco não deixa apagar direto
    const sale = await this.prisma.sale.findFirst({ where: { vehicleId: id }, select: { soldAt: true } });
    if (sale) {
      throw new BadRequestException(
        `Este veículo tem uma venda registrada (${sale.soldAt.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}). ` +
          'Para excluir, vá em Vendas e exclua a venda primeiro: o veículo volta para o estoque e aí pode ser excluído.',
      );
    }

    try {
      await this.prisma.vehicle.delete({ where: { id } });
    } catch (e) {
      // Algum outro registro ainda usa este veículo (ex.: promissória ou lançamento antigo)
      if ((e as { code?: string })?.code === 'P2003') {
        throw new BadRequestException('Não dá para excluir: este veículo ainda está ligado a outros registros (venda, promissória ou financeiro).');
      }
      throw e;
    }
    return { success: true };
  }

  private async assertWithinPlanLimit(dealershipId: string) {
    // Limite de veículos em estoque do plano (vendidos não contam)
    if (this.plans) await this.plans.assertVehicleSlot(dealershipId);
  }

}
/**
 * Busca do estoque: cada palavra precisa aparecer em marca, modelo, versão, cor ou placa.
 * A placa é comparada sem hífen/espaço ("SBG-7D72", "sbg7d72" e "7D72" acham a mesma moto),
 * e a busca inteira sem espaços também vale como placa ("SBG 7D72").
 */
export function vehicleSearchTerms(search: string): Prisma.VehicleWhereInput[] {
  const plateOf = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const whole = plateOf(search);
  const words = search.trim().split(/\s+/).filter(Boolean);
  const byWord: Prisma.VehicleWhereInput = {
    AND: words.map((w) => ({
      OR: [
        { brand: { contains: w, mode: 'insensitive' as const } },
        { model: { contains: w, mode: 'insensitive' as const } },
        { version: { contains: w, mode: 'insensitive' as const } },
        { color: { contains: w, mode: 'insensitive' as const } },
        { plate: { contains: w, mode: 'insensitive' as const } },
        ...(plateOf(w) ? [{ plate: { contains: plateOf(w), mode: 'insensitive' as const } }] : []),
      ],
    })),
  };
  // Placas antigas podem ter sido salvas com hífen (ABC-1234)
  const plateForms = whole.length >= 3 ? [whole, ...(whole.length > 3 ? [`${whole.slice(0, 3)}-${whole.slice(3)}`] : [])] : [];
  return [{ OR: [byWord, ...plateForms.map((p) => ({ plate: { contains: p, mode: 'insensitive' as const } }))] }];
}
