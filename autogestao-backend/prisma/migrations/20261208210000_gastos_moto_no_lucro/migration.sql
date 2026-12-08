-- Os gastos lançados na moto (oficina, peças, serviços...) marcados para somar ao custo
-- passam a sair do lucro da venda. Corrige as vendas que já existem (só esta vez).
UPDATE "sales" AS s
SET "profit" = s."profit" - x.total,
    "margin" = CASE WHEN s."cost" > 0 THEN ((s."profit" - x.total) / s."cost") * 100 ELSE 0 END
FROM (
  SELECT "vehicle_id", SUM("amount") AS total
  FROM "vehicle_expenses"
  WHERE "kind" = 'expense' AND "add_to_cost" = true
  GROUP BY "vehicle_id"
) AS x
WHERE x."vehicle_id" = s."vehicle_id" AND s."status" = 'active';
