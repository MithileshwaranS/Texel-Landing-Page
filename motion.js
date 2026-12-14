// Scroll engine for the landing page: one requestAnimationFrame loop that scrubs every
// animation from the scroll position (Apple-style), plus the 3D scene for the intro and
// the order story on wide screens. Phones (under 860px) get no WebGL: a small looping flow
// card in the intro and an order timeline that fills as you scroll.
// Without JS, or with reduced motion, the page is a normal static page.

const root = document.documentElement;
const motion = root.classList.contains("motion");

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

const progressBar = () => {
  const max = root.scrollHeight - innerHeight;
  root.style.setProperty("--page", max > 0 ? (scrollY / max).toFixed(4) : "0");
};

if (!motion) {
  addEventListener("scroll", progressBar, { passive: true });
  progressBar();
} else {
  start();
}

function start() {
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

  // Split the statement into words that light up one by one.
  const words = [];
  $$("[data-words]").forEach((el) => {
    const text = el.textContent.trim();
    el.setAttribute("aria-label", text);
    el.textContent = "";
    text.split(/\s+/).forEach((w, i, all) => {
      const span = document.createElement("span");
      span.className = "w";
      span.setAttribute("aria-hidden", "true");
      span.textContent = w;
      if (/^(metre|colour|rupee|enquiry|bale)/i.test(w.replace(/[^a-z]/gi, ""))) span.dataset.hi = "1";
      el.append(span, i < all.length - 1 ? " " : "");
      words.push(span);
    });
  });

  const introEl = $('[data-pin="intro"]');
  const introCopy = $(".intro-copy");
  const cue = $(".scroll-cue");
  const storyEl = $('[data-pin="story"]');
  const stageEls = $$(".story-stage", storyEl);
  const railEls = $$(".story-rail li", storyEl);
  const countEl = $(".story-count", storyEl);
  const statementEl = $('[data-pin="statement"]');
  const N = stageEls.length;

  const absTop = (el) => {
    let y = 0;
    for (let e = el; e; e = e.offsetParent) y += e.offsetTop;
    return y;
  };

  let vh = innerHeight;
  let reveals = [];
  let depths = [];
  let stageCenters = [];
  let storyMode = null;
  const pins = {};

  function measure() {
    vh = innerHeight;
    reveals = $$("[data-reveal]").map((el) => ({ el, top: absTop(el), h: el.offsetHeight, delay: +(el.dataset.delay || 0), last: -1 }));
    depths = $$("[data-depth]").map((el) => ({ el, top: absTop(el), h: el.offsetHeight, depth: +el.dataset.depth, last: null }));
    for (const [k, el] of Object.entries({ intro: introEl, story: storyEl, statement: statementEl })) {
      if (el) pins[k] = { top: absTop(el), h: el.offsetHeight };
    }
    // Phone timeline: the centre of each stage's icon (44px circle at the top of the stage).
    stageCenters = stageEls.map((el) => absTop(el) + 22);
    state.anchors = state.mobile ? {} : anchors();
    dirty = true;
  }

  // Where each 3D act should draw, in screen px while its section is pinned.
  // Read from the layout (transforms removed) so it does not depend on scroll.
  function anchors() {
    const vw = innerWidth;
    const navH = ($(".nav") || { offsetHeight: 64 }).offsetHeight;
    const out = {};
    const inPin = (el, pin) => {
      const t = el.style.transform;
      el.style.transform = "none";
      const r = el.getBoundingClientRect();
      el.style.transform = t;
      const pr = pin.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top - pr.top + navH, bottom: r.bottom - pr.top + navH };
    };
    const introPin = $(".intro-pin");
    if (introCopy && introPin) {
      const c = inPin(introCopy, introPin);
      if (vw >= 860) {
        const right = vw - Math.max(16, (vw - 1180) / 2 + 24);
        out.intro = { cx: (c.right + right) / 2 + 20, cy: (navH + vh) / 2, w: right - c.right, h: (vh - navH) * 0.8 };
      } else {
        // The space reserved above the headline (padding-top of .intro-pin).
        out.intro = { cx: vw / 2, cy: (navH + c.top) / 2 - 6, w: vw * 0.9, h: (c.top - navH) * 0.86 };
      }
    }
    const visual = storyEl && $(".story-visual", storyEl);
    const storyPin = storyEl && $(".story-pin", storyEl);
    if (visual && storyPin) {
      const v = inPin(visual, storyPin);
      out.story = { cx: (v.left + v.right) / 2, cy: (v.top + v.bottom) / 2, w: v.right - v.left, h: v.bottom - v.top };
    }
    return out;
  }

  const pinProgress = (p, y) => (p ? clamp((y - p.top) / Math.max(1, p.h - vh)) : 0);

  // Shared with the 3D scene each frame.
  const state = { intro: 0, introVis: 1, story: 0, storyVis: 0, shift: 0, introShift: 0, mobile: false, px: 0, py: 0, time: 0 };

  let dirty = true;
  let lastY = -1;
  let scene = null;
  let labelsEl = null;
  const canvas = $("#scene");

  function updateDom(y) {
    progressBar();

    // Act 1: intro copy drifts up and fades as the cloth zooms in.
    // Phones: the intro is not pinned; the cloth sits above the headline and scrolls with it.
    const pi = state.mobile && pins.intro ? clamp(y / pins.intro.h) : pinProgress(pins.intro, y);
    state.intro = pi;
    if (introCopy && state.mobile) {
      introCopy.style.transform = "";
      introCopy.style.opacity = "";
      introCopy.style.visibility = "";
    } else if (introCopy) {
      const o = 1 - smooth(0.28, 0.62, pi);
      introCopy.style.transform = `translate3d(0, ${(-pi * 140).toFixed(1)}px, 0) scale(${(1 - pi * 0.08).toFixed(4)})`;
      introCopy.style.opacity = o.toFixed(3);
      introCopy.style.visibility = o < 0.01 ? "hidden" : "";
    }
    if (cue) cue.style.opacity = (1 - smooth(0, 0.08, pi)).toFixed(3);

    // Scrubbed 3D reveals.
    for (const r of reveals) {
      const raw = (y + vh * 0.96 - r.top) / (vh * 0.42) - r.delay * 0.16;
      const v = easeOut(clamp(raw));
      if (Math.abs(v - r.last) > 0.0005) {
        r.el.style.setProperty("--r", v.toFixed(4));
        r.last = v;
      }
    }

    // Parallax depth layers (wide screens only; on a phone the cards would overlap).
    if (!state.mobile) for (const d of depths) {
      const off = (d.top + d.h / 2 - (y + vh / 2)) * d.depth;
      const px = clamp(off, -120, 120).toFixed(1);
      if (px !== d.last) {
        d.el.style.setProperty("--py", px + "px");
        d.last = px;
      }
    }

    // Act 3 on phones: a timeline. Each stage lights up as it reaches 60% down the
    // screen, and the line to the next stage fills with the scroll.
    if (pins.story && state.mobile) {
      if (storyMode !== "m") {
        storyMode = "m";
        stageEls.forEach((el) => {
          el.style.opacity = el.style.transform = el.style.visibility = "";
          el._f = null;
        });
      }
      const read = y + vh * 0.6;
      let active = -1;
      stageCenters.forEach((c, i) => {
        if (read >= c) active = i;
      });
      stageEls.forEach((el, i) => {
        el.classList.toggle("on", i === active);
        el.classList.toggle("done", i < active);
        if (i < N - 1) {
          const f = clamp((read - stageCenters[i]) / Math.max(1, stageCenters[i + 1] - stageCenters[i])).toFixed(3);
          if (f !== el._f) {
            el.style.setProperty("--f", f);
            el._f = f;
          }
        }
      });
    } else if (pins.story) {
      // Act 3 on wide screens: the pinned order story. One stage per stretch of scroll.
      if (storyMode !== "d") {
        storyMode = "d";
        stageEls.forEach((el) => {
          el.classList.remove("on", "done");
          el.style.removeProperty("--f");
        });
      }
      const q = pinProgress(pins.story, y);
      const s = clamp((q - 0.02) / 0.96) * (N - 1);
      state.story = s;
      storyEl.style.setProperty("--fill", (s / (N - 1)).toFixed(4));
      const active = Math.round(s);
      stageEls.forEach((el, i) => {
        const d = s - i;
        const o = clamp(1 - (Math.abs(d) - 0.22) * 3.6); // holds around each stage, quick crossfade
        el.style.opacity = o.toFixed(3);
        el.style.transform = `translate3d(0, calc(-50% + ${(-d * 46).toFixed(1)}px), 0) rotateX(${(d * 20).toFixed(2)}deg)`;
        el.style.visibility = o < 0.01 ? "hidden" : "";
      });
      railEls.forEach((el, i) => {
        el.classList.toggle("on", i === active);
        el.classList.toggle("done", i < active);
      });
      if (countEl) countEl.textContent = String(active + 1).padStart(2, "0");
    }

    // Statement: words light up in order.
    if (pins.statement && words.length) {
      // Phones: not pinned, so lit from when it enters at 80% down to when its end reaches 55%.
      const p = state.mobile
        ? clamp((y + vh * 0.8 - pins.statement.top) / (pins.statement.h + vh * 0.25))
        : pinProgress(pins.statement, y);
      const lit = p * 1.25 * (words.length + 2) - 1;
      words.forEach((w, i) => {
        const o = 0.14 + 0.86 * clamp(lit - i);
        w.style.opacity = o.toFixed(3);
        w.classList.toggle("hi", w.dataset.hi === "1" && o > 0.95);
      });
    }

    // Which 3D act is on screen (none on phones).
    state.introShift = 0;
    state.shift = 0;
    if (state.mobile) {
      state.introVis = 0;
      state.storyVis = 0;
      return;
    }
    if (pins.intro) {
      const local = y - pins.intro.top;
      state.introVis = 1 - smooth(pins.intro.h - vh * 1.25, pins.intro.h - vh * 0.6, local);
    } else {
      state.introVis = 0; // no 3D intro act on this page: the hero has the costing sample
    }
    // The story's 3D slides in and out with its pinned block instead of fading.
    if (pins.story) {
      const { top, h } = pins.story;
      const end = top + h - vh;
      state.storyVis = y > top - vh && y < end + vh ? 1 - smooth(end + vh * 0.35, end + vh * 0.8, y) : 0;
      if (state.storyVis > 0) state.shift = y < top ? top - y : y > end ? end - y : 0;
    }
  }

  function frame(t) {
    requestAnimationFrame(frame);
    state.time = t / 1000;
    // Catch viewport changes that fire no resize event (mobile URL bar, emulators).
    if (innerWidth !== lastW || innerHeight !== lastH) onResize();
    const y = scrollY;
    if (y !== lastY || dirty) {
      updateDom(y);
      lastY = y;
      dirty = false;
    }
    const vis = Math.max(state.introVis, state.storyVis);
    if (canvas) {
      const shift = state.storyVis > state.introVis ? state.shift : state.introShift;
      const tf = shift ? `translate3d(0, ${shift.toFixed(1)}px, 0)` : "";
      canvas.style.opacity = vis.toFixed(3);
      canvas.style.transform = tf;
      // The 3D callouts move and fade with the canvas.
      if (labelsEl) {
        labelsEl.style.opacity = vis.toFixed(3);
        labelsEl.style.transform = tf;
      }
    }
    if (scene && vis > 0.001) scene.render(state);
  }

  // Pointer parallax for the 3D scene (fine pointers only).
  if (matchMedia("(pointer: fine)").matches) {
    addEventListener("pointermove", (e) => {
      state.px = (e.clientX / innerWidth) * 2 - 1;
      state.py = (e.clientY / innerHeight) * 2 - 1;
    }, { passive: true });
  }

  let lastW = innerWidth, lastH = innerHeight;
  let settle = 0;
  const onResize = () => {
    const widthChanged = innerWidth !== lastW;
    lastW = innerWidth;
    lastH = innerHeight;
    // On phones the address bar shows and hides while scrolling, which changes only the
    // height. Don't re-measure every frame of that; once it settles is enough.
    if (state.mobile && !widthChanged) {
      vh = innerHeight;
      dirty = true;
      clearTimeout(settle);
      settle = setTimeout(measure, 200);
      return;
    }
    state.mobile = innerWidth < 860;
    measure();
    if (scene) scene.resize();
    loadScene();
  };
  addEventListener("resize", onResize);
  addEventListener("load", measure);
  if (document.fonts) document.fonts.ready.then(measure);
  // Heights change when an FAQ opens or the demo redraws: measure again.
  if ("ResizeObserver" in window) new ResizeObserver(() => measure()).observe(document.body);

  state.mobile = innerWidth < 860;
  measure();
  requestAnimationFrame(frame);
  flowCard();

  // The 3D scene loads after first paint, on wide screens only. If WebGL or the module is
  // unavailable the page keeps all its scroll animations and shows a stage number instead.
  let sceneLoading = false;
  function loadScene() {
    if (sceneLoading || state.mobile || !canvas) return;
    sceneLoading = true;
    import("./scene3d.js")
      .then((m) => {
        scene = m.createScene(canvas, state);
        labelsEl = $(".scene-labels");
        dirty = true;
      })
      .catch(() => root.classList.add("no-webgl"));
  }
  loadScene();

  // Phone intro card: one order steps through its stages on a loop, only while on screen.
  function flowCard() {
    const card = $(".flowcard");
    const track = card && $(".fc-track", card);
    if (!track) return;
    const nodes = $$("li", track);
    const caps = $$(".fc-caps p", card);
    const last = nodes.length - 1;
    let step = 0, timer = 0, visible = false;
    const show = (k) => {
      step = k;
      track.style.setProperty("--p", (k / last).toFixed(3));
      nodes.forEach((n, i) => {
        n.classList.toggle("on", i === k);
        n.classList.toggle("done", i < k);
      });
      caps.forEach((c, i) => c.classList.toggle("on", i === k));
    };
    const wait = () => (step === last ? 3200 : 2200);
    const tick = () => {
      timer = 0;
      if (!visible || document.hidden) return;
      if (step === last) {
        // Back to the start without the line running backwards.
        card.classList.add("fc-reset");
        show(0);
        void card.offsetWidth;
        card.classList.remove("fc-reset");
      } else {
        show(step + 1);
      }
      timer = setTimeout(tick, wait());
    };
    const run = () => {
      if (!timer && visible && !document.hidden) timer = setTimeout(tick, wait());
    };
    show(0);
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(([e]) => {
        visible = e.isIntersecting;
        if (visible) run();
        else {
          clearTimeout(timer);
          timer = 0;
        }
      }).observe(card);
    } else {
      visible = true;
      run();
    }
    document.addEventListener("visibilitychange", run);
  }
}
