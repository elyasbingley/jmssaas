-- Ring your phone before voicemail (Settings > Missed-Call Text-Back).
--
-- twilio-voice-webhook used to answer every call to the Twilio number
-- straight away with the voicemail greeting. That only suits a business
-- whose mobile forwards unanswered calls to Twilio. When the Twilio number
-- is the one people call (answered on a SIP app like Linphone, or passed on
-- to a mobile), nothing rang.
--
-- call_ring_targets: what to ring first, all at once. Each entry is a SIP
-- address ("sip:name@domain") or a phone number in E.164 ("+61...").
-- Empty means the old behaviour (straight to voicemail).
-- call_ring_seconds: how long they ring before the caller goes to voicemail
-- and gets the missed-call text.

alter table public.tenants
  add column call_ring_targets text[] not null default '{}',
  add column call_ring_seconds integer not null default 25
    constraint tenants_call_ring_seconds_check check (call_ring_seconds between 5 and 60);
