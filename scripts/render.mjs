#!/usr/bin/env node
/**
 * Renders the GitHub profile README cards (hero, activity, signal, projects) as SVG.
 * Zero dependencies, no external images at render time (avatar is inlined).
 *
 *   GITHUB_TOKEN=... node scripts/render.mjs
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";

/* ------------------------------------------------------------------ config */

const CFG = {
  login: process.env.PROFILE_LOGIN || "Mernnnn",
  name: "Imran Ruz",
  role: "Full-stack developer",
  bio: "I build calm, focused tools — a Chinese learning app, an AI trip planner and an LLM gateway.",
  stack: ["JavaScript", "Python", "SQL", "C"],
};

// Hand-picked, ordered. Private repos still get a card (marked as such) so the
// profile can show the work that lives behind a login.
const FEATURED = [
  {
    name: "KIROSHI",
    description: "HSK-matched Chinese learning app on Supabase.",
    language: "JavaScript",
    repo: "KIROSHI",
  },
  {
    name: "YuniT",
    description: "AI-powered travel planning with generated itineraries.",
    language: "TypeScript",
    repo: "YuniT",
    private: true,
  },
  {
    name: "Marvin Router",
    description: "LLM subscription gateway with pooled keys and quotas.",
    language: "Python",
    repo: "marvinrouter",
    private: true,
  },
  {
    name: "pandas-sales",
    description: "Pandas notebook for slicing sales data.",
    language: "Python",
    repo: "pandas-sales",
  },
];

const C = {
  text: "#e8f4f2",
  dim: "#93a9ac",
  faint: "#5d7478",
  stroke: "#1b3038",
  border: "#14262d",
  mint: "#5eead4",
  green: "#34d399",
  violet: "#a78bfa",
  blue: "#60a5fa",
  cyan: "#67e8f9",
};

const W = 880;
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,monospace";

/* -------------------------------------------------------------------- util */

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]
  );

const nf = (n) => new Intl.NumberFormat("en-US").format(n || 0);

const compact = (n) =>
  n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : `${n || 0}`;

const shortDate = (iso) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

function truncate(text, maxChars) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (s.length <= maxChars) return s;
  return `${s.slice(0, maxChars - 1).replace(/[\s,;:.-]+\S*$/, "")}…`;
}

/* -------------------------------------------------------------------- data */

const QUERY = `
query($login: String!) {
  user(login: $login) {
    name login bio location websiteUrl twitterUsername createdAt
    avatarUrl(size: 460)
    followers { totalCount }
    following { totalCount }
    repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) { totalCount }
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
    repos: repositories(
      first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC,
      orderBy: { field: STARGAZERS, direction: DESC }
    ) {
      nodes { name description stargazerCount primaryLanguage { name color } url homepageUrl }
    }
  }
}`;

async function fetchData(token) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      authorization: `bearer ${token}`,
      "content-type": "application/json",
      "user-agent": "profile-readme-renderer",
    },
    body: JSON.stringify({ query: QUERY, variables: { login: CFG.login } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) {
    throw new Error(`GraphQL failed (${res.status}): ${JSON.stringify(json.errors || json)}`);
  }
  const u = json.data.user;
  const days = u.contributionsCollection.contributionCalendar.weeks
    .flatMap((w) => w.contributionDays)
    .sort((a, b) => a.date.localeCompare(b.date));

  const repos = u.repos.nodes
    .filter((r) => r.name.toLowerCase() !== CFG.login.toLowerCase())
    .sort((a, b) => b.stargazerCount - a.stargazerCount);

  return {
    user: u,
    days,
    repos,
    totalStars: u.repos.nodes.reduce((s, r) => s + r.stargazerCount, 0),
    totalContributions: u.contributionsCollection.contributionCalendar.totalContributions,
    ...streaks(days),
  };
}

