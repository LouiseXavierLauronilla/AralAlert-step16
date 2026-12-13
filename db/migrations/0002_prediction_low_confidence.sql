-- A prediction made without a midterm grade is less certain. The worklist and the
-- student page show that, so it is stored with the prediction.
ALTER TABLE predictions ADD COLUMN low_confidence boolean NOT NULL DEFAULT false;
