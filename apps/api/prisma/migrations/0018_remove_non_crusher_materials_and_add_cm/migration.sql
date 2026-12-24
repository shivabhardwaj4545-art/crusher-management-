-- 0018: Ensure CM (Cubic Meter) unit exists, switch FG-SAND to CM, and remove non-crusher demo materials (CEM-OPC53, EL-XLPE-11KV, STEEL-TMT)

INSERT INTO unit_of_measures (id, organization_id, code, name, created_at)
SELECT gen_random_uuid(), o.id, 'CM', 'Cubic Meter (m³)', NOW()
FROM organizations o
ON CONFLICT (organization_id, code) DO UPDATE
SET name = 'Cubic Meter (m³)';

UPDATE materials m
SET unit_id = u.id
FROM unit_of_measures u
WHERE u.organization_id = m.organization_id
  AND u.code = 'CM'
  AND m.code = 'FG-SAND';

DO $$
DECLARE
  target_ids UUID[];
BEGIN
  SELECT COALESCE(ARRAY_AGG(id), ARRAY[]::UUID[])
  INTO target_ids
  FROM materials
  WHERE code IN ('CEM-OPC53', 'EL-XLPE-11KV', 'STEEL-TMT');

  IF ARRAY_LENGTH(target_ids, 1) IS NOT NULL THEN
    DELETE FROM material_unit_conversions WHERE material_id = ANY(target_ids);
    DELETE FROM material_source_items WHERE material_id = ANY(target_ids);
    DELETE FROM price_list_items WHERE material_id = ANY(target_ids);
    DELETE FROM inventory_balances WHERE material_id = ANY(target_ids);

    BEGIN
      DELETE FROM materials WHERE id = ANY(target_ids);
    EXCEPTION
      WHEN foreign_key_violation THEN
        UPDATE materials SET is_active = false WHERE id = ANY(target_ids);
    END;
  END IF;
END $$;
