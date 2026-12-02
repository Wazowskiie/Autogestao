-- Integração com o sistema da oficina (Supabase): caixas fechados e OS trazidos por leitura
CREATE TABLE "workshop_cash_closings" (
    "id" TEXT NOT NULL,
    "dealership_id" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "opened_by_name" TEXT,
    "opened_at" TIMESTAMP(3),
    "closed_by_name" TEXT,
    "closed_at" TIMESTAMP(3) NOT NULL,
    "opening_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "expected_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "counted_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "difference_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "difference_reason" TEXT,
    "notes" TEXT,
    "counts" JSONB,
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workshop_cash_closings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "workshop_cash_closings_dealership_id_external_id_key" ON "workshop_cash_closings"("dealership_id", "external_id");
CREATE INDEX "workshop_cash_closings_dealership_id_closed_at_idx" ON "workshop_cash_closings"("dealership_id", "closed_at");
ALTER TABLE "workshop_cash_closings" ADD CONSTRAINT "workshop_cash_closings_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "workshop_work_orders" (
    "id" TEXT NOT NULL,
    "dealership_id" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "code" TEXT,
    "vehicle_id" TEXT,
    "plate" TEXT,
    "finished_at" TIMESTAMP(3),
    "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "lines" JSONB,
    "expense_ids" JSONB,
    "imported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reverted_at" TIMESTAMP(3),
    CONSTRAINT "workshop_work_orders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "workshop_work_orders_dealership_id_external_id_key" ON "workshop_work_orders"("dealership_id", "external_id");
ALTER TABLE "workshop_work_orders" ADD CONSTRAINT "workshop_work_orders_dealership_id_fkey" FOREIGN KEY ("dealership_id") REFERENCES "dealerships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workshop_work_orders" ADD CONSTRAINT "workshop_work_orders_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
