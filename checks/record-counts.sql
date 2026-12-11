-- Aaroh record counts: READ-ONLY. Run before and after any change to Aaroh
-- (Supabase project xsfljuakylxctytiozup), and again about 5 and 20 minutes
-- after the change is live. The counts must stay the same unless the change
-- was meant to change them. A list that jumps back to an old number (as the
-- education list did, 42 -> 52, in early December 2026) means an old copy on
-- some device is overwriting the cloud.
select
  data_key,
  case when left(ltrim(data_value), 1) = '[' then jsonb_array_length(data_value::jsonb) end as items,
  length(data_value) as characters,
  updated_at
from public.aaroh_store
where data_key like 'aaroh\_%'
order by data_key;