function streaks(days) {
  let longest = 0;
  let run = 0;
  let bestDay = { date: days[0]?.date, count: 0 };

  for (const d of days) {
    if (d.contributionCount > 0) {
      run += 1;
      longest = Math.max(longest, run);
    } else {
      run = 0;
    }
    if (d.contributionCount > bestDay.count) bestDay = { date: d.date, count: d.contributionCount };
  }

  // current streak, tolerating "today isn't over yet"
  let current = 0;
  const today = new Date().toISOString().slice(0, 10);
  let i = days.length - 1;
  if (days[i]?.date === today && days[i].contributionCount === 0) i -= 1;
  for (; i >= 0; i -= 1) {
    if (days[i].contributionCount > 0) current += 1;
    else break;
  }

  const last90 = days.slice(-90);
  return {
    longest,
    current,
    bestDay,
    last90,
    last90Total: last90.reduce((s, d) => s + d.contributionCount, 0),
    activeDays90: last90.filter((d) => d.contributionCount > 0).length,
  };
}

/* -------------------------------------------------------------------- bits */

function defs() {
  return `<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#0d2027"/>
    <stop offset="0.55" stop-color="#0a161b"/>
    <stop offset="1" stop-color="#091216"/>
  </linearGradient>
  <radialGradient id="glow" cx="0.1" cy="0.02" r="0.95">
    <stop offset="0" stop-color="${C.mint}" stop-opacity="0.16"/>
    <stop offset="1" stop-color="${C.mint}" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="${C.cyan}" stop-opacity="0.28"/>
    <stop offset="1" stop-color="${C.cyan}" stop-opacity="0"/>
  </linearGradient>
  <linearGradient id="line" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="${C.mint}"/>
    <stop offset="1" stop-color="${C.cyan}"/>
  </linearGradient>
  <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${C.mint}"/>
    <stop offset="1" stop-color="${C.blue}"/>
  </linearGradient>
  <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse">
    <path d="M28 0H0V28" fill="none" stroke="#7be0d1" stroke-opacity="0.05" stroke-width="1"/>
  </pattern>
  <clipPath id="card"><rect width="${W}" height="4000" rx="20"/></clipPath>
</defs>`;
}

