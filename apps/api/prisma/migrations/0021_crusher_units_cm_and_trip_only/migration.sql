-- 0021: Restrict Crusher ERP units strictly to CM and TRIP, and rename ERP brand to JB Crusher

-- 1. Ensure CM and TRIP units exist for every organization
INSERT INTO units_of_measure (id, organization_id, code, name, created_at)
SELECT gen_random_uuid(), o.id, 'CM', 'Cubic Meter (CM)', NOW()
FROM organizations o
ON CONFLICT (organization_id, code) DO UPDATE
SET name = 'Cubic Meter (CM)';

INSERT INTO units_of_measure (id, organization_id, code, name, created_at)
SELECT gen_random_uuid(), o.id, 'TRIP', 'Trip', NOW()
FROM organizations o
ON CONFLICT (organization_id, code) DO UPDATE
SET name = 'Trip';

-- 2. Reassign any materials / BOQ items using non-(CM, TRIP) units to CM
UPDATE materials m
SET unit_id = cm.id
FROM units_of_measure cur, units_of_measure cm
WHERE m.unit_id = cur.id
  AND cm.organization_id = m.organization_id
  AND cm.code = 'CM'
  AND cur.code NOT IN ('CM', 'TRIP');

UPDATE boq_items b
SET unit_id = cm.id
FROM units_of_measure cur, units_of_measure cm
WHERE b.unit_id = cur.id
  AND cm.organization_id = b.organization_id
  AND cm.code = 'CM'
  AND cur.code NOT IN ('CM', 'TRIP');

-- 3. Remove unit conversions and legacy units_of_measure rows other than CM and TRIP
DELETE FROM material_unit_conversions muc
USING units_of_measure fu, units_of_measure tu
WHERE (muc.from_unit_id = fu.id AND fu.code NOT IN ('CM', 'TRIP'))
   OR (muc.to_unit_id = tu.id AND tu.code NOT IN ('CM', 'TRIP'));

DELETE FROM units_of_measure
WHERE code NOT IN ('CM', 'TRIP');

-- 4. Normalize legacy MT/CFT/KG unit codes on historical records to CM (preserving TRIP)
UPDATE sourcing_record_items SET unit_code = 'CM' WHERE unit_code NOT IN ('CM', 'TRIP');
UPDATE crusher_production_inputs SET unit_code = 'CM' WHERE unit_code NOT IN ('CM', 'TRIP');
UPDATE crusher_production_outputs SET unit_code = 'CM' WHERE unit_code NOT IN ('CM', 'TRIP');
UPDATE customer_order_items SET unit_code = 'CM' WHERE unit_code NOT IN ('CM', 'TRIP');
UPDATE sales_dispatch_items SET unit_code = 'CM' WHERE unit_code NOT IN ('CM', 'TRIP');
UPDATE invoice_items SET unit_code = 'CM' WHERE unit_code NOT IN ('CM', 'TRIP');
UPDATE sales_returns SET unit_code = 'CM' WHERE unit_code NOT IN ('CM', 'TRIP');
UPDATE vehicles SET capacity_unit_code = 'CM' WHERE capacity_unit_code NOT IN ('CM', 'TRIP');
UPDATE vehicle_trips SET unit_code = 'CM' WHERE unit_code IS NOT NULL AND unit_code NOT IN ('CM', 'TRIP');
UPDATE royalty_transit_records SET unit_code = 'CM' WHERE unit_code NOT IN ('CM', 'TRIP');
UPDATE material_sources SET royalty_unit_code = 'CM' WHERE royalty_unit_code NOT IN ('CM', 'TRIP');

-- 5. Update ERP branding name from JB Electronics to JB Crusher
UPDATE organizations SET name = 'JB Crusher' WHERE name = 'JB Electronics';
UPDATE legal_entities SET name = 'JB Crusher Infra & Electricals' WHERE name = 'JB Electronics Infra & Electricals';
UPDATE users SET full_name = 'JB Crusher' WHERE full_name = 'JB Electronics';
