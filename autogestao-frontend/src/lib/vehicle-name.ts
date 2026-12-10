/** Placa no formato ABC-1234 (Mercosul ABC1D23 fica sem hífen) */
export function plateText(plate?: string | null) {
  const p = (plate ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-Z]{3}\d{4}$/.test(p) ? `${p.slice(0, 3)}-${p.slice(3)}` : p;
}

/** "Honda CG 160 Start" sem repetir a versão quando ela já está no modelo */
export function vehicleTitle(v: { brand: string; model: string; version?: string | null }) {
  const version = (v.version ?? "").trim();
  const repeated = version && v.model.toLowerCase().includes(version.toLowerCase());
  return [v.brand, v.model, repeated ? "" : version].filter(Boolean).join(" ");
}
