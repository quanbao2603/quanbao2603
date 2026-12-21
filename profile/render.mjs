// Draws every card twice (dark + light) into profile/cards/ and writes README.md.
// Pure SVG + CSS keyframes (GitHub loads cards as <img>, so no JS inside SVG).
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as SI from 'simple-icons';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CARDS = path.join(__dirname, 'cards');
const ASSETS = path.join(__dirname, 'assets');
const LOOP = 12; // seconds per build/hold/clear cycle

/* ---------------- palettes ---------------- */
const PALETTES = {
    red: {
        light: { card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', sub: '#7A5E5A', gray: '#8C959F', shades: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'] },
        dark: { card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', sub: '#A98F8B', gray: '#6E7681', shades: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'] }
    },
    tokyo: {
        light: { card: '#F4F6FB', border: '#D5DCEA', text: '#16161E', sub: '#5A6178', gray: '#8C959F', shades: ['#E7ECF6', '#C0D2F2', '#7AA2F7', '#3D63C9', '#1F3F96'] },
        dark: { card: '#16161E', border: '#2A2E3F', text: '#C0CAF5', sub: '#787C99', gray: '#6E7681', shades: ['#1B1E2B', '#23345C', '#2F55A4', '#3D77E8', '#7AA2F7'] }
    }
};
const P = (cfg, theme) => (PALETTES[cfg.theme] ?? PALETTES.red)[theme];
const hot = (p, theme) => theme === 'dark' ? p.shades[4] : p.shades[3];

/* ---------------- tiny utils ---------------- */
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const seedOf = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const mulberry32 = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const dl = s => `style="animation-delay:${s.toFixed(2)}s"`;
const fmtDate = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const trunc = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
const hexMix = (a, b, t) => {
    const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16));
    const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
    return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
const shades7 = p => Array.from({ length: 7 }, (_, i) => { const t = i / 6 * 4, lo = Math.floor(t); return hexMix(p.shades[lo], p.shades[Math.min(4, lo + 1)], t - lo); });
const wrap = (s, max, lines = 2) => {
    const words = s.split(' '); const out = []; let cur = '';
    for (const w of words) {
        if ((cur + ' ' + w).trim().length > max) { out.push(cur.trim()); cur = w; if (out.length === lines) break; }
        else cur += ' ' + w;
    }
    if (out.length < lines && cur.trim()) out.push(cur.trim());
    if (out.length === lines && words.join(' ').length > out.join(' ').length) out[lines - 1] = trunc(out[lines - 1] + '…', max);
    return out;
};
const sq = (x, y, s, fill, delay, cls = 's', extra = '') =>
    `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${(s * .22).toFixed(1)}" fill="${fill}" class="${cls}" ${dl(delay)}${extra}/>`;
const tx = (x, y, str, o = {}) => {
    const { size = 16, fill, weight = 400, anchor = 'start', delay = 0, cls = 'f' } = o;
    return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${fill}" class="${cls}" ${dl(delay)}>${esc(str)}</text>`;
};

/* ---------------- 5x7 pixel font (A-Z, space) ---------------- */
const GLYPHS = {
    A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'], B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
    C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'], D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
    E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'], F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
    G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'], H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
    I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'], J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
    K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'], L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
    M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'], N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
    O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'], P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
    Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'], R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
    S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'], T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
    U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'], V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
    W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'], X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
    Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'], Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
    ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000']
};
const nameGrid = name => {
    const chars = name.toUpperCase().split('');
    const cols = chars.length * 6 - 1, on = new Set();
    chars.forEach((ch, ci) => (GLYPHS[ch] ?? GLYPHS[' ']).forEach((row, r) =>
        [...row].forEach((b, c) => { if (b === '1') on.add(`${ci * 6 + c},${r}`); })));
    return { cols, rows: 7, on };
};

/* ---------------- icons (simple-icons + custom fallbacks) ---------------- */
// simple-icons exports are si + capitalized slug (siDocker, siGnubash, siTypescript...).
// Lowercase lookup map so casing can never break the lookup again.
const ICONS = new Map(Object.entries(SI).map(([k, v]) => [k.toLowerCase(), v]));

// AWS brand mark: lowercase "aws" + the smile arrow (AWS was removed from simple-icons).
const awsMark = p =>
    `<text x="12" y="12.5" font-size="10" font-weight="700" text-anchor="middle" fill="${p.text}">aws</text>` +
    `<path d="M4.5 15.6c4.6 3.1 10.9 3.1 15.4-.1" fill="none" stroke="${p.text}" stroke-width="1.7" stroke-linecap="round"/>` +
    `<path d="M20.9 14.1l-3.4.6 2 2.8z" fill="${p.text}"/>`;

const CUSTOM = {
    cloud: awsMark, // config calls it "cloud"; it draws the AWS mark
    aws: awsMark,
    linkedin: p => `<rect x="2" y="2" width="20" height="20" rx="4" fill="${p.text}"/><text x="12" y="17" font-size="11" font-weight="700" text-anchor="middle" fill="${p.card}">in</text>`,
    csharp: p => `<text x="12" y="17.5" font-size="12" font-weight="700" text-anchor="middle" fill="${p.text}">C#</text>`
};
const iconSvg = (item, p) => {
    if (item.icon && CUSTOM[item.icon]) return CUSTOM[item.icon](p);
    for (const slug of item.slugs ?? []) {
        const ic = ICONS.get('si' + slug.toLowerCase());
        if (ic) return `<path d="${ic.path}" fill="${p.text}"/>`;
    }
    return `<rect x="1" y="1" width="22" height="22" rx="5" fill="none" stroke="${p.text}" stroke-width="1.6"/><text x="12" y="16.5" font-size="9" font-weight="700" text-anchor="middle" fill="${p.text}">&gt;_</text>`;
};

/* ---------------- fonts: JetBrains Mono, subset + base64 per card ---------------- */
let fontBufs = null;
const fontCache = new Map();
async function ensureFonts() {
    if (fontBufs !== null) return fontBufs;
    await mkdir(ASSETS, { recursive: true });
    const files = [['regular', 'JetBrainsMono-Regular.ttf'], ['bold', 'JetBrainsMono-Bold.ttf']];
    try {
        const out = {};
        for (const [key, file] of files) {
            const fp = path.join(ASSETS, file);
            try { await access(fp); } catch {
                const r = await fetch(`https://raw.githubusercontent.com/JetBrains/JetBrainsMono/master/fonts/ttf/${file}`);
                if (!r.ok) throw new Error('font download HTTP ' + r.status);
                await writeFile(fp, Buffer.from(await r.arrayBuffer()));
            }
            out[key] = await readFile(fp);
        }
        fontBufs = out;
    } catch (e) {
        console.warn('Font embed unavailable (' + e.message + ') - falling back to system monospace.');
        fontBufs = false;
    }
    return fontBufs;
}
async function fontCss(charset) {
    const fonts = await ensureFonts();
    if (!fonts) return '';
    if (fontCache.has(charset)) return fontCache.get(charset);
    const [reg, bold] = await Promise.all([
        subsetFont(fonts.regular, charset, { targetFormat: 'woff2' }),
        subsetFont(fonts.bold, charset, { targetFormat: 'woff2' })
    ]);
    const css = `@font-face{font-family:JBM;font-weight:400;src:url(data:font/woff2;base64,${reg.toString('base64')}) format('woff2')}` +
        `@font-face{font-family:JBM;font-weight:700;src:url(data:font/woff2;base64,${bold.toString('base64')}) format('woff2')}`;
    fontCache.set(charset, css);
    return css;
}

/* ---------------- avatar: photo -> 40x40 grid of 7 shades ---------------- */
async function loadAvatar(cfg) {
    try {
        const { data, info } = await sharp(path.join(__dirname, 'avatar.jpg'))
            .resize(40, 40, { fit: 'cover', position: sharp.strategy.attention })
            .removeAlpha().raw().toBuffer({ resolveWithObject: true });
        const ch = info.channels, n = 40, N = n * n;
        const lum = new Float32Array(N), chr = new Float32Array(N * 3);
        for (let i = 0; i < N; i++) {
            const r = data[i * ch], g = data[i * ch + 1], b = data[i * ch + 2];
            lum[i] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
            const s = r + g + b || 1;
            chr[i * 3] = r / s; chr[i * 3 + 1] = g / s; chr[i * 3 + 2] = b / s;
        }
        // Background = median chromaticity + luminance of the border ring.
        const ring = [];
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
            if (r < 2 || r > n - 3 || c < 2 || c > n - 3) ring.push(r * n + c);
        const med = arr => { const a = [...arr].sort((x, y) => x - y); return a[a.length >> 1]; };
        const bgC = [0, 1, 2].map(k => med(ring.map(i => chr[i * 3 + k])));
        const bgL = med(ring.map(i => lum[i]));
        // Foreground = hue differs from background OR brightness very different.
        const mask = new Uint8Array(N), fg = [];
        for (let i = 0; i < N; i++) {
            const d = Math.hypot(chr[i * 3] - bgC[0], chr[i * 3 + 1] - bgC[1], chr[i * 3 + 2] - bgC[2]);
            if (d > 0.10 || Math.abs(lum[i] - bgL) > 0.25) { mask[i] = 1; fg.push(lum[i]); }
        }
        if (!fg.length) return new Uint8Array(N);
        fg.sort((a, b) => a - b);
        const lo = fg[Math.floor(fg.length * 0.05)];
        const hi = fg[Math.floor(fg.length * 0.95)] || 1;
        const span = Math.max(0.15, hi - lo);
        const levels = new Uint8Array(N);
        for (let i = 0; i < N; i++)
            levels[i] = mask[i] ? 3 + Math.round(3 * Math.min(1, Math.max(0, (lum[i] - lo) / span))) : 0;
        return levels;
    } catch {
        console.warn('profile/avatar.jpg not found - using initials fallback. Add a bright, plain-background face photo.');
        const initials = cfg.name.replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2) || 'GH';
        const g = nameGrid(initials), levels = new Uint8Array(1600), rng = mulberry32(seedOf('avatar'));
        const scale = 3, ox = Math.floor((40 - g.cols * scale) / 2), oy = Math.floor((40 - 7 * scale) / 2);
        for (let r = 0; r < 40; r++) for (let c = 0; c < 40; c++) {
            const gc = Math.floor((c - ox) / scale), gr = Math.floor((r - oy) / scale);
            levels[r * 40 + c] = g.on.has(`${gc},${gr}`) ? 5 : (rng() < 0.1 ? 1 : 0);
        }
        return levels;
    }
}

