-- LUX directory database setup.
-- Paste all of this into Supabase > SQL Editor > New query, then tap Run.
-- It is safe to run again: it updates what already exists.

create extension if not exists pgcrypto;

-- ---------- Admins (you) ----------
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.admins enable row level security;
drop policy if exists "admins see themselves" on public.admins;
create policy "admins see themselves" on public.admins for select using (user_id = auth.uid());

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------- Site settings (one row) ----------
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  grace_hours int not null default 4 check (grace_hours between 0 and 720),
  auto_publish boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;
-- Premium-only features (messaging, reading more than review_limit reviews). Keep off until payments work.
alter table public.settings add column if not exists premium_locks boolean not null default false;
alter table public.settings add column if not exists review_limit int not null default 15 check (review_limit between 0 and 1000);
alter table public.settings enable row level security;
drop policy if exists "anyone reads settings" on public.settings;
create policy "anyone reads settings" on public.settings for select using (true);
drop policy if exists "admin changes settings" on public.settings;
create policy "admin changes settings" on public.settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------- Listings ----------
create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  category text not null default 'Spa' check (char_length(category) <= 40),
  city text not null check (char_length(city) between 1 and 60),
  area text check (char_length(area) <= 60),
  zip text check (char_length(zip) <= 10),
  addr text check (char_length(addr) <= 120),
  phone text check (char_length(phone) <= 30),
  site text check (site is null or site = '' or site ~* '^https://'),
  hours text check (char_length(hours) <= 100),
  about text check (char_length(about) <= 1500),
  banner_path text check (char_length(banner_path) <= 300),
  licensed boolean not null default false check (licensed),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reject_reason text check (char_length(reject_reason) <= 300),
  submitted_at timestamptz not null default now(),
  verified boolean not null default false,
  featured boolean not null default false,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Payments the business accepts (shown on the listing; the site takes no payments for them).
alter table public.listings add column if not exists payments text[] not null default '{}' check (cardinality(payments) <= 10);
alter table public.listings add column if not exists pay_other text check (char_length(pay_other) <= 60);
alter table public.listings add column if not exists parking boolean;
-- Map position (worked out from the address, or set by dragging the pin).
alter table public.listings add column if not exists lat double precision check (lat between -90 and 90);
alter table public.listings add column if not exists lng double precision check (lng between -180 and 180);
-- Extra listing photos (up to 3), shown in Discover and on the listing page.
alter table public.listings add column if not exists photos text[] not null default '{}';
alter table public.listings drop constraint if exists listings_photos_max;
alter table public.listings add constraint listings_photos_max check (cardinality(photos) <= 3);
create or replace function public.listings_photos_guard() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from unnest(new.photos) p where p is null or char_length(p) > 300 or p not like new.owner::text || '/%') then
    raise exception 'Photos must be uploaded by the listing owner';
  end if;
  return new;
end $$;
drop trigger if exists listings_photos_guard on public.listings;
create trigger listings_photos_guard before insert or update of photos on public.listings
  for each row execute function public.listings_photos_guard();
create index if not exists listings_owner_idx on public.listings(owner);
create index if not exists listings_city_idx on public.listings(city);