const shell = (h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" role="img" font-family="${SANS}">
${defs()}
<rect width="${W}" height="${h}" rx="20" fill="url(#bg)"/>
<rect width="${W}" height="${h}" rx="20" fill="url(#grid)"/>
<rect width="${W}" height="${h}" rx="20" fill="url(#glow)"/>
<rect x="0.5" y="0.5" width="${W - 1}" height="${h - 1}" rx="19.5" fill="none" stroke="${C.stroke}"/>
${body}
</svg>`;

const label = (x, y, text, color = C.faint) =>
  `<text x="${x}" y="${y}" font-family="${MONO}" font-size="11" letter-spacing="2.4" fill="${color}">${esc(text)}</text>`;

const chip = (x, y, text, w) => `<g>
  <rect x="${x}" y="${y}" width="${w}" height="28" rx="14" fill="#12262c" stroke="${C.stroke}"/>
  <text x="${x + w / 2}" y="${y + 18.5}" font-size="12.5" fill="${C.text}" text-anchor="middle">${esc(text)}</text>
</g>`;

const chipWidth = (t) => Math.max(64, t.length * 7.1 + 30);

/* ------------------------------------------------------------------- hero */

function renderHero(d, avatar) {
  const h = 226;
  const user = d.user;
  const handle = `@${user.login}`;
  const metaBits = [
    d.repos.length ? `${d.repos.length} public repos` : null,
    d.totalContributions ? `${nf(d.totalContributions)} contributions this year` : null,
  ].filter(Boolean);

  const chips = CFG.stack.map((s) => ({ text: s, w: chipWidth(s) }));
  let cx = 231;
  const chipSvg = chips
    .map((c) => {
      const out = chip(cx, 150, c.text, c.w);
      cx += c.w + 10;
      return out;
    })
    .join("");

  const avatarImg = avatar
    ? `<image href="${avatar}" x="70" y="55" width="122" height="122" clip-path="circle(61px at 61px 61px)" preserveAspectRatio="xMidYMid slice"/>`
    : "";

  return shell(
    h,
    `
<g>
  <circle cx="131" cy="116" r="69" fill="none" stroke="url(#ring)" stroke-width="2" stroke-opacity="0.85"/>
  <circle cx="131" cy="116" r="62" fill="#0b171c"/>
  ${avatarImg}
</g>
<text x="231" y="66" font-family="${MONO}" font-size="12.5" fill="${C.dim}" letter-spacing="0.6">${esc(handle)}</text>
<text x="229" y="106" font-size="40" font-weight="700" fill="${C.text}" letter-spacing="-0.8">${esc(CFG.name)}</text>
<text x="231" y="132" font-size="14.5" fill="${C.dim}">${esc(CFG.role)}${metaBits.length ? `  ·  ${esc(metaBits.join("  ·  "))}` : ""}</text>
${chipSvg}
<g text-anchor="end">
  <text x="840" y="72" font-size="30" font-weight="700" fill="url(#line)">${compact(d.totalStars)}</text>
  <text x="840" y="92" font-family="${MONO}" font-size="10.5" letter-spacing="2.2" fill="${C.faint}">TOTAL STARS</text>
</g>
<text x="231" y="203" font-size="13.5" fill="${C.dim}">${esc(truncate(CFG.bio, 104))}</text>
`
  );
}

/* --------------------------------------------------------------- activity */

function renderActivity(d) {
  const h = 398;
  const x0 = 40;
  const x1 = W - 40;
  const chartTop = 128;
  const chartBottom = 214;
  const stripTop = 262;
  const year = d.days;
  const cell = Math.floor((x1 - x0 - 3 * (53 - 1)) / 53);

  // ---- trailing-90-day sparkline
  const days = d.last90;
  const max = Math.max(4, ...days.map((x) => x.contributionCount));
  const step = days.length > 1 ? (x1 - x0) / (days.length - 1) : 0;
  const px = (i) => x0 + i * step;
  const py = (v) => chartBottom - (v / max) * (chartBottom - chartTop);

  const pts = days.map((day, i) => [px(i), py(day.contributionCount)]);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const area = `${line} L${x1.toFixed(1)} ${chartBottom} L${x0} ${chartBottom} Z`;

  const ticks = days
    .map((day, i) => ({ day, i }))
    .filter(({ day }) => day.date.endsWith("-01"))
    .map(({ day, i }) => {
      const text = new Date(`${day.date}T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        timeZone: "UTC",
      });
      const anchor = i > days.length - 8 ? "end" : "middle";
      return `<text x="${px(i).toFixed(1)}" y="240" font-family="${MONO}" font-size="10.5" fill="${C.faint}" text-anchor="${anchor}">${esc(text)}</text>`;
    })
    .join("");

  // ---- full-year heatmap strip
  const yearMax = Math.max(4, ...year.map((x) => x.contributionCount));
  const firstDow = new Date(`${year[0].date}T00:00:00Z`).getUTCDay();
  const levels = (n) => {
    if (!n) return "#12262c";
    if (n < yearMax * 0.25) return "#1b5f5c";
    if (n < yearMax * 0.5) return "#2c9a8f";
    if (n < yearMax * 0.75) return "#4fd1c5";
    return "#a7f3e8";
  };
  const cells = year
    .map((day, i) => {
      const slot = firstDow + i;
      const col = Math.floor(slot / 7);
      const row = slot % 7;
      if (col > 52) return "";
      return `<rect x="${(x0 + col * (cell + 3)).toFixed(1)}" y="${stripTop + row * (cell + 3)}" width="${cell}" height="${cell}" rx="2.5" fill="${levels(day.contributionCount)}"/>`;
    })
    .join("");
  const stripBottom = stripTop + 7 * (cell + 3) - 3;

  // ---- peak marker
  const peak = days.reduce((a, b, i) => (b.contributionCount > days[a].contributionCount ? i : a), 0);
  const peakX = px(peak);
  const peakY = py(days[peak].contributionCount);
  const badgeW = 112;
  const badgeX = Math.min(Math.max(peakX - badgeW / 2, x0), x1 - badgeW);
  const badgeY = Math.min(Math.max(peakY - 36, chartTop + 4), chartBottom - 40);

  const peakDay = days[peak];
  const stats = [
    { v: compact(d.last90Total), l: "CONTRIBUTIONS · 90D", c: C.mint },
    { v: `${d.activeDays90}`, l: "ACTIVE DAYS", c: C.text },
    { v: `${peakDay.contributionCount}`, l: `BEST DAY · ${shortDate(peakDay.date)}`.toUpperCase(), c: C.text },
    { v: `${d.current}d`, l: "CURRENT STREAK", c: C.text },
  ];
  const colW = (x1 - x0) / stats.length;
  const statSvg = stats
    .map(
      (s, i) => `
<text x="${(x0 + colW * i).toFixed(0)}" y="84" font-size="27" font-weight="700" fill="${s.c}">${esc(s.v)}</text>
<text x="${(x0 + colW * i).toFixed(0)}" y="101" font-family="${MONO}" font-size="9.5" letter-spacing="1.4" fill="${C.faint}">${esc(s.l)}</text>
${i ? `<line x1="${(x0 + colW * i - 22).toFixed(0)}" y1="62" x2="${(x0 + colW * i - 22).toFixed(0)}" y2="98" stroke="${C.stroke}"/>` : ""}`
    )
    .join("");

  const legendX = x1 - 104;
  return shell(
    h,
    `
${label(x0, 44, "CONTRIBUTION ACTIVITY")}
${label(x0 + 218, 44, `· @${d.user.login.toUpperCase()}`, C.dim)}
${statSvg}
<path d="${area}" fill="url(#area)"/>
<path d="${line}" fill="none" stroke="url(#line)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
<circle cx="${peakX.toFixed(1)}" cy="${peakY.toFixed(1)}" r="4.5" fill="#0a161b" stroke="${C.cyan}" stroke-width="2"/>
<g>
  <rect x="${badgeX.toFixed(1)}" y="${badgeY.toFixed(1)}" width="${badgeW}" height="22" rx="11" fill="#0f2229" stroke="${C.stroke}"/>
  <text x="${(badgeX + badgeW / 2).toFixed(1)}" y="${(badgeY + 15).toFixed(1)}" font-family="${MONO}" font-size="10" fill="${C.cyan}" text-anchor="middle">PEAK · ${esc(shortDate(days[peak].date))} · ${days[peak].contributionCount}</text>
</g>
${ticks}
${cells}
<text x="${x0}" y="${stripBottom + 22}" font-size="12" fill="${C.dim}">${nf(d.totalContributions)} contributions in the last year  ·  longest streak ${d.longest} days</text>
<g>
  <text x="${legendX - 12}" y="${stripBottom + 22}" font-family="${MONO}" font-size="9.5" fill="${C.faint}" text-anchor="end">LESS</text>
  <rect x="${legendX - 4}" y="${stripBottom + 12}" width="9" height="9" rx="2" fill="#12262c"/>
  <rect x="${legendX + 9}" y="${stripBottom + 12}" width="9" height="9" rx="2" fill="#1b5f5c"/>
  <rect x="${legendX + 22}" y="${stripBottom + 12}" width="9" height="9" rx="2" fill="#2c9a8f"/>
  <rect x="${legendX + 35}" y="${stripBottom + 12}" width="9" height="9" rx="2" fill="#4fd1c5"/>
  <rect x="${legendX + 48}" y="${stripBottom + 12}" width="9" height="9" rx="2" fill="#a7f3e8"/>
  <text x="${legendX + 66}" y="${stripBottom + 22}" font-family="${MONO}" font-size="9.5" fill="${C.faint}">MORE</text>
</g>
`
  );
}

