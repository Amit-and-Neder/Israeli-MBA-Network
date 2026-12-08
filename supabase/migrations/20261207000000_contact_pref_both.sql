-- Ba-mba: members can prefer to be reached on both WhatsApp and email.
--
-- contact_pref now also takes 'both'. Choosing 'both' needs a shared email and a WhatsApp number.
-- (update_my_profile still only writes 'whatsapp' or 'email' and keeps the current value otherwise,
--  so the site saves the preference through update_my_contact.)
--
-- Run once: Supabase -> SQL Editor -> paste this file -> Run. Safe to run again.

alter table public.members drop constraint if exists members_contact_pref_check;
alter table public.members add constraint members_contact_pref_check
  check (contact_pref in ('whatsapp','email','both'));

create or replace function public.update_my_contact(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  ph  text := coalesce(trim(p->>'phone'), '');
  se  boolean := coalesce((p->>'shareEmail')::boolean, true);
  pr  text := p->>'pref';
begin
  if uid is null then raise exception 'not-logged-in' using errcode = '28000'; end if;
  if pr is null or pr not in ('whatsapp','email','both') then raise exception 'bad-pref' using errcode = '22023'; end if;
  if not se and ph = '' then raise exception 'share-one' using errcode = '22023'; end if;
  if (pr in ('whatsapp','both') and ph = '') or (pr in ('email','both') and not se) then
    raise exception 'pref-not-shared' using errcode = '22023';
  end if;
  update public.member_contacts set phone = ph, share_email = se where member_id = uid;
  if not found then raise exception 'no-profile' using errcode = 'P0002'; end if;
  update public.members set contact_pref = pr, updated_at = now() where id = uid;
end $$;
revoke execute on function public.update_my_contact(jsonb) from public, anon;
grant execute on function public.update_my_contact(jsonb) to authenticated;

-- Rollback:
-- update public.members set contact_pref = 'whatsapp' where contact_pref = 'both';
-- then re-run 20261128000000_contact_sharing.sql and restore the check to ('whatsapp','email').
