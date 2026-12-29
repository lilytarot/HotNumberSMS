ALTER TABLE public.sender_instances
  ADD COLUMN typing_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN typing_max_seconds INTEGER NOT NULL DEFAULT 8;

ALTER TABLE public.sender_instances
  ADD CONSTRAINT sender_instances_typing_max_seconds_check
  CHECK (typing_max_seconds BETWEEN 2 AND 10);

ALTER TABLE public.heating_messages
  ADD COLUMN typing_delay_ms INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.heating_messages
  ADD CONSTRAINT heating_messages_typing_delay_ms_check
  CHECK (typing_delay_ms BETWEEN 0 AND 10000);