/* ----------------------------------------------------------------- signal */

function renderSignal(d) {
  const h = 132;
  const cards = [
    { v: compact(d.totalStars), l: "STARS", c: C.mint, fill: 0.66 },
    { v: nf(d.totalContributions), l: "CONTRIBUTIONS", c: C.violet, fill: 0.52 },
    { v: nf(d.user.repositories.totalCount), l: "REPOS", c: C.blue, fill: 0.28 },
    { v: compact(d.user.followers.totalCount), l: "FOLLOWERS", c: C.cyan, fill: 0.18 },
  ];
  const pad = 40;
  const gap = 14;
  const cw = (W - pad * 2 - gap * (cards.length - 1)) / cards.length;

  const body = cards
    .map((c, i) => {
      const x = pad + i * (cw + gap);
      return `<g>
  <rect x="${x}" y="14" width="${cw}" height="${h - 28}" rx="14" fill="${C.panel}" stroke="${C.border}"/>
  <text x="${x + 18}" y="${h / 2 - 6}" font-family="${MONO}" font-size="10" letter-spacing="1.6" fill="${C.faint}">${esc(c.l)}</text>
  <text x="${x + 18}" y="${h / 2 + 22}" font-size="25" font-weight="700" fill="${c.c}">${esc(c.v)}</text>
  <rect x="${x + 18}" y="${h / 2 + 34}" width="${cw - 36}" height="4" rx="2" fill="#16292f"/>
  <rect x="${x + 18}" y="${h / 2 + 34}" width="${((cw - 36) * c.fill).toFixed(1)}" height="4" rx="2" fill="${c.c}" fill-opacity="0.75"/>
</g>`;
    })
    .join("");

  return shell(h, body);
}

