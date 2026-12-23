-- LinkConnect schema.
-- Every table has RLS on with no policies, and only service_role (the server) may
-- run the api_* functions. The browser never reads or writes the database directly.

create table public.users (
  id          uuid primary key default gen_random_uuid(),
  handle      text not null unique,
  token_hash  text not null unique,              -- sha256 of the session cookie
  link_token  text not null unique,              -- personal connection link
  topic       text not null unique               -- secret realtime inbox name
              default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  name        text not null check (char_length(name) between 1 and 40),
  about       text not null default 'Hey there! I am using LinkConnect.' check (char_length(about) <= 140),
  avatar      text check (char_length(avatar) <= 90000),  -- small base64 JPEG/PNG/WebP
  avatar_v    int not null default 0,
  onboarded   boolean not null default false,
  online      boolean not null default false,
  last_seen   timestamptz not null default now(),
  created_at  timestamptz not null default now()
);

create table public.conversations (
  id            uuid primary key default gen_random_uuid(),
  is_group      boolean not null default false,
  name          text check (char_length(name) between 1 and 60),
  dm_key        text unique,                     -- "<smaller id>:<larger id>" for 1:1 chats
  invite_token  text unique,                     -- groups only
  created_by    uuid references public.users(id) on delete set null,
  last_id       bigint not null default 0,
  last_at       timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

create table public.members (
  conv_id       uuid not null references public.conversations(id) on delete cascade,
  user_id       uuid not null references public.users(id) on delete cascade,
  role          text not null default 'member' check (role in ('member', 'admin')),
  delivered_id  bigint not null default 0,
  read_id       bigint not null default 0,
  cleared_id    bigint not null default 0,       -- messages up to here are hidden for this member
  joined_at     timestamptz not null default now(),
  left_at       timestamptz,
  primary key (conv_id, user_id)
);
create index members_user on public.members (user_id) where left_at is null;

create table public.uploads (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users(id) on delete cascade,
  conv_id     uuid not null references public.conversations(id) on delete cascade,
  path        text not null unique,
  kind        text not null check (kind in ('image', 'video', 'audio', 'document')),
  name        text not null,
  mime        text not null,
  size        bigint not null,
  used        boolean not null default false,
  created_at  timestamptz not null default now()
);
create index uploads_user on public.uploads (user_id, created_at);

create table public.messages (
  id          bigint generated always as identity primary key,
  conv_id     uuid not null references public.conversations(id) on delete cascade,
  sender_id   uuid not null references public.users(id) on delete cascade,
  client_id   uuid not null default gen_random_uuid(),  -- makes retries idempotent
  kind        text not null check (kind in ('text', 'image', 'video', 'audio', 'document', 'system')),
  body        text not null default '' check (char_length(body) <= 4000),
  media       jsonb,                             -- {path,name,size,mime,w,h}
  reply_to    bigint references public.messages(id) on delete set null,
  deleted     boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (sender_id, client_id)
);
create index messages_conv on public.messages (conv_id, id desc);

create table public.hidden_messages (
  user_id     uuid not null references public.users(id) on delete cascade,
  message_id  bigint not null references public.messages(id) on delete cascade,
  primary key (user_id, message_id)
);

create table public.rate_limits (
  key  text primary key,
  win  timestamptz not null,
  n    int not null
);

alter table public.users           enable row level security;
alter table public.conversations   enable row level security;
alter table public.members         enable row level security;
alter table public.uploads         enable row level security;
alter table public.messages        enable row level security;
alter table public.hidden_messages enable row level security;
alter table public.rate_limits     enable row level security;

-- ------------------------------------------------------------ rate limit + auth

create function public.api_hit(p_key text, p_limit int, p_window int) returns boolean
language plpgsql set search_path = public as $$
declare v_n int; v_win timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window) * p_window);
begin
  if random() < 0.005 then delete from rate_limits where win < now() - interval '2 days'; end if;
  insert into rate_limits as r (key, win, n) values (p_key, v_win, 1)
  on conflict (key) do update
    set n = case when r.win = excluded.win then r.n + 1 else 1 end, win = excluded.win
  returning n into v_n;
  return v_n <= p_limit;
