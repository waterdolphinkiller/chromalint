import type { MoodKeyId } from '@chromalint/rule-engine';
import { HeroSpecimenEngine, type SpecimenLens } from './hero-specimen';
import { LANDING_I18N, type LandingLocale } from './i18n';

type CliTabId = 'check' | 'validate' | 'lut';

const CLI_SNIPPETS: Record<CliTabId, { codeHtml: string; rawText: string; noteKey: string; tabId: string }> = {
  check: {
    tabId: 'tab-cli-check',
    rawText: `# Lint a character PNG against a Style Pack (sanitized JSON output)
chromalint check ./assets/hero.png --mode character --pack anime-cel-pastel --format json

# Game Art dual-layer silhouette & CVD CI gate (exit 1 on warning)
chromalint check ./sprites/knight.png --bg ./scenes/dungeon.png \\
  --pack tactical-shooter-readability --fail-on warning`,
    codeHtml: `<span class="tok-comment"># Lint a character PNG against a Style Pack (sanitized JSON output)</span>
<span class="tok-cmd">chromalint check</span> ./assets/hero.png <span class="tok-flag">--mode</span> character <span class="tok-flag">--pack</span> anime-cel-pastel <span class="tok-flag">--format</span> json

<span class="tok-comment"># Game Art dual-layer silhouette &amp; CVD CI gate (exit 1 on warning)</span>
<span class="tok-cmd">chromalint check</span> ./sprites/knight.png <span class="tok-flag">--bg</span> ./scenes/dungeon.png \\
  <span class="tok-flag">--pack</span> tactical-shooter-readability <span class="tok-flag">--fail-on</span> warning`,
    noteKey: 'cli.note.check',
  },
  validate: {
    tabId: 'tab-cli-validate',
    rawText: `# Validate all 15 bundled CC-BY-4.0 packs & registry/index.json
chromalint validate-pack registry

# Validate a custom studio style pack before committing
chromalint validate-pack ./studio-packs/nocturne-rpg.pack.json`,
    codeHtml: `<span class="tok-comment"># Validate all 15 bundled CC-BY-4.0 packs &amp; registry/index.json</span>
<span class="tok-cmd">chromalint validate-pack</span> registry

<span class="tok-comment"># Validate a custom studio style pack before committing</span>
<span class="tok-cmd">chromalint validate-pack</span> ./studio-packs/nocturne-rpg.pack.json`,
    noteKey: 'cli.note.validate',
  },
  lut: {
    tabId: 'tab-cli-lut',
    rawText: `# Export 33³ Adobe .cube, Godot 4 Strip, and Unity URP Flipped-Green Strip
chromalint export-lut --mood dusk-warm-gold --format cube  --out ./out/dusk.cube
chromalint export-lut --mood rainy-neon     --format godot --out ./out/rainy-godot.png
chromalint export-lut --mood eerie-blood-moon --format unity --out ./out/bloodmoon-unity.png`,
    codeHtml: `<span class="tok-comment"># Export 33³ Adobe .cube, Godot 4 Strip, and Unity URP Flipped-Green Strip</span>
<span class="tok-cmd">chromalint export-lut</span> <span class="tok-flag">--mood</span> dusk-warm-gold   <span class="tok-flag">--format</span> cube  <span class="tok-flag">--out</span> ./out/dusk.cube
<span class="tok-cmd">chromalint export-lut</span> <span class="tok-flag">--mood</span> rainy-neon       <span class="tok-flag">--format</span> godot <span class="tok-flag">--out</span> ./out/rainy-godot.png
<span class="tok-cmd">chromalint export-lut</span> <span class="tok-flag">--mood</span> eerie-blood-moon <span class="tok-flag">--format</span> unity <span class="tok-flag">--out</span> ./out/bloodmoon-unity.png`,
    noteKey: 'cli.note.lut',
  },
};

