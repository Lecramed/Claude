// Kleine TMDB-client met cache. Werkt met een v3 API-key of een v4 read-token.
window.TMDB = (() => {
  const BASE = 'https://api.themoviedb.org/3';
  const IMG = 'https://image.tmdb.org/t/p/';
  const CACHE_TTL = 60 * 60 * 1000; // 1 uur
  const mem = new Map();

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
  };

  let key = store.get('sw_key') || '';
  let demo = !!window.SW_PREVIEW || store.get('sw_demo') === '1';

  function setKey(k) { key = (k || '').trim(); store.set('sw_key', key || null); mem.clear(); setDemo(false); }
  function setDemo(on) { demo = !!on; store.set('sw_demo', on ? '1' : null); mem.clear(); }
  const hasAccess = () => demo || !!key;
  const isDemo = () => demo;
  const isToken = (k) => k.startsWith('eyJ');

  function cacheGet(url) {
    if (mem.has(url)) return mem.get(url);
    try {
      const raw = sessionStorage.getItem('sw:' + url);
      if (!raw) return null;
      const { t, d } = JSON.parse(raw);
      if (Date.now() - t > CACHE_TTL) return null;
      mem.set(url, Promise.resolve(d));
      return mem.get(url);
    } catch { return null; }
  }
  function cachePut(url, data) {
    try { sessionStorage.setItem('sw:' + url, JSON.stringify({ t: Date.now(), d: data })); } catch {}
  }

  async function get(path, params = {}, k = key, real = false) {
    if (demo && !real) return window.DEMO.get(path, params);
    const qs = new URLSearchParams();
    for (const [p, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(p, v);
    const headers = { accept: 'application/json' };
    if (isToken(k)) headers.Authorization = 'Bearer ' + k; else qs.set('api_key', k);
    const url = `${BASE}${path}?${qs}`;
    const cacheKey = url.replace(/api_key=[^&]+/, '');
    const hit = cacheGet(cacheKey);
    if (hit) return hit;
    const p = fetch(url, { headers }).then(async r => {
      if (!r.ok) {
        const err = new Error(r.status === 401 ? 'Ongeldige TMDB-sleutel' : `TMDB-fout ${r.status}`);
        err.status = r.status;
        throw err;
      }
      const d = await r.json();
      cachePut(cacheKey, d);
      return d;
    });
    mem.set(cacheKey, p);
    p.catch(() => mem.delete(cacheKey));
    return p;
  }

  async function verify(k) { await get('/configuration', {}, k, true); }

  function img(path, size = 'w342') {
    if (!path) return '';
    if (path.startsWith('data:') || path.startsWith('http')) return path;
    return IMG + size + path;
  }

  // ---- Helpers op domeinniveau ----
  const iso = (d) => d.toISOString().slice(0, 10);
  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };

  const norm = (r, type) => ({
    id: r.id,
    type: type || r.media_type,
    title: r.title || r.name || '',
    original: r.original_title || r.original_name || '',
    date: r.release_date || r.first_air_date || '',
    poster: r.poster_path,
    backdrop: r.backdrop_path,
    vote: r.vote_average || 0,
    votes: r.vote_count || 0,
    popularity: r.popularity || 0,
    overview: r.overview || '',
    genre_ids: r.genre_ids || [],
  });

  function providerParam(provider) { return provider.ids.join('|'); }

  // Top-titels op een dienst: meest populair (TMDB) binnen het abonnementsaanbod in NL.
  async function top(type, provider, page = 1) {
    const d = await get(`/discover/${type}`, {
      language: LANG, watch_region: REGION, page,
      with_watch_providers: providerParam(provider),
      with_watch_monetization_types: 'flatrate|ads',
      sort_by: 'popularity.desc',
      'vote_count.gte': type === 'movie' ? 20 : 10,
    });
    return d.results.map(r => norm(r, type));
  }

  // Nieuw: films die recent uitkwamen, series met recent uitgezonden afleveringen.
  async function fresh(type, provider, page = 1) {
    const params = {
      language: LANG, watch_region: REGION, page,
      with_watch_providers: providerParam(provider),
      with_watch_monetization_types: 'flatrate|ads',
      sort_by: 'popularity.desc',
    };
    if (type === 'movie') {
      params['primary_release_date.gte'] = iso(daysAgo(150));
      params['primary_release_date.lte'] = iso(new Date());
    } else {
      params['air_date.gte'] = iso(daysAgo(30));
      params['air_date.lte'] = iso(new Date());
    }
    const d = await get(`/discover/${type}`, params);
    return { items: d.results.map(r => norm(r, type)), totalPages: d.total_pages || 1 };
  }

  async function search(query, page = 1) {
    const d = await get('/search/multi', { query, language: LANG, include_adult: 'false', region: REGION, page });
    return {
      items: d.results.filter(r => r.media_type === 'movie' || r.media_type === 'tv').map(r => norm(r)),
      totalPages: d.total_pages || 1,
    };
  }

  // Zoek één titel (bijv. uit een officiële top 10) op naam en type.
  async function find(title, type) {
    const d = await get(`/search/${type}`, { query: title, language: LANG, include_adult: 'false' });
    const res = (d.results || []).map(r => norm(r, type));
    const n = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
    return res.find(r => n(r.title) === n(title) || n(r.original) === n(title)) || res[0] || null;
  }

  // Welke van onze diensten hebben deze titel in NL?
  async function availability(type, id) {
    const d = await get(`/${type}/${id}/watch/providers`);
    return parseProviders(d);
  }

  function parseProviders(d) {
    const nl = (d && d.results && d.results[REGION]) || {};
    const offers = [...(nl.flatrate || []), ...(nl.ads || []), ...(nl.free || [])];
    const keys = new Set();
    offers.forEach(o => { const p = providerById(o.provider_id); if (p) keys.add(p.key); });
    return { ours: PROVIDERS.filter(p => keys.has(p.key)), link: nl.link || '' };
  }

  async function details(type, id) {
    const d = await get(`/${type}/${id}`, {
      language: LANG,
      append_to_response: 'videos,watch/providers,credits',
      include_video_language: 'nl,en,null',
    });
    if (!d.overview) {
      try { const en = await get(`/${type}/${id}`, { language: 'en-US' }); d.overview = en.overview; d.overviewLang = 'en'; } catch {}
    }
    return d;
  }

  let genreMap = null;
  async function genres() {
    if (genreMap) return genreMap;
    const [m, t] = await Promise.all([
      get('/genre/movie/list', { language: LANG }),
      get('/genre/tv/list', { language: LANG }),
    ]);
    genreMap = {};
    [...m.genres, ...t.genres].forEach(g => genreMap[g.id] = g.name);
    return genreMap;
  }

  return { setKey, setDemo, hasAccess, isDemo, verify, img, top, fresh, search, find, availability, parseProviders, details, genres };
})();
