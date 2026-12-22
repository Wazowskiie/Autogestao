-- Nº do pedido (OS) nos gastos do veículo
ALTER TABLE "vehicle_expenses" ADD COLUMN IF NOT EXISTS "order_number" TEXT;