/* --------------------------------------------------------------- projects */

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function qr(x, y, size, seed, color) {
  const n = 9;
  const px = size / n;
  const rnd = (k) => {
    let t = hash(`${seed}:${k}`);
    t ^= t << 13;
    t ^= t >>> 17;
    t ^= t << 5;
    return (t >>> 0) / 4294967295;
  };
  let rects = "";
  for (let row = 0; row < n; row += 1) {
    for (let col = 0; col < n; col += 1) {
      const inCorner =
        (row < 3 && col < 3) || (row < 3 && col > n - 4) || (row > n - 4 && col < 3);
      if (inCorner) continue;
      if (rnd(row * n + col) > 0.5) {
        rects += `<rect x="${(x + col * px).toFixed(1)}" y="${(y + row * px).toFixed(1)}" width="${px.toFixed(1)}" height="${px.toFixed(1)}" fill="${color}" fill-opacity="0.9"/>`;
      }
    }
  }
  const corner = (cx, cy) => `<g>
    <rect x="${(x + cx * px).toFixed(1)}" y="${(y + cy * px).toFixed(1)}" width="${(px * 3).toFixed(1)}" height="${(px * 3).toFixed(1)}" fill="${color}" fill-opacity="0.9"/>
    <rect x="${(x + (cx + 1) * px).toFixed(1)}" y="${(y + (cy + 1) * px).toFixed(1)}" width="${px.toFixed(1)}" height="${px.toFixed(1)}" fill="${C.panel}"/>
  </g>`;
  return `${rects}${corner(0, 0)}${corner(n - 3, 0)}${corner(0, n - 3)}`;
}

