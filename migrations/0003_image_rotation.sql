-- Lets photos be shown turned by 90, 180 or 270 degrees clockwise. Existing photos stay as they are.
-- Run it before deploying the code that reads the column:
--   npx wrangler d1 execute analogs-db --remote --file=./migrations/0003_image_rotation.sql
ALTER TABLE Images ADD COLUMN rotation INTEGER NOT NULL DEFAULT 0;
