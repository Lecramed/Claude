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
  let omdbKey = store.get('sw_omdb') || '';

  function setKey(k) { key = (k || '').trim(); store.set('sw_key', key || null); mem.clear(); }
  const hasAccess = () => !!key;
  const hasKey = () => !!key;
  const hasOmdb = () => !!omdbKey;
  function setOmdb(k) { omdbKey = (k || '').trim(); store.set('sw_omdb', omdbKey || null); }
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

  async function get(path, params = {}, k = key) {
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

  async function verify(k) { await get('/configuration', {}, k); }

  function img(path, size = 'w342') {
    if (!path) return '';
    if (path.startsWith('data:') || path.startsWith('http')) return path;
    return IMG + size + path;
  }

  // ---- Helpers op domeinniveau ----
  const iso = (d) => d.toISOString().slice(0, 10);
  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };

  // Originele titel tonen, behalve bij talen in een ander schrift (Japans, Koreaans, …): dan de vertaalde titel.
  const NON_LATIN = new Set(['ja', 'ko', 'zh', 'cn', 'th', 'ru', 'uk', 'bg', 'sr', 'mk', 'ar', 'he', 'hi', 'ta', 'te', 'ml', 'kn', 'bn', 'mr', 'ur', 'fa', 'el', 'ka', 'hy', 'km', 'my', 'am', 'pa', 'gu', 'si']);
  function displayTitle(r) {
    const local = r.title || r.name || '';
    const orig = r.original_title || r.original_name || '';
    return orig && !NON_LATIN.has(r.original_language) ? orig : local;
  }

  const norm = (r, type) => ({
    id: r.id,
    type: type || r.media_type,
    title: displayTitle(r),
    local: r.title || r.name || '',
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
    return d.results.filter(r => r.poster_path).map(r => norm(r, type));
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
    return { items: d.results.filter(r => r.poster_path).map(r => norm(r, type)), totalPages: d.total_pages || 1 };
  }

  async function search(query, page = 1) {
    const d = await get('/search/multi', { query, language: LANG, include_adult: 'false', region: REGION, page });
    return {
      items: d.results.filter(r => (r.media_type === 'movie' || r.media_type === 'tv') && r.poster_path).map(r => norm(r)),
      totalPages: d.total_pages || 1,
    };
  }

  // Zoek één titel (bijv. uit een officiële top 10) op naam en type.
  async function find(title, type) {
    const d = await get(`/search/${type}`, { query: title, language: LANG, include_adult: 'false' });
    const res = (d.results || []).filter(r => r.poster_path).map(r => norm(r, type));
    const n = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
    return res.find(r => n(r.title) === n(title) || n(r.local) === n(title) || n(r.original) === n(title)) || res[0] || null;
  }

  // Zoek een titel op via het IMDb-ID (nauwkeuriger dan op naam).
  async function findImdb(imdbId, type) {
    const d = await get(`/find/${imdbId}`, { external_source: 'imdb_id', language: LANG });
    const r = ((type === 'movie' ? d.movie_results : d.tv_results) || []).find(x => x.poster_path);
    return r ? norm(r, type) : null;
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
      append_to_response: 'videos,watch/providers,credits,external_ids',
      include_video_language: 'nl,en,null',
    });
    if (!d.overview) {
      try { const en = await get(`/${type}/${id}`, { language: 'en-US' }); d.overview = en.overview; d.overviewLang = 'en'; } catch {}
    }
    return d;
  }

  // IMDb-score via OMDb (optioneel, eigen gratis sleutel).
  const omdbCache = new Map();
  async function omdbFetch(imdbId, k) {
    const r = await fetch(`https://www.omdbapi.com/?i=${encodeURIComponent(imdbId)}&apikey=${encodeURIComponent(k)}`);
    const d = await r.json();
    if (d.Response === 'False') { const e = new Error(d.Error || 'OMDb-fout'); e.status = /key/i.test(d.Error || '') ? 401 : 404; throw e; }
    return d;
  }
  function imdb(imdbId) {
    if (!omdbKey || !imdbId) return Promise.resolve(null);
    if (!omdbCache.has(imdbId)) {
      const cached = (() => { try { return JSON.parse(sessionStorage.getItem('sw:omdb:' + imdbId)); } catch { return null; } })();
      const p = cached ? Promise.resolve(cached) : omdbFetch(imdbId, omdbKey).then(d => {
        const out = {
          rating: d.imdbRating !== 'N/A' ? d.imdbRating : '',
          votes: d.imdbVotes !== 'N/A' ? d.imdbVotes : '',
          meta: d.Metascore !== 'N/A' ? d.Metascore : '',
          rt: ((d.Ratings || []).find(x => x.Source === 'Rotten Tomatoes') || {}).Value || '',
          awards: d.Awards !== 'N/A' ? d.Awards : '',
        };
        try { sessionStorage.setItem('sw:omdb:' + imdbId, JSON.stringify(out)); } catch {}
        return out;
      });
      omdbCache.set(imdbId, p);
      p.catch(() => omdbCache.delete(imdbId));
    }
    return omdbCache.get(imdbId);
  }
  const verifyOmdb = (k) => omdbFetch('tt0111161', k);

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

  return { setKey, setOmdb, hasAccess, hasKey, hasOmdb, verify, verifyOmdb, imdb, displayTitle, img, top, fresh, search, find, findImdb, availability, parseProviders, details, genres };
})();
