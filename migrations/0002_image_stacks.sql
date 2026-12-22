-- Lets photos be grouped into named stacks. Existing photos start outside any stack.
-- Run it before deploying the code that reads the column:
--   npx wrangler d1 execute analogs-db --remote --file=./migrations/0002_image_stacks.sql
ALTER TABLE Images ADD COLUMN stack TEXT;
