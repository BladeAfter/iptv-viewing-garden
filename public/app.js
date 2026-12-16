/* UltraVision - front-end */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const SECTIONS = {
  anime: { title: 'Animes', intro: 'Lançamentos de 2026, legendados e dublados.' },
  filme: { title: 'Filmes', intro: 'Longas de anime, com os lançamentos no topo.' },
  dorama: { title: 'Doramas', intro: 'Coreanos, japoneses e chineses, completos.' },
  serie: { title: 'Séries', intro: 'Temporadas e episódios organizados em sequência.' },
  canal: { title: 'Canais ao vivo', intro: 'Grade aberta agora.' },
  adulto: { title: 'Adulto', intro: 'Conteúdo adulto — apenas para maiores de 18 anos. Conteúdo com referência a menores está bloqueado.' }
};

const ROW_TARGET = {
  'animes-2026': ['anime', 'all'],
  'animes-leg': ['anime', 'legendado'],
  'animes-dub': ['anime', 'dublado'],
  'animes-novo': ['anime', 'all'],
  'filmes-novos': ['filme', 'all'],
  'filmes-dub': ['filme', 'dublado'],
  filmes: ['filme', 'all'],
  doramas: ['dorama', 'all'],
  series: ['serie', 'all'],
  canais: ['canal', 'all'],
  'svc-netflix': ['servico', null, 'netflix'],
  'svc-prime': ['servico', null, 'prime'],
  'svc-disney': ['servico', null, 'disney'],
  'svc-max': ['servico', null, 'max'],
  'svc-globoplay': ['servico', null, 'globoplay'],
  'svc-apple': ['servico', null, 'apple'],
  'svc-star': ['servico', null, 'star'],
  'svc-viki': ['servico', null, 'viki'],
  'svc-paramount': ['servico', null, 'paramount'],
  'svc-telecine': ['servico', null, 'telecine']
};

const SERVICE_FALLBACK = [
  ['netflix', 'Netflix'],
  ['prime', 'Prime Video'],
  ['disney', 'Disney+'],
  ['max', 'MAX'],
  ['globoplay', 'Globoplay'],
  ['apple', 'Apple TV+'],
  ['star', 'Star+'],
  ['viki', 'Viki'],
  ['paramount', 'Paramount+'],
  ['telecine', 'Telecine'],
  ['animefire', 'AnimeFire']
];

const KIND_CHIPS = [
  ['all', 'Todos'],
  ['filme', 'Filmes'],
  ['serie', 'Séries'],
  ['anime', 'Animes'],
  ['dorama', 'Doramas']
];

const ADULT_GENRE_CHIPS = [
  ['all', 'Todos'],
  ['hentai', 'Hentai'],
  ['ia', 'IA'],
  ['asiatico', 'Asiático'],
  ['onlyfans', 'Onlyfans'],
  ['brasileiro', 'Brasileiro']
];

const REMUX_EXT = new Set(['mkv', 'avi', 'ts', 'wmv', 'flv', 'm2ts', 'mpg', 'mpeg', 'mov']);

const state = {
  home: null,
  session: null,
  view: 'home',
  search: '',
  section: {
    audio: 'all',
    sort: 'recent',
    year: 'all',
    service: 'all',
    kind: 'all',
    adultGenre: 'all',
    services: [],
    offset: 0,
    total: 0,
    items: 0
  },
  pendingAudio: null,
  favorites: load('lp:favdata', {}),
  progress: load('lp:progress', {}),
  sourceTab: 'm3u',
  hls: null,
  playerItem: null,
  playerEpisode: null,
  audioPref: load('lp:audio', null),
  prefs: Object.assign({ audio: 'pt-BR', subtitle: 'auto', quality: 'auto' }, load('lp:prefs', {}))
};

let pending = 0;
let viewToken = 0;
let toastTimer = null;

/* ── utils ───────────────────────────────────────────────── */
function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function persist(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage cheio ou bloqueado */
  }
}

/* ── idiomas e versões ───────────────────────────────────── */
const LANGS = {
  'pt-BR': ['Português (BR)', 'PT-BR', '🇧🇷'],
  'pt-PT': ['Português (PT)', 'PT-PT', '🇵🇹'],
  en: ['Inglês', 'EN', '🇺🇸'],
  es: ['Espanhol', 'ES', '🇪🇸'],
  fr: ['Francês', 'FR', '🇫🇷'],
  it: ['Italiano', 'IT', '🇮🇹'],
  de: ['Alemão', 'DE', '🇩🇪'],
  pl: ['Polonês', 'PL', '🇵🇱'],
  ro: ['Romeno', 'RO', '🇷🇴'],
  sq: ['Albanês', 'SQ', '🇦🇱'],
  el: ['Grego', 'EL', '🇬🇷'],
  nl: ['Holandês', 'NL', '🇳🇱'],
  sv: ['Sueco', 'SV', '🇸🇪'],
  no: ['Norueguês', 'NO', '🇳🇴'],
  da: ['Dinamarquês', 'DA', '🇩🇰'],
  fi: ['Finlandês', 'FI', '🇫🇮'],
  hu: ['Húngaro', 'HU', '🇭🇺'],
  cs: ['Tcheco', 'CS', '🇨🇿'],
  bg: ['Búlgaro', 'BG', '🇧🇬'],
  hr: ['Croata', 'HR', '🇭🇷'],
  sr: ['Sérvio', 'SR', '🇷🇸'],
  ru: ['Russo', 'RU', '🇷🇺'],
  tr: ['Turco', 'TR', '🇹🇷'],
  ar: ['Árabe', 'AR', '🇸🇦'],
  he: ['Hebraico', 'HE', '🇮🇱'],
  fa: ['Persa', 'FA', '🇮🇷'],
  hi: ['Hindi', 'HI', '🇮🇳'],
  ja: ['Japonês', 'JA', '🇯🇵'],
  ko: ['Coreano', 'KO', '🇰🇷'],
  zh: ['Chinês', 'ZH', '🇨🇳'],
  'zh-TW': ['Chinês (TW)', 'ZH-TW', '🇹🇼'],
  th: ['Tailandês', 'TH', '🇹🇭'],
  id: ['Indonésio', 'ID', '🇮🇩'],
  vi: ['Vietnamita', 'VI', '🇻🇳'],
  multi: ['Multi-idioma', 'MULTI', '🌐'],
  und: ['Original', 'ORIG', '🌐']
};

const LANG_ORDER = ['pt-BR', 'pt-PT', 'en', 'es', 'fr', 'it', 'de', 'ja', 'ko', 'zh', 'ar', 'tr', 'ru', 'pl'];

function langInfo(code) {
  const [label, short, flag] = LANGS[code] || [String(code || 'Original'), String(code || 'ORIG').toUpperCase(), '🌐'];
  return { label, short, flag };
}

function pickVersion(sources, prefs = state.prefs) {
  const list = (sources || []).filter((source) => source && source.url);
  const pool = list.length ? list : (sources || []).filter(Boolean);
  if (!pool.length) return null;
  const preferred = prefs?.audio || 'pt-BR';
  const rank = (source) => {
    const mode = source.mode || source.audio || null;
    let score = 0;
    if (source.lang === preferred) score += 100;
    else if (source.lang === 'pt-BR') score += 80;
    else if (source.lang === 'pt-PT') score += 60;
    else if (source.lang === 'und') score += 20;
    if (prefs?.subtitle && prefs.subtitle !== 'auto' && (source.subs || []).includes(prefs.subtitle)) score += 15;
    if (prefs?.quality && prefs.quality !== 'auto' && source.quality === prefs.quality) score += 10;
    if (preferred === 'pt-BR' && mode === 'dublado') score += 8;
    if (source.quality) score += Number(String(source.quality).replace(/\D/g, '')) / 5000;
    return score;
  };
  return pool.slice().sort((a, b) => rank(b) - rank(a))[0];
}

function sourceLabel(source) {
  const mode = source?.mode || source?.audio || null;
  if (source?.lang && source.lang !== 'und') {
    const info = langInfo(source.lang);
    return `${info.flag} ${info.short}${mode === 'dublado' ? ' · DUB' : mode === 'legendado' ? ' · LEG' : ''}`;
  }
  if (mode === 'dublado') return '🇧🇷 Dublado';
  if (mode === 'legendado') return 'Legendado';
  return 'Original';
}

function uniqueLangs(sources) {
  const found = new Set();
  for (const source of sources || []) if (source?.lang) found.add(source.lang);
  return [...found].sort(
    (a, b) => {
      const ia = LANG_ORDER.indexOf(a);
      const ib = LANG_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    }
  );
}

function uniqueQualities(sources) {
  const order = { '2160p': 0, '1080p': 1, '720p': 2, '480p': 3 };
  return [...new Set((sources || []).map((source) => source?.quality).filter(Boolean))].sort(
    (a, b) => (order[a] ?? 9) - (order[b] ?? 9)
  );
}

function savePrefs(patch) {
  state.prefs = { ...state.prefs, ...patch };
  persist('lp:prefs', state.prefs);
}

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);