const LENS_TAB_IDS: Record<SpecimenLens, string> = {
  character: 'tab-lens-character',
  game: 'tab-lens-game',
  lut: 'tab-lens-lut',
};

function bindTabKeyboardNav(tabs: HTMLButtonElement[], activate: (tab: HTMLButtonElement) => void): void {
  tabs.forEach((tab, idx) => {
    tab.addEventListener('keydown', (ev) => {
      let nextIdx: number | null = null;
      if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = tabs.length - 1;

      if (nextIdx !== null) {
        ev.preventDefault();
        const nextTab = tabs[nextIdx];
        if (nextTab) {
          activate(nextTab);
          nextTab.focus();
        }
      }
    });
  });
}

function initSpectralProgress(): void {
  const bar = document.getElementById('spectral-progress-bar');
  if (!bar) return;

  const update = () => {
    const doc = document.documentElement;
    const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  };

  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
}

function initReveals(): void {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>('.reveal'));
  if (!nodes.length) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || typeof IntersectionObserver === 'undefined') {
    nodes.forEach((n) => n.classList.add('is-visible'));
    return;
  }

  // Only hide elements that start below the initial fold so above-the-fold & no-JS never flash blank
  const pending: HTMLElement[] = [];
  for (const n of nodes) {
    const rect = n.getBoundingClientRect();
    if (rect.top > window.innerHeight + 40) {
      n.classList.add('reveal-pending');
      pending.push(n);
    } else {
      n.classList.add('is-visible');
    }
  }

  if (!pending.length) return;

  const revealEl = (el: HTMLElement) => {
    el.classList.add('is-visible');
  };

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          revealEl(entry.target as HTMLElement);
          io.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.01, rootMargin: '80px 0px 80px 0px' },
  );

  pending.forEach((n) => io.observe(n));

  // Scroll fallback so instant anchor jumps or fast scrolls immediately reveal passed sections
  const onScrollCheck = () => {
    for (const n of pending) {
      if (n.classList.contains('is-visible')) continue;
      const rect = n.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 80) {
        revealEl(n);
        io.unobserve(n);
      }
    }
  };
  window.addEventListener('scroll', onScrollCheck, { passive: true });
}

function initMagneticButtons(): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const targets = document.querySelectorAll<HTMLElement>('[data-magnetic]');
  targets.forEach((el) => {
    el.addEventListener('pointermove', (ev) => {
      const rect = el.getBoundingClientRect();
      const dx = ((ev.clientX - rect.left) / rect.width - 0.5) * 6;
      const dy = ((ev.clientY - rect.top) / rect.height - 0.5) * 4;
      el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    });
    el.addEventListener('pointerleave', () => {
      el.style.transform = '';
    });
  });
}

function initI18n(): {
  getLocale: () => LandingLocale;
  onLocaleChange: (cb: (locale: LandingLocale) => void) => void;
} {
  let currentLocale: LandingLocale = 'en';
  const listeners: Array<(locale: LandingLocale) => void> = [];
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-lang]');

  const applyLocale = (locale: LandingLocale) => {
    currentLocale = locale;
    const dict = LANDING_I18N[locale];
    document.documentElement.lang = locale === 'zh' ? 'zh-Hans' : locale;

    document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      if (key && dict[key] !== undefined) {
        el.textContent = dict[key]!;
      }
    });

    // Controlled static i18n markup (<em>, <br />, <code>, <strong>, <small>, badge <span>) — zero user input
    document.querySelectorAll<HTMLElement>('[data-i18n-html]').forEach((el) => {
      const key = el.dataset.i18nHtml;
      if (key && dict[key] !== undefined) {
        el.innerHTML = dict[key]!;
      }
    });

    buttons.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.lang === locale ? 'true' : 'false');
    });

    listeners.forEach((cb) => cb(locale));
  };

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const lang = btn.dataset.lang as LandingLocale | undefined;
      if (lang && lang in LANDING_I18N) {
        applyLocale(lang);
      }
    });
  });

  return {
    getLocale: () => currentLocale,
    onLocaleChange: (cb) => {
      listeners.push(cb);
    },
  };
}

