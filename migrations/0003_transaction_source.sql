-- Records whether an automated entry came from a bank notification or a slip OCR scan
-- so semantic deduplication only merges cross-source duplicates (notification <-> slip)
-- and never drops legitimate rapid repeated transfers from the same source.
ALTER TABLE transactions ADD COLUMN source TEXT;