function bgAttr(url) {
  if (!url) return '';
  const safe = String(url)
    .replace(/"/g, '%22')
    .replace(/'/g, '%27')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E')
    .replace(/\s/g, '%20');
  return `style='background-image:url("${safe}")'`;
}

function initials(title) {
  return String(title || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
}

const KIND_LABEL = { anime: 'Anime', filme: 'Filme', dorama: 'Dorama', serie: 'Série', canal: 'Canal' };
const kindLabel = (kind) => KIND_LABEL[kind] || 'Vídeo';

function extOf(url) {
  try {
    const match = new URL(url).pathname.toLowerCase().match(/\.([a-z0-9]{2,5})$/);
    if (match) return match[1];
  } catch {
    /* url relativa */
  }
  const fallback = String(url || '').toLowerCase().match(/\.([a-z0-9]{2,5})(?:\?|$)/);
  return fallback ? fallback[1] : '';
}

function b64url(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function toast(message) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

async function api(url, options) {
  pending += 1;
  $('#status-dot')?.classList.add('busy');
  try {
    const res = await fetch(url, { credentials: 'same-origin', ...(options || {}) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      location.replace('/entrar');
      throw new Error('Sessão expirada');
    }
    if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
    return data;
  } finally {
    pending -= 1;
    if (!pending) $('#status-dot')?.classList.remove('busy');
  }
}

/* ── cards ───────────────────────────────────────────────── */
function channelCard(item) {
  return `<article class="card tile" data-id="${esc(item.id)}">
    <div class="poster">
      <span class="initials">${esc(initials(item.title))}</span>
      ${item.poster ? `<img class="art contain" src="${esc(item.poster)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <div class="badges"><span class="pill">AO VIVO</span></div>
    </div>
    <div class="card-body">
      <h3>${esc(item.title)}</h3>
      <p>${esc(item.group || 'Canal aberto')}</p>
    </div>
  </article>`;
}

function card(item) {
  if (item.kind === 'canal') return channelCard(item);

  const saved = state.progress[item.id];
  const pct = saved && saved.d ? Math.min(100, (saved.t / saved.d) * 100) : 0;
  const audios = Array.isArray(item.audios) && item.audios.length ? item.audios : item.audio ? [item.audio] : [];
  const audioPill =
    (audios.includes('dublado') ? '<span class="pill dub">DUB</span>' : '') +
    (audios.includes('legendado') ? '<span class="pill leg">LEG</span>' : '');
  const epPill = item.episodeCount ? `<span class="pill ep">${item.episodeCount} EP</span>` : '';

  return `<article class="card" data-id="${esc(item.id)}">
    <div class="poster">
      <span class="initials">${esc(initials(item.title))}</span>
      ${item.poster ? `<img class="art" src="${esc(item.poster)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <div class="badges">${audioPill}${epPill}</div>
      <span class="play-orb"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
      ${pct > 1 ? `<span class="progress-track"><i style="width:${pct}%"></i></span>` : ''}
    </div>
    <div class="card-body">
      <h3>${esc(item.title)}</h3>
      <p>${esc([item.year, item.serviceName || item.group].filter(Boolean).join(' · ') || kindLabel(item.kind))}</p>
    </div>
  </article>`;
}

function progressCard(entry) {
  const pct = entry.d ? Math.min(100, (entry.t / entry.d) * 100) : 0;
  const epLabel = entry.ep ? `T${entry.ep.season} E${String(entry.ep.episode).padStart(2, '0')}` : 'Continuar';
  return `<article class="card" data-resume="${esc(entry.id)}">
    <div class="poster">
      <span class="initials">${esc(initials(entry.title))}</span>
      ${entry.poster ? `<img class="art" src="${esc(entry.poster)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <div class="badges">${entry.ep ? `<span class="pill ep">${esc(epLabel)}</span>` : ''}</div>
      <span class="play-orb"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
      <span class="progress-track"><i style="width:${pct}%"></i></span>
    </div>
    <div class="card-body">
      <h3>${esc(entry.title)}</h3>
      <p>${esc(epLabel)}</p>
    </div>
  </article>`;
}

function metaTags(item) {
  const tags = [];
  const audios = Array.isArray(item.audios) && item.audios.length ? item.audios : item.audio ? [item.audio] : [];
  if (item.year) tags.push(`<span class="tag">${item.year}</span>`);
  tags.push(`<span class="tag">${item.anime || item.kind === 'anime' ? 'Anime' : kindLabel(item.kind)}</span>`);
  if (item.serviceName) tags.push(`<span class="tag svc">${esc(item.serviceName)}</span>`);
  if (audios.includes('dublado')) tags.push('<span class="tag dub">Dublado</span>');
  if (audios.includes('legendado')) tags.push('<span class="tag leg">Legendado</span>');
  if (item.kind === 'canal') tags.push('<span class="tag live">Ao vivo</span>');
  if (item.episodeCount) tags.push(`<span class="tag">${item.episodeCount} episódios</span>`);
  const norm = (value) => String(value || '').toLowerCase().replace(/\+/g, '');
  const groupEchoesService = item.serviceName && norm(item.group).includes(norm(item.serviceName));
  if (item.group && !groupEchoesService) tags.push(`<span class="tag">${esc(item.group)}</span>`);
  return tags.join('');
}

/* ── home ────────────────────────────────────────────────── */
function continueList() {
  const now = Date.now();
  return Object.values(state.progress)
    .filter((entry) => entry && entry.t > 15 && entry.d && entry.t / entry.d < 0.96 && now - entry.at < 1000 * 60 * 60 * 24 * 60)
    .sort((a, b) => b.at - a.at)
    .slice(0, 14);
}

function heroHTML(item) {
  if (!item) return '';
  return `<section class="hero">
    <div class="hero-bg" ${bgAttr(item.poster)}></div>
    <div class="hero-shade"></div>
    <div class="hero-body">
      <span class="eyebrow">Em destaque</span>
      <h1>${esc(item.title)}</h1>
      <div class="meta">${metaTags(item)}</div>
      <p>${esc(item.plot || 'Lançamento em destaque, com episódios legendados e dublados quando disponíveis.')}</p>
      <div class="hero-actions">
        <button class="btn primary" data-play="${esc(item.id)}">
          <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg> Assistir
        </button>
        <button class="btn ghost" data-detail="${esc(item.id)}"><span class="lbl-full">Mais informações</span><span class="lbl-short">Detalhes</span></button>
      </div>
    </div>
  </section>`;
}

function rowHTML(row) {
  return `<section class="row">
    <div class="row-head">
      <h2>${esc(row.title)}</h2>
      ${row.subtitle ? `<span>${esc(row.subtitle)}</span>` : ''}
      <button class="row-more" data-row="${esc(row.id)}">Ver tudo</button>
    </div>
    <div class="scroller ${row.wide ? 'wide' : ''}">
      ${row.items.map((item) => card(item)).join('')}
    </div>
  </section>`;
}

function servicesBarHTML() {
  const services = state.home?.services || [];
  if (services.length < 2) return '';
  return `<section class="row svc-row">
    <div class="row-head">
      <h2>Por serviço</h2>
      <span>Escolha a origem e veja tudo dela</span>
    </div>
    <div class="chips">
      ${services
        .map(
          (service) =>
            `<a class="chip-btn" href="#/servico/${esc(service.id)}">${esc(service.name)} <small>${Number(service.count).toLocaleString('pt-BR')}</small></a>`
        )
        .join('')}
    </div>
  </section>`;
}

function renderHome() {
  const home = state.home;
  const view = $('#view');
  if (!home) {
    view.innerHTML = `<div class="skeleton" style="height:420px;border-radius:24px;margin-bottom:30px"></div>
      <div class="sk-row">${'<div class="skeleton"></div>'.repeat(6)}</div>
      <div class="sk-row">${'<div class="skeleton"></div>'.repeat(6)}</div>`;
    return;
  }

  const continueItems = continueList();
  const needsSource = !home.sources.some((source) => !source.builtin);

  view.innerHTML = `
    ${heroHTML(home.featured)}
    ${
      needsSource
        ? `<section class="setup-banner">
            <div>
              <h3>Animes e canais já estão no ar</h3>
              <p>Para filmes dublados, doramas e o catálogo do provedor, conecte a lista M3U ou o painel Xtream — o portal separa tudo sozinho.</p>
            </div>
            <a class="btn primary" href="#/fontes">Conectar minha lista</a>
          </section>`
        : ''
    }
    ${
      continueItems.length
        ? `<section class="row">
            <div class="row-head"><h2>Continuar assistindo</h2><span>De onde você parou</span></div>
            <div class="scroller">${continueItems.map(progressCard).join('')}</div>
          </section>`
        : ''
    }
    ${servicesBarHTML()}
    ${home.rows.map(rowHTML).join('')}
    ${
      home.rows.length
        ? ''
        : `<div class="empty"><h3>Nada no catálogo ainda</h3><p>Adicione a lista M3U ou o painel Xtream do seu provedor em Fontes.</p><a class="btn primary" href="#/fontes">Adicionar fonte</a></div>`
    }
  `;
}

/* ── section / search / list ─────────────────────────────── */
function sectionHeader(name) {
  const meta = SECTIONS[name];
  return `<header class="page-head"><h1>${meta.title}</h1><p>${meta.intro}</p></header>`;
}

function serviceOptions(list) {
  const services = Array.isArray(list) && list.length ? list : state.home?.services;
  if (Array.isArray(services) && services.length) return services;
  return SERVICE_FALLBACK.map(([id, name]) => ({ id, name, count: 0 }));
}

function serviceChip(service, current) {
  const count = Number(service.count) > 0 ? `<small>${Number(service.count).toLocaleString('pt-BR')}</small>` : '';
  return `<button class="chip-btn ${current === service.id ? 'active' : ''}" data-service="${esc(service.id)}">${esc(service.name)}${count}</button>`;
}

function servicesChipsHTML() {
  const current = state.section.service;
  return `<span class="filter-label">De onde vem</span>
    <div class="chips" id="service-chips">
      <button class="chip-btn ${current === 'all' ? 'active' : ''}" data-service="all">Todos</button>
      ${serviceOptions(state.section.services).map((service) => serviceChip(service, current)).join('')}
    </div>`;
}

function audioChipsHTML() {
  const audio = state.section.audio;
  const chip = (value, label) =>
    `<button class="chip-btn ${audio === value ? 'active' : ''}" data-audio="${value}">${label}</button>`;
  return `<div class="chips">${chip('all', 'Todos')}${chip('legendado', 'Legendado')}${chip('dublado', 'Dublado')}</div>`;
}

function selectsHTML() {
  return `<div class="spacer"></div>
    <select class="select" id="year-select">
      <option value="all">Todos os anos</option>
    </select>
    <select class="select" id="sort-select">
      <option value="recent" ${state.section.sort === 'recent' ? 'selected' : ''}>Mais recentes</option>
      <option value="az" ${state.section.sort === 'az' ? 'selected' : ''}>A-Z</option>
      <option value="rating" ${state.section.sort === 'rating' ? 'selected' : ''}>Melhor avaliados</option>
    </select>`;
}

function kindChipsHTML() {
  const kind = state.section.kind;
  return `<span class="filter-label">Tipo</span>
    <div class="chips" id="kind-chips">
      ${KIND_CHIPS.map(
        ([value, label]) =>
          `<button class="chip-btn ${kind === value ? 'active' : ''}" data-kind="${value}">${label}</button>`
      ).join('')}
    </div>`;
}

function adultGenreChipsHTML() {
  const genre = state.section.adultGenre || 'all';
  return `<span class="filter-label">Gênero adulto</span>
    <div class="chips" id="adult-genre-chips">
      ${ADULT_GENRE_CHIPS.map(
        ([value, label]) =>
          `<button class="chip-btn ${genre === value ? 'active' : ''}" data-adult-genre="${value}">${label}</button>`
      ).join('')}
    </div>`;
}

function filtersHTML(name) {
  if (name === 'canal') return '';
  if (name === 'servico') {
    return `<div class="filters">
      ${kindChipsHTML()}
      ${selectsHTML()}
    </div>
    <div class="filters">
      <span class="filter-label">Áudio</span>
      ${audioChipsHTML()}
    </div>`;
  }
  if (name === 'adulto') {
    return `<div class="filters">
      ${adultGenreChipsHTML()}
      ${kindChipsHTML()}
    </div>
    <div class="filters">
      <span class="filter-label">Áudio</span>
      ${audioChipsHTML()}
    </div>
    <div class="filters">
      ${selectsHTML()}
    </div>`;
  }
  return `<div class="filters">
    ${audioChipsHTML()}
    ${selectsHTML()}
  </div>
  <div class="filters">
    ${servicesChipsHTML()}
  </div>`;
}

function bindSectionControls(token) {
  $('#sort-select')?.addEventListener('change', (event) => {
    state.section.sort = event.target.value;
    rerenderSection();
  });

  $('#year-select')?.addEventListener('change', (event) => {
    state.section.year = event.target.value;
    rerenderSection();
  });

  $('#adult-genre-chips')?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-adult-genre]');
    if (chip) {
      state.section.adultGenre = chip.dataset.adultGenre;
      rerenderSection();
    }
  });
}

function rerenderSection() {
  const token = ++viewToken;
  if (String(state.view).startsWith('servico/')) {
    return renderServiceView(String(state.view).split('/')[1], token);
  }
  return renderSection(state.view, token);
}

async function renderSection(name, token) {
  const view = $('#view');
  state.section.offset = 0;
  state.section.total = 0;
  view.innerHTML = `
    ${sectionHeader(name)}
    ${filtersHTML(name)}
    <div id="section-grid" class="grid ${name === 'canal' ? 'tiles' : ''}"></div>
    <div class="more-wrap" id="more-wrap"></div>
  `;

  bindSectionControls(token);
  await loadSectionPage(name, token);
}

async function renderServiceView(serviceId, token) {
  const meta = serviceOptions().find((service) => service.id === serviceId) || {
    id: serviceId,
    name: serviceId.replace(/^\w/, (char) => char.toUpperCase()),
    count: 0
  };
  state.view = `servico/${serviceId}`;
  state.section.offset = 0;
  state.section.total = 0;
  const total = Number(meta.count) > 0 ? `${Number(meta.count).toLocaleString('pt-BR')} títulos` : 'Títulos';
  $('#view').innerHTML = `
    <header class="page-head"><h1>${esc(meta.name)}</h1><p>${total} dessa origem no catálogo, com filtro por tipo e áudio.</p></header>
    ${filtersHTML('servico')}
    <div id="section-grid" class="grid"></div>
    <div class="more-wrap" id="more-wrap"></div>
  `;

  bindSectionControls(token);
  await loadSectionPage(null, token, { service: serviceId });
}

function updateServiceChips(list) {
  const wrap = $('#service-chips');
  if (!wrap || !Array.isArray(list) || !list.length) return;
  const current = state.section.service;
  wrap.innerHTML =
    `<button class="chip-btn ${current === 'all' ? 'active' : ''}" data-service="all">Todos</button>` +
    list.map((service) => serviceChip(service, current)).join('');
}

function updateKindChips(kinds) {
  const wrap = $('#kind-chips');
  if (!wrap || !kinds) return;
  wrap.innerHTML = KIND_CHIPS.filter(([value]) => value === 'all' || (kinds[value] || 0) > 0)
    .map(([value, label]) => {
      const count =
        value === 'all'
          ? (kinds.filme || 0) + (kinds.serie || 0) + (kinds.anime || 0) + (kinds.dorama || 0) + (kinds.canal || 0)
          : kinds[value] || 0;
      const badge = count ? `<small>${Number(count).toLocaleString('pt-BR')}</small>` : '';
      return `<button class="chip-btn ${state.section.kind === value ? 'active' : ''}" data-kind="${value}">${label}${badge}</button>`;
    })
    .join('');
}

async function loadSectionPage(name, token, extra = {}) {
  const grid = $('#section-grid');
  const moreWrap = $('#more-wrap');
  if (!grid || token !== viewToken) return;

  const params = new URLSearchParams({
    limit: '60',
    offset: String(state.section.offset),
    sort: state.section.sort
  });
  if (extra.service) params.set('service', extra.service);
  else if (state.section.service !== 'all') params.set('service', state.section.service);
  if (name) params.set('section', name);
  if (state.section.kind !== 'all') params.set('kind', state.section.kind);
  if (state.section.audio !== 'all') params.set('audio', state.section.audio);
  if (state.section.year !== 'all') params.set('year', state.section.year);
  if (name === 'adulto' && state.section.adultGenre && state.section.adultGenre !== 'all') {
    params.set('genre', state.section.adultGenre);
  }

  let data;
  try {
    data = await api(`/api/catalog?${params}`);
  } catch (err) {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1"><h3>Não deu para carregar</h3><p>${esc(err.message)}</p></div>`;
    return;
  }
  if (token !== viewToken) return;

  state.section.total = data.total;
  state.section.offset += data.items.length;
  updateServiceChips(data.services);
  updateKindChips(data.kinds);

  const yearSelect = $('#year-select');
  if (yearSelect && Array.isArray(data.years)) {
    const selected = String(state.section.year);
    yearSelect.innerHTML =
      '<option value="all">Todos os anos</option>' +
      data.years
        .map((entry) => `<option value="${entry.year}" ${selected === String(entry.year) ? 'selected' : ''}>${entry.year} (${entry.count})</option>`)
        .join('');
    if (state.section.year !== 'all' && !data.years.some((entry) => String(entry.year) === selected)) {
      state.section.year = 'all';
      yearSelect.value = 'all';
    }
  }

  if (!data.total) {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1">
      <h3>Nada por aqui ainda</h3>
      <p>Nenhum item encontrado nesta seção com esse filtro. Conecte a lista do seu provedor em Fontes e o catálogo entra aqui automaticamente.</p>
      <a class="btn primary" href="#/fontes">Adicionar fonte</a>
    </div>`;
    moreWrap.innerHTML = '';
    return;
  }

  grid.insertAdjacentHTML('beforeend', data.items.map(card).join(''));
  const remaining = data.total - state.section.offset;
  moreWrap.innerHTML = remaining > 0 ? `<button class="btn ghost" id="more-btn">Carregar mais (${remaining})</button>` : '';
  $('#more-btn')?.addEventListener('click', () => loadSectionPage(name, token, extra));
}

async function renderSearch(token) {
  const q = state.search.trim();
  const view = $('#view');
  view.innerHTML = `<header class="page-head"><h1>Busca</h1><p>${q ? `Resultados para “${esc(q)}”` : 'Digite o nome de um anime, filme, dorama ou canal.'}</p></header>
    <div id="section-grid" class="grid"></div>`;

  if (!q) return;
  let data;
  try {
    data = await api(`/api/search?q=${encodeURIComponent(q)}`);
  } catch (err) {
    toast(err.message);
    return;
  }
  if (token !== viewToken) return;
  const grid = $('#section-grid');
  if (!grid) return;
  grid.innerHTML = data.total
    ? data.items.map(card).join('')
    : `<div class="empty" style="grid-column:1/-1"><h3>Nada encontrado</h3><p>Tente outro termo — ou confira se a fonte está sincronizada em Fontes.</p></div>`;
}

function renderList() {
  const view = $('#view');
  const entries = Object.values(state.favorites).sort((a, b) => (b.at || 0) - (a.at || 0));
  view.innerHTML = `<header class="page-head"><h1>Minha lista</h1><p>${entries.length} ${entries.length === 1 ? 'título salvo' : 'títulos salvos'}.</p></header>
    ${
      entries.length
        ? `<div class="grid">${entries.map((item) => card(item)).join('')}</div>`
        : `<div class="empty"><h3>Sua lista está vazia</h3><p>Abra qualquer título e toque em “Minha lista” para guardar aqui.</p><a class="btn primary" href="#/home">Explorar catálogo</a></div>`
    }`;
}

/* ── preferências ────────────────────────────────────────── */
function catalogLanguages() {
  const found = new Set(LANG_ORDER);
  for (const row of state.home?.rows || []) {
    for (const item of row.items || []) {
      for (const code of item.audioLangs || []) if (code) found.add(code);
    }
  }
  for (const entry of state.home?.languages || []) if (entry?.id) found.add(entry.id);
  const order = [...new Set([...LANG_ORDER, ...found])];
  return order.filter((code) => LANGS[code] || found.has(code));
}

function renderPreferences() {
  const prefs = state.prefs;
  const languages = catalogLanguages();
  const shown = Array.isArray(prefs.languages) ? prefs.languages : [];
  const qualityOptions = [
    ['auto', 'Automática'],
    ['2160p', '4K'],
    ['1080p', '1080p'],
    ['720p', '720p'],
    ['480p', '480p']
  ];
  const options = (list, current) =>
    list.map(([value, label]) => `<option value="${esc(value)}" ${value === current ? 'selected' : ''}>${esc(label)}</option>`).join('');

  $('#view').innerHTML = `<header class="page-head"><h1>Preferências</h1><p>O portal escolhe a melhor versão de cada título com base no que você definir aqui.</p></header>
    <div class="prefs-grid">
      <section class="panel">
        <h2>Reprodução</h2>
        <p class="hint">Aplicado ao abrir qualquer filme, episódio ou canal.</p>
        <div class="field">
          <label>Áudio preferido</label>
          <select class="select block" id="pref-audio">
            ${languages.map((code) => `<option value="${esc(code)}" ${code === (prefs.audio || 'pt-BR') ? 'selected' : ''}>${esc(langInfo(code).flag + ' ' + langInfo(code).label)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Legendas</label>
          <select class="select block" id="pref-subtitle">
            ${options([['auto', 'Automática'], ...languages.map((code) => [code, langInfo(code).label])], prefs.subtitle || 'auto')}
          </select>
        </div>
        <div class="field">
          <label>Qualidade</label>
          <select class="select block" id="pref-quality">
            ${options(qualityOptions, prefs.quality || 'auto')}
          </select>
        </div>
        <p class="hint">Quando a versão escolhida não existe, o portal cai para português e depois para o áudio original.</p>
      </section>

      <section class="panel">
        <h2>Idiomas exibidos</h2>
        <p class="hint">Limita os idiomas mostrados nos seletores de versão. Sem seleção, todos aparecem.</p>
        <div class="chips prefs-langs">
          ${languages
            .map((code) => {
              const info = langInfo(code);
              return `<button class="chip-btn ${shown.includes(code) ? 'active' : ''}" data-lang="${esc(code)}">${info.flag} ${info.short}</button>`;
            })
            .join('')}
        </div>
        <div class="prefs-actions">
          <button class="btn ghost small" id="prefs-clear">Mostrar todos</button>
          <button class="btn ghost small" id="prefs-reset">Restaurar padrão</button>
        </div>
      </section>
    </div>`;

  $('#pref-audio').addEventListener('change', (event) => {
    savePrefs({ audio: event.target.value });
    toast('Áudio preferido atualizado');
  });
  $('#pref-subtitle').addEventListener('change', (event) => {
    savePrefs({ subtitle: event.target.value });
    toast('Legenda preferida atualizada');
  });
  $('#pref-quality').addEventListener('change', (event) => {
    savePrefs({ quality: event.target.value });
    toast('Qualidade preferida atualizada');
  });

  $$('.prefs-langs [data-lang]').forEach((button) => {
    button.addEventListener('click', () => {
      const code = button.dataset.lang;
      const current = new Set(state.prefs.languages || []);
      if (current.has(code)) current.delete(code);
      else current.add(code);
      savePrefs({ languages: [...current] });
      button.classList.toggle('active', current.has(code));
    });
  });

  $('#prefs-clear').addEventListener('click', () => {
    savePrefs({ languages: [] });
    $$('.prefs-langs [data-lang]').forEach((button) => button.classList.remove('active'));
  });

  $('#prefs-reset').addEventListener('click', () => {
    state.prefs = { audio: 'pt-BR', subtitle: 'auto', quality: 'auto', languages: [] };
    persist('lp:prefs', state.prefs);
    renderPreferences();
    toast('Preferências restauradas');
  });
}

/* ── detail modal ────────────────────────────────────────── */
async function openDetail(id) {
  let item;
  try {
    ({ item } = await api(`/api/item/${encodeURIComponent(id)}`));
  } catch (err) {
    toast(err.message);
    return;
  }
  renderDetail(item);
}

function versionsHTML(item) {
  const all = (Array.isArray(item.sources) ? item.sources : []).filter(Boolean);
  const withUrl = all.filter((source) => source.url);
  const sources = withUrl.length ? withUrl : all;
  if (sources.length < 2) return '';
  const chosen = pickVersion(sources, state.prefs) || sources[0];
  const shownLangs = Array.isArray(state.prefs.languages) && state.prefs.languages.length ? state.prefs.languages : null;
  const langs = uniqueLangs(sources).filter((code) => !shownLangs || shownLangs.includes(code) || code === chosen.lang);
  const qualities = uniqueQualities(sources);
  const subs = [...new Set(sources.flatMap((source) => source.subs || []))].filter(
    (code) => !shownLangs || shownLangs.includes(code) || code === state.prefs.subtitle
  );

  const audioRow =
    langs.length > 1
      ? `<div class="v-row"><span class="v-label">Áudio</span><div class="v-chips">${langs
          .map((code) => {
            const info = langInfo(code);
            const dub = sources.some((source) => source.lang === code && source.mode === 'dublado');
            return `<button class="vchip ${chosen.lang === code ? 'active' : ''}" data-pref="audio" data-value="${esc(code)}"><span class="vflag">${info.flag}</span>${info.short}${dub ? '<i class="vdub">DUB</i>' : ''}</button>`;
          })
          .join('')}</div></div>`
      : '';

  const subRow = subs.length
    ? `<div class="v-row"><span class="v-label">Legendas</span><div class="v-chips">
        <button class="vchip ${!state.prefs.subtitle || state.prefs.subtitle === 'auto' ? 'active' : ''}" data-pref="subtitle" data-value="auto">Automática</button>
        ${subs
          .map((code) => `<button class="vchip ${state.prefs.subtitle === code ? 'active' : ''}" data-pref="subtitle" data-value="${esc(code)}">${langInfo(code).short}</button>`)
          .join('')}
      </div></div>`
    : '';

  const qualityRow =
    qualities.length > 1
      ? `<div class="v-row"><span class="v-label">Qualidade</span><div class="v-chips">
        <button class="vchip ${state.prefs.quality === 'auto' ? 'active' : ''}" data-pref="quality" data-value="auto">Auto</button>
        ${qualities
          .map((quality) => `<button class="vchip ${state.prefs.quality === quality ? 'active' : ''}" data-pref="quality" data-value="${esc(quality)}">${quality === '2160p' ? '4K' : quality}</button>`)
          .join('')}
      </div></div>`
      : '';

  const modes = [...new Set(sources.map((source) => source.mode).filter((mode) => mode === 'dublado' || mode === 'legendado'))];

  return `<div class="versions" id="versions">
    <div class="v-head"><span>Versões disponíveis</span><small>${sources.length} fontes · ${langs.length} ${langs.length === 1 ? 'idioma' : 'idiomas'}${modes.length > 1 ? ' · dublado e legendado' : ''}</small></div>
    ${audioRow}${subRow}${qualityRow}
  </div>`;
}

function renderDetail(item) {
  const episodes = Array.isArray(item.episodes) ? item.episodes : [];
  const seasons = [...new Set(episodes.map((ep) => ep.season))].sort((a, b) => a - b);
  const activeSeason = seasons[0] || 1;
  const saved = state.progress[item.id];
  const isFav = !!state.favorites[item.id];

  const seasonTabs = seasons.length > 1
    ? `<div class="season-tabs">${seasons
        .map((season) => `<button data-season="${season}" class="${season === activeSeason ? 'active' : ''}">Temporada ${season}</button>`)
        .join('')}</div>`
    : '';

  const episodeList = episodes.length > 1
    ? `<div class="episodes">
        <div class="episodes-head">
          <h3>Episódios</h3>
          <span>${episodes.length} no total</span>
        </div>
        ${seasonTabs}
        <div class="ep-list" id="ep-list">${episodes
          .filter((ep) => ep.season === activeSeason)
          .map((ep) => {
            const watched = saved && saved.ep && saved.ep.season === ep.season && saved.ep.episode === ep.episode;
            return `<button class="ep" data-ep-season="${ep.season}" data-ep-number="${ep.episode}">
              <b>E${String(ep.episode).padStart(2, '0')}</b>
              <span>${esc(ep.title || `Episódio ${ep.episode}`)}</span>
              ${watched ? '<i class="resume">continuar</i>' : ''}
            </button>`;
          })
          .join('')}</div>
      </div>`
    : item.episodesError
      ? `<p class="hint" style="color:#fca5a5">Não foi possível carregar os episódios: ${esc(item.episodesError)}</p>`
      : '';

  $('#modal-root').innerHTML = `<div class="modal" id="modal">
    <div class="modal-card">
      <button class="modal-close" id="modal-close" aria-label="Fechar">✕</button>
      <div class="modal-grid">
        <div class="modal-poster">
          <span class="initials">${esc(initials(item.title))}</span>
          ${item.poster ? `<img class="art" src="${esc(item.poster)}" alt="" referrerpolicy="no-referrer">` : ''}
        </div>
        <div class="modal-info">
          <h2>${esc(item.title)}</h2>
          <div class="meta">${metaTags(item)}</div>
          ${versionsHTML(item)}
          <p class="plot">${esc(item.plot || 'Sem sinopse disponível para este título.')}</p>
          <div class="modal-actions">
            <button class="btn primary" id="modal-play">
              <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
              ${episodes.length > 1 ? `Assistir ${saved?.ep ? `T${saved.ep.season} E${saved.ep.episode}` : 'T1 E1'}` : 'Assistir'}
            </button>
            <button class="btn ghost" id="modal-fav">${isFav ? '✓ Na minha lista' : '+ Minha lista'}</button>
          </div>
          ${episodeList}
        </div>
      </div>
    </div>
  </div>`;

  const modal = $('#modal');
  const close = () => {
    modal.remove();
  };
  $('#modal-close').addEventListener('click', close);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) return close();
    const epButton = event.target.closest('.ep');
    if (epButton) {
      const season = Number(epButton.dataset.epSeason);
      const number = Number(epButton.dataset.epNumber);
      const ep = episodes.find((entry) => entry.season === season && entry.episode === number);
      if (ep) openPlayer(item, ep);
    }
  });

  $('#modal-fav').addEventListener('click', (event) => {
    toggleFavorite(item);
    event.currentTarget.textContent = state.favorites[item.id] ? '✓ Na minha lista' : '+ Minha lista';
  });

  const updatePlayButton = () => {
    const button = $('#modal-play');
    if (!button || episodes.length) return;
    const chosen = pickVersion(item.sources || [], state.prefs);
    if (!chosen) return;
    const info = langInfo(chosen.lang);
    const quality = chosen.quality ? (chosen.quality === '2160p' ? '4K' : chosen.quality) : '';
    button.innerHTML = `<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg> Assistir · ${esc(info.short)}${quality ? ` ${esc(quality)}` : ''}`;
  };
  updatePlayButton();

  $('#versions')?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-pref]');
    if (!chip) return;
    savePrefs({ [chip.dataset.pref]: chip.dataset.value });
    $$(`[data-pref="${chip.dataset.pref}"]`, $('#versions')).forEach((el) => el.classList.toggle('active', el === chip));
    updatePlayButton();
  });

  $('#modal-play').addEventListener('click', () => {
    if (!episodes.length) {
      item.selected = pickVersion(item.sources || [], state.prefs);
      return openPlayer(item);
    }
    const target =
      (saved?.ep && episodes.find((ep) => ep.season === saved.ep.season && ep.episode === saved.ep.episode)) ||
      episodes[0];
    openPlayer(item, target);
  });
  $$('.season-tabs button', modal).forEach((button) => {
    button.addEventListener('click', () => {
      const season = Number(button.dataset.season);
      $$('.season-tabs button', modal).forEach((other) => other.classList.toggle('active', other === button));
      const list = $('#ep-list', modal);
      list.innerHTML = episodes
        .filter((ep) => ep.season === season)
        .map((ep) => {
          const watched = saved && saved.ep && saved.ep.season === ep.season && saved.ep.episode === ep.episode;
          return `<button class="ep" data-ep-season="${ep.season}" data-ep-number="${ep.episode}">
            <b>E${String(ep.episode).padStart(2, '0')}</b>
            <span>${esc(ep.title || `Episódio ${ep.episode}`)}</span>
            ${watched ? '<i class="resume">continuar</i>' : ''}
          </button>`;
        })
        .join('');
    });
  });
}

function toggleFavorite(item) {
  if (state.favorites[item.id]) {
    delete state.favorites[item.id];
    toast('Removido da sua lista');
  } else {
    state.favorites[item.id] = {
      id: item.id,
      title: item.title,
      poster: item.poster || null,
      kind: item.kind,
      year: item.year || null,
      audio: item.audio || null,
      audios: item.audios || null,
      group: item.group || null,
      at: Date.now()
    };
    toast('Adicionado à sua lista');
  }
  persist('lp:favdata', state.favorites);
  updateFavCount();
}

function updateFavCount() {
  const el = document.querySelector('[data-count="fav"]');
  if (el) el.textContent = Object.keys(state.favorites).length || '';
}

/* ── player ──────────────────────────────────────────────── */
function buildUrl(url, container) {
  const ext = container || extOf(url);
  const query = `u=${b64url(url)}`;
  if (REMUX_EXT.has(ext)) return `/api/remux?${query}`;
  const suffix = ext === 'm3u8' ? '.m3u8' : '';
  return `/api/proxy?${query}${suffix}`;
}

async function resolveEpisode(item, episode) {
  if (!episode) return null;
  if (episode.url) return episode;
  if (!episode.streamId) throw new Error('Episódio sem fonte');

  const data = await api(`/api/stream?ep=${encodeURIComponent(episode.streamId)}`);
  const streams = Array.isArray(data.streams) ? data.streams : [];
  if (!streams.length) throw new Error('Sem fonte disponível para este episódio');

  episode.sources = streams;
  pickAudio(episode, item);
  episode.container = /\.m3u8(\?|$)/i.test(String(episode.url || '')) ? 'm3u8' : null;
  return episode;
}

function pickAudio(episode, item) {
  const streams = episode.sources || [];
  if (!streams.length) return;
  const fallback = item?.kind === 'filme' ? 'dublado' : 'legendado';
  const preferred = state.audioPref || fallback;
  const chosen =
    streams.find((stream) => stream.audio === preferred) ||
    streams.find((stream) => stream.audio === fallback) ||
    streams[0];
  episode.url = chosen.url;
  episode.audio = chosen.audio;
}

async function openPlayer(item, episode = null) {
  closePlayer();

  if (episode && !episode.url) {
    toast('Preparando episódio...');
    try {
      await resolveEpisode(item, episode);
    } catch (err) {
      toast(err.message);
      return;
    }
  }

  const movieSources = (item.sources || []).filter((entry) => entry && entry.url);
  if (episode) {
    const episodeSources = (episode.sources || []).filter((entry) => entry && entry.url);
    if (episodeSources.length) {
      const chosen = pickVersion(episodeSources, state.prefs) || episodeSources[0];
      episode.url = chosen.url;
      episode.container = chosen.container || episode.container;
      episode.audio = chosen.mode || chosen.audio || episode.audio;
    }
  } else if (!item.selected) {
    item.selected = pickVersion(movieSources, state.prefs);
  }

  let source = episode?.url || item.selected?.url || item.stream?.url;
  if (!source) {
    toast('Este título não tem fonte de vídeo');
    return;
  }
  let sourceContainer = episode?.container || item.selected?.container || item.container || null;

  const episodes = Array.isArray(item.episodes) ? item.episodes : [];
  const index = episode ? episodes.findIndex((ep) => ep.season === episode.season && ep.episode === episode.episode) : -1;
  const next = index >= 0 ? episodes[index + 1] || null : null;
  const saved = state.progress[item.id];
  const sameEpisode =
    !episode || (saved?.ep && saved.ep.season === episode.season && saved.ep.episode === episode.episode);
  const resumeAt = saved && sameEpisode && saved.t > 20 && saved.d && saved.t < saved.d - 25 ? saved.t : 0;

  const subtitle = episode
    ? item.kind === 'filme'
      ? ['Filme', episode.title].filter(Boolean).join(' · ')
      : `T${episode.season} · E${String(episode.episode).padStart(2, '0')}${episode.title ? ` · ${episode.title}` : ''}`
    : item.group || kindLabel(item.kind);

  const versions = (episode ? episode.sources || [] : movieSources).filter((entry) => entry && entry.url);
  if (!versions.length) versions.push({ url: source, lang: 'und', mode: null, quality: sourceContainer === 'm3u8' ? null : null });
  const pickerIndex = Math.max(0, versions.findIndex((entry) => entry.url === source));
  const sourcePicker =
    versions.length > 1
      ? `<select class="player-select" id="player-source" aria-label="Versão">
          ${versions
            .map((entry, entryIndex) => {
              const quality = entry.quality ? ` · ${entry.quality === '2160p' ? '4K' : entry.quality}` : '';
              return `<option value="${entryIndex}" ${entryIndex === pickerIndex ? 'selected' : ''}>${esc(sourceLabel(entry) + quality)}</option>`;
            })
            .join('')}
        </select>`
      : '';

  state.playerItem = item;
  state.playerEpisode = episode;

  $('#player-root').innerHTML = `<div class="player" id="player">
    <div class="player-top">
      <button class="icon-btn" id="player-close" aria-label="Fechar">✕</button>
      <div class="pt-text">
        <h2>${esc(item.title)}</h2>
        <p>${esc(subtitle)}</p>
      </div>
      <div class="spacer"></div>
      ${sourcePicker}
      <span class="player-tracks" id="player-tracks"></span>
      ${next ? `<button class="player-next show" id="player-next"><span class="lbl-full">Próximo episódio</span><span class="lbl-short">Próximo</span> ▸</button>` : ''}
    </div>
    <div class="player-stage">
      <video id="player-video" controls playsinline autoplay></video>
      <button class="player-center-play" id="player-start" aria-label="Reproduzir">
        <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
      </button>
      <div class="player-msg" id="player-msg"></div>
    </div>
  </div>`;

  const video = $('#player-video');
  const messageBox = $('#player-msg');
  const startButton = $('#player-start');

  const showError = (text) => {
    messageBox.classList.add('show');
    messageBox.innerHTML = `<h3>Não abriu</h3><p>${esc(text)}</p>
      <div class="modal-actions" style="justify-content:center">
        <button class="btn ghost small" id="try-remux">Tentar conversão</button>
        <button class="btn ghost small" id="try-direct">Abrir fonte direta</button>
      </div>`;
    $('#try-remux')?.addEventListener('click', () => {
      messageBox.classList.remove('show');
      video.src = `/api/remux?u=${b64url(source)}`;
      video.play().catch(() => startButton.classList.add('show'));
    });
    $('#try-direct')?.addEventListener('click', () => {
      messageBox.classList.remove('show');
      video.src = source;
      video.play().catch(() => startButton.classList.add('show'));
    });
  };

  const markWatched = () => {
    if (item.kind === 'canal') return;
    delete state.progress[item.id];
    persist('lp:progress', state.progress);
  };

  const saveProgress = () => {
    if (item.kind === 'canal') return;
    if (!video.duration || Number.isNaN(video.duration)) return;
    if (video.currentTime < 10) return;
    state.progress[item.id] = {
      id: item.id,
      title: item.title,
      poster: episode?.poster || item.poster || null,
      kind: item.kind,
      t: video.currentTime,
      d: video.duration,
      ep: episode ? { season: episode.season, episode: episode.episode, title: episode.title } : null,
      at: Date.now()
    };
    persist('lp:progress', state.progress);
  };

  const renderTracks = (hls) => {
    const box = $('#player-tracks');
    if (!box) return;
    box.innerHTML = '';
    if (!hls) return;

    const audioTracks = Array.isArray(hls.audioTracks) ? hls.audioTracks : [];
    const textTracks = Array.isArray(hls.subtitleTracks) ? hls.subtitleTracks : [];

    if (audioTracks.length > 1) {
      const preferred = String(state.prefs.audio || 'pt-BR').toLowerCase();
      let best = audioTracks.findIndex((track) => String(track.lang || '').toLowerCase().startsWith(preferred.slice(0, 2)));
      if (best < 0) best = audioTracks.findIndex((track) => /port|brasil|pt-br/i.test(`${track.lang || ''} ${track.name || ''}`));
      if (best >= 0) hls.audioTrack = best;
      const select = document.createElement('select');
      select.className = 'player-select';
      select.setAttribute('aria-label', 'Faixa de áudio');
      select.innerHTML = audioTracks
        .map((track, index) => `<option value="${index}" ${index === (hls.audioTrack || 0) ? 'selected' : ''}>${esc(track.name || track.lang || `Áudio ${index + 1}`)}</option>`)
        .join('');
      select.addEventListener('change', () => {
        hls.audioTrack = Number(select.value);
      });
      box.appendChild(select);
    }

    if (textTracks.length) {
      const preferred = state.prefs.subtitle && state.prefs.subtitle !== 'auto' ? String(state.prefs.subtitle).slice(0, 2) : null;
      let best = preferred
        ? textTracks.findIndex((track) => String(track.lang || '').toLowerCase().startsWith(preferred))
        : -1;
      if (best >= 0) {
        hls.subtitleTrack = best;
        hls.subtitleDisplay = true;
      }
      const select = document.createElement('select');
      select.className = 'player-select';
      select.setAttribute('aria-label', 'Legenda');
      select.innerHTML = `<option value="-1" ${best < 0 ? 'selected' : ''}>Legenda off</option>${textTracks
        .map((track, index) => `<option value="${index}" ${index === best ? 'selected' : ''}>${esc(track.name || track.lang || `Legenda ${index + 1}`)}</option>`)
        .join('')}`;
      select.addEventListener('change', () => {
        const value = Number(select.value);
        hls.subtitleTrack = value;
        hls.subtitleDisplay = value >= 0;
      });
      box.appendChild(select);
    }
  };

  const startSource = (sourceUrl, startAt = 0, container = sourceContainer) => {
    state.hls?.destroy();
    state.hls = null;
    $('#player-tracks').innerHTML = '';

    const built = buildUrl(sourceUrl, container || episode?.container || item.container);
    const isHls = /\.m3u8(\?|$)/i.test(sourceUrl) || container === 'm3u8' || episode?.container === 'm3u8';

    video.addEventListener(
      'loadedmetadata',
      () => {
        if (startAt > 0 && startAt < video.duration - 10) video.currentTime = startAt;
      },
      { once: true }
    );

    try {
      if (isHls) {
        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = built;
        } else if (window.Hls && window.Hls.isSupported()) {
          const hls = new window.Hls({ maxBufferLength: 40, backBufferLength: 60, enableWorker: true });
          hls.loadSource(built);
          hls.attachMedia(video);
          hls.on(window.Hls.Events.MANIFEST_PARSED, () => renderTracks(hls));
          hls.on(window.Hls.Events.ERROR, (_event, data) => {
            if (!data.fatal) return;
            if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
              return;
            }
            showError(`Stream HLS indisponível (${data.details || 'erro'}).`);
          });
          state.hls = hls;
        } else {
          throw new Error('Este navegador não reproduz HLS');
        }
      } else {
        video.src = built;
      }
    } catch (err) {
      showError(err.message);
    }

    video.play().catch(() => startButton.classList.add('show'));
  };

  let lastSave = 0;
  video.addEventListener('timeupdate', () => {
    const now = Date.now();
    if (now - lastSave > 4000) {
      lastSave = now;
      saveProgress();
    }
  });
  video.addEventListener('pause', saveProgress);
  video.addEventListener('ended', () => {
    markWatched();
    if (next) openPlayer(item, next);
  });
  video.addEventListener('error', () => {
    if (!video.currentSrc) return;
    if (state.hls) return;
    showError('A fonte recusou a reprodução ou o formato não é suportado pelo navegador.');
  });

  $('#player-source')?.addEventListener('change', (event) => {
    const version = versions[Number(event.target.value)];
    if (!version) return;

    const at = video.currentTime || 0;
    source = version.url;
    sourceContainer = version.container || sourceContainer;
    if (version.lang) savePrefs({ audio: version.lang });
    if (episode) {
      episode.url = version.url;
      episode.container = version.container || episode.container;
      episode.audio = version.mode || version.audio || null;
    } else {
      item.selected = version;
    }
    startSource(version.url, at, sourceContainer);
  });

  $('#player-close').addEventListener('click', closePlayer);
  $('#player-next')?.addEventListener('click', () => openPlayer(item, next));
  startButton.addEventListener('click', () => {
    startButton.classList.remove('show');
    video.play().catch(() => showError('O navegador bloqueou a reprodução automática.'));
  });
  document.addEventListener('keydown', onPlayerKey);

  startSource(source, resumeAt);
}

