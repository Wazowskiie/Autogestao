import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Consultas para preencher o cadastro do cliente:
 * - CPF: Hub do Desenvolvedor (pago, precisa de HUBDEV_TOKEN e do IP do servidor liberado no painel deles)
 * - CNPJ: BrasilAPI (grátis)
 * - CEP: ViaCEP, com BrasilAPI de reserva (grátis)
 */

export interface CepResult { cep: string; street: string; district: string; city: string; state: string; }

export interface DocumentResult {
  kind: 'cpf' | 'cnpj';
  document: string;
  name: string | null;
  birthDate: string | null; // AAAA-MM-DD
  situation: string | null;
  phone: string | null;
  email: string | null;
  address: (CepResult & { number: string; complement: string }) | null;
  /** Cliente desta loja que já usa esse documento */
  existingCustomer: { id: string; name: string } | null;
}

const onlyDigits = (v: string) => (v ?? '').replace(/\D/g, '');

export function isValidCpf(value: string): boolean {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const dv = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(cpf[9]) && dv(10) === Number(cpf[10]);
}

export function isValidCnpj(value: string): boolean {
  const cnpj = onlyDigits(value);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  const dv = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(cnpj[i]) * w, 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(cnpj[12]) && dv(13) === Number(cnpj[13]);
}