-- A new listing goes live at once with an "Unverified" tag, and you have
-- grace_hours to Verify or Deny it. Denied or hidden listings come down.
-- If you turn auto_publish off, new listings wait for your Verify instead.
create or replace function public.listing_is_live(st text, sub timestamptz, hid boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select not hid and (
    st = 'approved' or
    (st = 'pending' and exists (select 1 from public.settings s where s.auto_publish))
  );
$$;
grant execute on function public.listing_is_live(text, timestamptz, boolean) to anon, authenticated;

alter table public.listings enable row level security;
drop policy if exists "public reads live listings" on public.listings;
create policy "public reads live listings" on public.listings for select
  using (public.listing_is_live(status, submitted_at, hidden) or owner = auth.uid() or public.is_admin());
drop policy if exists "owners add listings" on public.listings;
create policy "owners add listings" on public.listings for insert to authenticated with check (owner = auth.uid());
drop policy if exists "owners or admin edit" on public.listings;
create policy "owners or admin edit" on public.listings for update to authenticated
  using (owner = auth.uid() or public.is_admin()) with check (owner = auth.uid() or public.is_admin());
drop policy if exists "owners or admin delete" on public.listings;
create policy "owners or admin delete" on public.listings for delete to authenticated
  using (owner = auth.uid() or public.is_admin());

-- Business owners can't approve, verify, feature or unhide their own listings.
-- Only brand-new listings go to your review queue. Later edits by the owner
-- (description, phone, address, hours, pictures) go live at once and keep
-- the listing's current status, so a Verified listing stays Verified.
create or replace function public.listings_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_admin() then
      if (select count(*) from public.listings where owner = auth.uid()) >= 20 then
        raise exception 'You can have up to 20 listings.';
      end if;
      new.owner := auth.uid();
      new.status := 'pending'; new.reject_reason := null;
      new.verified := false; new.featured := false; new.hidden := false;
    end if;
    new.submitted_at := now();
    new.created_at := now();
  else
    if not public.is_admin() then
      new.owner := old.owner;
      new.verified := old.verified; new.featured := old.featured; new.hidden := old.hidden;
      new.status := old.status; new.reject_reason := old.reject_reason; new.submitted_at := old.submitted_at;
    end if;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists listings_guard on public.listings;
create trigger listings_guard before insert or update on public.listings
  for each row execute function public.listings_guard();

-- ---------- Profiles (username and city; phone is private) ----------
-- Each person sees and edits only their own profile. You (admin) can see all.
-- Email isn't copied here: it stays with the login.
create table if not exists public.profiles (
  id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_.-]{3,30}$'),
  city text check (char_length(city) <= 60),
  phone text check (char_length(phone) <= 30),
  kind text not null default 'visitor' check (kind in ('visitor','business')),
  updated_at timestamptz not null default now()
);
alter table public.profiles add column if not exists kind text not null default 'visitor' check (kind in ('visitor','business'));
alter table public.profiles add column if not exists premium boolean not null default false;
alter table public.profiles add column if not exists avatar_path text check (char_length(avatar_path) <= 300);

create or replace function public.is_premium() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select premium from public.profiles where id = auth.uid()), false);
$$;
grant execute on function public.is_premium() to anon, authenticated;

-- People can't make themselves Premium; only you (admin) or, later, a payment webhook can.
-- Only Premium members can set their own avatar picture.
create or replace function public.profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Applies to signed-in members; you (admin) and server-side payment code are exempt.
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then new.premium := false; new.avatar_path := null;
    else
      new.premium := old.premium;
      if not old.premium and new.avatar_path is distinct from old.avatar_path and new.avatar_path is not null then
        new.avatar_path := old.avatar_path;
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before insert or update on public.profiles
  for each row execute function public.profiles_guard();

