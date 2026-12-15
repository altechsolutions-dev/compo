alter table public.players
  drop constraint if exists players_organization_id_user_id_fkey,
  add column if not exists display_name text,
  add column if not exists is_guest boolean not null default false;

do $$
begin
  if not exists (
    select 1
    from pg_constraint as constraint_info
    where constraint_info.conrelid = 'public.players'::regclass
      and constraint_info.conname = 'players_organization_id_fkey'
  ) then
    alter table public.players
      add constraint players_organization_id_fkey
      foreign key (organization_id)
      references public.organizations (id)
      on delete cascade;
  end if;

  if not exists (
    select 1
    from pg_constraint as constraint_info
    where constraint_info.conrelid = 'public.players'::regclass
      and constraint_info.conname = 'players_guest_display_name_check'
  ) then
    alter table public.players
      add constraint players_guest_display_name_check check (
        (is_guest and display_name is not null
          and char_length(trim(display_name)) between 1 and 40)
        or (not is_guest and display_name is null)
      );
  end if;
end;
$$;

create unique index if not exists players_guest_name_per_organization_idx
  on public.players (organization_id, lower(trim(display_name)))
  where is_guest;

create or replace function public.create_player_for_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_player then
    insert into public.players (organization_id, user_id)
    values (new.organization_id, new.user_id)
    on conflict (organization_id, user_id) do nothing;
  else
    delete from public.players
    where organization_id = new.organization_id
      and user_id = new.user_id
      and not is_guest;
  end if;
  return new;
end;
$$;

create or replace function public.delete_player_for_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.players
  where organization_id = old.organization_id
    and user_id = old.user_id
    and not is_guest;
  return old;
end;
$$;

drop trigger if exists organization_members_delete_player_after_delete
  on public.organization_members;
create trigger organization_members_delete_player_after_delete
after delete on public.organization_members
for each row execute function public.delete_player_for_membership();

revoke all on function public.create_player_for_membership() from public;
revoke all on function public.delete_player_for_membership() from public;

create or replace function public.get_my_organizations()
returns table (
  organization_id uuid,
  organization_name text,
  invite_code text,
  role text,
  member_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select org.id, org.name, org.invite_code, membership.role,
    (select count(*) from public.organization_members as all_members
     where all_members.organization_id = org.id and all_members.is_player)
    + (select count(*) from public.players as guest
       where guest.organization_id = org.id and guest.is_guest)
  from public.organizations as org
  join public.organization_members as membership
    on membership.organization_id = org.id
  where membership.user_id = (select auth.uid())
  order by membership.joined_at desc;
$$;

drop function if exists public.get_organization_members(uuid);

create function public.get_organization_members(p_organization_id uuid)
returns table (user_id uuid, display_name text, role text, is_guest boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.organization_members as membership
    where membership.organization_id = p_organization_id
      and membership.user_id = auth.uid()
  ) then
    raise exception 'Organization membership required';
  end if;

  return query
  select roster.user_id, roster.display_name, roster.role, roster.is_guest
  from (
    select member.user_id, member.display_name, member.role, false as is_guest,
      member.joined_at as added_at
    from public.organization_members as member
    where member.organization_id = p_organization_id and member.is_player
    union all
    select guest.user_id, guest.display_name, 'member'::text, true,
      guest.created_at
    from public.players as guest
    where guest.organization_id = p_organization_id and guest.is_guest
  ) as roster
  order by roster.added_at, roster.user_id;
end;
$$;

create or replace function public.add_guest_to_match(
  p_match_id uuid,
  p_guest_name text
)
returns table (guest_id uuid, attendees uuid[], attendee_names jsonb)
language plpgsql
security definer
set search_path = ''
as $$
declare
  match_organization_id uuid;
  match_capacity integer;
  match_status text;
  attendee_count integer;
  new_guest_id uuid;
  clean_name text := trim(p_guest_name);
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select slot.organization_id, slot.max_players, slot.status
  into match_organization_id, match_capacity, match_status
  from public.match_slots as slot where slot.id = p_match_id for update;
  if match_organization_id is null then raise exception 'Match not found'; end if;
  if not exists (
    select 1 from public.organization_members as membership
    where membership.organization_id = match_organization_id
      and membership.user_id = auth.uid()
  ) then raise exception 'Organization membership required'; end if;
  if match_status <> 'scheduled' then raise exception 'Match is not open'; end if;
  if clean_name is null or char_length(clean_name) not between 1 and 40 then
    raise exception 'Guest name must contain 1 to 40 characters';
  end if;

  perform 1 from public.organizations as org
  where org.id = match_organization_id
  for update;

  select guest.user_id into new_guest_id
  from public.players as guest
  where guest.organization_id = match_organization_id
    and guest.is_guest
    and lower(trim(guest.display_name)) = lower(clean_name);

  if new_guest_id is not null and exists (
    select 1 from public.match_slot_attendees as attendee
    where attendee.match_slot_id = p_match_id
      and attendee.user_id = new_guest_id
  ) then
    raise exception 'Guest is already registered';
  end if;

  select count(*)::integer into attendee_count
  from public.match_slot_attendees as attendee
  where attendee.match_slot_id = p_match_id;
  if attendee_count >= match_capacity then raise exception 'Match is full'; end if;

  if new_guest_id is null then
    loop
      new_guest_id := gen_random_uuid();
      exit when not exists (
        select 1 from auth.users where id = new_guest_id
      ) and not exists (
        select 1 from public.players where user_id = new_guest_id
      );
    end loop;

    insert into public.players (
      organization_id, user_id, display_name, is_guest
    ) values (
      match_organization_id, new_guest_id, clean_name, true
    );
  end if;

  insert into public.match_slot_attendees (
    match_slot_id, user_id, guest_name
  ) values (p_match_id, new_guest_id, clean_name);

  return query
  select
    new_guest_id,
    array_agg(attendee.user_id order by attendee.registered_at),
    coalesce(jsonb_object_agg(attendee.user_id::text, attendee.guest_name)
      filter (where attendee.guest_name is not null), '{}'::jsonb)
  from public.match_slot_attendees as attendee
  where attendee.match_slot_id = p_match_id;
end;
$$;

revoke all on function public.get_my_organizations() from public;
revoke all on function public.get_organization_members(uuid) from public;
revoke all on function public.add_guest_to_match(uuid, text) from public;
grant execute on function public.get_my_organizations() to authenticated;
grant execute on function public.get_organization_members(uuid) to authenticated;
grant execute on function public.add_guest_to_match(uuid, text) to authenticated;

notify pgrst, 'reload schema';
