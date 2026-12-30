-- Backup na nuvem (opcional): espaço privado "backups". Cada pessoa logada só lê, envia,
-- substitui e apaga arquivos dentro da própria pasta, cujo nome é o id da conta
-- (ex.: backups/<id da conta>/rookcase.pgn). Sem login, nada.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('backups', 'backups', false, 52428800, null)
on conflict (id) do nothing;

create policy "backups: ler os próprios"
  on storage.objects for select to authenticated
  using (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "backups: enviar os próprios"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "backups: substituir os próprios"
  on storage.objects for update to authenticated
  using (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "backups: apagar os próprios"
  on storage.objects for delete to authenticated
  using (bucket_id = 'backups' and (storage.foldername(name))[1] = (select auth.uid())::text);
