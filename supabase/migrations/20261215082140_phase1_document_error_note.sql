-- Applied to project lahxraaasklyloqexktu as migration 20261215082140 (phase1_document_error_note).
alter table public.documents add column error text check (char_length(error) <= 300);