function initCliTabs(
  getLocale: () => LandingLocale,
  onLocaleChange: (cb: (locale: LandingLocale) => void) => void,
): void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-cli-tab]'));
  const panelEl = document.getElementById('panel-cli-output');
  const codeEl = document.getElementById('cli-code-block');
  const noteEl = document.getElementById('cli-note');
  const copyBtn = document.getElementById('cli-copy-btn');
  if (!codeEl || !tabs.length) return;

  let activeTab: CliTabId = 'check';

  const renderNote = (locale: LandingLocale) => {
    if (!noteEl) return;
    const snippet = CLI_SNIPPETS[activeTab];
    noteEl.textContent = LANDING_I18N[locale][snippet.noteKey] ?? '';
  };

  const selectTab = (tab: CliTabId) => {
    activeTab = tab;
    const snippet = CLI_SNIPPETS[tab];
    codeEl.innerHTML = snippet.codeHtml;
    renderNote(getLocale());
    if (panelEl) {
      panelEl.setAttribute('aria-labelledby', snippet.tabId);
    }
    tabs.forEach((t) => {
      const isSelected = t.dataset.cliTab === tab;
      t.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      t.setAttribute('tabindex', isSelected ? '0' : '-1');
    });
  };

  tabs.forEach((t) => {
    t.addEventListener('click', () => {
      const id = t.dataset.cliTab as CliTabId | undefined;
      if (id && id in CLI_SNIPPETS) {
        selectTab(id);
      }
    });
  });

  bindTabKeyboardNav(tabs, (tab) => {
    const id = tab.dataset.cliTab as CliTabId | undefined;
    if (id && id in CLI_SNIPPETS) {
      selectTab(id);
    }
  });

  onLocaleChange((locale) => {
    renderNote(locale);
  });

  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      const text = CLI_SNIPPETS[activeTab].rawText;
      void navigator.clipboard?.writeText(text).catch(() => {
        // clipboard may be blocked in non-HTTPS contexts
      });
      const dict = LANDING_I18N[getLocale()];
      copyBtn.textContent = dict['cli.copied'] ?? 'Copied';
      window.setTimeout(() => {
        const curDict = LANDING_I18N[getLocale()];
        copyBtn.textContent = curDict['cli.copy'] ?? 'Copy';
      }, 1400);
    });
  }
}

