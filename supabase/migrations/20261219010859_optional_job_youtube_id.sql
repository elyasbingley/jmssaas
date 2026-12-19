-- Keep links private until the existing website approval action.
alter table public.case_study_approvals add column youtube_id text
  constraint case_study_youtube_id_format check (youtube_id ~ '^[A-Za-z0-9_-]{11}$');
grant select (youtube_id), update (youtube_id) on public.case_study_approvals to authenticated;
alter table public.blog_posts add column youtube_id text
  constraint blog_post_youtube_id_format check (youtube_id ~ '^[A-Za-z0-9_-]{11}$');
notify pgrst, 'reload schema';