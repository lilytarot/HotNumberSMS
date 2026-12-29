CREATE TABLE public.muse_media (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  api_key_id UUID NOT NULL,
  storage_key TEXT,
  media_type TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size BIGINT NOT NULL,
  original_name TEXT NOT NULL,
  duration_seconds DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'uploading',
  upload_expires_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ(6),
  CONSTRAINT muse_media_pkey PRIMARY KEY (id),
  CONSTRAINT muse_media_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.muse_api_keys(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT muse_media_byte_size_check CHECK (byte_size > 0 AND byte_size <= 16777216),
  CONSTRAINT muse_media_status_check CHECK (status IN ('uploading', 'ready', 'failed', 'deleted'))
);
CREATE INDEX muse_media_api_key_id_status_created_at_idx ON public.muse_media(api_key_id, status, created_at);

CREATE TABLE public.muse_media_rate_limits (
  api_key_id UUID NOT NULL,
  window_at TIMESTAMPTZ(6) NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT muse_media_rate_limits_pkey PRIMARY KEY (api_key_id, window_at),
  CONSTRAINT muse_media_rate_limits_api_key_id_fkey FOREIGN KEY (api_key_id) REFERENCES public.muse_api_keys(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX muse_media_rate_limits_window_at_idx ON public.muse_media_rate_limits(window_at);

ALTER TABLE public.heating_messages
  ADD COLUMN media_id UUID,
  ADD COLUMN media_type TEXT,
  ADD COLUMN caption TEXT,
  ADD COLUMN voice_note BOOLEAN NOT NULL DEFAULT FALSE,
  ADD CONSTRAINT heating_messages_media_id_fkey FOREIGN KEY (media_id) REFERENCES public.muse_media(id) ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX heating_messages_media_id_idx ON public.heating_messages(media_id);