/* ---------------- streak math ---------------- */
function streakInfo(calendar) {
    const days = calendar.weeks.flatMap(w => w.contributionDays);
    let longest = { len: 0, start: null, end: null, cells: [] }, run = [];
    days.forEach((d, i) => {
        if (d.contributionCount > 0) run.push(i);
        else { if (run.length > longest.len) longest = { len: run.length, start: days[run[0]].date, end: days[run.at(-1)].date, cells: [...run] }; run = []; }
    });
    if (run.length > longest.len) longest = { len: run.length, start: days[run[0]].date, end: days[run.at(-1)].date, cells: [...run] };
    let i = days.length - 1;
    if (i >= 0 && days[i].contributionCount === 0) i--; // today may still be in progress
    let cur = 0, curEnd = i;
    while (i >= 0 && days[i].contributionCount > 0) { cur++; i--; }
    const current = cur > 0 ? { len: cur, start: days[i + 1].date, end: days[curEnd].date } : { len: 0 };
    return { days, longest, current, first: days[0]?.date, last: days.at(-1)?.date };
}

/* ---------------- sample data (only when nothing fetched; always labeled) ---------------- */
function sampleData() {
    const rng = mulberry32(seedOf('sample'));
    const days = []; const end = new Date(); end.setUTCHours(0, 0, 0, 0);
    for (let i = 370; i >= 0; i--) {
        const d = new Date(end); d.setUTCDate(d.getUTCDate() - i);
        days.push({ date: d.toISOString().slice(0, 10), contributionCount: rng() < 0.45 ? 0 : Math.ceil(rng() * 9) });
    }
    for (let i = 295; i < 320; i++) days[i].contributionCount = 3 + Math.floor(rng() * 6); // planted longest streak
    for (let i = 359; i < 371; i++) days[i].contributionCount = 2 + Math.floor(rng() * 6); // planted current streak
    const weeks = []; for (let i = 0; i < days.length; i += 7) weeks.push({ contributionDays: days.slice(i, i + 7) });
    return {
        sample: true,
        stats: { commits: 404, prs: 24, issues: 42, stars: 128, repos: 16 },
        languages: [{ name: 'Python', pct: 34 }, { name: 'Rust', pct: 22 }, { name: 'TypeScript', pct: 18 }, { name: 'Java', pct: 10 }, { name: 'C++', pct: 8 }, { name: 'Other', pct: 8 }],
        calendar: { totalContributions: days.reduce((s, d) => s + d.contributionCount, 0), weeks }
    };
}
async function loadData() {
    try {
        const d = JSON.parse(await readFile(path.join(__dirname, 'data', 'github.json'), 'utf8'));
        const languages = d.languages?.length ? d.languages : [{ name: 'No code yet', pct: 100 }];
        return { sample: false, stats: d.stats, languages, calendar: d.calendar };
    } catch { return sampleData(); }
}

