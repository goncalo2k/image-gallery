-- Adds per-photo visibility to an existing database. Every current photo stays visible.
-- Run it before deploying the code that reads the column:
--   npx wrangler d1 execute analogs-db --remote --file=./migrations/0001_hidden_images.sql
ALTER TABLE Images ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
