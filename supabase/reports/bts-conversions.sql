-- BTS enquiry cohorts by Sydney month. Earliest linked website enquiry
-- receives credit. Paid invoice subtotal excludes GST, not expenses.
with leads as (
  select id,tenant_id,linked_job_id,received_at,
    parsed_job_suggestion->>'title' as service,
    lower(trim(parsed_job_suggestion->>'suburb')) as suburb,
    parsed_job_suggestion#>>'{acquisition,landing}' as landing,
    parsed_job_suggestion#>>'{acquisition,channel}' as channel,
    row_number() over(partition by tenant_id,linked_job_id order by received_at,id) as priority
  from public.inbox_messages
  where tenant_id='00000000-0000-0000-0000-000000000001'
    and parsed_job_suggestion->>'source' in ('bts_booking','bts_enquiry')
), paid as (
  select l.id,count(*) as invoices,sum(i.subtotal_cents) as cents
  from leads l join public.invoices i
    on i.tenant_id=l.tenant_id and i.job_card_id=l.linked_job_id
    and i.created_at>=l.received_at
  where l.priority=1 and i.status='paid'
  group by l.id
)
select date_trunc('month',received_at at time zone 'Australia/Sydney')::date as cohort,
  service,suburb,landing,channel,count(*) as enquiries,
  count(*) filter(where linked_job_id is not null and priority=1) as jobs,
  count(p.id) as paid_jobs,coalesce(sum(p.invoices),0) as paid_invoices,
  coalesce(sum(p.cents),0)/100.0 as paid_ex_gst_aud
from leads l left join paid p on p.id=l.id
group by 1,2,3,4,5
order by paid_ex_gst_aud desc;