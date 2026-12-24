-- Quiet quotes (SOP 03): texts and emails on days 2, 7 and 13, a check-in
-- on day 44 (a month after a 14 day quote expires), an email reply stops it,
-- and a phone reminder for quotes over $3,000. The sequence's on/off switch
-- is not touched.

create or replace function public.apply_quote_follow_up_timing(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq public.follow_up_sequences;
begin
  select * into v_seq from public.follow_up_sequences where tenant_id = p_tenant_id and key = 'quote_quiet';
  if v_seq.id is null then
    return;
  end if;
  delete from public.follow_up_steps where sequence_id = v_seq.id;
  insert into public.follow_up_steps (tenant_id, sequence_id, position, day_offset, label, body, also_email, email_subject) values
    (v_seq.tenant_id, v_seq.id, 0, 2, 'Day 2',
     'Hi {first_name}, just checking you got the price for {job}. Any questions, I''m happy to talk it through. Reply STOP to opt out', true, 'Your quote for {job}'),
    (v_seq.tenant_id, v_seq.id, 1, 7, 'Day 7',
     'Hi {first_name}, would you like me to hold a spot for {job}? Reply here and I''ll sort a time. Reply STOP to opt out', true, 'Your quote for {job}'),
    (v_seq.tenant_id, v_seq.id, 2, 13, 'Day 13',
     'Hi {first_name}, your price for {job} runs out tomorrow. Want to go ahead, or have any questions? Reply STOP to opt out', true, 'Your quote for {job}'),
    (v_seq.tenant_id, v_seq.id, 3, 44, 'A month after expiry',
     'Hi {first_name}, Elyas here. Did you get {job} sorted? If not, I can send you an updated quote. Reply STOP to opt out', true, 'Your quote for {job}');
end;
$$;

revoke execute on function public.apply_quote_follow_up_timing(uuid) from public, anon, authenticated;

select public.apply_quote_follow_up_timing(id) from public.tenants;

-- New companies: runs after the trigger that seeds the sequences (triggers
-- fire in name order).
create or replace function public.apply_quote_follow_up_timing_on_tenant_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.apply_quote_follow_up_timing(new.id);
  return new;
end;
$$;

create trigger zz_apply_quote_follow_up_timing after insert on public.tenants
  for each row execute function public.apply_quote_follow_up_timing_on_tenant_insert();

create or replace function public.follow_up_stop_reason(p_enrolment_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  e public.follow_up_enrolments;
  v_quote_status text;
begin
  select * into e from public.follow_up_enrolments where id = p_enrolment_id;
  if e.id is null then
    return 'missing';
  end if;

  if exists (select 1 from public.clients c where c.id = e.client_id and c.marketing_opt_out)
     or exists (
       select 1 from public.channel_messages m
       join public.channel_conversations cv on cv.id = m.conversation_id
       where cv.tenant_id = e.tenant_id and cv.channel_type = 'sms' and cv.external_contact = e.phone
         and m.direction = 'inbound' and m.created_at > e.enrolled_at
         and lower(btrim(coalesce(m.body, ''))) in ('stop', 'stopall', 'unsubscribe', 'cancel', 'end', 'quit')
     ) then
    return 'opted_out';
  end if;

  if exists (
    select 1 from public.channel_messages m
    join public.channel_conversations cv on cv.id = m.conversation_id
    where cv.tenant_id = e.tenant_id and cv.channel_type = 'sms' and cv.external_contact = e.phone
      and m.direction = 'inbound' and m.created_at > e.enrolled_at
  ) then
    return 'replied';
  end if;

  -- An email from them that reached the JMS inbox counts as a reply too.
  if nullif(btrim(coalesce(e.email, '')), '') is not null and exists (
    select 1 from public.inbox_messages i
    where i.tenant_id = e.tenant_id and lower(btrim(i.from_email)) = lower(btrim(e.email)) and i.created_at > e.enrolled_at
  ) then
    return 'replied';
  end if;

  if e.client_id is not null and (
    exists (select 1 from unnest(public.follow_up_booked_jobs(e.client_id)) b(id) where b.id <> all (e.booked_baseline))
    or exists (select 1 from public.quotes q where q.client_id = e.client_id and q.accepted_at > e.enrolled_at)
  ) then
    return 'booked';
  end if;

  if e.quote_id is not null then
    select status::text into v_quote_status from public.quotes where id = e.quote_id;
    if v_quote_status = 'accepted' then
      return 'booked';
    elsif v_quote_status is null or v_quote_status = 'declined' then
      return 'quote_closed';
    -- Quiet quotes: the last message (position 3) is a check-in a month
    -- after the quote expires, so "expired" doesn't stop that one.
    elsif v_quote_status = 'expired' and e.next_position < 3 then
      return 'quote_closed';
    end if;
  end if;

  return null;
end;
$$;

create or replace function public.enrol_quote_follow_up()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client public.clients;
begin
  if new.status <> 'sent' or (tg_op = 'UPDATE' and old.status = 'sent') then
    return new;
  end if;
  select * into v_client from public.clients where id = new.client_id;
  if public.au_mobile_e164(v_client.phone) is null then
    return new;
  end if;
  -- A newer quote for the same person replaces the older one's texts.
  update public.follow_up_enrolments e
  set status = 'stopped', stop_reason = 'newer_quote', stopped_at = now()
  from public.follow_up_sequences s
  where s.id = e.sequence_id and s.key = 'quote_quiet' and e.status = 'active' and e.client_id = new.client_id and e.quote_id is distinct from new.id;

  if not exists (
    select 1 from public.follow_up_enrolments e join public.follow_up_sequences s on s.id = e.sequence_id
    where s.key = 'quote_quiet' and e.quote_id = new.id and e.status = 'active'
  ) then
    perform public.follow_up_enrol(new.tenant_id, 'quote_quiet', v_client.phone, v_client.id, new.job_card_id, new.id, v_client.email, public.follow_up_quote_vars(new));
  end if;
  return new;
exception when others then
  -- Follow-up texts are a nice-to-have; sending the quote isn't. Never let
  -- a problem here stop a quote being sent.
  raise warning 'quote follow-up not started for quote %: %', new.id, sqlerrm;
  return new;
end;
$$;

create or replace function public.follow_up_claim(p_limit int default 50, p_enrolment_id uuid default null, p_force boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  e record;
  v_step public.follow_up_steps;
  v_reason text;
  v_force boolean;
  v_next timestamptz;
  v_vars jsonb;
  v_settings jsonb;
  v_guarantee text;
  v_body text;
  v_out jsonb := '[]'::jsonb;
  v_count int := 0;
  -- The clock the window and lateness checks use. Always now() in real
  -- use; the database tests set jms.follow_up_now to check the window at
  -- a fixed time. Only the sending function can call this.
  v_now timestamptz := coalesce(nullif(current_setting('jms.follow_up_now', true), '')::timestamptz, now());
begin
  for e in
    select en.*, s.key as seq_key, s.enabled as seq_enabled, s.settings as seq_settings, t.sms_phone_number, t.email as company_email
    from public.follow_up_enrolments en
    join public.follow_up_sequences s on s.id = en.sequence_id
    join public.tenants t on t.id = en.tenant_id
    where en.status = 'active'
      and (en.claimed_until is null or en.claimed_until < now())
      and (
        (p_enrolment_id is null and en.next_due_at <= now() and (s.enabled or en.is_test))
        -- One person's next text: when it's due, or forced on a test run.
        or (en.id = p_enrolment_id and (en.next_due_at <= now() or en.force_next or (p_force and en.is_test)))
      )
    order by en.next_due_at
    limit greatest(p_limit, 1) * 4
    for update of en skip locked
  loop
    exit when v_count >= p_limit;

    v_reason := public.follow_up_stop_reason(e.id);
    if v_reason is not null then
      update public.follow_up_enrolments set status = 'stopped', stop_reason = v_reason, stopped_at = now() where id = e.id;
      continue;
    end if;

    select * into v_step from public.follow_up_steps where sequence_id = e.sequence_id and position = e.next_position;
    if v_step.id is null then
      update public.follow_up_enrolments set status = 'completed' where id = e.id;
      continue;
    end if;

    v_force := (p_force and e.id = p_enrolment_id and e.is_test) or e.force_next;
    if not v_force then
      v_next := public.follow_up_next_send_time(v_now);
      if v_next > v_now then
        update public.follow_up_enrolments set next_due_at = greatest(e.next_due_at, v_next) where id = e.id;
        continue;
      end if;
      if v_now - e.next_due_at > interval '36 hours' then
        insert into public.follow_up_messages (tenant_id, enrolment_id, step_position, channel, recipient, status, detail)
        values (e.tenant_id, e.id, v_step.position, 'sms', e.phone, 'skipped', 'More than 36 hours late (was the sequence switched off?), so skipped rather than sent late');
        perform public.follow_up_advance(e.id);
        continue;
      end if;
    end if;

    v_settings := coalesce(e.seq_settings, '{}'::jsonb);
    v_guarantee := coalesce(
      nullif(btrim(v_settings -> 'guarantee_by_category' ->> (e.vars ->> 'category_id')), ''),
      nullif(btrim(v_settings ->> 'guarantee'), '')
    );
    v_vars := e.vars
      || jsonb_build_object(
        'first_name', coalesce(nullif(btrim(e.vars ->> 'first_name'), ''), 'there'),
        'suburb', coalesce(nullif(btrim(e.vars ->> 'suburb'), ''), 'your area'),
        'job', coalesce(nullif(btrim(e.vars ->> 'job'), ''), 'the job'),
        'checklist_link', coalesce(v_settings ->> 'checklist_link', ''),
        'video_link', coalesce(v_step.video_link, ''),
        'guarantee', coalesce(v_guarantee, '')
      );
    v_body := public.follow_up_render(v_step.body, v_vars);

    if (v_step.body like '%{video_link}%' and nullif(btrim(coalesce(v_step.video_link, '')), '') is null)
       or (v_step.body like '%{checklist_link}%' and nullif(btrim(coalesce(v_settings ->> 'checklist_link', '')), '') is null)
       or (v_step.body like '%{guarantee}%' and v_guarantee is null) then
      insert into public.follow_up_messages (tenant_id, enrolment_id, step_position, channel, recipient, body, status, detail)
      values (e.tenant_id, e.id, v_step.position, 'sms', e.phone, v_body, 'failed', 'Not sent: this step''s link or guarantee hasn''t been filled in');
      perform public.follow_up_advance(e.id);
      continue;
    end if;

    update public.follow_up_enrolments set claimed_until = now() + interval '5 minutes', force_next = false where id = e.id;
    v_count := v_count + 1;
    v_out := v_out || jsonb_build_object(
      'enrolment_id', e.id,
      'tenant_id', e.tenant_id,
      'client_id', e.client_id,
      'position', v_step.position,
      'phone', e.phone,
      'from', e.sms_phone_number,
      'body', v_body,
      'email', case when v_step.also_email then e.email end,
      'email_subject', public.follow_up_render(v_step.email_subject, v_vars),
      -- Where an email reply goes.
      'reply_to', nullif(btrim(coalesce(e.company_email, '')), ''),
      -- Quotes over $3,000 (inc GST): remind the office to phone, once,
      -- with the first follow-up.
      'call_reminder', case when e.seq_key = 'quote_quiet' and v_step.position = 0 then (
        select jsonb_build_object('quote_total', e.vars ->> 'quote_total', 'name', c.name, 'phone', e.phone, 'job_card_id', e.job_card_id)
        from public.quotes q join public.clients c on c.id = q.client_id
        where q.id = e.quote_id and q.total_cents > 300000
      ) end,
      'email_from_name', v_settings ->> 'email_from_name',
      'is_test', e.is_test,
      'sequence', e.seq_key
    );
  end loop;
  return v_out;
end;
$$;
