create extension if not exists "pgcrypto";

create type public.booking_status as enum (
  'confirmed',
  'cancelled',
  'completed',
  'no_show'
);

create type public.membership_status as enum (
  'pending',
  'active',
  'past_due',
  'cancelled',
  'expired'
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workout_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  programme_id text not null,
  completed_exercises jsonb not null default '[]'::jsonb,
  workouts_completed integer not null default 0 check (workouts_completed >= 0),
  minutes_trained integer not null default 0 check (minutes_trained >= 0),
  notes text not null default '',
  updated_at timestamptz not null default now(),
  unique(user_id, programme_id)
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_name text not null,
  customer_email text not null,
  booking_date date not null,
  booking_time time not null,
  timezone text not null default 'Asia/Kolkata',
  goal text not null,
  training_format text not null,
  status public.booking_status not null default 'confirmed',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('stripe', 'razorpay')),
  plan_code text not null,
  billing_period text not null check (billing_period in ('monthly', 'annual')),
  provider_customer_id text,
  provider_subscription_id text unique,
  status public.membership_status not null default 'pending',
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('stripe', 'razorpay')),
  provider_event_id text not null unique,
  event_type text not null,
  payload jsonb not null,
  processed_at timestamptz not null default now()
);

create index workout_progress_user_idx on public.workout_progress(user_id);
create index bookings_user_idx on public.bookings(user_id);
create index bookings_date_idx on public.bookings(booking_date, booking_time);
create index memberships_user_idx on public.memberships(user_id);
create index memberships_provider_subscription_idx on public.memberships(provider_subscription_id);

alter table public.profiles enable row level security;
alter table public.workout_progress enable row level security;
alter table public.bookings enable row level security;
alter table public.memberships enable row level security;
alter table public.payment_events enable row level security;

create policy "Users can read their own profile"
on public.profiles for select
to authenticated
using ((select auth.uid()) = id);

create policy "Users can update their own profile"
on public.profiles for update
to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

create policy "Users can read their own progress"
on public.workout_progress for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can insert their own progress"
on public.workout_progress for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their own progress"
on public.workout_progress for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can delete their own progress"
on public.workout_progress for delete
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can read their own bookings"
on public.bookings for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can create their own bookings"
on public.bookings for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their own bookings"
on public.bookings for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users can read their own membership"
on public.memberships for select
to authenticated
using ((select auth.uid()) = user_id);

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (
    id,
    full_name,
    email
  )
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, '')
  );

  return new;
end;
$$;

create trigger create_profile_after_signup
after insert on auth.users
for each row
execute procedure public.create_profile_for_new_user();

revoke execute on function public.create_profile_for_new_user() from public, anon, authenticated;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_updated_at
before update on public.profiles
for each row execute procedure public.set_updated_at();

create trigger progress_updated_at
before update on public.workout_progress
for each row execute procedure public.set_updated_at();

create trigger bookings_updated_at
before update on public.bookings
for each row execute procedure public.set_updated_at();

create trigger memberships_updated_at
before update on public.memberships
for each row execute procedure public.set_updated_at();
