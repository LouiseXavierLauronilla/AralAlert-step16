-- A class record is one section taking one subject in one term.
-- The unique rule was (code, term). It is now (code, subject, term), so the
-- same section code can be used for another subject later. Existing rows are
-- the one subject the model is trained for (CC 316).

ALTER TABLE sections
  ADD COLUMN subject_code text NOT NULL DEFAULT 'CC 316',
  ADD COLUMN subject_name text NOT NULL DEFAULT 'Applications Development and Emerging Technologies';

ALTER TABLE sections
  DROP CONSTRAINT sections_code_term_id_key,
  ADD CONSTRAINT sections_code_subject_term_key UNIQUE (code, subject_code, term_id);

ALTER TABLE sections
  ALTER COLUMN subject_code DROP DEFAULT,
  ALTER COLUMN subject_name DROP DEFAULT;
