-- 0025: Support separate CM and TRIP purchase/selling rates per material
ALTER TABLE materials
  ADD COLUMN IF NOT EXISTS trip_purchase_rate DECIMAL(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS trip_selling_rate DECIMAL(18, 2) NOT NULL DEFAULT 0;

-- Preserve existing rates for materials whose primary unit is TRIP
UPDATE materials m
SET
  trip_purchase_rate = CASE
    WHEN m.trip_purchase_rate = 0 THEN m.default_purchase_rate
    ELSE m.trip_purchase_rate
  END,
  trip_selling_rate = CASE
    WHEN m.trip_selling_rate = 0 THEN m.default_selling_rate
    ELSE m.trip_selling_rate
  END
FROM units_of_measure u
WHERE m.unit_id = u.id
  AND UPPER(u.code) IN ('TRIP', 'TRIPS');