function onPlayerKey(event) {
  if (event.key === 'Escape') closePlayer();
}

function closePlayer() {
  savePlayerSnapshot();
  state.hls?.destroy();
  state.hls = null;
  const root = $('#player-root');
  if (root) root.innerHTML = '';
  document.removeEventListener('keydown', onPlayerKey);
  state.playerItem = null;
  state.playerEpisode = null;
}

function savePlayerSnapshot() {
  const video = $('#player-video');
  const item = state.playerItem;
  if (!video || !item || item.kind === 'canal') return;
  if (!video.duration || Number.isNaN(video.duration) || video.currentTime < 10) return;
  state.progress[item.id] = {
    id: item.id,
    title: item.title,
    poster: state.playerEpisode?.poster || item.poster || null,
    kind: item.kind,
    t: video.currentTime,
    d: video.duration,
    ep: state.playerEpisode
      ? { season: state.playerEpisode.season, episode: state.playerEpisode.episode, title: state.playerEpisode.title }
      : null,
    at: Date.now()
  };
  persist('lp:progress', state.progress);
}

/* ── resume ──────────────────────────────────────────────── */
async function resumeItem(id) {
  const entry = state.progress[id];
  if (!entry) return;
  let item;
  try {
    ({ item } = await api(`/api/item/${encodeURIComponent(id)}`));
  } catch {
    toast('Esta fonte não está mais disponível');
    return;
  }
  let episode = null;
  if (entry.ep && Array.isArray(item.episodes)) {
    episode = item.episodes.find((ep) => ep.season === entry.ep.season && ep.episode === entry.ep.episode) || null;
  }
  openPlayer(item, episode);
}

