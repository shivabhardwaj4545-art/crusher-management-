-- Add owner's manual dispatch slip fields (Sl. No., Time, From, Supply Challan No.)
ALTER TABLE sales_dispatches
  ADD COLUMN IF NOT EXISTS serial_no VARCHAR(32),
  ADD COLUMN IF NOT EXISTS supply_challan_no VARCHAR(64),
  ADD COLUMN IF NOT EXISTS dispatch_time VARCHAR(16),
  ADD COLUMN IF NOT EXISTS from_location VARCHAR(180);
