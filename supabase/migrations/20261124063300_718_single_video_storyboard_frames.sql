begin;

-- Single is the placement format. A single video can still have many shots.
alter table public.client_briefs
  drop constraint client_briefs_frames_need_a_framed_format,
  add constraint client_briefs_frames_need_a_framed_format check (
    content_format is distinct from 'single'
    or media_type is not distinct from 'video'
    or (frame_count is null and frame_plan is null)
  );

commit;