end $$;

-- Resolves a session and counts the request against that user's limit for the action.
create function public.api_auth(p_hash text, p_action text, p_limit int, p_window int) returns jsonb
language plpgsql set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from users where token_hash = p_hash;
  if v_id is null then return null; end if;
  return jsonb_build_object('id', v_id, 'ok', api_hit('u:' || v_id || ':' || p_action, p_limit, p_window));
end $$;

-- ------------------------------------------------------------ JSON builders

create function public.is_online(u public.users) returns boolean
language sql stable set search_path = public as $$
  select u.online and u.last_seen > now() - interval '70 seconds'
$$;

create function public.user_json(u public.users) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('id', u.id, 'handle', u.handle, 'name', u.name, 'about', u.about,
    'avatarV', case when u.avatar is null then 0 else u.avatar_v end,
    'online', is_online(u), 'lastSeen', u.last_seen)
$$;

create function public.message_json(m public.messages) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('id', m.id, 'convId', m.conv_id, 'senderId', m.sender_id, 'clientId', m.client_id,
    'kind', m.kind, 'body', m.body, 'deleted', m.deleted, 'at', m.created_at,
    'media', m.media - 'path',
    'reply', (select jsonb_build_object('id', r.id, 'senderId', r.sender_id, 'kind', r.kind,
                'body', left(r.body, 200), 'name', r.media->>'name', 'deleted', r.deleted)
              from messages r where r.id = m.reply_to))
$$;

create function public.conv_json(c public.conversations, me public.members) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('id', c.id, 'isGroup', c.is_group, 'name', c.name, 'inviteToken', c.invite_token,
    'lastAt', c.last_at, 'createdAt', c.created_at,
    'members', (select jsonb_agg(user_json(u) || jsonb_build_object('role', m.role, 'delivered', m.delivered_id,
                    'read', m.read_id, 'left', m.left_at is not null) order by m.joined_at)
                from members m join users u on u.id = m.user_id where m.conv_id = c.id),
    'last', (select message_json(x) from messages x
             where x.conv_id = c.id and x.id > me.cleared_id
               and not exists (select 1 from hidden_messages h where h.user_id = me.user_id and h.message_id = x.id)
             order by x.id desc limit 1),
    'unread', (select count(*) from (
                 select 1 from messages x
                 where x.conv_id = c.id and x.id > greatest(me.read_id, me.cleared_id)
                   and x.sender_id <> me.user_id and x.kind <> 'system' and not x.deleted
                   and not exists (select 1 from hidden_messages h where h.user_id = me.user_id and h.message_id = x.id)
                 limit 1000) q))
$$;

-- Active membership or an error; the single gate for private conversations.
create function public.need_member(p_user uuid, p_conv uuid) returns public.members
language plpgsql stable set search_path = public as $$
declare v members;
begin
  select * into v from members where conv_id = p_conv and user_id = p_user and left_at is null;
  if not found then raise exception 'not_found'; end if;
  return v;
end $$;

create function public.topics(p_conv uuid) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(u.topic), '[]') from members m join users u on u.id = m.user_id
  where m.conv_id = p_conv and m.left_at is null
$$;

create function public.contact_topics(p_user uuid) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(distinct u.topic), '[]')
  from members a join members b on b.conv_id = a.conv_id and b.left_at is null
  join users u on u.id = b.user_id
  where a.user_id = p_user and a.left_at is null
$$;

create function public.system_message(p_conv uuid, p_user uuid, p_body text) returns bigint
language plpgsql set search_path = public as $$
declare v_id bigint;
begin
  perform 1 from conversations where id = p_conv for update;
  insert into messages (conv_id, sender_id, kind, body) values (p_conv, p_user, 'system', p_body) returning id into v_id;
  update conversations set last_id = v_id, last_at = now() where id = p_conv;
  return v_id;