/* ---------------- shared CSS (build -> hold -> clear -> rebuild, 12s loop) ---------------- */
const BASE_CSS = `
text{font-family:JBM,ui-monospace,SFMono-Regular,Menlo,monospace}
.s,.f,.g,.d,.fl,.gr,.lt{animation-duration:${LOOP}s;animation-timing-function:ease;animation-iteration-count:infinite;animation-fill-mode:both}
.s{animation-name:sq;transform-box:fill-box;transform-origin:center}
.f{animation-name:fd}
.g{animation-name:dm}
.d{animation-name:dr;transform-box:fill-box;transform-origin:center}
.fl{animation-name:fp;transform-box:fill-box;transform-origin:center}
.gr{animation-name:gw;transform-box:fill-box;transform-origin:center top}
.lt{animation-name:late}
@keyframes sq{0%{opacity:0;transform:scale(.2)}2.5%{opacity:1;transform:scale(1.16)}4.5%{transform:scale(1)}86%{opacity:1;transform:scale(1)}92%,100%{opacity:0;transform:scale(1)}}
@keyframes fd{0%{opacity:0}3%{opacity:1}86%{opacity:1}92%,100%{opacity:0}}
@keyframes dm{0%{opacity:0}2%{opacity:.5}30%{opacity:.5}46%{opacity:.1}86%{opacity:.1}92%,100%{opacity:0}}
@keyframes dr{0%{opacity:0;transform:translateY(-46px)}3%{opacity:1;transform:translateY(4px)}5%{transform:translateY(0)}86%{opacity:1;transform:translateY(0)}92%,100%{opacity:0}}
@keyframes fp{0%{opacity:0;transform:scaleX(.05)}3%{opacity:1;transform:scaleX(1.08)}5%{transform:scaleX(1)}86%{opacity:1;transform:scaleX(1)}92%,100%{opacity:0}}
@keyframes gw{0%{transform:scaleY(0)}14%{transform:scaleY(1)}86%{opacity:1;transform:scaleY(1)}92%,100%{opacity:0}}
@keyframes late{0%,40%{opacity:0}45%{opacity:1}86%{opacity:1}92%,100%{opacity:0}}
@media (prefers-reduced-motion:reduce){.s,.f,.g,.d,.fl,.gr,.lt,.sw{animation:none!important}}
`;

