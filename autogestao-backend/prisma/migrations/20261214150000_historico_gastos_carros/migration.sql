-- Histórico de gastos dos carros (planilha da loja), para consulta na tela "Gastos dos carros"
CREATE TABLE "vehicle_cost_sheets" (
    "id" TEXT NOT NULL,
    "dealership_id" TEXT NOT NULL,
    "group" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "plate" TEXT,
    "position" INTEGER NOT NULL,
    "items" JSONB NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vehicle_cost_sheets_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "vehicle_cost_sheets_dealership_id_position_idx" ON "vehicle_cost_sheets"("dealership_id", "position");
CREATE INDEX "vehicle_cost_sheets_dealership_id_plate_idx" ON "vehicle_cost_sheets"("dealership_id", "plate");

-- Toda tabela nova fecha a API pública do banco
ALTER TABLE "vehicle_cost_sheets" ENABLE ROW LEVEL SECURITY;
