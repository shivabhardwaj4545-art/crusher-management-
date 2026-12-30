-- 0024: Set main dashboard/organization branding to JB Groups while keeping inner crusher as JB Stone Crusher
UPDATE organizations
SET name = 'JB Groups'
WHERE name IN ('JB Electronics', 'JB Crusher', 'aiKODX Demo Group');

UPDATE legal_entities
SET name = 'JB Groups Infra & Electricals'
WHERE name IN ('JB Electronics Infra & Electricals', 'JB Crusher Infra & Electricals');

UPDATE legal_entities
SET name = 'JB Stone Crusher'
WHERE name IN ('Jadumoni Stone Crusher', 'JADUMONI STONE CRUSHER');

UPDATE users
SET full_name = 'JB Groups'
WHERE full_name IN ('JB Electronics', 'JB Crusher');

UPDATE firm_profiles
SET firm_name = 'JB STONE CRUSHER'
WHERE UPPER(firm_name) = 'JADUMONI STONE CRUSHER';

UPDATE firm_profiles
SET legal_entity_name = 'JB Stone Crusher Enterprise'
WHERE legal_entity_name = 'Jadumoni Stone Crusher Enterprise';