/* ================= CARD BUILDERS ================= */

function buildHeader(theme, ctx) {
    const { cfg, avatar } = ctx, p = P(cfg, theme), s7 = shades7(p);
    const rng = mulberry32(seedOf('header'));
    let body = '';
    // left: 40x40 photo grid
    for (let r = 0; r < 40; r++) for (let c = 0; c < 40; c++)
        body += sq(48 + c * 8, 50 + r * 8, 7, s7[avatar[r * 40 + c]], (r + c) * .016);
    // right: name on a contribution-like grid
    const g = nameGrid(cfg.name), pitch = 17, size = 15, gx = 428, gy = 64;
    const gw = g.cols * pitch - 2, gh = 7 * pitch - 2;
    const nameFill = theme === 'dark' ? p.shades[4] : p.shades[3];
    for (let r = 0; r < 7; r++) for (let c = 0; c < g.cols; c++) {
        body += sq(gx + c * pitch, gy + r * pitch, size, p.shades[1 + Math.floor(rng() * 3)], c * .012, 'g', ' opacity="0.1"');
        if (g.on.has(`${c},${r}`)) body += sq(gx + c * pitch, gy + r * pitch, size, nameFill, .55 + c * .04 + r * .012);
    }
    const sweepColor = theme === 'dark' ? '#FFFFFF' : p.shades[3];
    body += `<g clip-path="url(#nc)"><rect class="sw" x="${gx}" y="${gy}" width="140" height="${gh}" fill="url(#swg)" opacity="0"/></g>`;
    const cx = gx + gw / 2;
    body += tx(cx, 252, cfg.role, { size: 23, weight: 700, fill: p.text, anchor: 'middle', delay: .4 });
    body += tx(cx, 290, '> ' + cfg.location, { size: 17, fill: p.sub, anchor: 'middle', delay: .55 });
    return {
        w: 1280, h: 420, body,
        defs: `<linearGradient id="swg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${sweepColor}" stop-opacity="0"/><stop offset=".5" stop-color="${sweepColor}" stop-opacity=".35"/><stop offset="1" stop-color="${sweepColor}" stop-opacity="0"/></linearGradient><clipPath id="nc"><rect x="${gx}" y="${gy}" width="${gw}" height="${gh}"/></clipPath>`,
        css: `.sw{animation:sw ${LOOP}s ease infinite both;transform-box:fill-box}@keyframes sw{0%,34%{transform:translateX(-160px);opacity:0}38%{opacity:.8}52%{transform:translateX(${gw + 30}px);opacity:.8}56%,100%{transform:translateX(${gw + 30}px);opacity:0}}`
    };
}

