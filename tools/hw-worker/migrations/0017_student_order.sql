-- A teacher can put the students of a class in their own order (to match a gradebook or seating chart).
-- Students with no saved place (NULL) come after the ordered ones, A to Z, so new students land at the end.
ALTER TABLE students ADD COLUMN sort_order INTEGER;