-- For you (admin): turn Premium on or off for a member by hand, until payments are connected.
create or replace function public.admin_set_premium(member uuid, on_off boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update public.profiles set premium = on_off, avatar_path = case when on_off then avatar_path else null end where id = member;
end $$;
revoke all on function public.admin_set_premium(uuid, boolean) from public, anon;
grant execute on function public.admin_set_premium(uuid, boolean) to authenticated;

create unique index if not exists profiles_username_idx on public.profiles (lower(username));
alter table public.profiles enable row level security;
drop policy if exists "people read own profile" on public.profiles;
create policy "people read own profile" on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
drop policy if exists "people create own profile" on public.profiles;
create policy "people create own profile" on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists "people edit own profile" on public.profiles;
create policy "people edit own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists "people delete own profile" on public.profiles;
create policy "people delete own profile" on public.profiles for delete to authenticated using (id = auth.uid() or public.is_admin());

-- Lets a signed-in person delete their whole account (profile, listings, favorites go with it).
create or replace function public.delete_my_account() returns void
language sql security definer set search_path = public, auth as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Member list for you (admin only): email from the login plus profile details.
drop function if exists public.admin_members();
create or replace function public.admin_members()
returns table (id uuid, email text, username text, kind text, city text, phone text, premium boolean, joined timestamptz)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.email::text, p.username, p.kind, p.city, p.phone, coalesce(p.premium, false), u.created_at
  from auth.users u left join public.profiles p on p.id = u.id
  where public.is_admin()
  order by u.created_at desc;
$$;
revoke all on function public.admin_members() from public, anon;
grant execute on function public.admin_members() to authenticated;

-- ---------- Favorites (each signed-in visitor's own, up to 15) ----------
create table if not exists public.favorites (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);
alter table public.favorites enable row level security;
drop policy if exists "people see own favorites" on public.favorites;
create policy "people see own favorites" on public.favorites for select to authenticated using (user_id = auth.uid());
drop policy if exists "people add own favorites" on public.favorites;
create policy "people add own favorites" on public.favorites for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "people remove own favorites" on public.favorites;
create policy "people remove own favorites" on public.favorites for delete to authenticated using (user_id = auth.uid());
create or replace function public.favorites_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.favorites where user_id = new.user_id) >= 15 then
    raise exception 'You can save up to 15 favorites.';
  end if;
  return new;
end $$;
drop trigger if exists favorites_limit on public.favorites;
create trigger favorites_limit before insert on public.favorites
  for each row execute function public.favorites_limit();

-- ---------- Reports from visitors ----------
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 60),
  details text check (char_length(details) <= 500),
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;
drop policy if exists "anyone can report" on public.reports;
create policy "anyone can report" on public.reports for insert to anon, authenticated with check (true);
drop policy if exists "admin reads reports" on public.reports;
create policy "admin reads reports" on public.reports for select using (public.is_admin());
drop policy if exists "admin clears reports" on public.reports;
create policy "admin clears reports" on public.reports for delete using (public.is_admin());

-- ---------- Public names (username and city only) ----------
drop view if exists public.public_profiles;
create view public.public_profiles as
  select id, username, avatar_path from public.profiles;
grant select on public.public_profiles to anon, authenticated;

-- ---------- Messages between visitors and businesses ----------
-- Only the two people in a conversation can read it; you (admin) can too, for safety.
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  visitor uuid not null default auth.uid() references auth.users(id) on delete cascade,
  business uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  last_sender uuid,
  visitor_read_at timestamptz not null default now(),
  business_read_at timestamptz not null default to_timestamp(0),
  blocked_by uuid,
  unique (listing_id, visitor)
);
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists messages_conv_idx on public.messages(conversation_id, created_at);

create or replace function public.in_conversation(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.conversations c where c.id = cid and auth.uid() in (c.visitor, c.business));
$$;
grant execute on function public.in_conversation(uuid) to authenticated;

alter table public.conversations enable row level security;
drop policy if exists "people see own conversations" on public.conversations;
create policy "people see own conversations" on public.conversations for select to authenticated
  using (auth.uid() in (visitor, business) or public.is_admin());
drop policy if exists "visitors start conversations" on public.conversations;
create policy "visitors start conversations" on public.conversations for insert to authenticated
  with check (visitor = auth.uid());
drop policy if exists "people update own conversations" on public.conversations;
create policy "people update own conversations" on public.conversations for update to authenticated
  using (auth.uid() in (visitor, business)) with check (auth.uid() in (visitor, business));

