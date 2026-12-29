ALTER TABLE public.sender_instances ADD COLUMN IF NOT EXISTS last_synced_at timestamptz(6);