function buildAbout(theme, ctx) {
    const { cfg } = ctx, p = P(cfg, theme), acc = hot(p, theme);
    const rows = cfg.about.slice(0, 5);
    const h = 118 + (rows.length - 1) * 62 + 42;
    let body = tx(48, 56, '$ git log --graph', { size: 20, weight: 700, fill: p.text, delay: .05 });
    body += `<rect x="68.5" y="113" width="3" height="${(rows.length - 1) * 62}" fill="${p.shades[2]}" class="gr" ${dl(.1)}/>`;
    rows.forEach((row, i) => {
        const y = 118 + i * 62, d = .25 + i * .3;
        const hash = createHash('sha1').update(row.msg).digest('hex').slice(0, 7);
        body += sq(64, y - 11, 12, acc, d);
        body += tx(96, y, hash, { size: 17, fill: acc, delay: d + .05 });
        let mx = 186;
        if (i === 0) { body += tx(186, y, '(HEAD -> main)', { size: 17, fill: acc, delay: d + .05 }); mx = 346; }
        body += tx(mx, y, trunc(row.msg, 62), { size: 17, fill: p.text, delay: d + .1 });
        body += tx(1232, y, row.date, { size: 15, fill: p.sub, anchor: 'end', delay: d + .15 });
    });
    return { w: 1280, h, body };
}

function buildStack(theme, ctx) {
    const { cfg } = ctx, p = P(cfg, theme);
    const items = cfg.stack.slice(0, 16), rows = Math.ceil(items.length / 8);
    const tw = 137, th = 126, gap = 12, ox = 50, oy = 84;
    let body = tx(48, 56, '$ ls stack/', { size: 20, weight: 700, fill: p.text, delay: .05 });
    items.forEach((item, i) => {
        const x = ox + (i % 8) * (tw + gap), y = oy + Math.floor(i / 8) * 140;
        body += `<g class="fl" ${dl(.12 + i * .08)}>` +
            `<rect x="${x}" y="${y}" width="${tw}" height="${th}" rx="12" fill="none" stroke="${p.border}" stroke-width="1.5"/>` +
            `<g transform="translate(${x + (tw - 36) / 2},${y + 20}) scale(1.5)">${iconSvg(item, p)}</g>` +
            `<text x="${x + tw / 2}" y="${y + 102}" font-size="14.5" text-anchor="middle" fill="${p.text}">${esc(trunc(item.name, 12))}</text></g>`;
    });
    return { w: 1280, h: oy + rows * 140 + 22, body };
}

