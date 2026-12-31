-- KinoTix Together. No subscriptions, no membership lists or votes in exposed schemas.
-- The public invoker functions delegate to a fixed, non-exposed schema. Its two
-- privileged entry points validate auth.uid(), membership and all write operations.
create schema kinotix_social;
revoke all on schema kinotix_social from public, anon, authenticated;
grant usage on schema kinotix_social to authenticated;
alter default privileges in schema kinotix_social revoke execute on functions from public;

create table kinotix_social.rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),
  host_id uuid not null,
  kind text not null check (kind in ('watch','match')),
  created_at timestamptz not null default clock_timestamp(),
  invite_until timestamptz not null default (clock_timestamp() + interval '2 hours'),
  expires_at timestamptz not null default (clock_timestamp() + interval '12 hours'),
  locked boolean not null default false,
  revision bigint not null default 0,
  media jsonb, duration double precision, edition text,
  anchor double precision not null default 0,
  at_ms bigint not null default 0,
  playing boolean not null default false,
  resume_buffer boolean not null default false,
  started boolean not null default false
);
create index rooms_expires on kinotix_social.rooms(expires_at);
create index rooms_owner on kinotix_social.rooms(host_id,expires_at);
create table kinotix_social.members (
  room_id uuid not null references kinotix_social.rooms on delete cascade,
  actor uuid not null references auth.users(id) on delete cascade,
  seat int not null check (seat > 0),
  seen timestamptz not null default clock_timestamp(),
  ready boolean not null default false,
  buffering boolean not null default false,
  reason text not null default '',
  items text[] not null default '{}',
  votes jsonb not null default '{}',
  primary key(room_id,actor), unique(room_id,seat)
);
create index members_actor on kinotix_social.members(actor);
create table kinotix_social.limits (
  actor uuid primary key references auth.users(id) on delete cascade,
  minute timestamptz not null, attempts int not null
);

create function kinotix_social.valid_id(t text) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(t ~ '^(tt[0-9]{7,12}|n[0-9a-f]{64})$',false)
$$;
create function kinotix_social.valid_media(m jsonb) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(jsonb_typeof(m) = 'object' and m - array['id','alias','season','episode'] = '{}'::jsonb
   and kinotix_social.valid_id(m->>'id') and kinotix_social.valid_id(m->>'alias')
   and jsonb_typeof(m->'season')='number' and jsonb_typeof(m->'episode')='number'
   and ((m->>'season'='0' and m->>'episode'='0')
     or (m->>'season' ~ '^[1-9][0-9]{0,2}$' and m->>'episode' ~ '^[1-9][0-9]{0,3}$')),false)
