import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID,
  Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { VehicleType } from '../../generated/prisma/client';

// Forma de pagamento "principal" da venda (usada na edição e em vendas antigas)
export enum PaymentMethod {
  cash = 'cash',
  financing = 'financing',
  consortium = 'consortium',
  pix = 'pix',
  card = 'card',
  transfer = 'transfer',
  promissory = 'promissory',
}

// Formas que podem ser combinadas numa mesma venda
export const SALE_PAYMENT_METHODS = [
  'pix', 'cash', 'transfer', 'card_credit', 'card_debit', 'financing', 'consortium', 'promissory',
  // Restante de entrada: parte da entrada que o cliente paga depois (paymentDate = vencimento)
  'down_rest',
  // Sinal pago na reserva do veículo
  'deposit',
] as const;
export type SalePaymentMethod = (typeof SALE_PAYMENT_METHODS)[number];

export const FINANCING_STATUSES = ['analysis', 'approved', 'rejected', 'paid'] as const;
export type FinancingStatus = (typeof FINANCING_STATUSES)[number];

export const SALE_EXPENSE_KINDS = ['other', 'referral', 'promo'] as const;
export type SaleExpenseKind = (typeof SALE_EXPENSE_KINDS)[number];
/** Como cada tipo aparece no Financeiro */
export const EXPENSE_CATEGORY: Record<SaleExpenseKind, string> = { other: 'Despesa de venda', referral: 'Comissão por indicação', promo: 'Promoção do mês' };

// Despesa ligada à venda (transferência, vistoria, brinde...)
export class SaleExpenseDto {
  @IsString() @MinLength(1, { message: 'Descreva a despesa' }) @MaxLength(150)
  description: string;

  @IsNumber({}, { message: 'Valor da despesa inválido' }) @Min(0.01, { message: 'Informe o valor da despesa' }) @Type(() => Number)
  amount: number;

  @IsOptional() @IsDateString()
  date?: string;

  // false = ainda vai pagar (fica pendente no Financeiro)
  @IsOptional() @IsBoolean()
  paid?: boolean;

  // other | referral (comissão por indicação: description = quem indicou) | promo (promoção do mês)
  @IsOptional() @IsIn(SALE_EXPENSE_KINDS, { message: 'Tipo de despesa inválido' })
  kind?: SaleExpenseKind;
}

// Uma parte do pagamento (ex.: R$ 5.000 no PIX, R$ 12.000 no cartão em 10x)
export class SalePaymentDto {
  @IsIn(SALE_PAYMENT_METHODS, { message: 'Forma de pagamento inválida' })
  method: SalePaymentMethod;

  @IsNumber({}, { message: 'Valor do pagamento inválido' })
  @Min(0.01, { message: 'Informe o valor de cada forma de pagamento' })
  @Type(() => Number)
  amount: number;

  // Cartão de crédito: em quantas vezes
  @IsOptional() @IsInt() @Min(1) @Max(24) @Type(() => Number)
  installments?: number;

  // Cartão: taxa da maquininha em %
  @IsOptional()
  @IsNumber({}, { message: 'Taxa da maquininha inválida' })
  @Min(0) @Max(30, { message: 'Taxa da maquininha muito alta, confira o valor' })
  @Type(() => Number)
  feePercent?: number;

  @IsOptional() @IsString()
  notes?: string;

  // Cartão de crédito: valor de cada parcela cobrada do cliente (ex.: 10x de R$ 598,00)
  @IsOptional() @IsNumber({}, { message: 'Valor da parcela inválido' }) @Min(0.01) @Type(() => Number)
  installmentAmount?: number;

  // Data em que o pagamento foi feito (vazio = data da venda). Restante de entrada: vencimento
  @IsOptional() @IsDateString({}, { message: 'A data de uma forma de pagamento está errada ou incompleta (confira o ano).' })
  paymentDate?: string;

  // Financiamento: banco, situação da ficha e retorno (comissão que o banco paga à loja)
  @IsOptional() @IsString() @MaxLength(80)
  bank?: string;

  @IsOptional() @IsIn(FINANCING_STATUSES, { message: 'Situação do financiamento inválida' })
  financingStatus?: FinancingStatus;

  @IsOptional() @IsNumber({}, { message: 'Valor do retorno inválido' }) @Min(0) @Type(() => Number)
  returnAmount?: number;

  // Financiamento já pago pelo banco na hora da venda: data do depósito (AAAA-MM-DD)
  @IsOptional() @IsDateString({}, { message: 'Data do depósito inválida' })
  receivedAt?: string;
}

// Veículo que o cliente deu como parte do pagamento
// Débito do veículo da troca (multas, IPVA...) descontado do valor da avaliação
export const TRADE_IN_DEBT_KINDS = ['fines', 'ipva', 'licensing', 'financing', 'other'] as const;
export type TradeInDebtKind = (typeof TRADE_IN_DEBT_KINDS)[number];
export const TRADE_IN_DEBT_NAMES: Record<TradeInDebtKind, string> = {
  fines: 'Multas', ipva: 'IPVA', licensing: 'Licenciamento', financing: 'Quitação de financiamento', other: 'Outros débitos',
};

export class TradeInDebtDto {
  @IsIn(TRADE_IN_DEBT_KINDS, { message: 'Tipo de débito inválido' })
  kind: TradeInDebtKind;