function initHeroSpecimen(
  onLocaleChange: (cb: (locale: LandingLocale) => void) => void,
): void {
  const panelEl = document.getElementById('panel-optical-specimen');
  const stageEl = document.getElementById('specimen-stage');
  const canvas = document.getElementById('specimen-canvas') as HTMLCanvasElement | null;
  const solidCanvas = document.getElementById('oklab-solid-canvas') as HTMLCanvasElement | null;
  const cvdMiniCanvas = document.getElementById('mini-cvd-canvas') as HTMLCanvasElement | null;
  const squintMiniCanvas = document.getElementById('mini-squint-canvas') as HTMLCanvasElement | null;
  const godotStripCanvas = document.getElementById('godot-strip-canvas') as HTMLCanvasElement | null;
  const unityStripCanvas = document.getElementById('unity-strip-canvas') as HTMLCanvasElement | null;
  const swapStripCanvas = document.getElementById('swap-strip-canvas') as HTMLCanvasElement | null;
  const rulerCursorX = document.getElementById('ruler-cursor-x');
  const rulerCursorY = document.getElementById('ruler-cursor-y');

  if (
    !stageEl ||
    !canvas ||
    !cvdMiniCanvas ||
    !squintMiniCanvas ||
    !godotStripCanvas ||
    !unityStripCanvas ||
    !swapStripCanvas ||
    !rulerCursorX ||
    !rulerCursorY
  ) {
    return;
  }

  const m1k = document.getElementById('tm-1-k');
  const m1v = document.getElementById('tm-1-v');
  const m2k = document.getElementById('tm-2-k');
  const m2v = document.getElementById('tm-2-v');
  const m3k = document.getElementById('tm-3-k');
  const m3v = document.getElementById('tm-3-v');
  const statusEl = document.getElementById('tm-status');
  const eyedropperSwatch = document.getElementById('eyedropper-swatch');
  const eyedropperValues = document.getElementById('eyedropper-values');

  const engine = new HeroSpecimenEngine({
    stageEl,
    canvas,
    solidCanvas,
    cvdMiniCanvas,
    squintMiniCanvas,
    godotStripCanvas,
    unityStripCanvas,
    swapStripCanvas,
    rulerCursorX,
    rulerCursorY,
    onTelemetry: (t) => {
      if (m1k) m1k.textContent = t.m1Label;
      if (m1v) m1v.textContent = t.m1Value;
      if (m2k) m2k.textContent = t.m2Label;
      if (m2v) m2v.textContent = t.m2Value;
      if (m3k) m3k.textContent = t.m3Label;
      if (m3v) m3v.textContent = t.m3Value;
      if (statusEl) {
        statusEl.textContent = t.statusLabel;
        statusEl.dataset.tone = t.statusTone;
      }
    },
    onEyedropper: (r) => {
      if (eyedropperSwatch) {
        eyedropperSwatch.style.backgroundColor = r.cssColor;
      }
      if (eyedropperValues) {
        const hueDeg = Math.round(((r.h % 360) + 360) % 360);
        eyedropperValues.textContent = `L ${r.L.toFixed(2)} · C ${r.C.toFixed(2)} · h ${hueDeg}°`;
      }
    },
  });

  onLocaleChange((locale) => {
    engine.setLocale(locale);
  });

  const lensButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-lens]'));
  const overlays: Record<SpecimenLens, HTMLElement | null> = {
    character: document.getElementById('overlay-character'),
    game: document.getElementById('overlay-game'),
    lut: document.getElementById('overlay-lut'),
  };

  const switchLens = (lens: SpecimenLens) => {
    engine.setLens(lens);
    if (panelEl) {
      panelEl.setAttribute('aria-labelledby', LENS_TAB_IDS[lens]);
    }
    lensButtons.forEach((btn) => {
      const isSelected = btn.dataset.lens === lens;
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.setAttribute('tabindex', isSelected ? '0' : '-1');
    });
    (Object.keys(overlays) as SpecimenLens[]).forEach((k) => {
      const el = overlays[k];
      if (el) el.hidden = k !== lens;
    });
    stageEl.style.cursor = lens === 'character' ? 'ew-resize' : lens === 'game' ? 'grab' : 'default';
  };

  lensButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const lens = btn.dataset.lens as SpecimenLens | undefined;
      if (lens) switchLens(lens);
    });
  });

  bindTabKeyboardNav(lensButtons, (tab) => {
    const lens = tab.dataset.lens as SpecimenLens | undefined;
    if (lens) switchLens(lens);
  });

  const moodButtons = document.querySelectorAll<HTMLButtonElement>('[data-mood]');
  moodButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mood = btn.dataset.mood as MoodKeyId | undefined;
      if (!mood) return;
      engine.setMood(mood);
      moodButtons.forEach((b) => {
        b.setAttribute('aria-pressed', b.dataset.mood === mood ? 'true' : 'false');
      });
    });
  });

  stageEl.style.cursor = 'ew-resize';
}

document.addEventListener('DOMContentLoaded', () => {
  initSpectralProgress();
  initReveals();
  initMagneticButtons();
  const { getLocale, onLocaleChange } = initI18n();
  initCliTabs(getLocale, onLocaleChange);
  initHeroSpecimen(onLocaleChange);
});
