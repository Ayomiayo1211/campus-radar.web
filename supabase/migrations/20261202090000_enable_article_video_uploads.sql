alter table storage.buckets
  alter column file_size_limit set default 104857600;

update storage.buckets
set file_size_limit = 104857600,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm']
where id = 'campus-radar-media';