  @IsOptional() @IsString() @MaxLength(150)
  description?: string;

  @IsNumber({}, { message: 'Valor do débito inválido' }) @Min(0.01, { message: 'Informe o valor do débito' }) @Type(() => Number)
  amount: number;
}

export class TradeInDto {
  // Edição da venda: veículo da troca que já existe (sem id = veículo novo na troca)
  @IsOptional() @IsUUID()
  id?: string;

  @IsEnum(VehicleType) type: VehicleType;
  @IsString() @MinLength(1, { message: 'Informe a marca do veículo da troca' }) brand: string;
  @IsString() @MinLength(1, { message: 'Informe o modelo do veículo da troca' }) model: string;
  @IsOptional() @IsString() version?: string;
  @IsInt() @Min(1900, { message: 'Ano do veículo da troca inválido' }) @Type(() => Number) year: number;
  @IsOptional() @IsInt() @Min(1900) @Type(() => Number) manufactureYear?: number;
  @IsOptional() @IsString() color?: string;
  @IsOptional() @IsString() plate?: string;
  @IsOptional() @IsString() chassis?: string;
  @IsOptional() @IsString() renavam?: string;
  // Em nome de quem está o documento do veículo (obrigatório no veículo novo na troca, junto com chassi e renavam)
  @IsOptional() @IsString() @MaxLength(150) documentOwnerName?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsOptional() @IsString() fuel?: string;
  @IsOptional() @IsInt() @Min(0) @Type(() => Number) km?: number;
  @IsOptional() @IsInt() @Min(0) @Type(() => Number) engineCc?: number;

  // Valor da avaliação: quanto o veículo vale para a revenda (custo no estoque)
  @IsNumber({}, { message: 'Valor da avaliação inválido' })
  @Min(0.01, { message: 'Informe o valor da avaliação' })
  @Type(() => Number)
  value: number;

  // Débitos do veículo descontados da avaliação (a loja quita). Abatido na venda = avaliação − débitos.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10, { message: 'No máximo 10 débitos por veículo' })
  @ValidateNested({ each: true })
  @Type(() => TradeInDebtDto)
  debts?: TradeInDebtDto[];
}

export class CreateSaleDto {
  @IsString()
  vehicleId: string;

  // Km do veículo na hora da venda (atualiza o cadastro da moto; sai no contrato)
  @IsOptional() @IsInt({ message: 'Km inválido' }) @Min(0) @Max(9999999) @Type(() => Number)
  vehicleKm?: number;

  @IsString()
  customerId: string;

  @IsOptional()
  @IsString()
  sellerId?: string;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  price: number;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  cost: number;

  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @IsOptional()
  @IsDateString()
  soldAt?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  // false = dono/admin registra direto como venda (contrato já entregue). Vendedor sempre registra pré-venda.
  @IsOptional()
  @IsBoolean()
  presale?: boolean;

  // Dono/admin confirmou a venda mesmo com entrada abaixo do mínimo da loja
  @IsOptional()
  @IsBoolean()
  allowBelowMinDownPayment?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5, { message: 'No máximo 5 veículos na troca' })
  @ValidateNested({ each: true })
  @Type(() => TradeInDto)
  tradeIns?: TradeInDto[];

  // Formas de pagamento. Somadas com a troca, precisam fechar o preço da venda.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10, { message: 'No máximo 10 formas de pagamento' })
  @ValidateNested({ each: true })
  @Type(() => SalePaymentDto)
  payments?: SalePaymentDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30, { message: 'No máximo 30 despesas' })
  @ValidateNested({ each: true })
  @Type(() => SaleExpenseDto)
  expenses?: SaleExpenseDto[];

  // Comissão do vendedor: se não vier, usa a % cadastrada no vendedor sobre o preço
  @IsOptional() @IsNumber({}, { message: 'Comissão inválida' }) @Min(0) @Type(() => Number)
  commissionAmount?: number;

  // Garantia (ex.: 90 dias, "Motor e câmbio")
  @IsOptional() @IsInt() @Min(0) @Max(3650) @Type(() => Number)
  warrantyDays?: number;

  @IsOptional() @IsString() @MaxLength(300)
  warrantyCoverage?: string;

  // "Dados da transferência" do contrato (ex.: Aberto cliente)
  @IsOptional() @IsString() @MaxLength(200)
  transferInfo?: string;

  // Lead do CRM que virou esta venda (se não vier, o sistema procura o lead aberto do cliente)
  @IsOptional() @IsUUID()
  leadId?: string;

  // Taxa de alienação (só em venda com promissórias): paga à parte, junto da entrada.
  // O valor muda de ano para ano, então é digitado na venda.
  @IsOptional() @IsNumber({}, { message: 'Taxa de alienação inválida' }) @Min(0) @Max(100000) @Type(() => Number)
  alienationFee?: number;

  // Vencimento da promissória da taxa de alienação (AAAA-MM-DD)
  @IsOptional() @IsDateString({}, { message: 'Data de vencimento da alienação inválida' })
  alienationDueDate?: string;
}

// Edição completa da venda (dono/administrador): os mesmos dados da venda nova
export class ReplaceSaleDto extends CreateSaleDto {
  // true = mantém as promissórias já geradas (o valor em promissórias não mudou)
  @IsOptional() @IsBoolean()
  keepPromissoryNotes?: boolean;
}