async function playById(id) {
  try {
    const { item } = await api(`/api/item/${encodeURIComponent(id)}`);
    if (item.episodes?.length) openPlayer(item, item.episodes[0]);
    else openPlayer(item);
  } catch (err) {
    toast(err.message);
  }
}

/* ── sources ─────────────────────────────────────────────── */
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function catalogStatsHTML(stats, job, build) {
  const s = stats || {};
  const kinds = s.kinds || {};
  const active = job && (job.state === 'refreshing' || job.state === 'building');
  const stateLabel = active
    ? 'Atualizando'
    : job?.state === 'error' || build?.state === 'error'
      ? 'Erro'
      : 'Publicado';
  const message = active
    ? job.message || 'Sincronizando catálogo'
    : build?.state === 'done' && build.media
      ? `${fmtNumber(build.media)} títulos · ${fmtNumber(build.sources)} fontes · ${build.duplicates != null ? fmtNumber(build.duplicates) : '0'} duplicatas unificadas`
      : 'Catálogo unificado pronto';
  const cards = [
    ['Filmes únicos', kinds.filme],
    ['Séries únicas', kinds.serie],
    ['Animes', kinds.anime],
    ['Doramas', kinds.dorama],
    ['Canais ao vivo', kinds.canal],
    ['Títulos únicos', s.media],
    ['Fontes de reprodução', s.sources],
    ['Duplicatas unificadas', s.duplicates],
    ['Identificados (TMDB/IMDb)', s.withTmdb],
    ['Aguardando identificação', s.pendingIdentity],
    ...(s.removed ? [['Removidos sem PT-BR', s.removed]] : []),
    ...(s.droppedSources ? [['Versões em outros idiomas descartadas', s.droppedSources]] : []),
    ['Temporadas mapeadas', s.seasons],
    ['Episódios mapeados', s.episodes]
  ];
  return `<section class="panel catalog-panel">
    <div class="cat-head">
      <div>
        <h2>Catálogo unificado</h2>
        <p class="hint">Um registro por título. Idiomas, qualidades e provedores ficam como fontes de reprodução.</p>
      </div>
      <span class="cat-state ${active ? 'busy' : job?.state === 'error' || build?.state === 'error' ? 'err' : 'ok'}">${stateLabel}</span>
    </div>
    <div class="cat-grid">
      ${cards.map(([label, value]) => `<div class="cat-card"><strong>${value == null ? '—' : fmtNumber(value)}</strong><span>${label}</span></div>`).join('')}
    </div>
    <div class="cat-build ${active ? 'busy' : job?.state === 'error' || build?.state === 'error' ? 'err' : ''}">
      <span class="cat-dot"></span>
      <span id="catalog-message">${esc(message)}</span>
    </div>
  </section>`;
}

