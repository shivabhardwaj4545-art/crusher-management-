-- Remove the seeded 50,000 demo customer advance receipt (RCP-DEMO-001)
DELETE FROM customer_payment_allocations
WHERE payment_id IN (
  SELECT id FROM customer_payments
  WHERE payment_number = 'RCP-DEMO-001'
    AND amount_received = 50000.00
    AND remarks LIKE '%[DEMO]%'
);

DELETE FROM customer_payments
WHERE payment_number = 'RCP-DEMO-001'
  AND amount_received = 50000.00
  AND remarks LIKE '%[DEMO]%';
