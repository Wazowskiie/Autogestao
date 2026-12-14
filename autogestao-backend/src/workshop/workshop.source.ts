import { Pool } from 'pg';

/** Caixa fechado lido do banco da oficina */
export interface SourceClosing {
  id: string; openedByName: string | null; openedAt: Date | null; closedByName: string | null; closedAt: Date;
  openingAmount: number; expectedAmount: number; countedAmount: number; differenceAmount: number;
  differenceReason: string | null; notes: string | null;
  counts: { method: string; expected: number; counted: number; difference: number }[];
}
/** OS lida do banco da oficina */
export interface SourceWorkOrder {
  id: string; code: string | null; status: string; finishedAt: Date | null; plate: string | null;
  /** Valor do mecânico (mão de obra da OS) */
  mechanicAmount?: number;
  parts: { description: string; quantity: number; consumedQuantity: number; unitCost: number | null; status: string }[];
  services: { description: string; total: number; status: string }[];
}
/** Veículo do estoque enviado para a oficina */
export interface StockVehicle {
  id: string; type: string; brand: string; model: string; version: string | null; year: number;
  color: string | null; plate: string | null; km: number; chassis: string | null; status: string;
  /** Moto vendida: nome do comprador (para escolher o cliente na OS) */
  customerName?: string | null;
  customerPhone?: string | null;
  customerDocument?: string | null;
}
export interface WorkshopSource {
  closedSessions(days: number): Promise<SourceClosing[]>;
  /** OS concluídas/entregues e canceladas nos últimos dias */
  workOrders(days: number): Promise<SourceWorkOrder[]>;
  /** Substitui, no banco da oficina, a lista de motos/carros em estoque (usada na Nova OS) */
  pushStock?(vehicles: StockVehicle[]): Promise<number>;
  close(): Promise<void>;
}

const num = (v: unknown) => (v == null ? 0 : Number(v));

/**
 * Lê o Supabase da oficina com o usuário `autogestao_leitura` (só SELECT em 7 tabelas).
 * A única escrita é a lista do estoque, pela função `autogestao_sync_estoque`, que só mexe na tabela dela.
 */
export class PgWorkshopSource implements WorkshopSource {
  private pool: Pool;
  constructor(connectionString: string) {
    // O Supabase exige SSL. O certificado do pooler não vem na cadeia padrão do Node: a conexão segue criptografada.
    this.pool = new Pool({ connectionString, ssl: { rejectUnauthorized: false }, max: 2, idleTimeoutMillis: 30_000 });
  }

  async closedSessions(days: number): Promise<SourceClosing[]> {
    const { rows } = await this.pool.query(
      `select s.id, s.opened_by_name, s.opened_at, s.closed_by_name, s.closed_at, s.opening_amount, s.expected_amount,
              s.counted_amount, s.difference_amount, s.difference_reason, s.notes,
              (select coalesce(json_agg(json_build_object('method', coalesce(pm.name, 'Outra forma'), 'expected', c.expected_amount,
                        'counted', c.counted_amount, 'difference', c.difference_amount) order by pm.sort_order nulls last), '[]'::json)
                 from public.cash_session_counts c left join public.payment_methods pm on pm.id = c.payment_method_id
                where c.cash_session_id = s.id) as counts
         from public.cash_sessions s
        where s.status in ('closed', 'audited') and s.closed_at >= now() - make_interval(days => $1)
        order by s.closed_at`,
      [days],
    );
    return rows.map((r) => ({
      id: String(r.id), openedByName: r.opened_by_name, openedAt: r.opened_at, closedByName: r.closed_by_name, closedAt: r.closed_at,
      openingAmount: num(r.opening_amount), expectedAmount: num(r.expected_amount), countedAmount: num(r.counted_amount),
      differenceAmount: num(r.difference_amount), differenceReason: r.difference_reason, notes: r.notes,
      counts: (r.counts ?? []).map((c: any) => ({ method: String(c.method), expected: num(c.expected), counted: num(c.counted), difference: num(c.difference) })),
    }));
  }

  async workOrders(days: number): Promise<SourceWorkOrder[]> {
    const { rows } = await this.pool.query(
      `select wo.id, wo.code, wo.status, wo.finished_at, wo.mechanic_amount, v.plate
         from public.work_orders wo left join public.vehicles v on v.id = wo.vehicle_id
        where (wo.status in ('completed', 'delivered') and wo.finished_at >= now() - make_interval(days => $1))
           or (wo.status = 'cancelled' and wo.updated_at >= now() - make_interval(days => $1))`,
      [days],
    );
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [parts, services] = await Promise.all([
      this.pool.query(
        `select work_order_id, description_snapshot, quantity, consumed_quantity, unit_cost_snapshot, status
           from public.work_order_parts where work_order_id = any($1)`, [ids]),
      this.pool.query(
        `select work_order_id, description_snapshot, total, status from public.work_order_services where work_order_id = any($1)`, [ids]),
    ]);
    return rows.map((r) => ({
      id: String(r.id), code: r.code, status: r.status, finishedAt: r.finished_at, plate: r.plate, mechanicAmount: num(r.mechanic_amount),
      parts: parts.rows.filter((p) => p.work_order_id === r.id).map((p) => ({
        description: p.description_snapshot ?? 'Peça', quantity: num(p.quantity), consumedQuantity: num(p.consumed_quantity),
        unitCost: p.unit_cost_snapshot == null ? null : num(p.unit_cost_snapshot), status: p.status,
      })),
      services: services.rows.filter((s) => s.work_order_id === r.id).map((s) => ({
        description: s.description_snapshot ?? 'Serviço', total: num(s.total), status: s.status,
      })),
    }));
  }

  async pushStock(vehicles: StockVehicle[]) {
    const { rows } = await this.pool.query('select public.autogestao_sync_estoque($1::jsonb) as n', [JSON.stringify(vehicles)]);
    return num(rows[0]?.n);
  }

  close() { return this.pool.end(); }
}