$$;
create function kinotix_social.room_rpc(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  action text := p->>'op';
  r kinotix_social.rooms%rowtype;
  self kinotix_social.members%rowtype;
  stamp timestamptz := clock_timestamp();
  ms bigint;
  counted int;
  codes text[] := '{}';
  common_ids text[] := '{}';
  matches text[] := '{}';
  member_list jsonb;
  target_id uuid;
  next_host uuid;
  playing_at double precision;
  pos double precision;
  length_sec double precision;
  cut text;
  reason_text text := '';
  conflict boolean := false;
  changed boolean := false;
  denied constant jsonb := '{"ok":false,"error":"denied"}';
  invalid constant jsonb := '{"ok":false,"error":"invalid"}';
  forbidden constant jsonb := '{"ok":false,"error":"forbidden"}';
  waiting constant jsonb := '{"ok":false,"error":"waiting"}';
begin
  if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then return denied; end if;
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>20000 or action is null
    or action not in ('create','join','state','leave','ready','start','pause','play','seek','lock','change','buffer','vote','watch','items') then return invalid; end if;
  if action in ('create','join') then
    -- Limit code attempts per authenticated account, including rejected requests.
    insert into kinotix_social.limits as l values(uid,date_trunc('minute',stamp),1)
      on conflict (actor) do update set minute=excluded.minute,
        attempts=case when l.minute=excluded.minute then l.attempts+1 else 1 end
      returning attempts into counted;
    if counted>20 then return '{"ok":false,"error":"limit"}'; end if;
  end if;
  if action in ('create','join','items') and p ? 'items' then
    if jsonb_typeof(p->'items')<>'array' or jsonb_array_length(p->'items')>200 then return invalid; end if;
    if exists (select from jsonb_array_elements_text(p->'items') a(v) where not kinotix_social.valid_id(v)) then return invalid; end if;
    select coalesce(array_agg(v order by n),'{}') into codes from (
      select v,min(ord) n from jsonb_array_elements_text(p->'items') with ordinality a(v,ord) group by v
    ) a;
  end if;
  if action='create' then
    if p->>'mode' is null or p->>'mode' not in ('watch','match')
      or (p->>'mode'='watch' and not kinotix_social.valid_media(p->'media')) then return invalid; end if;
    delete from kinotix_social.rooms where expires_at<=stamp;
    delete from kinotix_social.limits where minute<stamp-interval '1 day';
    if (select count(*) from kinotix_social.rooms where host_id=uid)>=12 then return '{"ok":false,"error":"limit"}'; end if;
    insert into kinotix_social.rooms(host_id,kind,media,at_ms)
      values(uid,p->>'mode',case when p->>'mode'='watch' then p->'media' end,floor(extract(epoch from stamp)*1000))
      returning * into r;
    insert into kinotix_social.members(room_id,actor,seat,items) values(r.id,uid,1,codes);
  elsif action='join' then
    if coalesce(p->>'code','') !~ '^[0-9A-F]{12}$' then return denied; end if;
    select * into r from kinotix_social.rooms where code=p->>'code' for update;
    if not found or r.expires_at<=clock_timestamp() then return denied; end if;
    if r.invite_until<=clock_timestamp() then return '{"ok":false,"error":"expired"}'; end if;
    if not exists(select from kinotix_social.members where room_id=r.id and actor=uid) then
      if (select count(*) from kinotix_social.members where room_id=r.id)>=(case when r.kind='match' then 2 else 8 end)
      then return '{"ok":false,"error":"full"}'; end if;
      insert into kinotix_social.members(room_id,actor,seat,items)
        select r.id,uid,coalesce(max(seat),0)+1,case when r.kind='match' then codes else '{}' end
        from kinotix_social.members where room_id=r.id;
    end if;
  else
    if coalesce(p->>'room','') !~ '^[0-9a-fA-F-]{36}$' then return denied; end if;
    target_id := (p->>'room')::uuid;
    if not exists(select from kinotix_social.members where room_id=target_id and actor=uid) then return denied; end if;
    select * into r from kinotix_social.rooms where id=target_id for update;
    if not found then return denied; end if;
    if r.expires_at<=clock_timestamp() then return '{"ok":false,"error":"expired"}'; end if;
  end if;
  -- All participants share this row lock. Re-read authorization after acquiring it.
  select * into self from kinotix_social.members where room_id=r.id and actor=uid;
  if not found then return denied; end if;
  stamp:=clock_timestamp();
  ms:=floor(extract(epoch from stamp)*1000);
  if action='leave' then
    delete from kinotix_social.members where room_id=r.id and actor=uid;
    if not exists(select from kinotix_social.members where room_id=r.id) then
      delete from kinotix_social.rooms where id=r.id;
      return '{"ok":true}';
    end if;
    if r.kind='match' then
      -- A replacement must never see or probe the departing pair's selections.
      delete from kinotix_social.rooms where id=r.id;
      return '{"ok":true}';
    end if;
  elsif self.seen<stamp-interval '2 seconds' then
    update kinotix_social.members set seen=stamp where room_id=r.id and actor=uid;
  end if;
  if not exists(select from kinotix_social.members where room_id=r.id and actor=r.host_id and seen>=stamp-interval '30 seconds') then
    select actor into next_host from kinotix_social.members where room_id=r.id order by (seen>=stamp-interval '15 seconds') desc,seat limit 1;
    if next_host is not null and next_host<>r.host_id then
      r.host_id:=next_host;
      r.locked:=false;
      changed:=true;
    end if;
  end if;
  if r.kind='match' then
    if action='items' then
      update kinotix_social.members set items=codes where room_id=r.id and actor=uid;
    end if;
    select coalesce(array_agg(s.v order by s.ord),'{}') into common_ids
      from kinotix_social.members h join kinotix_social.members g on h.room_id=g.room_id and g.actor<>h.actor
      cross join lateral unnest(h.items) with ordinality s(v,ord)
      where h.room_id=r.id and h.actor=r.host_id and s.v=any(g.items);
    if action='vote' then
      if not coalesce((p->>'id')=any(common_ids),false) or coalesce(p->>'vote','') not in ('yes','no','later') then return invalid; end if;
      -- Only deferred decisions can change. Otherwise probing would reveal an old vote.
      if coalesce(self.votes->>(p->>'id'),'later')='later' then
        update kinotix_social.members set votes=votes||jsonb_build_object(p->>'id',p->>'vote') where room_id=r.id and actor=uid;
      end if;
    end if;
    select coalesce(array_agg(v order by ord),'{}') into matches from unnest(common_ids) with ordinality a(v,ord)
      where (select count(*) from kinotix_social.members where room_id=r.id and votes->>v='yes')=2;
    if action='watch' then
      if not coalesce((p->>'id')=any(matches),false) then return forbidden; end if;
      r.kind:='watch';
      r.media:=jsonb_build_object('id',p->>'id','alias',p->>'id','season',0,'episode',0);
      changed:=true;
      common_ids:='{}'; matches:='{}';
      update kinotix_social.members set items='{}',votes='{}' where room_id=r.id;
    elsif action not in ('create','join','state','items','vote','leave') then return invalid; end if;
  elsif action not in ('create','join','state','leave') then
    if action='ready' then
      if p->'media' is distinct from r.media then return '{"ok":false,"error":"conflict"}'; end if;
      if jsonb_typeof(p->'ready') is distinct from 'boolean' then return invalid; end if;
      if p->>'ready'='false' then
        reason_text:='missing';
      else
        if jsonb_typeof(p->'duration') is distinct from 'number' then return invalid; end if;
        length_sec:=(p->>'duration')::double precision;
        cut:=nullif(p->>'edition','');
        if length_sec<1 or length_sec>86400 or (cut is not null and cut !~ '^[a-f0-9]{64}$') then return invalid; end if;
        if r.duration is null and r.host_id<>uid then
          return waiting;
        elsif r.duration is not null and (abs(length_sec-r.duration)>least(2.0,greatest(0.5,r.duration*0.001))
            or (r.edition is not null and cut is distinct from r.edition) or (r.edition is null and cut is not null)) then
          reason_text:='version';
        elsif r.duration is null then
          r.duration:=length_sec; r.edition:=cut;
          update kinotix_social.rooms set duration=length_sec,edition=cut where id=r.id;
        end if;
      end if;
      update kinotix_social.members set ready=reason_text='',reason=reason_text,buffering=false where room_id=r.id and actor=uid;
    elsif action in ('start','pause','play','seek','lock','change','buffer') then
      if (action in ('start','lock') or (r.locked and action<>'buffer')) and r.host_id<>uid then return forbidden; end if;
      if action<>'buffer' and (changed or p->'rev' is distinct from to_jsonb(r.revision)) then
        conflict:=true;
      elsif action='lock' then
        if jsonb_typeof(p->'locked') is distinct from 'boolean' then return invalid; end if;
        r.locked:=(p->>'locked')::boolean; changed:=true;
      elsif action='change' then
        if not self.ready and uid<>r.host_id then return forbidden; end if;
        if not kinotix_social.valid_media(p->'media') then return invalid; end if;
        r.media:=p->'media'; r.duration:=null; r.edition:=null;
        r.anchor:=0; r.at_ms:=ms; r.playing:=false; r.resume_buffer:=false; r.started:=false; changed:=true;
        update kinotix_social.members set ready=false,buffering=false,reason='' where room_id=r.id;
      else
        if not self.ready or r.duration is null then return waiting; end if;
        if not r.started and action<>'start' then return waiting; end if;
        playing_at:=least(r.duration,r.anchor+case when r.playing then greatest(0,ms-r.at_ms)/1000.0 else 0 end);
        if p ? 'position' and jsonb_typeof(p->'position')<>'number' then return invalid; end if;
        pos:=coalesce((p->>'position')::double precision,playing_at);
        if pos<0 or pos>r.duration+2 or (action='seek' and not (p ? 'position')) then return invalid; end if;
        if action='buffer' then
          if jsonb_typeof(p->'buffering') is distinct from 'boolean' then return invalid; end if;
          update kinotix_social.members set buffering=(p->>'buffering')::boolean where room_id=r.id and actor=uid;
          if p->>'buffering'='true' and r.playing then
            -- Stall reports do not authorize a remote seek, even in a locked room.
            r.anchor:=playing_at; r.playing:=false; r.resume_buffer:=true; r.at_ms:=ms; changed:=true;
          end if;
        else
          if action='start' then
            select count(*) into counted from kinotix_social.members where room_id=r.id and seen>=stamp-interval '15 seconds';
            if counted<2 or exists(select from kinotix_social.members where room_id=r.id and seen>=stamp-interval '15 seconds' and (not ready or buffering)) then return waiting; end if;
            r.started:=true;
          end if;
          r.anchor:=least(pos,r.duration);
          r.at_ms:=ms+case when action='start' then 3000 when action='play' then 450 else 0 end;
          if action<>'seek' then r.playing:=action in ('start','play'); end if;
          r.resume_buffer:=false;
          changed:=true;
        end if;
      end if;
    else return invalid; end if;
  end if;
  if r.resume_buffer and not exists(select from kinotix_social.members where room_id=r.id and buffering and seen>=stamp-interval '15 seconds') then
    r.resume_buffer:=false; r.playing:=true; r.at_ms:=ms+700; changed:=true;
  end if;
  if r.playing and r.duration is not null and r.anchor+greatest(0,ms-r.at_ms)/1000.0>=r.duration then
    r.anchor:=r.duration; r.playing:=false; r.at_ms:=ms; changed:=true;
  end if;
  if changed then
    r.revision:=r.revision+1;
    update kinotix_social.rooms set host_id=r.host_id,kind=r.kind,locked=r.locked,revision=r.revision,
      media=r.media,duration=r.duration,edition=r.edition,anchor=r.anchor,at_ms=r.at_ms,playing=r.playing,
      resume_buffer=r.resume_buffer,started=r.started where id=r.id;
  end if;
  if action='leave' then return '{"ok":true}'; end if;
  select jsonb_agg(jsonb_build_object('seat',seat,'me',actor=uid,'host',actor=r.host_id,'ready',ready,
      'online',seen>=stamp-interval '15 seconds','reason',reason,'buffering',buffering) order by seat)
    into member_list from kinotix_social.members where room_id=r.id;
  return jsonb_build_object('ok',not conflict,'room',r.id,'now',floor(extract(epoch from clock_timestamp())*1000),
    'expires',floor(extract(epoch from r.expires_at)*1000),'mode',r.kind,'rev',r.revision,'playing',r.playing,
    'started',r.started,'position',r.anchor,'at',r.at_ms,'media',r.media,'host',r.host_id=uid,'locked',r.locked,
    'code',case when r.host_id=uid and r.invite_until>stamp then r.code end,'members',member_list,
    'items',common_ids,'matches',matches,'votes',(select votes from kinotix_social.members where room_id=r.id and actor=uid))
    ||case when conflict then '{"error":"conflict"}'::jsonb else '{}'::jsonb end;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
  return invalid;
end;
$$;

-- One cloud profile per authenticated account. Additional profiles never use this endpoint.
create table kinotix_social.preferences (
  actor uuid primary key references auth.users(id) on delete cascade,
  home jsonb, trip jsonb
);
create table kinotix_social.intervals (
  actor uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null,
  seq bigint generated always as identity,
  payload jsonb not null,
  primary key(actor,event_id)
);
create index intervals_cursor on kinotix_social.intervals(actor,seq);
create function kinotix_social.profile_rpc(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  h jsonb := p->'home';
  t jsonb := p->'trip';
  e jsonb;
  rec kinotix_social.preferences%rowtype;
  current_ms bigint := floor(extract(epoch from clock_timestamp())*1000);
  last_seq bigint := coalesce((p->>'since')::bigint,0);
  next_seq bigint := last_seq;
  out_events jsonb := '[]';
  more boolean := false;
  rows_allowed constant jsonb := '["continue","new","lists","taste","catalog"]';
  invalid constant jsonb := '{"ok":false,"error":"invalid"}';
begin
  if uid is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then return '{"ok":false,"error":"denied"}'; end if;
  if p->>'op' is distinct from 'sync' or octet_length(p::text)>120000 or last_seq<0 then return invalid; end if;
  if h is not null then
    if jsonb_typeof(h)<>'object' or h-array['order','hidden','updated']<>'{}'::jsonb
      or jsonb_typeof(h->'updated') is distinct from 'number' or (h->>'updated')::bigint not between 1 and current_ms+300000
      or jsonb_typeof(h->'order') is distinct from 'array' or jsonb_array_length(h->'order')<>5
      or not (h->'order' @> rows_allowed)
      or jsonb_typeof(h->'hidden') is distinct from 'array' or jsonb_array_length(h->'hidden')>5
      or not (rows_allowed @> (h->'hidden')) then return invalid; end if;
  end if;
  if t is not null then
    if jsonb_typeof(t)<>'object' or t-array['minutes','bytes','updated','items']<>'{}'::jsonb
      or jsonb_typeof(t->'updated') is distinct from 'number' or (t->>'updated')::bigint not between 1 and current_ms+300000
      or jsonb_typeof(t->'minutes') is distinct from 'number' or (t->>'minutes')::int not between 1 and 14400
      or jsonb_typeof(t->'bytes') is distinct from 'number' or (t->>'bytes')::bigint not between 1 and 10000000000000
      or jsonb_typeof(t->'items') is distinct from 'array' or jsonb_array_length(t->'items')>100 then return invalid; end if;
    for e in select value from jsonb_array_elements(t->'items') loop
      if not kinotix_social.valid_media(e-'quality') or jsonb_typeof(e->'quality') is distinct from 'number'
        or ((e->>'quality')::int<>0 and (e->>'quality')::int not between 144 and 4320) then return invalid; end if;
    end loop;
  end if;
  if p ? 'events' then
    if jsonb_typeof(p->'events')<>'array' or jsonb_array_length(p->'events')>100 or p->'stats'='false'::jsonb then return invalid; end if;
    for e in select value from jsonb_array_elements(p->'events') loop
      if jsonb_typeof(e)<>'object' or e-array['id','start','seconds','media','season','episode','genres']<>'{}'::jsonb
        or not kinotix_social.valid_media(jsonb_build_object('id',e->'media','alias',e->'media','season',e->'season','episode',e->'episode'))
        or coalesce(e->>'id','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
        or jsonb_typeof(e->'start') is distinct from 'number' or (e->>'start')::bigint not between 1 and current_ms+300000
        or jsonb_typeof(e->'seconds') is distinct from 'number' or (e->>'seconds')::numeric not between 1 and 300
        or jsonb_typeof(e->'genres') is distinct from 'array' or jsonb_array_length(e->'genres')>6
        or exists(select from jsonb_array_elements(e->'genres') g(v)
                    where jsonb_typeof(v)<>'string' or (v#>>'{}') !~ '^[[:alpha:]ÄÖÜäöüß0-9 &+–-]{1,40}$') then return invalid; end if;
    end loop;
  end if;
  -- Assign interval cursors under an account lock so concurrent commits cannot skip an event.
  insert into kinotix_social.preferences(actor) values(uid) on conflict do nothing;
  select * into rec from kinotix_social.preferences where actor=uid for update;
  if h is not null and (h->>'updated')::bigint>coalesce((rec.home->>'updated')::bigint,0) then
    update kinotix_social.preferences set home=h where actor=uid; rec.home:=h;
  end if;
  if t is not null and (t->>'updated')::bigint>coalesce((rec.trip->>'updated')::bigint,0) then
    update kinotix_social.preferences set trip=t where actor=uid; rec.trip:=t;
  end if;
  if p->'stats' is distinct from 'false'::jsonb then
    insert into kinotix_social.intervals(actor,event_id,payload)
      select uid,(v->>'id')::uuid,v from jsonb_array_elements(coalesce(p->'events','[]')) x(v) on conflict do nothing;
    select coalesce(jsonb_agg(payload order by seq),'[]'),coalesce(max(seq),last_seq) into out_events,next_seq
      from (select payload,seq from kinotix_social.intervals where actor=uid and seq>last_seq order by seq limit 250) q;
    more:=exists(select from kinotix_social.intervals where actor=uid and seq>next_seq);
  end if;
  return jsonb_build_object('ok',true,'home',rec.home,'trip',rec.trip,'events',out_events,'cursor',next_seq,'more',more);
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then return invalid;
end;
$$;

alter table kinotix_social.rooms enable row level security;
alter table kinotix_social.members enable row level security;
alter table kinotix_social.limits enable row level security;
alter table kinotix_social.preferences enable row level security;
alter table kinotix_social.intervals enable row level security;
revoke all on all tables in schema kinotix_social from public,anon,authenticated;
revoke all on all sequences in schema kinotix_social from public,anon,authenticated;
revoke execute on all functions in schema kinotix_social from public,anon,authenticated;
grant execute on function kinotix_social.room_rpc(jsonb),kinotix_social.profile_rpc(jsonb) to authenticated;

create function public.kinotix_room(p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select kinotix_social.room_rpc(p) $$;
create function public.kinotix_profile(p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select kinotix_social.profile_rpc(p) $$;
revoke all on function public.kinotix_room(jsonb),public.kinotix_profile(jsonb) from public,anon;
grant execute on function public.kinotix_room(jsonb),public.kinotix_profile(jsonb) to authenticated;
-- Keep direct table access denied even if grants are accidentally widened later.
create policy rpc_only on kinotix_social.rooms as restrictive for all to anon, authenticated using(false) with check(false);
create policy rpc_only on kinotix_social.members as restrictive for all to anon, authenticated using(false) with check(false);
create policy rpc_only on kinotix_social.limits as restrictive for all to anon, authenticated using(false) with check(false);
create policy rpc_only on kinotix_social.preferences as restrictive for all to anon, authenticated using(false) with check(false);
create policy rpc_only on kinotix_social.intervals as restrictive for all to anon, authenticated using(false) with check(false);
