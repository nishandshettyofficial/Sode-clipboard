-- Create the clipboard_items table and private clipboard-files storage bucket.
-- All access is restricted to trusted server-side code (service_role).

create table if not exists public.clipboard_items (
  id uuid primary key default gen_random_uuid(),
  code_digest text not null,
  content_type text not null,
  text_content text,
  storage_path text,
  original_filename text,
  mime_type text,
  file_size_bytes bigint,
  created_at timestamptz not null default timezone('utc', now()),
  expires_at timestamptz not null default (timezone('utc', now()) + interval '1000 seconds'),

  constraint clipboard_items_code_digest_format
    check (code_digest ~ '^[0-9a-f]{64}$'),
  constraint clipboard_items_content_type_valid
    check (content_type in ('text', 'image', 'file')),
  constraint clipboard_items_expires_after_created
    check (expires_at > created_at),
  constraint clipboard_items_file_size_limit_10mb
    check (file_size_bytes is null or (file_size_bytes > 0 and file_size_bytes <= 10485760)),
  constraint clipboard_items_payload_consistency
    check (
      (
        content_type = 'text'
        and text_content is not null
        and char_length(text_content) > 0
        and storage_path is null
        and original_filename is null
        and file_size_bytes is null
      )
      or
      (
        content_type in ('image', 'file')
        and text_content is null
        and storage_path is not null
        and char_length(storage_path) > 0
        and original_filename is not null
        and char_length(original_filename) > 0
        and mime_type is not null
        and char_length(mime_type) > 0
        and file_size_bytes is not null
        and file_size_bytes > 0
        and file_size_bytes <= 10485760
      )
    )
);

-- Unique index on keyed HMAC-SHA256 retrieval code digests.
create unique index if not exists clipboard_items_code_digest_uidx
  on public.clipboard_items (code_digest);

-- Index on expiration timestamp for fast TTL filtering and cleanup.
create index if not exists clipboard_items_expires_at_idx
  on public.clipboard_items (expires_at);

-- Lock down table access: enable & force RLS with zero public/anon/authenticated policies.
alter table public.clipboard_items enable row level security;
alter table public.clipboard_items force row level security;

revoke all on table public.clipboard_items from public, anon, authenticated;
grant select, insert, delete on table public.clipboard_items to service_role;

-- Provision the private clipboard-files storage bucket (10 MB limit, public = false).
insert into storage.buckets (id, name, public, file_size_limit)
values ('clipboard-files', 'clipboard-files', false, 10485760)
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760;
