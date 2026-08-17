"use strict";

/* ==========================================================================
   Image data — single source of truth for the gallery.
   `thumb` (640x400) and `src` (1600x1000) share the same 16:10 aspect ratio
   and picsum seed, so they are the same photo at two resolutions. That lets
   the lightbox show the already-cached thumb as an instant blurred preview
   and crossfade to full res with zero layout shift.
   ========================================================================== */

const images = [
  // Nature
  { src: "https://picsum.photos/seed/forest-mist/1600/1000",    thumb: "https://picsum.photos/seed/forest-mist/640/400",    alt: "Morning mist drifting through a pine forest",   category: "nature" },
  { src: "https://picsum.photos/seed/alpine-lake/1600/1000",    thumb: "https://picsum.photos/seed/alpine-lake/640/400",    alt: "Still alpine lake reflecting the mountains",     category: "nature" },
  { src: "https://picsum.photos/seed/desert-dunes/1600/1000",   thumb: "https://picsum.photos/seed/desert-dunes/640/400",   alt: "Wind-carved sand dunes at golden hour",          category: "nature" },
  { src: "https://picsum.photos/seed/sea-cliffs/1600/1000",     thumb: "https://picsum.photos/seed/sea-cliffs/640/400",     alt: "Waves breaking beneath rugged sea cliffs",       category: "nature" },

  // Architecture
  { src: "https://picsum.photos/seed/glass-tower/1600/1000",    thumb: "https://picsum.photos/seed/glass-tower/640/400",    alt: "Glass skyscraper reflecting the evening sky",    category: "architecture" },
  { src: "https://picsum.photos/seed/old-bridge/1600/1000",     thumb: "https://picsum.photos/seed/old-bridge/640/400",     alt: "Stone arch bridge spanning a quiet river",       category: "architecture" },
  { src: "https://picsum.photos/seed/spiral-stair/1600/1000",   thumb: "https://picsum.photos/seed/spiral-stair/640/400",   alt: "Spiral staircase viewed from above",             category: "architecture" },
  { src: "https://picsum.photos/seed/city-facade/1600/1000",    thumb: "https://picsum.photos/seed/city-facade/640/400",    alt: "Geometric facade of a modern city building",     category: "architecture" },

  // People
  { src: "https://picsum.photos/seed/street-walk/1600/1000",    thumb: "https://picsum.photos/seed/street-walk/640/400",    alt: "Pedestrians crossing a busy street at dusk",     category: "people" },
  { src: "https://picsum.photos/seed/market-day/1600/1000",     thumb: "https://picsum.photos/seed/market-day/640/400",     alt: "Vendors and shoppers at an open-air market",     category: "people" },
  { src: "https://picsum.photos/seed/cafe-corner/1600/1000",    thumb: "https://picsum.photos/seed/cafe-corner/640/400",    alt: "Friends sharing coffee at a corner cafe",        category: "people" },
  { src: "https://picsum.photos/seed/festival-crowd/1600/1000", thumb: "https://picsum.photos/seed/festival-crowd/640/400", alt: "Crowd celebrating at an outdoor festival",       category: "people" },
];

/* ==========================================================================
   Motion system — must stay in sync with the CSS custom properties
   ========================================================================== */

const EASE = "cubic-bezier(0.4, 0, 0.2, 1)";
const DUR = { fast: 180, med: 320, slow: 420 };

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const reduceMotion = () => motionQuery.matches;

/* ==========================================================================
   State & element references
   ========================================================================== */

let currentFilter = "all";
let visibleImages = [...images]; // images matching the active filter
let currentIndex = 0;            // index into visibleImages shown in lightbox
let lastFocusedThumb = null;     // to restore focus when the lightbox closes

// Tokens invalidate in-flight async work when a newer action supersedes it
let navToken = 0;    // image-switch animations
let loadToken = 0;   // full-res image loads
let filterToken = 0; // filter animation sequences

