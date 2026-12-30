-- 0023: Keep main software brand as JB Electronics and rename crusher firm to JB Stone Crusher
UPDATE organizations
SET name = 'JB Electronics'
WHERE name IN ('JB Crusher', 'aiKODX Demo Group');

UPDATE legal_entities
SET name = 'JB Electronics Infra & Electricals'
WHERE name = 'JB Crusher Infra & Electricals';

UPDATE legal_entities
SET name = 'JB Stone Crusher'
WHERE name IN ('Jadumoni Stone Crusher', 'JADUMONI STONE CRUSHER');

UPDATE users
SET full_name = 'JB Electronics'
WHERE full_name = 'JB Crusher';

UPDATE firm_profiles
SET firm_name = 'JB STONE CRUSHER'
WHERE UPPER(firm_name) = 'JADUMONI STONE CRUSHER';

UPDATE firm_profiles
SET legal_entity_name = 'JB Stone Crusher Enterprise'
WHERE legal_entity_name = 'Jadumoni Stone Crusher Enterprise';

UPDATE crusher_plants
SET name = REPLACE(name, 'Jadumoni Stone Crusher', 'JB Stone Crusher')
WHERE name LIKE '%Jadumoni Stone Crusher%';

UPDATE crusher_plants
SET name = REPLACE(name, 'Jadumoni Crusher', 'JB Stone Crusher')
WHERE name LIKE '%Jadumoni Crusher%';

UPDATE config_settings
SET value = jsonb_set(value, '{firmName}', '"JB STONE CRUSHER"', true)
WHERE category = 'FIRM_HEADER'
  AND UPPER(COALESCE(value->>'firmName', '')) = 'JADUMONI STONE CRUSHER';
