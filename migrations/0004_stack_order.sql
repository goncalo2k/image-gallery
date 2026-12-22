-- Lets the photos of a stack be put in order. Photos without a position come after the ones that have one.
-- Run it before deploying the code that reads the column:
--   npx wrangler d1 execute analogs-db --remote --file=./migrations/0004_stack_order.sql
ALTER TABLE Images ADD COLUMN stack_position INTEGER;
