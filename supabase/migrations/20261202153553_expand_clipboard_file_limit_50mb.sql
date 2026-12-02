-- Safely expand the maximum file size limit from 10 MB to 50 MB (52,428,800 bytes)
-- on both public.clipboard_items and the private clipboard-files storage bucket.

alter table public.clipboard_items
  drop constraint if exists clipboard_items_file_size_limit_10mb,
  add constraint clipboard_items_file_size_limit_50mb
    check (file_size_bytes is null or (file_size_bytes > 0 and file_size_bytes <= 52428800));

alter table public.clipboard_items
  drop constraint if exists clipboard_items_payload_consistency,
  add constraint clipboard_items_payload_consistency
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
        and file_size_bytes <= 52428800
      )
    );

update storage.buckets
set public = false,
    file_size_limit = 52428800
where id = 'clipboard-files';