function fmtNumber(value) {
  return Number(value || 0).toLocaleString('pt-BR');
}

async function waitCatalogJob(onUpdate) {
  for (let attempt = 0; attempt < 300; attempt++) {
    await delay(1500);
    const data = await api('/api/catalog/status');
    if (onUpdate) onUpdate(data);
    const stateName = data.job?.state || 'idle';
    if (stateName === 'done' || stateName === 'error') return data;
    if (stateName === 'idle' && (data.build?.state === 'done' || data.build?.state === 'error')) return data;
  }
  throw new Error('A sincronização continua em segundo plano');
}

async function renderSources() {
  const view = $('#view');
  view.innerHTML = `<header class="page-head"><h1>Fontes</h1><p>O AnimeFire já vem conectado. Adicione seu provedor para trazer filmes dublados, doramas e o resto do catálogo.</p></header>
    <div id="sources-body"><div class="skeleton" style="height:240px;border-radius:18px"></div></div>`;

  let sources = [];
  let jobInfo = null;
  try {
    const [sourcesData, statusData] = await Promise.all([
      api('/api/sources'),
      api('/api/catalog/status').catch(() => null)
    ]);
    sources = sourcesData.sources || [];
    jobInfo = statusData;
  } catch (err) {
    $('#sources-body').innerHTML = `<div class="empty"><h3>Erro</h3><p>${esc(err.message)}</p></div>`;
    return;
  }

  const snap = () => jobInfo;
  const updateCatalogBox = (data) => {
    if (data) jobInfo = data;
    const box = $('#catalog-box');
    if (box) box.innerHTML = catalogStatsHTML(snap()?.stats, snap()?.job, snap()?.build);
  };
  const runSync = async (request, button, busyLabel) => {
    const original = button?.textContent;
    if (button) {
      button.disabled = true;
      button.textContent = busyLabel || 'Sincronizando...';
    }
    try {
      const started = await request();
      if (started?.state) updateCatalogBox({ ...(jobInfo || {}), job: started });
      else updateCatalogBox();
      let result = null;
      const first = await api('/api/catalog/status').catch(() => null);
      if (first) {
        updateCatalogBox(first);
        if (first.job?.state === 'refreshing' || first.job?.state === 'building') {
          result = await waitCatalogJob(updateCatalogBox);
        } else if (first.job?.state === 'error' || first.build?.state === 'error') {
          result = first;
        }
      }
      if (result?.job?.state === 'error' || result?.build?.state === 'error') {
        throw new Error(result.job?.message || result.build?.message || 'Falha ao atualizar o catálogo');
      }
      toast('Catálogo atualizado');
      await reloadHome();
      await renderSources();
    } catch (err) {
      toast(err.message);
      if (button) {
        button.disabled = false;
        button.textContent = original;
      }
    }
  };

  const list = sources.length
    ? sources
        .map(
          (source) => `<div class="source-card" data-source="${esc(source.id)}">
            <div class="sc-top">
              <b>${esc(source.name)}</b>
              <span class="type">${source.type === 'animefire' ? 'ANIMEFIRE' : source.type === 'xtream' ? 'XTREAM' : 'M3U'}</span>
            </div>
            <div class="sc-meta">
              ${source.count || 0} itens${source.builtin ? ' · fonte padrão' : ''}${source.portuguese ? ' · PT' : ''}${source.at ? ` · atualizado ${new Date(source.at).toLocaleString('pt-BR')}` : ''}
            </div>
            ${source.error ? `<div class="sc-err">${esc(source.error)}${source.stale ? ' (usando cache anterior)' : ''}</div>` : ''}
            <div class="sc-actions">
              <button data-refresh="${esc(source.id)}">Atualizar</button>
              ${source.builtin ? '' : `<button class="del" data-remove="${esc(source.id)}">Remover</button>`}
            </div>
          </div>`
        )
        .join('')
    : '<p class="hint">Nenhuma fonte conectada.</p>';

  $('#sources-body').innerHTML = `<div id="catalog-box">${catalogStatsHTML(jobInfo?.stats, jobInfo?.job, jobInfo?.build)}</div>
  <div class="sources-wrap">
    <div class="panel">
      <h2>Adicionar catálogo</h2>
      <p class="hint">Link M3U, painel Xtream ou o texto da lista. Nada de painel de administração: é só conectar e assistir.</p>
      <div class="tabs">
        <button data-tab="m3u" class="${state.sourceTab === 'm3u' ? 'active' : ''}">Link M3U</button>
        <button data-tab="xtream" class="${state.sourceTab === 'xtream' ? 'active' : ''}">Xtream</button>
        <button data-tab="paste" class="${state.sourceTab === 'paste' ? 'active' : ''}">Colar lista</button>
      </div>
      <form id="source-form">
        <div class="field"><label>Nome</label><input name="name" placeholder="Meu provedor" autocomplete="off"></div>
        <label class="check"><input type="checkbox" name="portuguese" checked> Conteúdo em português (áudio ou legenda PT)</label>

        <div data-panel="m3u" ${state.sourceTab === 'm3u' ? '' : 'hidden'}>
          <div class="field"><label>URL da lista</label><input name="url" placeholder="http://servidor:8080/get.php?username=...&type=m3u_plus&output=m3u8" autocomplete="off"></div>
          <label class="check"><input type="checkbox" name="liveOnly"> Esta lista tem só canais ao vivo</label>
        </div>

        <div data-panel="xtream" ${state.sourceTab === 'xtream' ? '' : 'hidden'}>
          <div class="field"><label>Host do painel</label><input name="host" placeholder="http://servidor:8080" autocomplete="off"></div>
          <div class="field"><label>Usuário</label><input name="username" autocomplete="off"></div>
          <div class="field"><label>Senha</label><input name="password" type="password" autocomplete="off"></div>
        </div>

        <div data-panel="paste" ${state.sourceTab === 'paste' ? '' : 'hidden'}>
          <div class="field"><label>Conteúdo da lista</label><textarea name="content" placeholder="#EXTM3U&#10;#EXTINF:-1 group-title=&quot;Animes Legendados&quot;,One Piece S01E01&#10;http://..."></textarea></div>
        </div>

        <div id="source-error" class="sc-err" style="display:none;margin-bottom:12px"></div>
        <button class="btn primary block" type="submit" id="source-submit">Conectar fonte</button>
      </form>
      <div class="note">Seu provedor precisa permitir acesso pelo navegador. O portal copia o catálogo e reproduz os streams pelo próprio servidor, então links com proteção de referência também funcionam.</div>
    </div>

    <div class="panel">
      <h2>Suas fontes</h2>
      <p class="hint">Cada fonte é lida uma vez e mantida em cache para abrir rápido.</p>
      <div class="source-list">${list}</div>
      <button class="btn ghost small block" id="refresh-all" style="margin-top:14px">Sincronizar tudo</button>
    </div>
  </div>`;

  const form = $('#source-form');
  $$('.tabs button').forEach((button) => {
    button.addEventListener('click', () => {
      state.sourceTab = button.dataset.tab;
      $$('.tabs button').forEach((other) => other.classList.toggle('active', other === button));
      $$('[data-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.panel !== state.sourceTab;
      });
    });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('#source-submit');
    const errorBox = $('#source-error');
    errorBox.style.display = 'none';
    button.disabled = true;
    button.textContent = 'Conectando...';

    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const portuguese = data.get('portuguese') === 'on';
    let body;

    if (state.sourceTab === 'xtream') {
      body = {
        type: 'xtream',
        name,
        host: data.get('host'),
        username: data.get('username'),
        password: data.get('password'),
        portuguese
      };
    } else if (state.sourceTab === 'paste') {
      body = { type: 'm3u', name, content: data.get('content'), portuguese };
    } else {
      body = { type: 'm3u', name, url: data.get('url'), liveOnly: data.get('liveOnly') === 'on', portuguese };
    }

    try {
      const result = await api('/api/sources', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
      toast(`Fonte conectada: ${result.count} itens`);
      const first = await api('/api/catalog/status').catch(() => null);
      if (first) updateCatalogBox(first);
      if (first && ['refreshing', 'building'].includes(first.job?.state)) {
        await waitCatalogJob(updateCatalogBox).catch(() => null);
      }
      await reloadHome();
      await renderSources();
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.style.display = 'block';
      button.disabled = false;
      button.textContent = 'Conectar fonte';
    }
  });

  $$('[data-refresh]').forEach((button) => {
    button.addEventListener('click', () => {
      runSync(
        () => api(`/api/sources/${encodeURIComponent(button.dataset.refresh)}/refresh`, { method: 'POST' }),
        button,
        'Atualizando...'
      );
    });
  });

  $$('[data-remove]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!confirm('Remover esta fonte e os itens dela do catálogo?')) return;
      try {
        await api(`/api/sources/${encodeURIComponent(button.dataset.remove)}`, { method: 'DELETE' });
        toast('Fonte removida');
        await reloadHome();
        await renderSources();
      } catch (err) {
        toast(err.message);
      }
    });
  });

  $('#refresh-all')?.addEventListener('click', (event) => {
    runSync(() => api('/api/refresh', { method: 'POST' }), event.currentTarget, 'Sincronizando...');
  });
}

