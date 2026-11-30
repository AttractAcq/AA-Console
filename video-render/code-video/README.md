# Shared code video renderer

Motion Design and faceless social use the same versioned scene plan and rendering code. A profile sets the viewport and layout.

| Profile | Intended use | Output |
| --- | --- | --- |
| `social` | Faceless videos and reels | 1080 × 1920 at 30 fps |
| `motion` | VSLs, explainers and walkthroughs | 1920 × 1080 at 30 fps |

## Render a local scene plan

Use Node 22+, Playwright Chromium, and FFmpeg with H.264 and AAC encoders.

```sh
npm ci
npx playwright install chromium
npm test
npm run render -- scenes.json motion output.mp4
npm run render -- scenes.json social reel.mp4 narration.wav
```

The optional audio input is an existing mixed track. FFmpeg trims or pads it to the video length. The output path must be new. FFprobe checks the encoded streams before the file
is placed at that path. The CLI prints a JSON receipt with the file digest,
byte count, dimensions, frame rate and frame count for downstream filing.

```json
{
  "version": 1,
  "scenes": [{
    "id": "dashboard",
    "title": "See the next watch at a glance",
    "duration": 3,
    "asset": "dashboard.png",
    "captions": [{ "text": "Open your dashboard", "from": 0, "to": 2.5 }],
    "camera": [{ "at": 0, "x": 0.5, "y": 0.5, "scale": 1 }, { "at": 2, "x": 0.45, "y": 0.4, "scale": 1.4 }],
    "highlights": [{ "label": "Next watch", "from": 1, "to": 2.5, "x": 0.2, "y": 0.3, "width": 0.3, "height": 0.1 }]
  }]
}
```

Times are seconds relative to each scene. Image coordinates are fractions of the original image. Place PNG, JPEG or WebP files beside the plan. Omit the asset, camera and highlights for a title-only scene. The browser stage receives scene data and verified local image paths as image payloads, and renders with external requests blocked.

The render CLI also accepts a JSON object with `approved_brief` and optional
`stills` keyed by one-based shot position. The brief uses the Console fields
`status`, `media_type`, `content_format`, `script`, `frame_plan`, and
`call_to_action`. Load it through the caller’s exact approval and client
checks before rendering. The adapter retains the approved shot order, timings,
captions and CTA.

This package is the rendering layer. Console brief intake, per-scene narration, stored render receipts, and comment-driven revision jobs are subsequent integrations.

## Run queued Console jobs

On the render host, install this package's dependencies, Chromium, FFmpeg and
FFprobe. Start the agent runtime with `LOCAL_VIDEO_WORKER_PATH` set to the
absolute path of this checkout's `video-render/code-video/supabase-job.mjs`.
The agent runtime includes `local_video_render` in its claim list when this
setting is present. Set it only on a host with the renderer installed.

Keep the database agent paused until the worker RPC migrations are applied and
the render host is ready. The setting enables job claiming. A Campaign Factory
route must still submit the exact approved brief.

Set `LOCAL_VIDEO_PILOT_CAMPAIGN_ID` on the worker that composes Campaign
Factory sweeps to opt one campaign into local Single video. Use a campaign
with an already filed and approved Single video brief. An opted-in Single
without a filed brief blocks rather than starting a paid video pipeline.
Other parts of a campaign can still request their usual producers, so use
a Single-only test campaign when measuring zero provider calls.
