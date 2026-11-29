export const markup = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>
* { box-sizing: border-box; }
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }
body { background: #101726; color: #f4f7ff; font: 28px system-ui, sans-serif; }
main { height: 100%; display: grid; grid-template-rows: auto minmax(0, 1fr) 5em; gap: 1.4em; padding: 5%; }
h1 { margin: 0; max-width: 24ch; font-size: 2.6em; line-height: 1.04; overflow-wrap: anywhere; }
.social { font-size: 26px; }
.social main { padding: 10% 8% 15%; }
.window { display: grid; place-items: center; overflow: hidden; background: #182437; border: 1px solid #344664; border-radius: 1em; }
.window[hidden] { display: none; }
.plane { position: relative; }
.plane img { display: block; width: 100%; height: 100%; }
.mark { position: absolute; border: 4px solid #66e7c4; border-radius: .25em; box-shadow: 0 0 0 2px #14263a; }
.mark span { position: absolute; left: 0; bottom: 100%; padding: .2em .4em; background: #66e7c4; color: #0d2030; font-size: .65em; }
#captions { grid-row: 3; text-align: center; margin: auto; max-width: 36ch; line-height: 1.25; }
</style></head><body><main><h1></h1><div class="window"><div class="plane"><img alt=""></div></div><div id="captions"></div></main></body></html>`;

export async function mountStage({ timeline, assets }) {
  document.body.classList.add(timeline.profile);
  const title = document.querySelector("h1");
  const windowBox = document.querySelector(".window");
  const plane = document.querySelector(".plane");
  const image = plane.querySelector("img");
  const caption = document.querySelector("#captions");
  const sizes = {};
  await Promise.all(Object.entries(assets).map(async ([name, source]) => {
    const probe = new Image();
    probe.src = source;
    await probe.decode();
    sizes[name] = { width: probe.naturalWidth, height: probe.naturalHeight };
  }));
  await document.fonts.ready;

  let active;
  let marks = [];
  globalThis.seekVideoFrame = async (frame) => {
    const scene = timeline.scenes.find((item) => frame < item.end);
    if (!scene || frame < 0) throw new Error("Frame is outside the video.");
    const offset = frame - scene.start;
    if (scene !== active) {
      active = scene;
      title.textContent = scene.title;
      windowBox.hidden = !scene.asset;
      plane.querySelectorAll(".mark").forEach((mark) => mark.remove());
      if (scene.asset) {
        const { width, height } = sizes[scene.asset];
        const scale = Math.min(windowBox.clientWidth / width, windowBox.clientHeight / height);
        plane.style.width = `${width * scale}px`;
        plane.style.height = `${height * scale}px`;
        image.src = assets[scene.asset];
        await image.decode();
      }
      marks = scene.highlights.map((item) => {
        const mark = document.createElement("div");
        mark.className = "mark";
        Object.assign(mark.style, {
          left: `${item.x * 100}%`, top: `${item.y * 100}%`,
          width: `${item.width * 100}%`, height: `${item.height * 100}%`,
        });
        if (item.label) {
          const label = document.createElement("span");
          label.textContent = item.label;
          mark.append(label);
        }
        plane.append(mark);
        return mark;
      });
    }
    const nextIndex = scene.camera.findIndex((key) => key.at > offset);
    const last = scene.camera.at(-1) ?? { x: 0.5, y: 0.5, scale: 1 };
    const next = nextIndex < 0 ? last : scene.camera[nextIndex];
    const previous = nextIndex <= 0 ? next : scene.camera[nextIndex - 1];
    const progress = next === previous ? 0 : (offset - previous.at) / (next.at - previous.at);
    const ease = progress * progress * (3 - 2 * progress);
    const interpolate = (key) => previous[key] + ease * (next[key] - previous[key]);
    plane.style.transformOrigin = `${interpolate("x") * 100}% ${interpolate("y") * 100}%`;
    plane.style.transform = `scale(${interpolate("scale")})`;
    marks.forEach((mark, index) => {
      const { from, to } = scene.highlights[index];
      mark.hidden = offset < from || offset >= to;
    });
    caption.textContent = scene.captions.filter(({ from, to }) => offset >= from && offset < to)
      .map(({ text }) => text).join(" ");
  };
}