/* ── routing ─────────────────────────────────────────────── */
function markNav(name) {
  $$('.nav-link').forEach((link) => link.classList.toggle('active', link.dataset.view === name));
}

function navigate(section, audio, service) {
  state.pendingAudio = audio || null;
  const hash = service ? `#/servico/${service}` : `#/${section}`;
  if (location.hash === hash) {
    route();
  } else {
    location.hash = hash;
  }
}

function route() {
  const token = ++viewToken;
  const raw = (location.hash || '#/home').replace(/^#\/?/, '');
  const name = raw.split('?')[0] || 'home';
  state.view = name;
  markNav(name);
  closeSidebar();
  window.scrollTo({ top: 0, behavior: 'instant' });

  if (name === 'home') return renderHome();
  if (name === 'lista') return renderList();
  if (name === 'preferencias') return renderPreferences();
  if (name === 'fontes') {
    if (state.session?.role !== 'admin') {
      location.hash = '#/home';
      return;
    }
    return renderSources();
  }
  if (name === 'busca') return renderSearch(token);

  if (name.startsWith('servico/')) {
    state.section.audio = 'all';
    state.section.sort = 'recent';
    state.section.year = 'all';
    state.section.kind = 'all';
    state.section.service = 'all';
    return renderServiceView(decodeURIComponent(name.split('/')[1] || ''), token);
  }

  if (SECTIONS[name]) {
    if (name === 'adulto' && state.session?.role !== 'admin' && !state.session?.adult) {
      location.hash = '#/home';
      return;
    }
    state.section.audio = state.pendingAudio || 'all';
    state.pendingAudio = null;
    state.section.sort = 'recent';
    state.section.year = 'all';
    state.section.service = 'all';
    state.section.kind = 'all';
    if (name === 'adulto') state.section.adultGenre = 'all';
    return renderSection(name, token);
  }

  location.hash = '#/home';
}

/* ── chrome ──────────────────────────────────────────────── */
async function reloadHome() {
  try {
    state.home = await api('/api/home');
    updateChrome();
  } catch (err) {
    toast(err.message);
  }
}

function updateChrome() {
  const home = state.home;
  if (!home) return;
  const badge = $('#source-badge');
  if (badge) badge.textContent = `${home.counts.all.toLocaleString('pt-BR')} itens`;
  const side = $('#side-count');
  if (side) side.textContent = home.counts.all.toLocaleString('pt-BR');

  $$('[data-count]').forEach((el) => {
    const key = el.dataset.count;
    if (key === 'fav') return;
    const value = home.counts[key] || 0;
    el.textContent = value ? String(value) : '';
  });

  $$('.nav-link[data-view]').forEach((link) => {
    const view = link.dataset.view;
    if (view === 'fontes') {
      link.style.display = state.session?.role === 'admin' ? '' : 'none';
      return;
    }
    if (['anime', 'filme', 'dorama', 'serie', 'canal', 'adulto'].includes(view)) {
      if (view === 'adulto' && state.session?.role !== 'admin' && !state.session?.adult) {
        link.style.display = 'none';
        return;
      }
      const count = home.counts[view] || 0;
      link.style.display = count ? '' : 'none';
    }
  });

  updateFavCount();
}

/* ── sidebar / global events ─────────────────────────────── */
function openSidebar() {
  $('#sidebar')?.classList.add('open');
  $('#scrim')?.classList.add('show');
}
function closeSidebar() {
  $('#sidebar')?.classList.remove('open');
  $('#scrim')?.classList.remove('show');
}

function bindGlobal() {
  document.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (target instanceof HTMLImageElement) target.remove();
    },
    true
  );

  $('#menu-btn')?.addEventListener('click', openSidebar);
  $('#scrim')?.addEventListener('click', closeSidebar);

  $('#logout-btn')?.addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      /* sai localmente mesmo assim */
    }
    location.replace('/entrar');
  });

  const search = $('#search');
  const searchHint = () => {
    if (search) search.placeholder = window.innerWidth <= 560 ? 'Buscar...' : 'Buscar anime, filme, dorama...';
  };
  searchHint();
  window.addEventListener('resize', searchHint, { passive: true });

  let timer = null;
  search?.addEventListener('input', () => {
    state.search = search.value;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (location.hash !== '#/busca') location.hash = '#/busca';
      else route();
    }, 320);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === '/' && document.activeElement !== search && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
      event.preventDefault();
      search?.focus();
    }
    if (event.key === 'Escape') {
      if ($('#player')) return closePlayer();
      const modal = $('#modal');
      if (modal) modal.remove();
    }
  });

  $('#view').addEventListener('click', (event) => {
    const resume = event.target.closest('[data-resume]');
    if (resume) return resumeItem(resume.dataset.resume);

    const play = event.target.closest('[data-play]');
    if (play) return playById(play.dataset.play);

    const detail = event.target.closest('[data-detail]');
    if (detail) return openDetail(detail.dataset.detail);

    const rowMore = event.target.closest('.row-more');
    if (rowMore) {
      const target = ROW_TARGET[rowMore.dataset.row] || ['home', 'all'];
      return navigate(target[0], target[1], target[2]);
    }

    const serviceChip = event.target.closest('[data-service]');
    if (serviceChip) {
      state.section.service = serviceChip.dataset.service;
      return rerenderSection();
    }

    const kindChip = event.target.closest('[data-kind]');
    if (kindChip) {
      state.section.kind = kindChip.dataset.kind;
      return rerenderSection();
    }

    const chip = event.target.closest('[data-audio]');
    if (chip) {
      state.section.audio = chip.dataset.audio;
      return rerenderSection();
    }

    const cardEl = event.target.closest('.card[data-id]');
    if (cardEl) return openDetail(cardEl.dataset.id);
  });
}