end $$;

-- ------------------------------------------------------------ identity + profile

create function public.api_create_user(p_hash text, p_handle text, p_name text, p_link text) returns uuid
language sql set search_path = public as $$
  insert into users (token_hash, handle, name, link_token) values (p_hash, p_handle, p_name, p_link) returning id
$$;

create function public.api_me(p_user uuid) returns jsonb
language sql stable set search_path = public as $$
  select user_json(u) || jsonb_build_object('linkToken', u.link_token, 'topic', u.topic, 'onboarded', u.onboarded)
  from users u where u.id = p_user
$$;

-- p_avatar: null keeps the current picture, '' removes it.
create function public.api_update_me(p_user uuid, p_name text, p_about text, p_avatar text) returns jsonb
language plpgsql set search_path = public as $$
begin
  update users set name = coalesce(p_name, name), about = coalesce(p_about, about), onboarded = true,
    avatar = case when p_avatar is null then avatar else nullif(p_avatar, '') end,
    avatar_v = avatar_v + case when p_avatar is null then 0 else 1 end
  where id = p_user;
  return jsonb_build_object('me', api_me(p_user), 'topics', contact_topics(p_user));
end $$;

create function public.api_reset_link(p_user uuid, p_link text) returns jsonb
language plpgsql set search_path = public as $$
begin
  update users set link_token = p_link where id = p_user;
  return api_me(p_user);
end $$;

-- Pictures are visible to yourself and to people you share a conversation with.
create function public.api_avatar(p_user uuid, p_target uuid) returns text
language sql stable set search_path = public as $$
  select avatar from users where id = p_target and (p_target = p_user or exists (
    select 1 from members a join members b on b.conv_id = a.conv_id
    where a.user_id = p_user and b.user_id = p_target and a.left_at is null))
$$;

-- ------------------------------------------------------------ presence

create function public.api_heartbeat(p_user uuid, p_online boolean) returns jsonb
language plpgsql set search_path = public as $$
declare v_was boolean;
begin
  select is_online(u) into v_was from users u where id = p_user;
  update users set online = p_online, last_seen = now() where id = p_user;
  return jsonb_build_object(
    'changed', v_was is distinct from p_online,
    'topics', case when v_was is distinct from p_online then contact_topics(p_user) else '[]' end,
    'latest', (select coalesce(max(c.last_id), 0) from members m join conversations c on c.id = m.conv_id
               where m.user_id = p_user and m.left_at is null),
    'presence', (select coalesce(jsonb_object_agg(u.id, jsonb_build_array(is_online(u), u.last_seen)), '{}')
                 from users u where u.id <> p_user and u.id in (
                   select b.user_id from members a join members b on b.conv_id = a.conv_id
                   where a.user_id = p_user and a.left_at is null and b.left_at is null)));
end $$;

-- ------------------------------------------------------------ conversations

create function public.api_state(p_user uuid) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(conv_json(c, m) order by c.last_at desc), '[]')
  from members m join conversations c on c.id = m.conv_id
  where m.user_id = p_user and m.left_at is null
$$;

create function public.api_conversation(p_user uuid, p_conv uuid) returns jsonb
language plpgsql stable set search_path = public as $$
declare v_m members := need_member(p_user, p_conv);
begin
  return (select conv_json(c, v_m) from conversations c where c.id = p_conv);
end $$;

create function public.api_invite(p_user uuid, p_kind text, p_token text) returns jsonb
language plpgsql stable set search_path = public as $$
declare u users; c conversations;
begin
  if p_kind = 'c' then
    select * into u from users where link_token = p_token;
    if not found then raise exception 'invalid_link'; end if;
    return jsonb_build_object('kind', 'c', 'name', u.name, 'about', u.about, 'avatar', u.avatar, 'self', u.id = p_user, 'id', u.id);
  end if;
  select * into c from conversations where invite_token = p_token and is_group;
  if not found then raise exception 'invalid_link'; end if;
  return jsonb_build_object('kind', 'g', 'name', c.name, 'id', c.id,
    'count', (select count(*) from members where conv_id = c.id and left_at is null),
    'joined', exists (select 1 from members where conv_id = c.id and user_id = p_user and left_at is null));