function buildStats(theme, ctx) {
    const { cfg, data } = ctx, p = P(cfg, theme);
    const vals = [['commits', data.stats.commits], ['PRs', data.stats.prs], ['issues', data.stats.issues], ['stars', data.stats.stars], ['repos', data.stats.repos]];
    const maxV = Math.max(1, ...vals.map(v => v[1]));
    let body = tx(40, 54, '$ git stats', { size: 19, weight: 700, fill: p.text, delay: .05 });
    if (data.sample) body += tx(590, 54, 'Sample data', { size: 12, fill: p.sub, anchor: 'end', delay: .1 });
    vals.forEach(([label, v], i) => {
        const cx = 67 + i * 110, rows = v === 0 ? 0 : Math.max(1, Math.round(8 * Math.log1p(v) / Math.log1p(maxV)));
        for (let j = 0; j < rows; j++) for (let k = 0; k < 3; k++)
            body += sq(cx - 22.5 + k * 16, 296 - (j + 1) * 16, 13, p.shades[3], .2 + i * .12 + j * .06, 'd');
        body += tx(cx, 296 - rows * 16 - 12, v.toLocaleString('en-US'), { size: 22, weight: 700, fill: p.text, anchor: 'middle', delay: .25 + i * .12 });
        body += tx(cx, 326, label, { size: 14, fill: p.sub, anchor: 'middle', delay: .3 + i * .12 });
    });
    return { w: 630, h: 360, body };
}

function buildLanguages(theme, ctx) {
    const { cfg, data } = ctx, p = P(cfg, theme);
    const colors = [p.shades[3], p.shades[4], p.shades[2], p.sub, p.gray, p.shades[1]];
    let body = tx(40, 54, '$ cloc --languages', { size: 19, weight: 700, fill: p.text, delay: .05 });
    if (data.sample) body += tx(590, 54, 'Sample data', { size: 12, fill: p.sub, anchor: 'end', delay: .1 });
    let idx = 0;
    data.languages.forEach((lang, li) => {
        for (let k = 0; k < lang.pct && idx < 100; k++, idx++)
            body += sq(40 + (idx % 10) * 21, 86 + Math.floor(idx / 10) * 21, 18, colors[li % colors.length], .15 + idx * .02);
        const y = 112 + li * 36;
        body += sq(300, y - 13, 13, colors[li % colors.length], .3 + li * .12);
        body += tx(324, y, trunc(lang.name, 16), { size: 15.5, fill: p.text, delay: .3 + li * .12 });
        body += tx(590, y, lang.pct + '%', { size: 15.5, fill: p.sub, anchor: 'end', delay: .35 + li * .12 });
    });
    return { w: 630, h: 360, body };
}

function buildStreak(theme, ctx) {
    const { cfg, data } = ctx, p = P(cfg, theme), acc = hot(p, theme);
    const info = streakInfo(data.calendar);
    const max = Math.max(1, ...info.days.map(d => d.contributionCount));
    const level = c => c === 0 ? 0 : c <= max / 4 ? 1 : c <= max / 2 ? 2 : c <= max * .75 ? 3 : 4;
    const ox = 48, oy = 120, pitch = 15, size = 12;
    const cellPos = new Map(); let di = 0;
    let body = tx(48, 56, '$ git log --since="1 year ago"', { size: 20, weight: 700, fill: p.text, delay: .05 });
    if (data.sample) body += tx(1232, 56, 'Sample data', { size: 12, fill: p.sub, anchor: 'end', delay: .1 });
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    let prevM = -1;
    data.calendar.weeks.forEach((w, wi) => {
        const m = new Date(w.contributionDays[0].date + 'T00:00:00Z').getUTCMonth();
        if (m !== prevM) { body += tx(ox + wi * pitch, 104, months[m], { size: 12, fill: p.sub, delay: .1 + wi * .01 }); prevM = m; }
        w.contributionDays.forEach((d, r) => {
            cellPos.set(di++, [ox + wi * pitch, oy + r * pitch]);
            body += sq(ox + wi * pitch, oy + r * pitch, size, p.shades[level(d.contributionCount)], wi * .015 + r * .005);
        });
    });
    info.longest.cells.forEach((cellIdx, k) => {
        const [x, y] = cellPos.get(cellIdx);
        body += `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="3" fill="${p.shades[4]}" stroke="${p.text}" stroke-width="1.4" class="s" ${dl(1 + k * .07)}/>`;
    });
    body += tx(48, 250, 'outlined squares = longest streak', { size: 12.5, fill: p.sub, delay: 1.2 });
    const X = 900, day = n => `${n} day${n === 1 ? '' : 's'}`;
    const total = data.calendar.totalContributions;
    body += tx(X, 112, 'total contributions', { size: 13, fill: p.sub, delay: .3 });
    body += tx(X, 146, total.toLocaleString('en-US'), { size: 30, weight: 700, fill: acc, delay: .4 });
    body += tx(X, 166, `${fmtDate(info.first)} – ${fmtDate(info.last)}`, { size: 11.5, fill: p.sub, delay: .45 });
    body += tx(X, 196, 'current streak', { size: 13, fill: p.sub, delay: .55 });
    body += tx(X, 228, day(info.current.len), { size: 30, weight: 700, fill: acc, delay: .65 });
    body += tx(X, 247, info.current.len ? `${fmtDate(info.current.start)} – ${fmtDate(info.current.end)}` : '—', { size: 11.5, fill: p.sub, delay: .7 });
    body += tx(X, 277, 'longest streak', { size: 13, fill: p.sub, delay: .8 });
    body += tx(X, 309, day(info.longest.len), { size: 30, weight: 700, fill: acc, delay: .9 });
    body += tx(X, 328, info.longest.len ? `${fmtDate(info.longest.start)} – ${fmtDate(info.longest.end)}` : '—', { size: 11.5, fill: p.sub, delay: .95 });
    return { w: 1280, h: 340, body };
}

