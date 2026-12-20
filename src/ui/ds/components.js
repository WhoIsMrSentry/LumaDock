'use strict';
// LumaDock components (no dependencies, no build step). Styles: components.css, tokens: tokens.css.
// Composites are light-DOM custom elements, so page CSS and the tokens reach inside them.
//   <ld-icon name="music">             <ld-page heading="…" subheading="…" back>…</ld-page>
//   <ld-tile icon tint heading status> <ld-row icon tint heading sub [interactive]>trailing…</ld-row>
//   <ld-toggle checked>                <ld-segmented value>/<ld-tabs value> with <button value> children
//   <ld-progress value max variant="bar|ring" indeterminate>   <ld-slider value min max step>
//   <ld-hold label ms> (fires ld-hold)  <ld-empty icon heading text>       <ld-sheet open>         ld.toast(text, { icon, tint, ms })
// Also: ld.bus (app-wide events), ld.motion (page transitions that respect "reduce motion"), ld.html (escaping).
(function (root) {
  const ld = (root.ld ||= {});
  const icons = () => ld.icons || {};

  // ---------------------------------------------------------------- helpers
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ESC[c]);
  /** Tagged template that escapes interpolations (use ld.html.raw(x) to skip escaping). */
  function html(strings, ...values) {
    return strings.reduce((out, s, i) => {
      if (i >= values.length) return out + s;
      const v = values[i];
      const text = Array.isArray(v) ? v.map(x => (x && x.__raw ? x.value : esc(x))).join('') : v && v.__raw ? v.value : esc(v);
      return out + s + text;
    }, '');
  }
  html.raw = value => ({ __raw: true, value: String(value ?? '') });
  ld.html = html;
  ld.esc = esc;
  const iconSvg = (name, size) => {
    const body = icons()[name] || icons().sparkles || '';
    return `<svg viewBox="0 0 24 24" aria-hidden="true"${size ? ` width="${size}" height="${size}"` : ''}>${body}</svg>`;
  };
  ld.iconSvg = iconSvg;

  // ---------------------------------------------------------------- event bus
  const target = new EventTarget();
  ld.bus = {
    on(type, fn) { const h = e => fn(e.detail); target.addEventListener(type, h); return () => target.removeEventListener(type, h); },
    once(type, fn) { const off = ld.bus.on(type, d => { off(); fn(d); }); return off; },
    emit(type, detail) { target.dispatchEvent(new CustomEvent(type, { detail })); }
  };

  // ---------------------------------------------------------------- motion
  const reduced = () => document.documentElement.dataset.motion === 'reduced'
    || root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  ld.motion = {
    reduced,
    /** Run a DOM update as a view transition (cross-fade + slide) when allowed. */
    transition(update) {
      if (reduced() || typeof document.startViewTransition !== 'function') { update(); return Promise.resolve(); }
      return document.startViewTransition(update).finished.catch(() => {});
    },
    /** Replay the enter animation on an element. */
    enter(el) {
      if (!el || reduced()) return;
      el.classList.remove('ld-enter'); void el.offsetWidth; el.classList.add('ld-enter');
    }
  };

  // ---------------------------------------------------------------- base class
  class LdElement extends HTMLElement {
    connectedCallback() { if (!this._built) { this._built = true; this.build(); } this.update?.(); }
    attributeChangedCallback() { if (this._built) this.update?.(); }
    build() {}
    take(slotName) { return [...this.children].filter(c => c.getAttribute('slot') === slotName); }
  }
  const define = (name, cls) => { if (!customElements.get(name)) customElements.define(name, cls); };

  // ---------------------------------------------------------------- ld-icon
  define('ld-icon', class extends LdElement {
    static get observedAttributes() { return ['name', 'size']; }
    update() {
      const size = this.getAttribute('size');
      if (size) this.style.setProperty('--size', /^\d+$/.test(size) ? `${size}px` : size);
      const name = this.getAttribute('name') || '';
      if (this._name !== name) { this._name = name; this.innerHTML = iconSvg(name); }
    }
  });

  // ---------------------------------------------------------------- ld-page
  define('ld-page', class extends LdElement {
    static get observedAttributes() { return ['heading', 'subheading', 'back']; }
    build() {
      const actions = this.take('actions');
      const content = [...this.childNodes].filter(n => !actions.includes(n));
      this.innerHTML = '<header class="ld-page__head"><div class="ld-page__titles"><h2 class="ld-page__title"></h2><p class="ld-page__sub"></p></div><div class="ld-page__actions"></div></header><div class="ld-page__body"></div>';
      this.$head = this.querySelector('.ld-page__head');
      this.$title = this.querySelector('.ld-page__title');
      this.$sub = this.querySelector('.ld-page__sub');
      this.$actions = this.querySelector('.ld-page__actions');
      this.body = this.querySelector('.ld-page__body');
      actions.forEach(a => this.$actions.append(a));
      content.forEach(n => this.body.append(n));
    }
    update() {
      this.$title.textContent = this.getAttribute('heading') || '';
      const sub = this.getAttribute('subheading') || '';
      this.$sub.textContent = sub; this.$sub.hidden = !sub;
      const wantsBack = this.hasAttribute('back');
      let back = this.$head.querySelector('.ld-page__back');
      if (wantsBack && !back) {
        back = document.createElement('button');
        back.className = 'ld-btn ld-btn--ghost ld-btn--icon ld-btn--sm ld-page__back';
        back.setAttribute('aria-label', this.getAttribute('back-label') || 'Back');
        back.innerHTML = '<ld-icon name="back"></ld-icon>';
        back.addEventListener('click', () => this.dispatchEvent(new CustomEvent('ld-back', { bubbles: true })));
        this.$head.prepend(back);
      } else if (!wantsBack && back) back.remove();
    }
  });

  // ---------------------------------------------------------------- ld-tile
  define('ld-tile', class extends LdElement {
    static get observedAttributes() { return ['icon', 'tint', 'heading', 'status']; }
    build() {
      this.tabIndex = 0;
      this.setAttribute('role', 'button');
      this.innerHTML = '<span class="ld-tile__icon"><ld-icon></ld-icon></span><span class="ld-tile__text"><div class="ld-tile__title"></div><div class="ld-tile__status"></div></span><ld-icon class="ld-tile__chev" name="chevronRight"></ld-icon>';
      this.$icon = this.querySelector('.ld-tile__icon ld-icon');
      this.$title = this.querySelector('.ld-tile__title');
      this.$status = this.querySelector('.ld-tile__status');
      const open = () => this.dispatchEvent(new CustomEvent('ld-open', { bubbles: true, detail: { id: this.getAttribute('app') || this.id } }));
      this.addEventListener('click', open);
      this.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    }
    update() {
      this.$icon.setAttribute('name', this.getAttribute('icon') || 'apps');
      const tint = this.getAttribute('tint'); if (tint) this.style.setProperty('--tint', tint);
      this.$title.textContent = this.getAttribute('heading') || '';
      const status = this.getAttribute('status') || '';
      if (this.$status.textContent !== status) this.$status.textContent = status;
      this.setAttribute('aria-label', [this.getAttribute('heading'), status].filter(Boolean).join(' · '));
    }
  });

  // ---------------------------------------------------------------- ld-row
  define('ld-row', class extends LdElement {
    static get observedAttributes() { return ['icon', 'tint', 'heading', 'sub']; }
    build() {
      const trailing = [...this.childNodes];
      this.innerHTML = '<span class="ld-row__icon"><ld-icon></ld-icon></span><span class="ld-row__text"><div class="ld-row__title"></div><div class="ld-row__sub"></div></span><span class="ld-row__trail"></span>';
      this.$iconWrap = this.querySelector('.ld-row__icon');
      this.$icon = this.querySelector('.ld-row__icon ld-icon');
      this.$title = this.querySelector('.ld-row__title');
      this.$sub = this.querySelector('.ld-row__sub');
      this.trail = this.querySelector('.ld-row__trail');
      trailing.forEach(n => this.trail.append(n));
      if (this.hasAttribute('interactive')) { this.tabIndex = 0; this.setAttribute('role', 'button'); }
    }
    update() {
      const icon = this.getAttribute('icon');
      this.$iconWrap.hidden = !icon; if (icon) this.$icon.setAttribute('name', icon);
      const tint = this.getAttribute('tint'); if (tint) this.style.setProperty('--tint', tint);
      this.$title.textContent = this.getAttribute('heading') || '';
      const sub = this.getAttribute('sub') || '';
      this.$sub.textContent = sub; this.$sub.hidden = !sub;
    }
  });

  // ---------------------------------------------------------------- ld-toggle
  define('ld-toggle', class extends LdElement {
    static get observedAttributes() { return ['checked', 'disabled', 'label']; }
    get checked() { return this.hasAttribute('checked'); }
    set checked(v) { this.toggleAttribute('checked', Boolean(v)); }
    build() {
      this.setAttribute('role', 'switch');
      if (!this.hasAttribute('tabindex')) this.tabIndex = 0;
      const flip = () => {
        if (this.hasAttribute('disabled')) return;
        this.checked = !this.checked;
        this.dispatchEvent(new Event('change', { bubbles: true }));
      };
      this.addEventListener('click', flip);
      this.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } });
    }
    update() {
      this.setAttribute('aria-checked', String(this.checked));
      const label = this.getAttribute('label'); if (label) this.setAttribute('aria-label', label);
    }
  });

  // ---------------------------------------------------------------- ld-segmented / ld-tabs
  class Choice extends LdElement {
    static get observedAttributes() { return ['value']; }
    get value() { return this.getAttribute('value') || ''; }
    set value(v) { this.setAttribute('value', v); }
    build() {
      this.setAttribute('role', 'tablist');
      this.indicator = document.createElement('span');
      this.indicator.className = 'ld-indicator';
      this.prepend(this.indicator);
      this.addEventListener('click', e => {
        const b = e.target.closest('button[value]');
        if (!b || b.parentElement !== this || b.value === this.value) return;
        this.value = b.value;
        this.dispatchEvent(new Event('change', { bubbles: true }));
      });
      this.addEventListener('keydown', e => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const opts = this.buttons(); const i = opts.findIndex(b => b.value === this.value);
        const next = opts[(i + (e.key === 'ArrowRight' ? 1 : -1) + opts.length) % opts.length];
        if (next) { this.value = next.value; next.focus(); this.dispatchEvent(new Event('change', { bubbles: true })); }
      });
      this._ro = new ResizeObserver(() => this.place());
      this._ro.observe(this);
    }
    buttons() { return [...this.children].filter(c => c.tagName === 'BUTTON'); }
    update() {
      for (const b of this.buttons()) {
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(b.value === this.value));
        b.tabIndex = b.value === this.value ? 0 : -1;
      }
      this.place();
    }
    place() {
      const b = this.buttons().find(x => x.value === this.value);
      if (!b) { this.indicator.style.width = '0'; return; }
      this.indicator.style.width = `${b.offsetWidth}px`;
      this.indicator.style.transform = `translateX(${b.offsetLeft}px)`;
    }
  }
  define('ld-segmented', class extends Choice {});
  define('ld-tabs', class extends Choice {});

  // ---------------------------------------------------------------- ld-progress
  define('ld-progress', class extends LdElement {
    static get observedAttributes() { return ['value', 'max', 'variant', 'tint']; }
    build() {
      this.setAttribute('role', 'progressbar');
      if (this.getAttribute('variant') === 'ring') {
        this.innerHTML = '<svg viewBox="0 0 36 36"><circle class="ld-ring__track" cx="18" cy="18" r="15" fill="none" stroke-width="4"/><circle class="ld-ring__fill" cx="18" cy="18" r="15" fill="none" stroke-width="4" stroke-dasharray="94.25" stroke-dashoffset="94.25"/></svg>';
      } else this.innerHTML = '<div class="ld-progress__fill"></div>';
    }
    update() {
      const max = Number(this.getAttribute('max')) || 1;
      const k = Math.max(0, Math.min(1, (Number(this.getAttribute('value')) || 0) / max));
      const tint = this.getAttribute('tint'); if (tint) this.style.setProperty('--tint', tint);
      this.setAttribute('aria-valuenow', String(Math.round(k * 100)));
      const ring = this.querySelector('.ld-ring__fill');
      if (ring) ring.style.strokeDashoffset = String(94.25 * (1 - k));
      const fill = this.querySelector('.ld-progress__fill');
      if (fill && !this.hasAttribute('indeterminate')) fill.style.transform = `scaleX(${k})`;
    }
  });

  // ---------------------------------------------------------------- ld-slider
  define('ld-slider', class extends LdElement {
    static get observedAttributes() { return ['value', 'min', 'max', 'step', 'label']; }
    get value() { return Number(this.input?.value ?? this.getAttribute('value') ?? 0); }
    set value(v) { this.setAttribute('value', String(v)); }
    build() {
      this.input = document.createElement('input');
      this.input.type = 'range';
      this.append(this.input);
      // Your hand wins over updates from outside only while it is on the slider (not as long as it has focus).
      this.input.addEventListener('pointerdown', () => { this._held = true; });
      // One 'input' per move and one 'change' at the end: the inner input's own events stay inside, and dragging
      // back to where you started (the browser sends no change then) still ends with a change.
      const done = () => { this._held = false; if (!this._moved) return; this._moved = false; this.dispatchEvent(new Event('change', { bubbles: true })); };
      this.input.addEventListener('input', e => { e.stopPropagation(); this._moved = true; this.paint(); this.dispatchEvent(new Event('input', { bubbles: true })); });
      this.input.addEventListener('change', e => { e.stopPropagation(); done(); });
      for (const type of ['pointerup', 'pointercancel', 'blur']) this.input.addEventListener(type, () => setTimeout(done, 0));
    }
    update() {
      for (const a of ['min', 'max', 'step']) { const v = this.getAttribute(a); if (v != null) this.input[a] = v; }
      const v = this.getAttribute('value'); if (v != null && !this._held) this.input.value = v;
      const label = this.getAttribute('label'); if (label) this.input.setAttribute('aria-label', label);
      this.paint();
    }
    paint() {
      const min = Number(this.input.min) || 0, max = Number(this.input.max) || 100;
      this.style.setProperty('--pct', `${((Number(this.input.value) - min) / (max - min || 1)) * 100}%`);
    }
  });

  // ---------------------------------------------------------------- ld-empty
  define('ld-empty', class extends LdElement {
    static get observedAttributes() { return ['icon', 'heading', 'text']; }
    build() {
      const actions = [...this.childNodes];
      this.innerHTML = '<span class="ld-empty__icon"><ld-icon size="22"></ld-icon></span><div class="ld-empty__title"></div><div class="ld-empty__text"></div><div class="ld-empty__actions"></div>';
      const box = this.querySelector('.ld-empty__actions');
      actions.forEach(n => box.append(n));
      box.hidden = !actions.some(n => n.nodeType === 1);
    }
    update() {
      this.querySelector('.ld-empty__icon ld-icon').setAttribute('name', this.getAttribute('icon') || 'sparkles');
      this.querySelector('.ld-empty__title').textContent = this.getAttribute('heading') || '';
      this.querySelector('.ld-empty__text').textContent = this.getAttribute('text') || '';
    }
  });

  // ---------------------------------------------------------------- ld-sheet
  define('ld-sheet', class extends LdElement {
    static get observedAttributes() { return ['open']; }
    build() {
      const content = [...this.childNodes];
      this.innerHTML = '<div class="ld-sheet__scrim"></div><div class="ld-sheet__panel" role="dialog"></div>';
      const panel = this.querySelector('.ld-sheet__panel');
      content.forEach(n => panel.append(n));
      this.querySelector('.ld-sheet__scrim').addEventListener('click', () => this.close());
      this.addEventListener('keydown', e => { if (e.key === 'Escape') this.close(); });
    }
    show() { this.setAttribute('open', ''); }
    close() { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close', { bubbles: true })); }
  });

  // ---------------------------------------------------------------- ld-hold
  // A button that must be held down: <ld-hold label="Hold to allow" ms="1200"> fires 'ld-hold' once it is full.
  // Letting go, sliding off, Escape, the window losing focus, or the element leaving the page all cancel it, so a
  // re-render under your finger can never finish the hold for you. Space / Enter can be held too.
  define('ld-hold', class extends LdElement {
    static get observedAttributes() { return ['label', 'disabled']; }
    build() {
      this.innerHTML = '<button type="button" class="ld-hold__btn"><span class="ld-hold__fill"></span><span class="ld-hold__label"></span></button>';
      this.$btn = this.firstElementChild; this.$fill = this.$btn.firstElementChild; this.$label = this.$btn.lastElementChild;
      this._raf = 0; this._down = false;
      const b = this.$btn;
      b.addEventListener('pointerdown', e => {
        if (e.button !== 0 || !e.isPrimary) return;
        try { b.setPointerCapture(e.pointerId); } catch {} // the release arrives here, wherever it happens
        this.start();
      });
      b.addEventListener('pointermove', e => {
        if (!this._raf) return;
        const r = b.getBoundingClientRect();
        if (e.clientX < r.left - 6 || e.clientX > r.right + 6 || e.clientY < r.top - 6 || e.clientY > r.bottom + 6) this.cancel();
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'contextmenu', 'blur']) b.addEventListener(type, () => this.cancel());
      b.addEventListener('keydown', e => {
        if (e.key === 'Escape' && this._raf) { e.preventDefault(); e.stopPropagation(); this.cancel(); return; }
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault(); if (!e.repeat) this.start();
      });
      b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.cancel(); } });
      this._lost = () => this.cancel();
    }
    connectedCallback() { super.connectedCallback(); root.addEventListener('blur', this._lost); document.addEventListener('visibilitychange', this._lost); }
    disconnectedCallback() { this.cancel(); root.removeEventListener('blur', this._lost); document.removeEventListener('visibilitychange', this._lost); }
    update() { this.$label.textContent = this.getAttribute('label') || ''; this.$btn.disabled = this.hasAttribute('disabled'); if (this.$btn.disabled) this.cancel(); }
    get holding() { return Boolean(this._raf); }
    start() {
      if (this._raf || this._down || this.$btn.disabled || !this.isConnected) return;
      this._down = true; // one hold per press
      const ms = Math.max(300, Number(this.getAttribute('ms')) || 1200), from = performance.now();
      this.classList.add('is-holding');
      const step = () => {
        if (!this.isConnected || !this._down) { this.cancel(); return; }
        const k = Math.min(1, (performance.now() - from) / ms);
        this.$fill.style.transform = `scaleX(${k})`;
        if (k < 1) { this._raf = requestAnimationFrame(step); return; }
        this._raf = 0; this.classList.remove('is-holding');
        this.dispatchEvent(new CustomEvent('ld-hold', { bubbles: true }));
      };
      this._raf = requestAnimationFrame(step);
    }
    cancel() {
      this._down = false;
      if (this._raf) cancelAnimationFrame(this._raf);
      this._raf = 0; this.classList.remove('is-holding');
      if (this.$fill) this.$fill.style.transform = 'scaleX(0)';
    }
  });

  // ---------------------------------------------------------------- toast
  define('ld-toast', class extends HTMLElement {});
  ld.toast = (text, { icon = 'check', tint = '', ms = 2200 } = {}) => {
    let host = document.querySelector('.ld-toasts');
    if (!host) { host = document.createElement('div'); host.className = 'ld-toasts ld'; document.body.append(host); }
    const el = document.createElement('ld-toast');
    if (tint) el.style.setProperty('--tint', tint);
    el.innerHTML = `<ld-icon name="${esc(icon)}"></ld-icon><span>${esc(text)}</span>`;
    host.append(el);
    setTimeout(() => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 260); }, ms);
    return el;
  };
})(typeof window !== 'undefined' ? window : globalThis);