/* ── boot ────────────────────────────────────────────────── */
async function loadSession() {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (res.status === 401) {
      location.replace('/entrar');
      return false;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Não foi possível validar sua sessão');
    if (!data.session) {
      location.replace('/entrar');
      return false;
    }
    state.session = data.session;
    return true;
  } catch (err) {
    toast(err.message || 'Sem conexão com o servidor');
    return false;
  }
}

function applySession() {
  const s = state.session;
  if (!s) return;

  const box = $('#account-box');
  if (box) box.hidden = false;

  const name = s.username || s.email || 'Conta';
  const nameEl = $('#account-name');
  if (nameEl) nameEl.textContent = name;
  const avatar = $('#account-avatar');
  if (avatar) avatar.textContent = name.slice(0, 1).toUpperCase();

  const plan = $('#account-plan');
  if (plan) {
    if (s.role === 'admin') {
      plan.textContent = 'Administrador';
    } else {
      const days =
        s.daysLeft == null
          ? 'sem prazo'
          : s.daysLeft <= 0
            ? 'expirado'
            : `${s.daysLeft} dia${s.daysLeft === 1 ? '' : 's'}`;
      plan.textContent = `${s.adult ? 'Com adulto' : 'Sem adulto'} · ${days}`;
    }
  }

  const chip = $('#account-chip');
  if (chip && s.role === 'admin') chip.setAttribute('href', '/painel');
  else chip?.removeAttribute('href');

  if (s.role !== 'admin') {
    const adultNav = $('#nav-adulto');
    if (adultNav) adultNav.style.display = 'none';
    const sourcesNav = $('#nav-fontes');
    if (sourcesNav) sourcesNav.style.display = 'none';
    const sideSource = $('#side-source');
    if (sideSource) sideSource.style.display = 'none';
  }
  const sidePanel = $('#side-panel');
  if (sidePanel) sidePanel.style.display = s.role === 'admin' ? '' : 'none';
}

async function boot() {
  bindGlobal();
  window.addEventListener('hashchange', route);

  if (!(await loadSession())) return;
  applySession();

  if (!location.hash) location.hash = '#/home';
  route();

  await reloadHome();
  route();
}

boot();