end $$;

create function public.api_accept(p_user uuid, p_kind text, p_token text) returns jsonb
language plpgsql set search_path = public as $$
declare v_other uuid; v_conv uuid; v_key text; v_last bigint; v_m members;
begin
  if p_kind = 'c' then
    select id into v_other from users where link_token = p_token;
    if v_other is null then raise exception 'invalid_link'; end if;
    if v_other = p_user then raise exception 'own_link'; end if;
    v_key := least(p_user, v_other) || ':' || greatest(p_user, v_other);
    insert into conversations (dm_key, created_by) values (v_key, p_user) on conflict (dm_key) do nothing;
    select id into v_conv from conversations where dm_key = v_key;
    insert into members (conv_id, user_id) values (v_conv, p_user), (v_conv, v_other)
      on conflict (conv_id, user_id) do update set left_at = null;
  else
    select id, last_id into v_conv, v_last from conversations where invite_token = p_token and is_group for update;
    if v_conv is null then raise exception 'invalid_link'; end if;
    select * into v_m from members where conv_id = v_conv and user_id = p_user;
    if v_m.user_id is null or v_m.left_at is not null then
      if (select count(*) from members where conv_id = v_conv and left_at is null) >= 100 then raise exception 'group_full'; end if;
      -- Newcomers do not see messages from before they joined.
      insert into members (conv_id, user_id, delivered_id, read_id, cleared_id) values (v_conv, p_user, v_last, v_last, v_last)
        on conflict (conv_id, user_id) do update set left_at = null, role = 'member', joined_at = now(),
          delivered_id = v_last, read_id = v_last, cleared_id = v_last;
      perform system_message(v_conv, p_user, (select name from users where id = p_user) || ' joined using the invite link');
    end if;
  end if;
  return jsonb_build_object('id', v_conv, 'topics', topics(v_conv));
end $$;

create function public.api_create_group(p_user uuid, p_name text, p_invite text) returns uuid
language plpgsql set search_path = public as $$
declare v_id uuid;
begin
  insert into conversations (is_group, name, invite_token, created_by) values (true, p_name, p_invite, p_user) returning id into v_id;
  insert into members (conv_id, user_id, role) values (v_id, p_user, 'admin');
  perform system_message(v_id, p_user, (select name from users where id = p_user) || ' created the group');
  return v_id;
end $$;

-- Admin-only: rename and/or replace the invite link.
create function public.api_update_group(p_user uuid, p_conv uuid, p_name text, p_invite text) returns jsonb
language plpgsql set search_path = public as $$
declare v_m members := need_member(p_user, p_conv);
begin
  if v_m.role <> 'admin' then raise exception 'forbidden'; end if;
  update conversations set name = coalesce(p_name, name), invite_token = coalesce(p_invite, invite_token) where id = p_conv and is_group;
  if not found then raise exception 'not_found'; end if;
  if p_name is not null then
    perform system_message(p_conv, p_user, (select name from users where id = p_user) || ' renamed the group to "' || p_name || '"');
  end if;
  return topics(p_conv);
end $$;

-- Leave a group, remove someone from it (admin), or disconnect a 1:1 chat.
-- Disconnecting also replaces the caller's personal link so the other person cannot reconnect with it.
create function public.api_leave(p_user uuid, p_conv uuid, p_target uuid, p_new_link text) returns jsonb
language plpgsql set search_path = public as $$
declare v_me members := need_member(p_user, p_conv); v_t members; v_topics jsonb := topics(p_conv); v_group boolean;
begin
  select is_group into v_group from conversations where id = p_conv for update;
  if p_target <> p_user and (not v_group or v_me.role <> 'admin') then raise exception 'forbidden'; end if;
  v_t := need_member(p_target, p_conv);
  update members set left_at = now() where conv_id = p_conv and user_id = p_target;
  if v_group then
    perform system_message(p_conv, p_user, case when p_target = p_user
      then (select name from users where id = p_user) || ' left'
      else (select name from users where id = p_user) || ' removed ' || (select name from users where id = p_target) end);
    if not exists (select 1 from members where conv_id = p_conv and left_at is null and role = 'admin') then
      update members set role = 'admin' where conv_id = p_conv and user_id = (
        select user_id from members where conv_id = p_conv and left_at is null order by joined_at limit 1);
    end if;
  else
    update users set link_token = p_new_link where id = p_user;
  end if;
  return v_topics;
