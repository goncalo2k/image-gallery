-- Lets photos have a date and a location, both typed in by hand and both optional.
-- taken_on is as exact as is known: 2019, 2019-06 or 2019-06-14.
-- Run it before deploying the code that reads the columns:
--   npx wrangler d1 execute analogs-db --remote --file=./migrations/0005_photo_details.sql
ALTER TABLE Images ADD COLUMN taken_on TEXT;
ALTER TABLE Images ADD COLUMN location TEXT;
