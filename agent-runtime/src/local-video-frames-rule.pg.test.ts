import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The deferred frame rule from 109, as amended by 730, against real commits.

let db: PGlite;
const migration = (file: string) => readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8");

/** Insert an asset (and frames) in one transaction; the deferred rule runs at commit. */
async function file(asset: { id: string; format: string; media: string; render?: string | null; renderer?: string | null }, frames = 0) {
  await db.transaction(async (tx) => {
    await tx.query(
      "insert into client_media_assets(id, content_format, media_type, render_path, edit_plan) values ($1,$2,$3,$4,$5)",
      [asset.id, asset.format, asset.media, asset.render ?? null, asset.renderer ? { renderer: asset.renderer } : {}]);
    for (let p = 1; p <= frames; p += 1) {
      await tx.query("insert into client_media_frames(asset_id, position) values ($1,$2)", [asset.id, p]);
    }
  });
}
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create table client_media_assets(id uuid primary key, content_format text, media_type text,
      render_path text, edit_plan jsonb default '{}'::jsonb);
    create table client_media_frames(asset_id uuid, position int);
  `);
  // 109's rule exactly as committed: its function and its deferred trigger.
  const original = await migration("20260921010000_109_content_formats.sql");
  const fn = original.slice(original.indexOf("create or replace function assert_frames_match_format()"));
  await db.exec(fn.slice(0, fn.indexOf("$$;") + 3));
  const trigger = original.slice(original.indexOf("create constraint trigger cma_frames_match_format"));
  await db.exec(trigger.slice(0, trigger.indexOf(";") + 1));
  await db.exec(await migration("20261202110000_730_local_video_needs_no_frames.sql"));
});
afterAll(async () => { await db?.close(); });

describe("the frame rule after 730", () => {
  it("files a reel or Story the local renderer made as one MP4", async () => {
    await expect(file({ id: id(1), format: "reel", media: "video", render: "c/video/approved-briefs/b/d/social.mp4", renderer: "local-html-ffmpeg" })).resolves.toBeUndefined();
    await expect(file({ id: id(2), format: "story", media: "video", render: "c/video/approved-briefs/b/d/social.mp4", renderer: "local-html-ffmpeg" })).resolves.toBeUndefined();
  });

  it("still refuses a frameless reel from anything else, or without a stored render", async () => {
    await expect(file({ id: id(3), format: "reel", media: "video", render: "x.mp4", renderer: "other" })).rejects.toThrow(/needs at least two frames/);
    await expect(file({ id: id(4), format: "reel", media: "video", render: null, renderer: "local-html-ffmpeg" })).rejects.toThrow(/needs at least two frames/);
    await expect(file({ id: id(5), format: "carousel", media: "image" })).rejects.toThrow(/carousel needs at least two frames/);
  });

  it("keeps the rest of the rule", async () => {
    await expect(file({ id: id(6), format: "carousel", media: "image" }, 2)).resolves.toBeUndefined();
    await expect(file({ id: id(7), format: "single", media: "image" }, 1)).rejects.toThrow(/single asset cannot have frames/);
    await expect(file({ id: id(8), format: "reel", media: "video", render: "x.mp4", renderer: "local-html-ffmpeg" }, 1)).rejects.toThrow(/needs at least two frames/);
  });
});
