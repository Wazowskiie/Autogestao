import { request } from "./api";

export interface CostVehicle { id: string; brand: string; model: string; version: string | null; year: number; plate: string | null; type: string; status: string }
export interface CostGroup { vehicle: CostVehicle; items: { id: string; date: string; description: string; supplier: string | null; amount: number; status: string }[]; total: number }
export interface CostSheet { id: string; group: string; title: string; plate: string | null; items: { date: string | null; desc: string; amount: number }[]; total: number }

const qs = (o: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
};

export function listVehicleExpenses(q: { from?: string; to?: string; search?: string }) {
  return request<{ vehicles: CostGroup[]; total: number }>(`/vehicle-costs/expenses${qs(q)}`);
}
export function listCostArchive(q: { search?: string; group?: string }) {
  return request<{ sheets: CostSheet[]; groups: string[]; total: number }>(`/vehicle-costs/archive${qs(q)}`);
}
