-- Phase 14 (Crusher Phase 6): Customer Payments, Multi-Invoice Allocations, Structured Overhead Expenses + RLS

ALTER TABLE expenses
  ADD COLUMN IF NOT EXISTS crusher_plant_id UUID REFERENCES crusher_plants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS expense_number VARCHAR(48),
  ADD COLUMN IF NOT EXISTS category_code VARCHAR(48),
  ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_method VARCHAR(32),
  ADD COLUMN IF NOT EXISTS payment_status VARCHAR(24) NOT NULL DEFAULT 'PAID',
  ADD COLUMN IF NOT EXISTS approval_status VARCHAR(24) NOT NULL DEFAULT 'APPROVED',
  ADD COLUMN IF NOT EXISTS approved_by_id UUID,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS recurrence_freq VARCHAR(24),
  ADD COLUMN IF NOT EXISTS next_due_date DATE,
  ADD COLUMN IF NOT EXISTS metadata JSONB;

CREATE TABLE IF NOT EXISTS customer_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  payment_number VARCHAR(48) NOT NULL,
  customer_id UUID NOT NULL REFERENCES business_parties(id) ON DELETE RESTRICT,
  payment_date DATE NOT NULL,
  amount_received NUMERIC(18, 2) NOT NULL,
  unallocated_advance NUMERIC(18, 2) NOT NULL DEFAULT 0,
  payment_method VARCHAR(32) NOT NULL,
  account_name VARCHAR(120),
  transaction_ref VARCHAR(80),
  receiving_employee VARCHAR(120),
  status VARCHAR(24) NOT NULL DEFAULT 'POSTED',
  reversed_at TIMESTAMPTZ,
  reversed_by_id UUID,
  reversal_reason VARCHAR(255),
  remarks TEXT,
  idempotency_key VARCHAR(80),
  created_by_id UUID NOT NULL,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, payment_number),
  UNIQUE (organization_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_cust_payments_org ON customer_payments(organization_id, customer_id, payment_date);

CREATE TABLE IF NOT EXISTS customer_payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  payment_id UUID NOT NULL REFERENCES customer_payments(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  allocated_amount NUMERIC(18, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (payment_id, invoice_id)
);
CREATE INDEX IF NOT EXISTS idx_cust_pay_alloc_inv ON customer_payment_allocations(organization_id, invoice_id);

CREATE TABLE IF NOT EXISTS crusher_expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  code VARCHAR(48) NOT NULL,
  name VARCHAR(120) NOT NULL,
  default_cost_bucket VARCHAR(32) NOT NULL DEFAULT 'OVERHEAD',
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, code)
);
CREATE INDEX IF NOT EXISTS idx_crush_exp_cats_org ON crusher_expense_categories(organization_id);

DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'customer_payments',
    'customer_payment_allocations',
    'crusher_expense_categories'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid)',
      tbl
    );
  END LOOP;
END $$;
