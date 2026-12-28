import { BadRequestException, ForbiddenException, Injectable, Logger, Optional, UnauthorizedException } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { AuthenticatedUser } from '../auth/types/jwt-payload.type';
import { TokenEncryptionService } from '../common/crypto/token-encryption.service';
import { getSettings, pickNextSeller } from '../crm/crm-helpers';
import { PrismaService } from '../prisma/prisma.service';

type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;
type Platform = 'messenger' | 'instagram';

const sameText = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const digits = (t?: string | null) => (t ?? '').replace(/\D/g, '');

/** Telefone brasileiro como fica no cadastro (DDD + número, sem 55) */
export function localPhone(raw?: string | null) {
  let d = digits(raw);
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  return d.length >= 10 && d.length <= 11 ? d : null;
}

/** Respostas do formulário do anúncio → nome, telefone, e-mail e o resto em texto */
export function parseLeadFields(fieldData: { name: string; values?: string[] }[]) {
  const get = (...keys: string[]) => {
    for (const f of fieldData) {
      const n = f.name.toLowerCase();
      if (keys.some((k) => n === k || n.includes(k))) return (f.values ?? []).join(', ').trim() || null;
    }
    return null;
  };
  const first = get('first_name', 'primeiro_nome'), last = get('last_name', 'sobrenome');
  const name = get('full_name', 'nome_completo', 'nome') ?? ([first, last].filter(Boolean).join(' ') || null);
  const phone = get('phone_number', 'telefone', 'whatsapp', 'celular', 'phone');
  const email = get('email', 'e-mail');
  const used = /full_name|first_name|last_name|nome|phone|telefone|whatsapp|celular|email|e-mail|sobrenome/i;
  const answers = fieldData.filter((f) => !used.test(f.name)).map((f) => `${f.name.replace(/_/g, ' ')}: ${(f.values ?? []).join(', ')}`);
  return { name, phone, email, answers };
}

@Injectable()
export class MetaService {
  private readonly log = new Logger('Meta');
  /** Trocável nos testes */
  fetchImpl: FetchLike = (url, init) => fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>;

  constructor(private readonly prisma: PrismaService, @Optional() private readonly crypto?: TokenEncryptionService) {}

  private get version() { return process.env.META_GRAPH_VERSION || 'v25.0'; }
  private graph(path: string) { return `https://graph.facebook.com/${this.version}/${path}`; }
  private enc(v: string) { if (!this.crypto) throw new Error('TOKEN_ENCRYPTION_KEY não configurada'); return this.crypto.encrypt(v); }
  private dec(v: string) { if (!this.crypto) throw new Error('TOKEN_ENCRYPTION_KEY não configurada'); return this.crypto.decrypt(v); }
  private manager(u: AuthenticatedUser) { if (u.role === 'seller') throw new ForbiddenException('Só o dono ou o administrador pode configurar o Facebook/Instagram.'); }
  webhookUrl() {
    const base = (process.env.PUBLIC_API_URL || process.env.PUBLIC_APP_URL || '').replace(/\/$/, '');
    return `${base}/api/v1/meta/webhook`;
  }

  private metaError(body: any) {
    const e = body?.error;
    if (!e) return 'A Meta não respondeu como esperado.';
    if (e.code === 190) return 'Token da página expirado ou inválido. Gere um token de página permanente e salve de novo.';
    if (e.code === 100) return `A Meta não achou a página ou o campo pedido. Confira o ID da página. (${e.message ?? ''})`.slice(0, 400);
    if (e.code === 10 || e.code === 200) return `Falta permissão no app da Meta (${e.message ?? ''}). Veja as permissões no passo a passo.`.slice(0, 400);
    return `${e.message ?? 'Erro da Meta'}`.slice(0, 400);
  }

  // ======================= Configuração =======================
  async page(u: AuthenticatedUser) {
    const p = await this.prisma.metaPage.findUnique({ where: { dealershipId: u.dealershipId } });
    const base = { webhookUrl: this.webhookUrl(), usesGlobalToken: !!process.env.META_WEBHOOK_VERIFY_TOKEN?.trim(), hasGlobalSecret: !!process.env.META_APP_SECRET?.trim() };
    if (!p) return { connected: false, ...base };
    return {
      connected: p.status === 'connected', status: p.status, pageId: p.pageId, pageName: p.pageName, instagramUsername: p.instagramUsername,
      lastError: p.lastError, lastWebhookAt: p.lastWebhookAt, connectedAt: p.connectedAt, hasAppSecret: !!p.appSecretEnc,
      // Para colar no painel da Meta (só aparece para o dono/admin)
      verifyToken: u.role === 'seller' ? undefined : p.verifyToken, ...base,
    };
  }