/** "26/08/1939" → "1939-08-26" */
export function brDateToIso(v: unknown): string | null {
  const m = typeof v === 'string' ? v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/) : null;
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** Nome da Receita vem em maiúsculas: "JOSE DA SILVA" → "Jose da Silva" */
export function titleCaseName(v: string): string {
  const small = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  return v.trim().toLowerCase().split(/\s+/)
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

async function getJson(url: string, timeoutMs: number): Promise<{ status: number; body: any }> {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  return { status: res.status, body };
}

@Injectable()
export class DocumentLookupService {
  private readonly logger = new Logger(DocumentLookupService.name);

  constructor(private readonly prisma: PrismaService) {}

  get cpfEnabled() { return !!process.env.HUBDEV_TOKEN; }

  async lookupCep(raw: string): Promise<CepResult> {
    const cep = onlyDigits(raw);
    if (cep.length !== 8) throw new BadRequestException('CEP deve ter 8 números.');

    try {
      const { body } = await getJson(`https://viacep.com.br/ws/${cep}/json/`, 6000);
      if (body?.erro) throw new BadRequestException('CEP não encontrado.');
      if (body?.cep) {
        return { cep, street: body.logradouro ?? '', district: body.bairro ?? '', city: body.localidade ?? '', state: body.uf ?? '' };
      }
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      this.logger.warn(`ViaCEP falhou (${(e as Error).message}); tentando BrasilAPI`);
    }

    try {
      const { status, body } = await getJson(`https://brasilapi.com.br/api/cep/v1/${cep}`, 8000);
      if (status === 404) throw new BadRequestException('CEP não encontrado.');
      if (body?.cep) {
        return { cep, street: body.street ?? '', district: body.neighborhood ?? '', city: body.city ?? '', state: body.state ?? '' };
      }
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      this.logger.warn(`BrasilAPI CEP falhou: ${(e as Error).message}`);
    }
    throw new ServiceUnavailableException('Não foi possível consultar o CEP agora. Preencha o endereço manualmente.');
  }

  async lookupDocument(dealershipId: string, raw: string): Promise<DocumentResult> {
    const doc = onlyDigits(raw);
    const existingCustomer = await this.findExisting(dealershipId, doc);

    if (doc.length === 11) {
      if (!isValidCpf(doc)) throw new BadRequestException('CPF inválido. Confira os números.');
      // Já cadastrado: não gasta crédito consultando de novo
      if (existingCustomer) return this.empty('cpf', doc, existingCustomer);
      return { ...(await this.lookupCpf(doc)), existingCustomer: null };
    }
    if (doc.length === 14) {
      if (!isValidCnpj(doc)) throw new BadRequestException('CNPJ inválido. Confira os números.');
      if (existingCustomer) return this.empty('cnpj', doc, existingCustomer);
      return { ...(await this.lookupCnpj(doc)), existingCustomer: null };
    }
    throw new BadRequestException('Informe um CPF (11 números) ou CNPJ (14 números).');
  }

  private empty(kind: 'cpf' | 'cnpj', document: string, existingCustomer: DocumentResult['existingCustomer']): DocumentResult {
    return { kind, document, name: null, birthDate: null, situation: null, phone: null, email: null, address: null, existingCustomer };
  }

  private async findExisting(dealershipId: string, doc: string) {
    if (doc.length !== 11 && doc.length !== 14) return null;
    const rows = await this.prisma.$queryRaw<{ id: string; name: string }[]>`
      SELECT id, name FROM customers
      WHERE dealership_id = ${dealershipId} AND regexp_replace(coalesce(document, ''), '\\D', '', 'g') = ${doc}
      LIMIT 1`;
    return rows[0] ?? null;
  }

  private async lookupCpf(cpf: string): Promise<Omit<DocumentResult, 'existingCustomer'>> {
    const token = process.env.HUBDEV_TOKEN;
    if (!token) {
      throw new ServiceUnavailableException('Consulta de CPF não configurada (falta HUBDEV_TOKEN no servidor). Preencha manualmente.');
    }
    const url = `https://ws.hubdodesenvolvedor.com.br/v2/cpf/?cpf=${cpf}&token=${encodeURIComponent(token)}`;
    let body: any;
    try {
      ({ body } = await getJson(url, 25000));
    } catch (e) {
      this.logger.warn(`Hub do Desenvolvedor (CPF) falhou: ${(e as Error).message}`);
      throw new ServiceUnavailableException('A consulta de CPF demorou demais. Tente de novo ou preencha manualmente.');
    }
    if (body?.return !== 'OK' || !body?.result) {
      const msg = String(body?.message ?? '');
      this.logger.warn(`Hub do Desenvolvedor (CPF) respondeu: ${msg || 'sem resposta'}`);
      if (/token|saldo/i.test(msg)) throw new ServiceUnavailableException('Consulta de CPF sem créditos ou com token inválido. Fale com o dono da loja.');
      if (/IP/i.test(msg)) throw new ServiceUnavailableException('O IP do servidor não está liberado no Hub do Desenvolvedor.');
      if (/limite/i.test(msg)) throw new ServiceUnavailableException('Muitas consultas seguidas. Aguarde um pouco e tente de novo.');
      throw new BadRequestException('CPF não encontrado na Receita. Preencha manualmente.');
    }
    const r = body.result;
    return {
      kind: 'cpf',
      document: cpf,
      name: r.nome_da_pf ? titleCaseName(String(r.nome_da_pf)) : null,
      birthDate: brDateToIso(r.data_nascimento),
      situation: r.situacao_cadastral ? String(r.situacao_cadastral) : null,
      phone: null,
      email: null,
      address: null,
    };
  }

  private async lookupCnpj(cnpj: string): Promise<Omit<DocumentResult, 'existingCustomer'>> {
    let status: number; let body: any;
    try {
      ({ status, body } = await getJson(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, 10000));
    } catch (e) {
      this.logger.warn(`BrasilAPI CNPJ falhou: ${(e as Error).message}`);
      throw new ServiceUnavailableException('Não foi possível consultar o CNPJ agora. Preencha manualmente.');
    }
    if (status === 404 || status === 400) throw new BadRequestException('CNPJ não encontrado na Receita.');
    if (!body?.cnpj) throw new ServiceUnavailableException('Não foi possível consultar o CNPJ agora. Preencha manualmente.');

    const phone = onlyDigits(body.ddd_telefone_1 ?? '');
    const cep = onlyDigits(body.cep ?? '');
    const street = [body.descricao_tipo_de_logradouro, body.logradouro].filter(Boolean).join(' ');
    return {
      kind: 'cnpj',
      document: cnpj,
      name: body.razao_social ?? null,
      birthDate: null,
      situation: body.descricao_situacao_cadastral ?? null,
      phone: phone.length >= 10 ? phone : null,
      email: body.email ? String(body.email).toLowerCase() : null,
      address: cep || street ? {
        cep, street, number: body.numero ?? '', complement: body.complemento ?? '',
        district: body.bairro ?? '', city: body.municipio ?? '', state: body.uf ?? '',
      } : null,
    };
  }
}