const gallery         = document.getElementById("gallery");
const emptyState      = document.getElementById("emptyState");
const filterTrack     = document.getElementById("filterTrack");
const filterIndicator = document.getElementById("filterIndicator");
const filterButtons   = [...document.querySelectorAll(".filter-btn")];
const lightbox        = document.getElementById("lightbox");
const lightboxImg     = document.getElementById("lightboxImg");
const lightboxCaption = document.getElementById("lightboxCaption");
const lightboxCounter = document.getElementById("lightboxCounter");
const btnClose        = document.getElementById("lightboxClose");
const btnPrev         = document.getElementById("lightboxPrev");
const btnNext         = document.getElementById("lightboxNext");

const galleryItems = []; // { el: <figure>, image } — built once by renderGallery

const cancelAnimations = (el) => el.getAnimations().forEach((a) => a.cancel());

/* ==========================================================================
   Gallery rendering — all items built once; filtering toggles visibility
   ========================================================================== */

function renderGallery() {
  const fragment = document.createDocumentFragment();

  images.forEach((image, i) => {
    const figure = document.createElement("figure");
    figure.className = "gallery-item entering";
    figure.style.setProperty("--stagger", `${i * 45}ms`);
    figure.addEventListener("animationend", (event) => {
      if (event.target === figure) figure.classList.remove("entering");
    });

    const button = document.createElement("button");
    button.type = "button";
    button.className = "thumb-btn";
    button.setAttribute("aria-label", `View larger: ${image.alt}`);
    button.addEventListener("click", () => {
      const index = visibleImages.indexOf(image);
      if (index !== -1) openLightbox(index, button);
    });

    const media = document.createElement("span");
    media.className = "thumb-media";

    const img = document.createElement("img");
    img.src = image.thumb;
    img.alt = image.alt;
    img.loading = "lazy";
    const markLoaded = () => {
      img.classList.add("is-loaded");
      media.classList.add("is-loaded");
    };
    if (img.complete && img.naturalWidth > 0) {
      markLoaded();
    } else {
      img.addEventListener("load", markLoaded, { once: true });
      img.addEventListener("error", markLoaded, { once: true });
    }

    const caption = document.createElement("figcaption");
    caption.className = "thumb-caption";
    const tag = document.createElement("span");
    tag.className = "thumb-tag";
    tag.textContent = image.category;
    const label = document.createElement("span");
    label.className = "thumb-label";
    label.textContent = image.alt;
    caption.append(tag, label);

    media.appendChild(img);
    button.appendChild(media);
    figure.append(button, caption);
    galleryItems.push({ el: figure, image });
    fragment.appendChild(figure);
  });

  gallery.appendChild(fragment);
}

/* ==========================================================================
   Category filtering — exit animations, then FLIP the survivors into place
   ========================================================================== */