  /** Salva a página e o token, confere na Meta e assina os avisos de leads e mensagens */
  async connect(u: AuthenticatedUser, dto: { pageId: string; accessToken?: string; appSecret?: string }) {
    this.manager(u);
    const pageId = digits(dto.pageId);
    if (!pageId) throw new BadRequestException('Informe o ID da página do Facebook.');
    const current = await this.prisma.metaPage.findUnique({ where: { dealershipId: u.dealershipId } });
    const token = dto.accessToken?.trim() || (current?.accessTokenEnc ? this.dec(current.accessTokenEnc) : '');
    if (!token) throw new BadRequestException('Informe o token de acesso da página.');
    const other = await this.prisma.metaPage.findUnique({ where: { pageId } });
    if (other && other.dealershipId !== u.dealershipId) throw new BadRequestException('Esta página já está ligada a outra loja.');

    const info = await this.fetchImpl(this.graph(`${pageId}?fields=name,instagram_business_account{id,username}&access_token=${encodeURIComponent(token)}`));
    const body = await info.json().catch(() => ({}));
    const data = {
      pageId, accessTokenEnc: this.enc(token),
      ...(dto.appSecret?.trim() ? { appSecretEnc: this.enc(dto.appSecret.trim()) } : {}),
      pageName: body?.name ?? null,
      instagramId: body?.instagram_business_account?.id ?? null,
      instagramUsername: body?.instagram_business_account?.username ?? null,
    };
    let status = 'connected', lastError: string | null = null;
    if (!info.ok) { status = 'error'; lastError = this.metaError(body); }
    else {
      // Assina os avisos da página: formulário de anúncio (leadgen) e mensagens do Messenger
      const sub = await this.fetchImpl(this.graph(`${pageId}/subscribed_apps?subscribed_fields=leadgen,messages&access_token=${encodeURIComponent(token)}`), { method: 'POST' });
      if (!sub.ok) { status = 'error'; lastError = this.metaError(await sub.json().catch(() => ({}))); }
    }
    await this.prisma.metaPage.upsert({
      where: { dealershipId: u.dealershipId },
      create: { dealershipId: u.dealershipId, verifyToken: randomBytes(18).toString('hex'), ...data, status, lastError, connectedAt: status === 'connected' ? new Date() : null },
      update: { ...data, status, lastError, ...(status === 'connected' ? { connectedAt: new Date() } : {}) },
    });
    return this.page(u);
  }

  async remove(u: AuthenticatedUser) {
    this.manager(u);
    await this.prisma.metaPage.deleteMany({ where: { dealershipId: u.dealershipId } });
    return { success: true };
  }

  // ======================= Webhook =======================
  async verify(mode?: string, token?: string, challenge?: string) {
    if (mode !== 'subscribe' || !token || !challenge) throw new ForbiddenException('Verificação inválida');
    const global = process.env.META_WEBHOOK_VERIFY_TOKEN?.trim();
    if (global && sameText(token, global)) return challenge;
    const p = await this.prisma.metaPage.findUnique({ where: { verifyToken: token } });
    if (!p) throw new ForbiddenException('Token de verificação não confere');
    await this.prisma.metaPage.update({ where: { id: p.id }, data: { lastWebhookAt: new Date() } });
    return challenge;
  }

  /** Aviso da Meta (object page = Facebook; instagram = direct do Instagram). Confere a assinatura antes de tudo. */
  async receive(rawBody: Buffer | undefined, signature: string | undefined, body: any) {
    const object = body?.object;
    if (object !== 'page' && object !== 'instagram') return { ignored: true };
    const entries: any[] = body.entry ?? [];
    const ids = [...new Set(entries.map((e) => String(e.id ?? '')).filter(Boolean))];
    if (!ids.length) return { ignored: true };
    const pages = await this.prisma.metaPage.findMany({ where: object === 'page' ? { pageId: { in: ids } } : { instagramId: { in: ids } } });
    if (!pages.length) return { ignored: true };
    if (!rawBody || !signature?.startsWith('sha256=')) throw new UnauthorizedException('Assinatura ausente');
    const okFor = (secret: string) => {
      const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
      const got = signature.slice(7);
      return got.length === expected.length && timingSafeEqual(Buffer.from(got, 'hex'), Buffer.from(expected, 'hex'));
    };
    const secrets = [...pages.map((p) => (p.appSecretEnc ? this.dec(p.appSecretEnc) : null)), process.env.META_APP_SECRET?.trim() || null].filter((x): x is string => !!x);
    if (!secrets.some(okFor)) { this.log.warn('Assinatura inválida no webhook do Facebook/Instagram'); throw new UnauthorizedException('Assinatura inválida'); }

    let received = 0;
    for (const e of entries) {
      const page = pages.find((p) => (object === 'page' ? p.pageId : p.instagramId) === String(e.id));
      if (!page) continue;
      await this.prisma.metaPage.update({ where: { id: page.id }, data: { lastWebhookAt: new Date(), ...(page.status !== 'connected' ? { status: 'connected', lastError: null } : {}) } });
      for (const c of e.changes ?? []) {
        if (c.field === 'leadgen' && c.value?.leadgen_id) { try { if (await this.leadgen(page, c.value)) received++; } catch (err) { this.log.error(`Lead do anúncio ${c.value.leadgen_id}: ${(err as Error).message}`); } }
      }
      for (const m of e.messaging ?? []) {
        try { if (await this.message(page, object === 'page' ? 'messenger' : 'instagram', m)) received++; } catch (err) { this.log.error(`Mensagem ${m?.message?.mid}: ${(err as Error).message}`); }
      }
    }
    return { ok: true, received };
  }

