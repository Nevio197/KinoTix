-- Stop at the last playable frame if the reporting client still controls
-- this revision. Legacy clients continue pausing at the server clock.
create or replace function kinotix_social.room_rpc(p jsonb) returns jsonb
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
  if r.kind='watch' and not r.started and self.ready and (
      action='join' or (action='state' and (p->'rejoin'='true'::jsonb or self.seen<stamp-interval '15 seconds'))
  ) then
    update kinotix_social.members set ready=false,buffering=false,reason='recheck'
      where room_id=r.id and actor=uid;
    self.ready:=false;
  end if;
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
      if r.kind='watch' and not r.started then
        -- A newly appointed host can set the lobby edition if the old host
        -- left before they could agree. Never change an active film this way.
        update kinotix_social.members set reason='recheck'
          where room_id=r.id and actor=next_host and reason='version';
      end if;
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
          if r.host_id=uid and not r.started then
            r.duration:=length_sec; r.edition:=cut;
            update kinotix_social.members set ready=false,buffering=false,reason='recheck'
              where room_id=r.id and actor<>uid and (ready or reason='version');
            changed:=true;
          else
            reason_text:='version';
          end if;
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
            -- Never allow a guest to reposition a locked room, move past a
            -- command, wind back more than three seconds or seek ahead.
            -- Buffering itself can still pause the group on older clients.
            if (r.host_id=uid or not r.locked) and not changed
              and p->'rev'=to_jsonb(r.revision) and p ? 'position'
              and pos between greatest(r.anchor,playing_at-3.0) and playing_at then
              r.anchor:=pos;
            else
              r.anchor:=playing_at;
            end if;
            r.playing:=false; r.resume_buffer:=true; r.at_ms:=greatest(r.at_ms,ms); changed:=true;
          end if;
        else
          if action='start' then
            select count(*) into counted from kinotix_social.members where room_id=r.id and seen>=stamp-interval '15 seconds';
            if counted<2 or exists(select from kinotix_social.members where room_id=r.id and seen>=stamp-interval '15 seconds' and (not ready or buffering)) then return waiting; end if;
            r.started:=true;
          end if;
          r.anchor:=least(pos,r.duration);
          -- Seeking changes the position only. Keep the remaining countdown
          -- and any intent to resume once all active players are buffered.
          if action='seek' then
            r.at_ms:=greatest(r.at_ms,ms);
          elsif action='play' then
            r.at_ms:=greatest(r.at_ms,ms+450);
            r.resume_buffer:=exists(select from kinotix_social.members
              where room_id=r.id and buffering and seen>=stamp-interval '15 seconds');
            r.playing:=not r.resume_buffer;
          else
            r.at_ms:=ms+case when action='start' then 3000 else 0 end;
            r.playing:=action='start';
            r.resume_buffer:=false;
          end if;
          changed:=true;
        end if;
      end if;
    else return invalid; end if;
  end if;
  if r.resume_buffer and not exists(select from kinotix_social.members where room_id=r.id and buffering and seen>=stamp-interval '15 seconds') then
    r.resume_buffer:=false; r.playing:=true; r.at_ms:=greatest(r.at_ms,ms+700); changed:=true;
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