function renderProjects() {
  const pad = 40;
  const gap = 16;
  const cols = 2;
  const cardW = (W - pad * 2 - gap) / cols;
  const cardH = 100;
  const headerH = 58;
  const rows = Math.max(1, Math.ceil(FEATURED.length / cols));
  const h = headerH + rows * (cardH + gap) + 18;
  const accent = ["#7c9cff", "#7dd3a8", "#c4a2ff", "#f7c873", "#78d7e8", "#f08ba7"];

  const cards = FEATURED.slice(0, 6)
    .map((p, i) => {
      const x = pad + (i % cols) * (cardW + gap);
      const y = headerH + Math.floor(i / cols) * (cardH + gap);
      const color = accent[i % accent.length];
      const meta = [p.private ? "PRIVATE" : null, p.language]
        .filter(Boolean)
        .join("  ·  ")
        .toUpperCase();
      const desc = truncate(p.description || "No description yet", 44);
      return `<g>
  <rect x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="14" fill="${C.panel}" stroke="${C.border}"/>
  <rect x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="14" fill="${color}" fill-opacity="0.05"/>
  <g transform="translate(${x + 14} ${y + 24})">
    <rect width="52" height="52" rx="10" fill="#0b1a1f" stroke="${C.border}"/>
    ${qr(8, 8, 36, p.name, color)}
  </g>
  <text x="${x + 78}" y="${y + 34}" font-size="15.5" font-weight="700" fill="${C.text}">${esc(truncate(p.name, 26))}</text>
  <text x="${x + 78}" y="${y + 56}" font-size="12" fill="${C.dim}">${esc(desc)}</text>
  <text x="${x + 78}" y="${y + 78}" font-family="${MONO}" font-size="10.5" fill="${color}" fill-opacity="0.9">${esc(meta)}</text>
</g>`;
    })
    .join("");

  return shell(
    h,
    `
<text x="${pad}" y="40" font-family="${MONO}" font-size="17" font-weight="700" fill="${C.green}">&gt; PROJECTS</text>
<line x1="${pad + 118}" y1="34" x2="${W - pad}" y2="34" stroke="${C.stroke}"/>
${cards}
`
  );
}

/* ------------------------------------------------------------------- main */

async function dataUri(url) {
  if (!url) return "";
  try {
    const res = await fetch(url);
    if (!res.ok) return "";
    const type = res.headers.get("content-type") || "image/jpeg";
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return "";
  }
}

async function main() {
  const token = process.env.GITHUB_TOKEN;
  let d;

  if (!token) {
    if (existsSync("data.json")) {
      d = JSON.parse(await readFile("data.json", "utf8"));
      console.log("GITHUB_TOKEN missing — rendering from data.json");
    } else {
      throw new Error("Set GITHUB_TOKEN (or provide data.json) to render.");
    }
  } else {
    d = await fetchData(token);
    await writeFile("data.json", JSON.stringify(d, null, 2));
  }

  // support re-rendering from a saved snapshot (dates already normalized)
  if (!d.totalStars && d.repos) {
    d.totalStars = d.repos.reduce((s, r) => s + (r.stargazerCount || 0), 0);
  }
  if (!d.totalContributions) d.totalContributions = 0;

  const avatar = process.env.SKIP_AVATAR ? "" : await dataUri(d.user.avatarUrl);

  await mkdir("assets", { recursive: true });
  const files = {
    "assets/hero.svg": renderHero(d, avatar),
    "assets/activity.svg": renderActivity(d),
    "assets/signal.svg": renderSignal(d),
    "assets/projects.svg": renderProjects(),
  };
  for (const [path, svg] of Object.entries(files)) {
    await writeFile(path, svg);
    console.log(`wrote ${path} (${(svg.length / 1024).toFixed(1)} KB)`);
  }

  // GitHub's image proxy caches by URL forever, so a redrawn card at the same
  // path would keep serving the old picture. Stamp each src with a content hash:
  // stable while the art is unchanged, new URL as soon as it isn't.
  if (existsSync("README.md")) {
    let readme = await readFile("README.md", "utf8");
    for (const [path, svg] of Object.entries(files)) {
      const v = createHash("sha1").update(svg).digest("hex").slice(0, 10);
      const re = new RegExp(`(${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(\\?v=[a-f0-9]+)?`, "g");
      readme = readme.replace(re, `$1?v=${v}`);
    }
    await writeFile("README.md", readme);
    console.log("stamped README image URLs");
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});