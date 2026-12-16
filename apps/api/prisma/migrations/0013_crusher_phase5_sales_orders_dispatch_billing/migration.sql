-- Phase 13 (Crusher Phase 5): Price Lists, Customer Orders, Rate Approvals, Dispatch, Invoices & Sales Returns + RLS

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS crusher_plant_id UUID REFERENCES crusher_plants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES business_parties(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS invoice_type VARCHAR(24) NOT NULL DEFAULT 'TAX_INVOICE',
  ADD COLUMN IF NOT EXISTS billing_address TEXT,
  ADD COLUMN IF NOT EXISTS delivery_address TEXT,
  ADD COLUMN IF NOT EXISTS customer_gstin VARCHAR(20),
  ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS transport_charges NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS royalty_charges NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vehicle_numbers VARCHAR(255),
  ADD COLUMN IF NOT EXISTS payment_terms VARCHAR(120),
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(255);

CREATE TABLE IF NOT EXISTS price_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  crusher_plant_id UUID REFERENCES crusher_plants(id) ON DELETE SET NULL,
  name VARCHAR(160) NOT NULL,
  customer_category VARCHAR(48) NOT NULL DEFAULT 'ALL',
  effective_date DATE NOT NULL,
  expiry_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_id UUID NOT NULL,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_price_lists_org ON price_lists(organization_id, is_active, effective_date);

CREATE TABLE IF NOT EXISTS price_list_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  price_list_id UUID NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
  unit_code VARCHAR(24) NOT NULL,
  standard_rate NUMERIC(18, 2) NOT NULL,
  minimum_rate NUMERIC(18, 2) NOT NULL DEFAULT 0,
  tax_percent NUMERIC(7, 2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (price_list_id, material_id, unit_code)
);

CREATE TABLE IF NOT EXISTS rate_approval_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  crusher_plant_id UUID REFERENCES crusher_plants(id) ON DELETE SET NULL,
  rule_name VARCHAR(120) NOT NULL,
  approval_mode VARCHAR(32) NOT NULL DEFAULT 'ABOVE_DISCOUNT_PCT',
  max_auto_discount_pct NUMERIC(6, 2) NOT NULL DEFAULT 0,
  approver_role_code VARCHAR(48) NOT NULL DEFAULT 'CRUSHER_MANAGER',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rate_rules_org ON rate_approval_rules(organization_id, is_active);

CREATE TABLE IF NOT EXISTS customer_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  crusher_plant_id UUID REFERENCES crusher_plants(id) ON DELETE SET NULL,
  order_number VARCHAR(48) NOT NULL,
  customer_id UUID NOT NULL REFERENCES business_parties(id) ON DELETE RESTRICT,
  order_date DATE NOT NULL,
  expected_delivery_date DATE,
  delivery_location VARCHAR(255),
  transport_required BOOLEAN NOT NULL DEFAULT TRUE,
  payment_terms VARCHAR(24) NOT NULL DEFAULT 'CREDIT',
  credit_check_status VARCHAR(32) NOT NULL DEFAULT 'PASSED',
  status VARCHAR(32) NOT NULL DEFAULT 'APPROVED',
  sales_operator_name VARCHAR(120),
  remarks TEXT,
  idempotency_key VARCHAR(80),
  created_by_id UUID NOT NULL,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, order_number),
  UNIQUE (organization_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_cust_orders_org ON customer_orders(organization_id, customer_id, status);

CREATE TABLE IF NOT EXISTS customer_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES customer_orders(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
  unit_code VARCHAR(24) NOT NULL,
  ordered_qty NUMERIC(18, 4) NOT NULL,
  fulfilled_qty NUMERIC(18, 4) NOT NULL DEFAULT 0,
  standard_rate NUMERIC(18, 2) NOT NULL,
  requested_rate NUMERIC(18, 2) NOT NULL,
  approved_rate NUMERIC(18, 2),
  rate_locked_at TIMESTAMPTZ,
  rate_status VARCHAR(32) NOT NULL DEFAULT 'AUTO_APPROVED',
  tax_percent NUMERIC(7, 2) NOT NULL DEFAULT 0,
  remarks VARCHAR(255)
);
CREATE INDEX IF NOT EXISTS idx_cust_order_items_order ON customer_order_items(order_id);

CREATE TABLE IF NOT EXISTS rate_approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL REFERENCES customer_orders(id) ON DELETE CASCADE,
  order_item_id UUID NOT NULL REFERENCES customer_order_items(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES business_parties(id) ON DELETE RESTRICT,
  material_id UUID NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
  requested_qty NUMERIC(18, 4) NOT NULL,
  standard_rate NUMERIC(18, 2) NOT NULL,
  requested_rate NUMERIC(18, 2) NOT NULL,
  approved_rate NUMERIC(18, 2),
  discount_percent NUMERIC(7, 2) NOT NULL DEFAULT 0,
  reason VARCHAR(255),
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
  requested_by_id UUID NOT NULL,
  approver_id UUID,
  decided_at TIMESTAMPTZ,
  approver_comment VARCHAR(255),
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rate_app_org ON rate_approval_requests(organization_id, status, created_at);

CREATE TABLE IF NOT EXISTS rate_approval_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  request_id UUID NOT NULL REFERENCES rate_approval_requests(id) ON DELETE CASCADE,
  action VARCHAR(32) NOT NULL,
  previous_rate NUMERIC(18, 2) NOT NULL,
  new_rate NUMERIC(18, 2) NOT NULL,
  actor_id UUID NOT NULL,
  comment VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rate_app_hist_req ON rate_approval_history(request_id);

CREATE TABLE IF NOT EXISTS sales_dispatches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  crusher_plant_id UUID REFERENCES crusher_plants(id) ON DELETE SET NULL,
  dispatch_number VARCHAR(48) NOT NULL,
  challan_number VARCHAR(48) NOT NULL,
  order_id UUID REFERENCES customer_orders(id) ON DELETE SET NULL,
  customer_id UUID NOT NULL REFERENCES business_parties(id) ON DELETE RESTRICT,
  dispatch_date DATE NOT NULL,
  vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  vehicle_number VARCHAR(32) NOT NULL,
  vehicle_ownership VARCHAR(24) NOT NULL DEFAULT 'COMPANY',
  driver_name VARCHAR(120),
  driver_phone VARCHAR(32),
  trip_id UUID REFERENCES vehicle_trips(id) ON DELETE SET NULL,
  measurement_method VARCHAR(32) NOT NULL DEFAULT 'MANUAL_WEIGHT',
  gross_weight NUMERIC(18, 4),
  tare_weight NUMERIC(18, 4),
  net_weight NUMERIC(18, 4),
  destination VARCHAR(255),
  transport_charges NUMERIC(18, 2) NOT NULL DEFAULT 0,
  royalty_charges NUMERIC(18, 2) NOT NULL DEFAULT 0,
  transit_doc_no VARCHAR(64),
  dispatch_operator_name VARCHAR(120),
  status VARCHAR(24) NOT NULL DEFAULT 'DISPATCHED',
  stock_posted BOOLEAN NOT NULL DEFAULT FALSE,
  invoiced_flag BOOLEAN NOT NULL DEFAULT FALSE,
  cancel_reason VARCHAR(255),
  cancelled_at TIMESTAMPTZ,
  remarks TEXT,
  idempotency_key VARCHAR(80),
  created_by_id UUID NOT NULL,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, dispatch_number),
  UNIQUE (organization_id, challan_number),
  UNIQUE (organization_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_sales_dispatches_org ON sales_dispatches(organization_id, dispatch_date, status);

CREATE TABLE IF NOT EXISTS sales_dispatch_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_id UUID NOT NULL REFERENCES sales_dispatches(id) ON DELETE CASCADE,
  order_item_id UUID REFERENCES customer_order_items(id) ON DELETE SET NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  material_id UUID NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
  unit_code VARCHAR(24) NOT NULL,
  ordered_qty NUMERIC(18, 4),
  loaded_qty NUMERIC(18, 4) NOT NULL,
  dispatched_qty NUMERIC(18, 4) NOT NULL,
  approved_rate NUMERIC(18, 2) NOT NULL,
  line_amount NUMERIC(18, 2) NOT NULL,
  discount_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  tax_percent NUMERIC(7, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_line_amount NUMERIC(18, 2) NOT NULL,
  is_invoiced BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_sales_dispatch_items ON sales_dispatch_items(dispatch_id);

CREATE TABLE IF NOT EXISTS invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  dispatch_item_id UUID REFERENCES sales_dispatch_items(id) ON DELETE SET NULL,
  material_id UUID REFERENCES materials(id) ON DELETE SET NULL,
  description VARCHAR(200) NOT NULL,
  hsn_code VARCHAR(24),
  quantity NUMERIC(18, 4) NOT NULL,
  unit_code VARCHAR(24) NOT NULL,
  unit_rate NUMERIC(18, 2) NOT NULL,
  taxable_amount NUMERIC(18, 2) NOT NULL,
  discount_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  tax_percent NUMERIC(7, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  line_total NUMERIC(18, 2) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invoice_items_inv ON invoice_items(invoice_id);

CREATE TABLE IF NOT EXISTS invoice_dispatch_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  dispatch_id UUID NOT NULL UNIQUE REFERENCES sales_dispatches(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (invoice_id, dispatch_id)
);

CREATE TABLE IF NOT EXISTS sales_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  return_number VARCHAR(48) NOT NULL,
  credit_note_number VARCHAR(48) NOT NULL,
  customer_id UUID NOT NULL REFERENCES business_parties(id) ON DELETE RESTRICT,
  dispatch_id UUID REFERENCES sales_dispatches(id) ON DELETE SET NULL,
  invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  material_id UUID NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
  unit_code VARCHAR(24) NOT NULL,
  returned_qty NUMERIC(18, 4) NOT NULL,
  unit_rate NUMERIC(18, 2) NOT NULL,
  return_value NUMERIC(18, 2) NOT NULL,
  tax_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_credit_amount NUMERIC(18, 2) NOT NULL,
  restock_inventory BOOLEAN NOT NULL DEFAULT TRUE,
  reason TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'POSTED',
  created_by_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, return_number),
  UNIQUE (organization_id, credit_note_number)
);
CREATE INDEX IF NOT EXISTS idx_sales_returns_org ON sales_returns(organization_id, customer_id);

-- RLS Policies for organization-scoped Phase 5 tables
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'price_lists',
    'rate_approval_rules',
    'customer_orders',
    'rate_approval_requests',
    'rate_approval_history',
    'sales_dispatches',
    'invoice_items',
    'sales_returns'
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