function buildProjectsHead(theme, ctx) {
    const { cfg } = ctx, p = P(cfg, theme), rng = mulberry32(seedOf('phead'));
    let body = tx(48, 52, '$ ls projects/', { size: 20, weight: 700, fill: p.text, delay: .05 });
    for (let i = 0; i < 26; i++)
        body += sq(816 + i * 16, 37, 10, p.shades[1 + Math.floor(rng() * 4)], .1 + i * .03);
    return { w: 1280, h: 84, body };
}

function buildProject(theme, ctx, proj) {
    const { cfg } = ctx, p = P(cfg, theme);
    let body = sq(40, 40, 13, hot(p, theme), .15);
    body += tx(64, 52, trunc(proj.name, 36), { size: 20, weight: 700, fill: p.text, delay: .2 });
    wrap(proj.desc, 56).forEach((line, i) => { body += tx(40, 86 + i * 22, line, { size: 14, fill: p.sub, delay: .25 + i * .08 }); });
    let x = 40;
    (proj.tags ?? []).slice(0, 3).forEach((tag, i) => {
        const w = 20 + tag.length * 7.6;
        body += `<g class="f" ${dl(.35 + i * .08)}><rect x="${x}" y="128" width="${w}" height="25" rx="7" fill="${p.shades[0]}"/><text x="${x + w / 2}" y="145" font-size="12.5" text-anchor="middle" fill="${p.text}">${esc(tag)}</text></g>`;
        x += w + 8;
    });
    if (proj.language) {
        body += `<circle cx="46" cy="176" r="5.5" fill="${proj.langColor ?? p.shades[3]}" class="f" ${dl(.5)}/>`;
        body += tx(60, 181, proj.language, { size: 13.5, fill: p.sub, delay: .5 });
    } else body += tx(40, 181, 'view all →', { size: 13.5, fill: p.sub, delay: .5 });
    return { w: 630, h: 212, body };
}

function buildLink(theme, ctx, link) {
    const { cfg } = ctx, p = P(cfg, theme);
    const tw = link.label.length * 10.2, total = 22 + 12 + tw, sx = (296 - total) / 2;
    const body = `<g class="fl" ${dl(.15)}>` +
        `<rect x="1" y="1" width="294" height="82" rx="14" fill="none" stroke="${p.border}" stroke-width="1.5"/>` +
        `<g transform="translate(${sx},31) scale(${22 / 24})">${iconSvg(link, p)}</g>` +
        `<text x="${sx + 34}" y="49" font-size="17" font-weight="700" fill="${p.text}">${esc(link.label)}</text></g>`;
    return { w: 296, h: 84, body };
}

function buildFooter(theme, ctx) {
    const { cfg } = ctx, p = P(cfg, theme);
    let body = tx(48, 54, '$ git push origin main', { size: 19, weight: 700, fill: p.text, delay: .1 });
    for (let i = 0; i < 64; i++) body += sq(48 + i * 18, 76, 15, p.shades[3], .2 + i * .045);
    body += tx(48, 130, 'Everything up-to-date', { size: 15, fill: p.sub, cls: 'lt' });
    return { w: 1280, h: 150, body };
}