create or replace function public.conversations_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare own uuid; live boolean;
begin
  if tg_op = 'INSERT' then
    select owner, public.listing_is_live(status, submitted_at, hidden) into own, live from public.listings where id = new.listing_id;
    if own is null or not live then raise exception 'This listing can''t take messages.'; end if;
    if own = auth.uid() then raise exception 'You can''t message your own listing.'; end if;
    if (select premium_locks from public.settings where id = 1) and not public.is_premium() and not public.is_admin() then
      raise exception 'Messaging is for Premium members.';
    end if;
    new.visitor := auth.uid(); new.business := own; new.blocked_by := null; new.last_sender := null;
    new.created_at := now(); new.last_at := now(); new.visitor_read_at := now(); new.business_read_at := to_timestamp(0);
  else
    if pg_trigger_depth() > 1 then return new; end if; -- updates made by a new message
    -- People can only mark their own side read, and block or unblock from their own side.
    new.listing_id := old.listing_id; new.visitor := old.visitor; new.business := old.business;
    new.created_at := old.created_at; new.last_at := old.last_at; new.last_sender := old.last_sender;
    if auth.uid() = old.visitor then new.business_read_at := old.business_read_at; else new.visitor_read_at := old.visitor_read_at; end if;
    if new.blocked_by is distinct from old.blocked_by then
      if not ((old.blocked_by is null and new.blocked_by = auth.uid()) or (old.blocked_by = auth.uid() and new.blocked_by is null)) then
        new.blocked_by := old.blocked_by;
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists conversations_guard on public.conversations;
create trigger conversations_guard before insert or update on public.conversations
  for each row execute function public.conversations_guard();

alter table public.messages enable row level security;
drop policy if exists "people read own messages" on public.messages;
create policy "people read own messages" on public.messages for select to authenticated
  using (public.in_conversation(conversation_id) or public.is_admin());
drop policy if exists "people send messages" on public.messages;
create policy "people send messages" on public.messages for insert to authenticated
  with check (sender = auth.uid() and public.in_conversation(conversation_id));