end $$;

create function public.api_clear(p_user uuid, p_conv uuid) returns void
language plpgsql set search_path = public as $$
declare v_m members := need_member(p_user, p_conv); v_last bigint;
begin
  select last_id into v_last from conversations where id = p_conv;
  update members set cleared_id = v_last, read_id = greatest(read_id, v_last), delivered_id = greatest(delivered_id, v_last)
  where conv_id = p_conv and user_id = p_user;
end $$;

-- ------------------------------------------------------------ messages

create function public.api_messages(p_user uuid, p_conv uuid, p_before bigint, p_limit int) returns jsonb
language plpgsql stable set search_path = public as $$
declare v_m members := need_member(p_user, p_conv);
begin
  return (select coalesce(jsonb_agg(message_json(q::messages) order by q.id), '[]') from (
    select * from messages x
    where x.conv_id = p_conv and x.id > v_m.cleared_id and (p_before is null or x.id < p_before)
      and not exists (select 1 from hidden_messages h where h.user_id = p_user and h.message_id = x.id)
    order by x.id desc limit p_limit) q);
end $$;

create function public.api_send(p_user uuid, p_conv uuid, p_client uuid, p_body text, p_reply bigint,
                                p_upload uuid, p_size bigint, p_w int, p_h int) returns jsonb
language plpgsql set search_path = public as $$
declare v_m members; v_msg messages; v_up uploads; v_group boolean; v_kind text := 'text'; v_media jsonb;
begin
  v_m := need_member(p_user, p_conv);
  -- Lock the conversation so ids inside it are handed out in commit order.
  select is_group into v_group from conversations where id = p_conv for update;
  select * into v_msg from messages where sender_id = p_user and client_id = p_client;
  if found then
    if v_msg.conv_id <> p_conv then raise exception 'bad_request'; end if;
    return jsonb_build_object('message', message_json(v_msg), 'topics', '[]'::jsonb);
  end if;
  if not v_group and exists (select 1 from members where conv_id = p_conv and left_at is not null) then
    raise exception 'disconnected';
  end if;
  if p_reply is not null and not exists (
    select 1 from messages where id = p_reply and conv_id = p_conv and id > v_m.cleared_id and kind <> 'system' and not deleted) then
    p_reply := null;
  end if;
  if p_upload is not null then
    update uploads set used = true, size = p_size
      where id = p_upload and user_id = p_user and conv_id = p_conv and not used returning * into v_up;
    if not found then raise exception 'bad_upload'; end if;
    v_kind := v_up.kind;
    v_media := jsonb_strip_nulls(jsonb_build_object('path', v_up.path, 'name', v_up.name, 'size', v_up.size,
      'mime', v_up.mime, 'w', p_w, 'h', p_h));
  elsif p_body = '' then raise exception 'empty_message';
  end if;
  insert into messages (conv_id, sender_id, client_id, kind, body, media, reply_to)
    values (p_conv, p_user, p_client, v_kind, p_body, v_media, p_reply) returning * into v_msg;
  update conversations set last_id = v_msg.id, last_at = v_msg.created_at where id = p_conv;
  update members set read_id = v_msg.id, delivered_id = v_msg.id where conv_id = p_conv and user_id = p_user;
  return jsonb_build_object('message', message_json(v_msg), 'topics', topics(p_conv));
end $$;