/* ================= assembly ================= */
async function makeSvg(spec, theme, cfg) {
    const p = P(cfg, theme);
    const charset = [...new Set(spec.body.replace(/<[^>]*>/g, '') + ' ')].join('');
    const css = BASE_CSS + await fontCss(charset) + (spec.css ?? '');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${spec.w}" height="${spec.h}" viewBox="0 0 ${spec.w} ${spec.h}" role="img">` +
        `<defs>${spec.defs ?? ''}</defs><style>${css}</style>` +
        `<rect width="${spec.w}" height="${spec.h}" rx="16" fill="${p.card}"/>` +
        `<rect x="0.75" y="0.75" width="${spec.w - 1.5}" height="${spec.h - 1.5}" rx="15" fill="none" stroke="${p.border}" stroke-width="1.5"/>` +
        spec.body + `</svg>`;
}

function cardRegistry(cfg) {
    return [
        { name: 'header', build: buildHeader },
        { name: 'about', build: buildAbout },
        { name: 'stack', build: buildStack },
        { name: 'stats', build: buildStats },
        { name: 'languages', build: buildLanguages },
        { name: 'streak', build: buildStreak },
        { name: 'projects-head', build: buildProjectsHead },
        ...cfg.projects.map((pr, i) => ({ name: `project-${i + 1}`, build: (t, c) => buildProject(t, c, pr) })),
        ...cfg.links.map((l, i) => ({ name: `link-${i + 1}`, build: (t, c) => buildLink(t, c, l) })),
        { name: 'footer', build: buildFooter }
    ];
}

/* layout shared by README.md (picture) and local preview (plain img) */
export function layoutHtml(mode, cfg) {
    const img = (name, alt, width, href) => {
        const tag = mode === 'picture'
            ? `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img alt="${esc(alt)}" src="profile/cards/${name}-light.svg" width="${width}"></picture>`
            : `<img alt="${esc(alt)}" src="profile/cards/${name}-${mode}.svg" width="${width}">`;
        return href ? `<a href="${esc(href)}">${tag}</a>` : tag;
    };
    const out = [];
    out.push(img('header', `${cfg.name} - ${cfg.role}`, '100%'));
    out.push(img('about', 'Git log about me', '100%'));
    out.push(img('stack', 'Tech stack', '100%'));
    out.push(`<p>${img('stats', 'GitHub stats: commits, PRs, issues, stars, repos', '49%')} ${img('languages', 'Top languages', '49%')}</p>`);
    out.push(img('streak', 'Contribution graph and streaks', '100%'));
    out.push(img('projects-head', 'Projects', '100%'));
    for (let i = 0; i < cfg.projects.length; i += 2) {
        const a = img(`project-${i + 1}`, cfg.projects[i].name, '49%', cfg.projects[i].url);
        const b = cfg.projects[i + 1] ? ' ' + img(`project-${i + 2}`, cfg.projects[i + 1].name, '49%', cfg.projects[i + 1].url) : '';
        out.push(`<p>${a}${b}</p>`);
    }
    out.push(`<p>${cfg.links.map((l, i) => img(`link-${i + 1}`, l.label, '23%', l.url)).join(' ')}</p>`);
    out.push(img('footer', 'git push origin main - everything up to date', '100%'));
    return out.join('\n');
}

async function main() {
    const cfg = JSON.parse(await readFile(path.join(__dirname, 'config.json'), 'utf8'));
    const data = await loadData();
    const avatar = await loadAvatar(cfg);
    const ctx = { cfg, data, avatar };
    await mkdir(CARDS, { recursive: true });
    let count = 0; const problems = [];
    for (const card of cardRegistry(cfg)) {
        for (const theme of ['dark', 'light']) {
            const svg = await makeSvg(card.build(theme, ctx), theme, cfg);
            try { await sharp(Buffer.from(svg)).metadata(); } // validity check
            catch (e) { problems.push(`${card.name}-${theme}: ${e.message}`); }
            await writeFile(path.join(CARDS, `${card.name}-${theme}.svg`), svg);
            count++;
        }
    }
    const readme = `<!-- Auto-generated by profile/render.mjs - edit profile/config.json instead. -->\n` + layoutHtml('picture', cfg) + '\n';
    await writeFile(path.join(ROOT, 'README.md'), readme);
    if (problems.length) console.warn('SVG check warnings:\n' + problems.join('\n'));
    console.log(`Rendered ${count} SVGs -> profile/cards/  |  README.md written  |  data: ${data.sample ? 'SAMPLE (labeled)' : 'real'}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(e => { console.error(e); process.exit(1); });
}