create or replace function public.messages_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare c public.conversations;
begin
  select * into c from public.conversations where id = new.conversation_id;
  if c.blocked_by is not null then raise exception 'This conversation is blocked.'; end if;
  if (select count(*) from public.messages where sender = auth.uid() and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'You''re sending messages too fast. Please wait a bit.';
  end if;
  new.sender := auth.uid(); new.created_at := now();
  update public.conversations set last_at = now(), last_sender = auth.uid(),
    visitor_read_at = case when auth.uid() = c.visitor then now() else visitor_read_at end,
    business_read_at = case when auth.uid() = c.business then now() else business_read_at end
  where id = c.id;
  return new;
end $$;
drop trigger if exists messages_guard on public.messages;
create trigger messages_guard before insert on public.messages
  for each row execute function public.messages_guard();

-- Reports can also point at a conversation.
alter table public.reports add column if not exists conversation_id uuid references public.conversations(id) on delete set null;

-- ---------- Reviews (free, from signed-in members) ----------
-- One review per member per listing. The author can edit or delete it; the
-- business can post one public reply; you (admin) can remove any review.
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  author uuid not null default auth.uid() references auth.users(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  body text check (char_length(body) <= 1000),
  reply text check (char_length(reply) <= 1000),
  reply_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (listing_id, author)
);
alter table public.reviews add column if not exists by_admin boolean not null default false;
alter table public.reviews enable row level security;
drop policy if exists "anyone reads reviews" on public.reviews;
create policy "anyone reads reviews" on public.reviews for select using (true);
drop policy if exists "members write reviews" on public.reviews;
create policy "members write reviews" on public.reviews for insert to authenticated with check (author = auth.uid());
drop policy if exists "author or business updates review" on public.reviews;
create policy "author or business updates review" on public.reviews for update to authenticated
  using (author = auth.uid() or exists (select 1 from public.listings l where l.id = listing_id and l.owner = auth.uid()))
  with check (author = auth.uid() or exists (select 1 from public.listings l where l.id = listing_id and l.owner = auth.uid()));
drop policy if exists "author or admin deletes review" on public.reviews;
create policy "author or admin deletes review" on public.reviews for delete to authenticated
  using (author = auth.uid() or public.is_admin());

create or replace function public.reviews_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare own uuid;
begin
  select owner into own from public.listings where id = new.listing_id;
  if tg_op = 'INSERT' then
    if own = auth.uid() and not public.is_admin() then raise exception 'You can''t review your own listing.'; end if;
    if (select premium_locks from public.settings where id = 1) and not public.is_premium() and not public.is_admin() then
      raise exception 'Writing reviews is a Premium perk.';
    end if;
    if (select count(*) from public.reviews where author = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
      raise exception 'Please wait a bit before posting more reviews.';
    end if;
    new.author := auth.uid(); new.reply := null; new.reply_at := null; new.by_admin := public.is_admin();
    new.created_at := now(); new.updated_at := now();
  else
    new.listing_id := old.listing_id; new.author := old.author; new.created_at := old.created_at; new.by_admin := old.by_admin;
    if auth.uid() = old.author then
      new.reply := old.reply; new.reply_at := old.reply_at; new.updated_at := now();
    elsif auth.uid() = own then
      new.rating := old.rating; new.body := old.body; new.updated_at := old.updated_at;
      new.reply_at := case when new.reply is distinct from old.reply then now() else old.reply_at end;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists reviews_guard on public.reviews;
create trigger reviews_guard before insert or update on public.reviews
  for each row execute function public.reviews_guard();

create or replace view public.listing_ratings as
  select listing_id, round(avg(rating)::numeric, 1) as avg_rating, count(*)::int as review_count
  from public.reviews group by listing_id;
grant select on public.listing_ratings to anon, authenticated;

alter table public.reports add column if not exists review_id uuid references public.reviews(id) on delete set null;

-- ---------- Updates businesses post (shown on the listing, and as alerts to fans) ----------
create table if not exists public.listing_updates (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  author uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists listing_updates_idx on public.listing_updates(listing_id, created_at desc);
alter table public.listing_updates enable row level security;
drop policy if exists "anyone reads updates" on public.listing_updates;
create policy "anyone reads updates" on public.listing_updates for select using (true);
drop policy if exists "owners post updates" on public.listing_updates;
create policy "owners post updates" on public.listing_updates for insert to authenticated
  with check (author = auth.uid() and exists (select 1 from public.listings l where l.id = listing_id and l.owner = auth.uid()));
drop policy if exists "owners or admin delete updates" on public.listing_updates;
create policy "owners or admin delete updates" on public.listing_updates for delete to authenticated
  using (author = auth.uid() or public.is_admin());
create or replace function public.updates_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.listing_updates where listing_id = new.listing_id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You can post up to 5 updates a day per listing.';
  end if;
  new.author := auth.uid(); new.created_at := now();
  return new;
end $$;
drop trigger if exists updates_guard on public.listing_updates;
create trigger updates_guard before insert on public.listing_updates
  for each row execute function public.updates_guard();

-- ---------- Site pictures (home banner, city photos) ----------
create table if not exists public.site_images (
  key text primary key check (char_length(key) <= 80),
  path text not null check (char_length(path) <= 300),
  credit text check (char_length(credit) <= 200),
  updated_at timestamptz not null default now()
);
alter table public.site_images enable row level security;
drop policy if exists "anyone reads site images" on public.site_images;
create policy "anyone reads site images" on public.site_images for select using (true);
drop policy if exists "admin manages site images" on public.site_images;
create policy "admin manages site images" on public.site_images for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- Picture storage ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('banners', 'banners', true, 5242880, array['image/jpeg','image/png','image/webp']),
       ('site', 'site', true, 8388608, array['image/jpeg','image/png','image/webp']),
       ('avatars', 'avatars', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "owners upload banners" on storage.objects;
create policy "owners upload banners" on storage.objects for insert to authenticated
  with check (bucket_id = 'banners' and (storage.foldername(name))[1] = auth.uid()::text
    and (public.is_admin() or exists (select 1 from public.listings l where l.owner = auth.uid())));
drop policy if exists "owners change banners" on storage.objects;
create policy "owners change banners" on storage.objects for update to authenticated
  using (bucket_id = 'banners' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists "owners delete banners" on storage.objects;
create policy "owners delete banners" on storage.objects for delete to authenticated
  using (bucket_id = 'banners' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists "premium members upload avatars" on storage.objects;
create policy "premium members upload avatars" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text and public.is_premium());
drop policy if exists "members delete own avatars" on storage.objects;
create policy "members delete own avatars" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists "admin uploads site pictures" on storage.objects;
create policy "admin uploads site pictures" on storage.objects for insert to authenticated
  with check (bucket_id = 'site' and public.is_admin());
drop policy if exists "admin changes site pictures" on storage.objects;
create policy "admin changes site pictures" on storage.objects for update to authenticated
  using (bucket_id = 'site' and public.is_admin());
drop policy if exists "admin deletes site pictures" on storage.objects;
create policy "admin deletes site pictures" on storage.objects for delete to authenticated
  using (bucket_id = 'site' and public.is_admin());

-- ---------- Make yourself the admin ----------
-- Do this AFTER you sign up on your own website.
-- Put your sign-up email between the quotes, select just these two lines, and tap Run:
--
-- insert into public.admins (user_id)
--   select id from auth.users where email = 'your-email@example.com' on conflict do nothing;

-- ---------- Owner tools: suspend members, popularity ----------
-- Suspended members can't post listings, messages, reviews or updates, and
-- their listings come down. Unsuspending brings those listings back.
create table if not exists public.bans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reason text check (char_length(reason) <= 300),
  banned_at timestamptz not null default now()
);
alter table public.bans enable row level security;
drop policy if exists "admin reads bans" on public.bans;
create policy "admin reads bans" on public.bans for select to authenticated using (public.is_admin());
alter table public.listings add column if not exists ban_hidden boolean not null default false;

create or replace function public.is_banned(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bans where user_id = uid);
$$;
grant execute on function public.is_banned(uuid) to anon, authenticated;

create or replace function public.block_banned() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() and public.is_banned(auth.uid()) then
    raise exception 'Your account is suspended.';
  end if;
  if tg_op = 'UPDATE' and tg_table_name = 'listings' and not public.is_admin() then
    new.ban_hidden := old.ban_hidden;
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['listings','messages','reviews','conversations','listing_updates'] loop
    execute format('drop trigger if exists block_banned on public.%I', t);
    execute format('create trigger block_banned before insert or update on public.%I for each row execute function public.block_banned()', t);
  end loop;
end $$;

create or replace function public.admin_set_banned(member uuid, on_off boolean, why text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if member = auth.uid() then raise exception 'You can''t suspend your own account.'; end if;
  if on_off then
    insert into public.bans (user_id, reason) values (member, left(why, 300))
      on conflict (user_id) do update set reason = excluded.reason, banned_at = now();
    update public.listings set hidden = true, ban_hidden = true where owner = member and not hidden;
  else
    delete from public.bans where user_id = member;
    update public.listings set hidden = false, ban_hidden = false where owner = member and ban_hidden;
  end if;
end $$;
revoke all on function public.admin_set_banned(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_banned(uuid, boolean, text) to authenticated;

drop function if exists public.admin_members();
create or replace function public.admin_members()
returns table (id uuid, email text, username text, kind text, city text, phone text, premium boolean, joined timestamptz, banned boolean)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.email::text, p.username, p.kind, p.city, p.phone, coalesce(p.premium, false), u.created_at,
         exists (select 1 from public.bans b where b.user_id = u.id)
  from auth.users u left join public.profiles p on p.id = u.id
  where public.is_admin()
  order by u.created_at desc;
$$;
revoke all on function public.admin_members() from public, anon;
grant execute on function public.admin_members() to authenticated;

-- How many people saved each listing (counts only, no names), for ranking Featured by popularity.
create or replace view public.listing_popularity as
  select listing_id, count(*)::int as saves from public.favorites group by listing_id;
grant select on public.listing_popularity to anon, authenticated;

-- 3. Slow down report spam: at most 20 reports an hour across the site from signed-out visitors,
--    and 10 an hour per signed-in member.
create or replace function public.reports_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    if (select count(*) from public.reports where reporter is null and created_at > now() - interval '1 hour') >= 20 then
      raise exception 'Too many reports right now. Please try again later.';
    end if;
  elsif (select count(*) from public.reports where reporter = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Please wait a bit before sending more reports.';
  end if;
  new.reporter := auth.uid(); new.created_at := now();
  return new;
end $$;
alter table public.reports add column if not exists reporter uuid references auth.users(id) on delete set null;
drop trigger if exists reports_guard on public.reports;
create trigger reports_guard before insert on public.reports
  for each row execute function public.reports_guard();
