begin;

-- A rendered video is one file, not a set of frames.
--
-- assert_frames_match_format (109) refuses any reel or story with fewer than
-- two frame rows, a rule written for carousels, stories and reels assembled
-- from stills. The local video worker files a reel or Story as one finished
-- MP4 with no frame rows, so every social render it filed was refused at
-- commit with "A reel needs at least two frames; this one has 0". A video the
-- local renderer filed, with its render stored, now needs no frames. Every
-- other asset is checked exactly as before.

create or replace function public.assert_frames_match_format()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_frames integer;
begin
  select count(*) into v_frames from client_media_frames where asset_id = new.id;

  if new.content_format = 'single' and v_frames > 0 then
    raise exception 'A single asset cannot have frames. Set its format to carousel or story.';
  end if;
  if new.content_format <> 'single' and v_frames < 2
    and not (new.media_type = 'video' and v_frames = 0
      and nullif(btrim(new.render_path), '') is not null
      and new.edit_plan->>'renderer' = 'local-html-ffmpeg') then
    raise exception 'A % needs at least two frames; this one has %.', new.content_format, v_frames;
  end if;
  return null;
end;
$$;

comment on function public.assert_frames_match_format() is
  'Refuses a carousel or story with fewer than two frames, and a single asset carrying any. A video the local renderer filed as one MP4 needs no frames. Deferred to commit because a framed asset is written before its frames.';

commit;
