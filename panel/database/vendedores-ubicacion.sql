-- Punto de trabajo elegido por cada trabajador para el día.
--
-- Antes un administrador asignaba la ubicación en la pestaña Asistencia.
-- Ahora cada usuario registrado elige su propio punto desde Vender o Asistencia.
-- El panel guarda la elección en el dispositivo y la publica aquí para que
-- administración vea el último punto elegido por cada persona.
--
-- Ejecutar una sola vez en Supabase (SQL Editor).

create table if not exists public.vendedores_ubicacion (
  email text primary key,
  ubicacion text not null,
  actualizado_por text,
  actualizado_en timestamptz not null default now()
);

-- Normaliza registros antiguos que decían solo "Alpha Móvil".
update public.vendedores_ubicacion
   set ubicacion = 'Alpha Móvil 1'
 where ubicacion = 'Alpha Móvil';

alter table public.vendedores_ubicacion enable row level security;

-- Todos los usuarios autenticados pueden ver dónde trabaja el equipo.
drop policy if exists "vendedores_ubicacion_lectura_autenticada" on public.vendedores_ubicacion;
create policy "vendedores_ubicacion_lectura_autenticada"
  on public.vendedores_ubicacion for select
  to authenticated
  using (true);

-- Cada usuario solo puede crear/actualizar/borrar su propia fila.
drop policy if exists "vendedores_ubicacion_insert_propio" on public.vendedores_ubicacion;
create policy "vendedores_ubicacion_insert_propio"
  on public.vendedores_ubicacion for insert
  to authenticated
  with check (lower(email) = lower(auth.jwt() ->> 'email'));

drop policy if exists "vendedores_ubicacion_update_propio" on public.vendedores_ubicacion;
create policy "vendedores_ubicacion_update_propio"
  on public.vendedores_ubicacion for update
  to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'))
  with check (lower(email) = lower(auth.jwt() ->> 'email'));

drop policy if exists "vendedores_ubicacion_delete_propio" on public.vendedores_ubicacion;
create policy "vendedores_ubicacion_delete_propio"
  on public.vendedores_ubicacion for delete
  to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'));

-- Comprobación rápida: debe devolver public / vendedores_ubicacion.
select table_schema, table_name
  from information_schema.tables
 where table_name = 'vendedores_ubicacion';