  /** Formulário de anúncio (Facebook ou Instagram): busca as respostas na Meta e cria o lead */
  private async leadgen(page: { dealershipId: string; accessTokenEnc: string; pageName: string | null }, value: any) {
    const leadgenId = String(value.leadgen_id);
    const externalId = `leadgen:${leadgenId}`;
    if (await this.prisma.socialMessage.findUnique({ where: { externalId } })) return false;
    const token = this.dec(page.accessTokenEnc);
    const res = await this.fetchImpl(this.graph(`${leadgenId}?fields=created_time,field_data,ad_name,form_id,platform&access_token=${encodeURIComponent(token)}`));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(this.metaError(data));
    const f = parseLeadFields(data.field_data ?? []);
    const platform = String(data.platform ?? '').toLowerCase() === 'ig' ? 'instagram' : 'facebook';
    const label = platform === 'instagram' ? 'Instagram' : 'Facebook';
    const phone = localPhone(f.phone);
    const email = f.email?.toLowerCase() || null;
    const name = (f.name || `Lead do ${label}`).slice(0, 100);
    const text = [`Lead do anúncio no ${label}${data.ad_name ? ` (${data.ad_name})` : ''}.`, ...f.answers].join('\n');
    const sentAt = data.created_time ? new Date(data.created_time) : new Date();
    const dealershipId = page.dealershipId;
    const settings = await getSettings(this.prisma, dealershipId);

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'meta:' + dealershipId + ':' + (phone ?? email ?? leadgenId)}))`;
      if (await tx.socialMessage.findUnique({ where: { externalId } })) return;
      let customer = phone
        ? (await tx.$queryRaw<{ id: string; name: string }[]>`SELECT id, name FROM customers WHERE dealership_id = ${dealershipId}
            AND regexp_replace(coalesce(phone,''), '[^0-9]', '', 'g') IN (${phone}, ${'55' + phone}) ORDER BY created_at ASC LIMIT 1`)[0]
        : undefined;
      if (!customer && email) customer = (await tx.customer.findFirst({ where: { dealershipId, email }, select: { id: true, name: true } })) ?? undefined;
      if (!customer) customer = await tx.customer.create({ data: { dealershipId, name, phone, email, howMet: label }, select: { id: true, name: true } });

      let lead = await tx.lead.findFirst({ where: { dealershipId, customerId: customer.id, archivedAt: null, stage: { in: ['new', 'contacted', 'negotiating'] } }, orderBy: { updatedAt: 'desc' } });
      if (!lead) {
        const assignedSellerId = await pickNextSeller(tx, dealershipId);
        lead = await tx.lead.create({ data: { dealershipId, customerId: customer.id, assignedSellerId, source: platform, stage: 'new', temperature: 'hot', tags: ['anuncio', platform], notes: text.slice(0, 6000) } });
        await tx.crmActivity.create({ data: { dealershipId, leadId: lead.id, kind: 'created', content: `Lead criado pelo formulário do anúncio (${label})` } });
      }
      await tx.socialMessage.create({ data: { dealershipId, platform: 'leadgen', externalId, senderId: leadgenId, customerId: customer.id, leadId: lead.id, body: text.slice(0, 4000), sentAt } });
      await tx.crmActivity.create({ data: { dealershipId, leadId: lead.id, kind: 'ad_form', content: text.slice(0, 4000), occurredAt: sentAt, metadata: { leadgenId, formId: data.form_id ?? null, adName: data.ad_name ?? null } } });
      await tx.crmTask.create({ data: { dealershipId, leadId: lead.id, assignedUserId: lead.assignedSellerId, priority: 'high', title: `Responder ${customer.name.split(' ')[0]} (anúncio ${label})`, dueAt: new Date(Date.now() + settings.slaHours * 3600000) } });
      await tx.lead.update({ where: { id: lead.id }, data: { updatedAt: new Date() } });
    });
    return true;
  }

  /** Mensagem do direct (Messenger ou Instagram): cliente novo vira lead; as mensagens ficam no histórico do lead */
  private async message(page: { dealershipId: string; accessTokenEnc: string; pageId: string; instagramId: string | null }, platform: Platform, ev: any) {
    const m = ev?.message;
    const mid = String(m?.mid ?? '');
    if (!mid || m.is_echo) return false;
    const senderId = String(ev.sender?.id ?? '');
    if (!senderId || senderId === page.pageId || senderId === page.instagramId) return false;
    if (await this.prisma.socialMessage.findUnique({ where: { externalId: mid } })) return false;
    const text = m.text ?? (m.attachments?.length ? `[${m.attachments.map((a: any) => ({ image: 'Foto', video: 'Vídeo', audio: 'Áudio', file: 'Arquivo' } as Record<string, string>)[a.type] ?? 'Anexo').join(', ')}]` : '[mensagem]');
    const sentAt = ev.timestamp ? new Date(Number(ev.timestamp)) : new Date();
    const dealershipId = page.dealershipId;
    const label = platform === 'instagram' ? 'Instagram' : 'Facebook';
    const known = await this.prisma.socialMessage.findFirst({ where: { dealershipId, platform, senderId, customerId: { not: null } }, select: { customerId: true }, orderBy: { createdAt: 'asc' } });
    // Nome de quem mandou (só na primeira mensagem)
    let name = `${label} ${senderId.slice(-6)}`;
    if (!known) {
      try {
        const token = this.dec(page.accessTokenEnc);
        const r = await this.fetchImpl(this.graph(`${senderId}?fields=${platform === 'instagram' ? 'name,username' : 'first_name,last_name,name'}&access_token=${encodeURIComponent(token)}`));
        const p = await r.json().catch(() => ({}));
        if (r.ok) name = (p.name || [p.first_name, p.last_name].filter(Boolean).join(' ') || (p.username ? `@${p.username}` : '') || name).slice(0, 100);
      } catch { /* sem nome, fica o padrão */ }
    }
    const settings = await getSettings(this.prisma, dealershipId);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'meta:' + dealershipId + ':' + platform + ':' + senderId}))`;
      if (await tx.socialMessage.findUnique({ where: { externalId: mid } })) return;
      const again = known ?? await tx.socialMessage.findFirst({ where: { dealershipId, platform, senderId, customerId: { not: null } }, select: { customerId: true } });
      const customer = again?.customerId
        ? await tx.customer.findUniqueOrThrow({ where: { id: again.customerId }, select: { id: true, name: true } })
        : await tx.customer.create({ data: { dealershipId, name, howMet: label, notes: `Contato pelo direct do ${label}` }, select: { id: true, name: true } });
      let lead = await tx.lead.findFirst({ where: { dealershipId, customerId: customer.id, archivedAt: null, stage: { in: ['new', 'contacted', 'negotiating'] } }, orderBy: { updatedAt: 'desc' } });
      if (!lead) {
        const assignedSellerId = await pickNextSeller(tx, dealershipId);
        lead = await tx.lead.create({ data: { dealershipId, customerId: customer.id, assignedSellerId, source: platform === 'instagram' ? 'instagram' : 'facebook', stage: 'new', temperature: 'warm', tags: ['direct', platform === 'instagram' ? 'instagram' : 'facebook'], notes: text.slice(0, 2000) } });
        await tx.crmActivity.create({ data: { dealershipId, leadId: lead.id, kind: 'created', content: `Lead criado por mensagem no direct do ${label}` } });
      }
      await tx.socialMessage.create({ data: { dealershipId, platform, externalId: mid, senderId, customerId: customer.id, leadId: lead.id, body: text.slice(0, 4000), sentAt } });
      await tx.crmActivity.create({ data: { dealershipId, leadId: lead.id, kind: `${platform}_in`, content: `${label}: ${text}`.slice(0, 4000), occurredAt: sentAt } });
      const pending = await tx.crmTask.findFirst({ where: { leadId: lead.id, status: 'open', title: { startsWith: 'Responder' } }, select: { id: true } });
      if (!pending) await tx.crmTask.create({ data: { dealershipId, leadId: lead.id, assignedUserId: lead.assignedSellerId, priority: 'high', title: `Responder ${customer.name.split(' ')[0]} (direct ${label})`, dueAt: new Date(Date.now() + settings.slaHours * 3600000) } });
      await tx.lead.update({ where: { id: lead.id }, data: { updatedAt: new Date() } });
    });
    return true;
  }
}
