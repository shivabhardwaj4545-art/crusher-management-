-- Phase 15 (Crusher Phase 7): Crusher HR, Attendance, Advances, Salary, Firm Profile & Compliance + RLS

ALTER TABLE employees
  ADD COLUMN IF NOT EXISTS crusher_plant_id UUID REFERENCES crusher_plants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS department_code VARCHAR(32) NOT NULL DEFAULT 'CRUSHER',
  ADD COLUMN IF NOT EXISTS phone VARCHAR(32),
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS employment_type VARCHAR(24) NOT NULL DEFAULT 'FULL_TIME',
  ADD COLUMN IF NOT EXISTS joining_date DATE,
  ADD COLUMN IF NOT EXISTS salary_type VARCHAR(24) NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN IF NOT EXISTS salary_rate NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS assigned_asset_ref VARCHAR(120),
  ADD COLUMN IF NOT EXISTS driving_license_no VARCHAR(64),
  ADD COLUMN IF NOT EXISTS identity_doc_ref VARCHAR(120),
  ADD COLUMN IF NOT EXISTS bank_account_ref VARCHAR(120),
  ADD COLUMN IF NOT EXISTS emergency_contact VARCHAR(120);

ALTER TABLE attendance_records
  ADD COLUMN IF NOT EXISTS shift VARCHAR(24) NOT NULL DEFAULT 'DAY',
  ADD COLUMN IF NOT EXISTS working_hours NUMERIC(6, 2) NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS overtime_hours NUMERIC(6, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS remarks VARCHAR(255);

CREATE TABLE IF NOT EXISTS employee_advances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  advance_date DATE NOT NULL,
  amount NUMERIC(18, 2) NOT NULL,
  recovered_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  payment_method VARCHAR(24) NOT NULL DEFAULT 'CASH',
  reason VARCHAR(255),
  status VARCHAR(24) NOT NULL DEFAULT 'OPEN',
  created_by_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_emp_adv_org ON employee_advances(organization_id, employee_id, status);

CREATE TABLE IF NOT EXISTS salary_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  salary_month VARCHAR(16) NOT NULL,
  days_present NUMERIC(6, 2) NOT NULL DEFAULT 0,
  overtime_hours NUMERIC(8, 2) NOT NULL DEFAULT 0,
  basic_salary NUMERIC(18, 2) NOT NULL,
  overtime_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  allowances NUMERIC(18, 2) NOT NULL DEFAULT 0,
  deductions NUMERIC(18, 2) NOT NULL DEFAULT 0,
  advance_adjusted NUMERIC(18, 2) NOT NULL DEFAULT 0,
  net_salary NUMERIC(18, 2) NOT NULL,
  paid_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  payment_status VARCHAR(24) NOT NULL DEFAULT 'UNPAID',
  payment_date DATE,
  payment_method VARCHAR(24),
  remarks VARCHAR(255),
  created_by_id UUID NOT NULL,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, employee_id, salary_month)
);
CREATE INDEX IF NOT EXISTS idx_salary_records_org ON salary_records(organization_id, salary_month);

CREATE TABLE IF NOT EXISTS firm_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE RESTRICT,
  firm_name VARCHAR(180) NOT NULL,
  legal_entity_name VARCHAR(180),
  registration_number VARCHAR(80),
  address TEXT NOT NULL,
  contact_phones VARCHAR(120) NOT NULL,
  email VARCHAR(160),
  owner_name VARCHAR(160),
  gstin VARCHAR(20),
  pan VARCHAR(16),
  bank_name VARCHAR(120),
  bank_account_no VARCHAR(48),
  bank_ifsc VARCHAR(24),
  signatory_name VARCHAR(120),
  slip_header_note VARCHAR(255),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS compliance_document_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  code VARCHAR(48) NOT NULL,
  name VARCHAR(160) NOT NULL,
  requires_expiry BOOLEAN NOT NULL DEFAULT TRUE,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, code)
);

CREATE TABLE IF NOT EXISTS compliance_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  crusher_plant_id UUID REFERENCES crusher_plants(id) ON DELETE SET NULL,
  category_code VARCHAR(48) NOT NULL,
  title VARCHAR(180) NOT NULL,
  registration_number VARCHAR(80),
  issuing_authority VARCHAR(160),
  associated_asset_type VARCHAR(32) NOT NULL DEFAULT 'FIRM',
  associated_asset_ref VARCHAR(120),
  issue_date DATE,
  expiry_date DATE,
  renewal_date DATE,
  renewal_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  responsible_employee VARCHAR(120),
  is_under_renewal BOOLEAN NOT NULL DEFAULT FALSE,
  verification_status VARCHAR(24) NOT NULL DEFAULT 'VERIFIED',
  remarks TEXT,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_comp_docs_org ON compliance_documents(organization_id, category_code, expiry_date);

CREATE TABLE IF NOT EXISTS compliance_document_renewals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  document_id UUID NOT NULL REFERENCES compliance_documents(id) ON DELETE CASCADE,
  previous_number VARCHAR(80),
  previous_expiry DATE,
  new_number VARCHAR(80) NOT NULL,
  new_issue_date DATE,
  new_expiry_date DATE,
  renewal_date DATE NOT NULL,
  govt_fee NUMERIC(18, 2) NOT NULL DEFAULT 0,
  service_charges NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  receipt_ref VARCHAR(80),
  recorded_by_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_comp_renewals_org ON compliance_document_renewals(organization_id, document_id, renewal_date);

CREATE TABLE IF NOT EXISTS royalty_transit_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  challan_number VARCHAR(64) NOT NULL,
  transit_doc_no VARCHAR(64),
  source_name VARCHAR(160),
  material_name VARCHAR(120) NOT NULL,
  quantity NUMERIC(18, 4) NOT NULL,
  unit_code VARCHAR(24) NOT NULL,
  royalty_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  issue_date DATE NOT NULL,
  valid_until DATE,
  linked_dispatch_or_trip VARCHAR(80),
  remarks VARCHAR(255),
  created_by_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, challan_number)
);
CREATE INDEX IF NOT EXISTS idx_royalty_transit_org ON royalty_transit_records(organization_id, issue_date);

DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'employee_advances',
    'salary_records',
    'firm_profiles',
    'compliance_document_types',
    'compliance_documents',
    'compliance_document_renewals',
    'royalty_transit_records'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = NULLIF(current_setting(''app.current_tenant'', true), '''')::uuid)',
      tbl
    );
  END LOOP;
END $$;