async function filterByCategory(category) {
  if (category === currentFilter) return;
  currentFilter = category;
  const token = ++filterToken;

  filterButtons.forEach((btn) => {
    const active = btn.dataset.category === category;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
  moveFilterIndicator();

  visibleImages =
    category === "all"
      ? [...images]
      : images.filter((image) => image.category === category);
  emptyState.hidden = visibleImages.length > 0;

  const matches = (item) =>
    category === "all" || item.image.category === category;
  const isShown = (item) => !item.el.classList.contains("is-hidden");

  const leaving  = galleryItems.filter((it) => isShown(it) && !matches(it));
  const entering = galleryItems.filter((it) => !isShown(it) && matches(it));
  const staying  = galleryItems.filter((it) => isShown(it) && matches(it));

  // Clear entrance stagger + any in-flight filter animations so measurements
  // and fills from a previous run can't corrupt this one
  galleryItems.forEach((it) => {
    it.el.classList.remove("entering");
    cancelAnimations(it.el);
  });

  if (reduceMotion()) {
    leaving.forEach((it) => it.el.classList.add("is-hidden"));
    entering.forEach((it) => it.el.classList.remove("is-hidden"));
    return;
  }

  // FIRST: record where the surviving items are before the grid reflows
  const firstRects = new Map(
    staying.map((it) => [it.el, it.el.getBoundingClientRect()])
  );

  // Phase 1: animate leavers out in place (grid untouched, no jumping)
  const exits = leaving.map((it) => {
    const anim = it.el.animate(
      [
        { opacity: 1, transform: "scale(1)" },
        { opacity: 0, transform: "scale(0.9)" },
      ],
      { duration: DUR.fast, easing: EASE, fill: "forwards" }
    );
    return anim.finished.catch(() => {}); // canceled = superseded, not an error
  });
  await Promise.all(exits);
  if (token !== filterToken) return; // a newer filter click took over

  // Phase 2: reflow the grid in one synchronous batch (no paint in between)
  leaving.forEach((it) => {
    cancelAnimations(it.el);
    it.el.classList.add("is-hidden");
  });
  entering.forEach((it) => it.el.classList.remove("is-hidden"));

  // LAST + INVERT + PLAY: glide survivors from old position to new
  staying.forEach((it) => {
    const first = firstRects.get(it.el);
    const last = it.el.getBoundingClientRect();
    const dx = first.left - last.left;
    const dy = first.top - last.top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      it.el.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: DUR.med, easing: EASE }
      );
    }
  });

  // New arrivals scale/fade in with a light stagger
  entering.forEach((it, i) => {
    it.el.animate(
      [
        { opacity: 0, transform: "scale(0.9)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      { duration: DUR.med, easing: EASE, delay: i * 40, fill: "backwards" }
    );
  });
}

/* ==========================================================================
   Filter indicator — pill that slides between buttons
   ========================================================================== */

function moveFilterIndicator() {
  const active = filterTrack.querySelector(".filter-btn.is-active");
  if (!active) {
    filterIndicator.style.opacity = "0";
    return;
  }
  filterIndicator.style.opacity = "1";
  filterIndicator.style.width = `${active.offsetWidth}px`;
  filterIndicator.style.height = `${active.offsetHeight}px`;
  filterIndicator.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
}

/* ==========================================================================
   Lightbox
   ========================================================================== */

function openLightbox(index, triggerEl) {
  currentIndex = index;
  lastFocusedThumb = triggerEl || document.activeElement;

  lightbox.classList.add("open");
  document.body.classList.add("no-scroll");
  showImage(index, 0); // sets the preview src synchronously — needed for the morph

  // Shared-element morph: fly the image from the thumbnail's on-screen rect
  // to its final centered rect (FLIP with non-uniform scale)
  if (!reduceMotion() && triggerEl) {
    const thumbImg = triggerEl.querySelector("img");
    const from = thumbImg.getBoundingClientRect();
    const to = lightboxImg.getBoundingClientRect();
    if (from.width && to.width) {
      lightboxImg.style.transformOrigin = "top left";
      const morph = lightboxImg.animate(
        [
          {
            transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) ` +
              `scale(${from.width / to.width}, ${from.height / to.height})`,
          },
          { transform: "none" },
        ],
        { duration: DUR.slow, easing: EASE }
      );
      morph.onfinish = morph.oncancel = () => {
        lightboxImg.style.transformOrigin = "";
      };
    }
  }

  btnClose.focus();
}

function closeLightbox() {
  lightbox.classList.remove("open");
  document.body.classList.remove("no-scroll");
  if (lastFocusedThumb) lastFocusedThumb.focus();
}

function nextImage() {
  if (visibleImages.length < 2) return;
  showImage((currentIndex + 1) % visibleImages.length, 1);
}

function prevImage() {
  if (visibleImages.length < 2) return;
  showImage((currentIndex - 1 + visibleImages.length) % visibleImages.length, -1);
}

/**
 * Swap the stage to visibleImages[index].
 * direction: 1 = next (exit left, enter from right), -1 = prev, 0 = no slide.
 */
function showImage(index, direction = 0) {
  currentIndex = index;
  const image = visibleImages[index];
  const token = ++navToken;

  updateCounter();

  const swap = () => {
    if (token !== navToken) return;
    setStageImage(image);
    lightboxCaption.textContent = image.alt;
    preloadNeighbors();
    if (!reduceMotion() && direction !== 0) {
      lightboxImg.animate(
        [
          { opacity: 0, transform: `translateX(${direction * 48}px)` },
          { opacity: 1, transform: "none" },
        ],
        { duration: DUR.med, easing: EASE }
      );
    }
  };

  cancelAnimations(lightboxImg);

  if (!reduceMotion() && direction !== 0) {
    const out = lightboxImg.animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: `translateX(${direction * -48}px)` },
      ],
      { duration: DUR.fast, easing: EASE }
    );
    out.onfinish = swap; // never fires if a newer nav canceled it — by design
  } else {
    swap();
  }
}

/**
 * Blur-up loading: show the cached thumbnail blurred, then crossfade to full
 * resolution once it arrives. Skips the preview entirely on a cache hit.
 */
function setStageImage(image) {
  const token = ++loadToken;
  lightboxImg.alt = image.alt;

  const full = new Image();
  full.src = image.src;

  if (full.complete) {
    lightboxImg.src = image.src;
    lightboxImg.classList.remove("is-preview");
    return;
  }

  lightboxImg.src = image.thumb;
  lightboxImg.classList.add("is-preview");
  full.onload = () => {
    if (token !== loadToken) return;
    lightboxImg.src = image.src;
    lightboxImg.classList.remove("is-preview");
  };
  full.onerror = () => {
    if (token === loadToken) lightboxImg.classList.remove("is-preview");
  };
}

function updateCounter() {
  lightboxCounter.textContent = `${currentIndex + 1} / ${visibleImages.length}`;
}

/** Warm the cache for the neighbors so next/prev feels instant. */
function preloadNeighbors() {
  const len = visibleImages.length;
  if (len < 2) return;
  [(currentIndex + 1) % len, (currentIndex - 1 + len) % len].forEach((i) => {
    const img = new Image();
    img.src = visibleImages[i].src;
  });
}

/* ==========================================================================
   Events
   ========================================================================== */

filterButtons.forEach((btn) => {
  btn.addEventListener("click", () => filterByCategory(btn.dataset.category));
});

window.addEventListener("resize", moveFilterIndicator);

btnClose.addEventListener("click", closeLightbox);
btnNext.addEventListener("click", nextImage);
btnPrev.addEventListener("click", prevImage);

// Click on the backdrop (anything that isn't the image or a control) closes it
lightbox.addEventListener("click", (event) => {
  const clickedInteractive = event.target.closest(
    ".lightbox-img, .lightbox-nav, .lightbox-close, .lightbox-caption, .lightbox-counter"
  );
  if (!clickedInteractive) closeLightbox();
});

// Keyboard: Esc closes, arrows navigate, Tab is trapped inside the dialog
document.addEventListener("keydown", (event) => {
  if (!lightbox.classList.contains("open")) return;

  switch (event.key) {
    case "Escape":
      closeLightbox();
      break;
    case "ArrowRight":
      nextImage();
      break;
    case "ArrowLeft":
      prevImage();
      break;
    case "Tab": {
      event.preventDefault();
      const focusables = [btnClose, btnPrev, btnNext];
      const dir = event.shiftKey ? -1 : 1;
      const idx = Math.max(0, focusables.indexOf(document.activeElement));
      focusables[(idx + dir + focusables.length) % focusables.length].focus();
      break;
    }
  }
});

// Touch swipe: horizontal swipes navigate (ignored if mostly vertical)
let touchStartX = 0;
let touchStartY = 0;

lightbox.addEventListener(
  "touchstart",
  (event) => {
    touchStartX = event.changedTouches[0].clientX;
    touchStartY = event.changedTouches[0].clientY;
  },
  { passive: true }
);

lightbox.addEventListener(
  "touchend",
  (event) => {
    const dx = event.changedTouches[0].clientX - touchStartX;
    const dy = event.changedTouches[0].clientY - touchStartY;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) nextImage();
      else prevImage();
    }
  },
  { passive: true }
);

/* ==========================================================================
   Init
   ========================================================================== */

renderGallery();
moveFilterIndicator();
// Enable indicator transitions only after its first, instant positioning
requestAnimationFrame(() => filterTrack.classList.add("is-ready"));