create function public.api_receipt(p_user uuid, p_conv uuid, p_delivered bigint, p_read bigint) returns jsonb
language plpgsql set search_path = public as $$
declare v_m members := need_member(p_user, p_conv); v_last bigint; v_new members;
begin
  select last_id into v_last from conversations where id = p_conv;
  update members set read_id = greatest(read_id, least(p_read, v_last)),
    delivered_id = greatest(delivered_id, least(greatest(p_delivered, p_read), v_last))
  where conv_id = p_conv and user_id = p_user returning * into v_new;
  return jsonb_build_object('delivered', v_new.delivered_id, 'read', v_new.read_id,
    'topics', case when (v_new.delivered_id, v_new.read_id) = (v_m.delivered_id, v_m.read_id) then '[]' else topics(p_conv) end);
end $$;

-- Called when the app loads: everything waiting for this user has now reached their device.
create function public.api_deliver_all(p_user uuid) returns jsonb
language sql set search_path = public as $$
  with up as (
    update members m set delivered_id = c.last_id from conversations c
    where c.id = m.conv_id and m.user_id = p_user and m.left_at is null and m.delivered_id < c.last_id
    returning m.conv_id, m.delivered_id, m.read_id)
  select coalesce(jsonb_agg(jsonb_build_object('convId', conv_id, 'delivered', delivered_id, 'read', read_id,
    'topics', topics(conv_id))), '[]') from up
$$;

create function public.api_delete_message(p_user uuid, p_id bigint, p_everyone boolean) returns jsonb
language plpgsql set search_path = public as $$
declare v_msg messages; v_path text;
begin
  select * into v_msg from messages where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  perform need_member(p_user, v_msg.conv_id);
  if not p_everyone then
    insert into hidden_messages values (p_user, p_id) on conflict do nothing;
    return jsonb_build_object('convId', v_msg.conv_id,
      'topics', (select jsonb_build_array(topic) from users where id = p_user));
  end if;
  if v_msg.sender_id <> p_user or v_msg.kind = 'system' then raise exception 'forbidden'; end if;
  v_path := v_msg.media->>'path';
  update messages set deleted = true, body = '', media = null, reply_to = null where id = p_id;
  return jsonb_build_object('convId', v_msg.conv_id, 'path', v_path, 'topics', topics(v_msg.conv_id));
end $$;

-- ------------------------------------------------------------ media

-- 150 MB per person per day keeps one visitor from filling the bucket.
create function public.api_create_upload(p_user uuid, p_conv uuid, p_path text, p_kind text, p_name text, p_mime text, p_size bigint)
returns uuid language plpgsql set search_path = public as $$
declare v_id uuid;
begin
  perform need_member(p_user, p_conv);
  if (select coalesce(sum(size), 0) from uploads where user_id = p_user and created_at > now() - interval '1 day') + p_size > 157286400 then
    raise exception 'quota';
  end if;
  insert into uploads (user_id, conv_id, path, kind, name, mime, size) values (p_user, p_conv, p_path, p_kind, p_name, p_mime, p_size)
    returning id into v_id;
  return v_id;
end $$;

create function public.api_upload_path(p_user uuid, p_id uuid) returns text
language sql stable set search_path = public as $$
  select path from uploads where id = p_id and user_id = p_user
$$;

create function public.api_media(p_user uuid, p_id bigint) returns jsonb
language plpgsql stable set search_path = public as $$
declare v_msg messages; v_m members;
begin
  select * into v_msg from messages where id = p_id;
  if not found or v_msg.media is null then raise exception 'not_found'; end if;
  v_m := need_member(p_user, v_msg.conv_id);
  if p_id <= v_m.cleared_id then raise exception 'not_found'; end if;
  return v_msg.media || jsonb_build_object('kind', v_msg.kind);
end $$;

create function public.api_typing(p_user uuid, p_conv uuid) returns jsonb
language plpgsql stable set search_path = public as $$
begin
  perform need_member(p_user, p_conv);
  return topics(p_conv);
end $$;

-- ------------------------------------------------------------ grants

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
