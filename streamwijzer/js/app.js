(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const main = $('#main');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const year = (d) => (d || '').slice(0, 4);

  const state = { provider: 'all', type: 'all', query: '', onlyOurs: true };
  let renderToken = 0;

  // Openbare top 10-lijsten, opgehaald door scripts/fetch-top10.mjs.
  let official = null;
  const officialReady = fetch('data/top10.json', { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : null)).then(d => { official = d; }).catch(() => {});

  // ---------- Favorieten (alleen in deze browser) ----------
  const FAV_KEY = 'sw_favs';
  // Sleutel: bij voorkeur het IMDb-nummer, zodat een favoriet met en zonder TMDB-sleutel dezelfde blijft.
  const favKey = (it) => it.favKey || `${it.type}:${it.id}`;
  const entryKey = (e, type) => e.imdb ? `imdb:${e.imdb}` : `t:${type || e.type}:${String(e.title).toLowerCase()}`;
  // Item uit een openbare lijst, met alles wat we nodig hebben om het later als favoriet te tonen.
  function entryItem(e, type) {
    const it = { favKey: entryKey(e, type), id: null, type: type || e.type, title: e.title, date: e.year || '',
      image: e.image || '', imdb: e.imdb || '', imdbRating: e.imdbRating ?? null, trailer: e.trailer || '', url: e.url || '' };
    registry.set(it.favKey, it);
    return it;
  }
  let favs = (() => { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { return []; } })();
  const favSet = () => new Set(favs.map(f => f.key));
  const isFav = (it) => favs.some(f => f.key === favKey(it));
  function saveFavs() { try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch {} }
  function toggleFav(it) {
    const k = favKey(it);
    if (favs.some(f => f.key === k)) favs = favs.filter(f => f.key !== k);
    else favs.unshift({ key: k, id: typeof it.id === 'number' ? it.id : null, type: it.type, title: it.title, poster: it.poster || '', date: it.date || '', vote: it.vote || 0,
      image: it.image || '', imdb: it.imdb || '', imdbRating: it.imdbRating ?? null, trailer: it.trailer || '', url: it.url || '', added: Date.now() });
    saveFavs();
    const on = isFav(it);
    document.querySelectorAll(`[data-fav="${CSS.escape(k)}"]`).forEach(b => {
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
      b.title = on ? 'Verwijder uit favorieten' : 'Zet bij favorieten';
      if (b.classList.contains('fav-lg')) b.innerHTML = favLabel(on);
    });
    if (TMDB.hasAccess()) refreshFavSection();
    else { const sec = document.getElementById('favs'); if (sec) sec.outerHTML = noKeyFavs(); }
  }
  const favLabel = (on) => on ? '♥ In favorieten' : '♡ Favoriet';
  const registry = new Map(); // key → item, voor de hartjes op kaarten
  const heartBtn = (it) => {
    const on = isFav(it);
    return `<button class="fav-inline${on ? ' on' : ''}" data-fav="${esc(favKey(it))}" aria-pressed="${on}" title="${on ? 'Verwijder uit favorieten' : 'Zet bij favorieten'}" aria-label="Favoriet: ${esc(it.title)}">♥</button>`;
  };

  // ---------- URL-state ----------
  function readHash() {
    const h = new URLSearchParams(location.hash.slice(1));
    state.provider = providerByKey(h.get('p')) ? h.get('p') : 'all';
    state.type = ['movie', 'tv'].includes(h.get('t')) ? h.get('t') : 'all';
    state.query = h.get('q') || '';
  }
  function writeHash() {
    if (window.SW_PREVIEW) return;
    const h = new URLSearchParams();
    if (state.provider !== 'all') h.set('p', state.provider);
    if (state.type !== 'all') h.set('t', state.type);
    if (state.query) h.set('q', state.query);
    const s = h.toString();
    history.replaceState(null, '', s ? '#' + s : location.pathname + location.search);
  }

  // ---------- Filters ----------
  function renderChips() {
    const chips = [{ key: 'all', name: 'Alle diensten', color: '#f5f5f7' }, ...PROVIDERS];
    $('#providerChips').innerHTML = chips.map(p => `
      <button role="tab" class="chip${state.provider === p.key ? ' on' : ''}" data-p="${p.key}" style="--c:${p.color}" aria-selected="${state.provider === p.key}">
        ${p.key === 'all' ? '' : '<i></i>'}${esc(p.name)}
      </button>`).join('');
    document.querySelectorAll('#typeSeg button').forEach(b => b.classList.toggle('on', b.dataset.type === state.type));
  }

  $('#providerChips').addEventListener('click', e => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    state.provider = b.dataset.p; update();
  });
  $('#typeSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-type]'); if (!b) return;
    state.type = b.dataset.type; update();
  });
  $('[data-home]').addEventListener('click', e => {
    e.preventDefault(); state.provider = 'all'; state.type = 'all'; state.query = ''; $('#q').value = ''; update();
  });

  let searchTimer;
  $('#q').addEventListener('input', e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.query = e.target.value.trim(); update(); }, 350);
  });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); $('#q').focus(); }
  });

  function update() { writeHash(); renderChips(); render(); }

  // ---------- Kaarten ----------
  function badges(provs) {
    return `<span class="badges">${provs.map(p => `<b style="--c:${p.color}" title="${esc(p.name)}">${esc(p.short)}</b>`).join('')}</span>`;
  }
  function isNewSeason(it) {
    if (it.type !== 'tv' || !it.date) return false;
    return (Date.now() - new Date(it.date)) / 864e5 > 60;
  }

  function card(it, opts = {}) {
    const img = TMDB.img(it.poster);
    const tag = opts.fresh ? (isNewSeason(it) ? '<em class="tag">Nieuwe afl.</em>' : '<em class="tag">Nieuw</em>') : '';
    const sub = opts.sub ?? `${it.type === 'tv' ? 'Serie' : 'Film'}${year(it.date) ? ' · ' + year(it.date) : ''}${it.vote ? ` · <span class="star">★</span> ${it.vote.toFixed(1)}` : ''}`;
    const target = `data-id="${it.id}" data-type="${it.type}"`;
    registry.set(favKey(it), it);
    const on = isFav(it);
    const heart = `<button class="fav${on ? ' on' : ''}" data-fav="${esc(favKey(it))}" aria-pressed="${on}" title="${on ? 'Verwijder uit favorieten' : 'Zet bij favorieten'}" aria-label="Favoriet: ${esc(it.title)}">♥</button>`;
    const body = `
        <span class="poster">
          ${img ? `<img src="${img}" alt="" loading="lazy" decoding="async">` : `<span class="noimg">${esc(it.title)}</span>`}
          ${tag}
          ${opts.provs ? badges(opts.provs) : ''}
        </span>
        <span class="meta">
          <span class="t">${esc(it.title)}</span>
          <span class="s">${sub}</span>
        </span>`;
    const open = opts.href
      ? `<a class="open" href="${esc(opts.href)}" target="_blank" rel="noopener" title="${esc(it.title)} op ${esc(opts.hrefName || 'de bron')}">${body}</a>`
      : `<button class="open" ${target} title="${esc(it.title)}">${body}</button>`;
    return `
      <div class="card">
        ${opts.rank ? `<span class="rank">${opts.rank}</span><span class="col">${open}${heart}</span>` : open + heart}
      </div>`;
  }

  const skeletonRow = (n = 8) => `<div class="row">${'<div class="card sk"><span class="poster"></span><span class="meta"><span class="t"></span></span></div>'.repeat(n)}</div>`;

  function section(id, title, sub, color) {
    return `<section class="sec" id="${id}">
      <header class="sec-h"><h2>${color ? `<i style="--c:${color}"></i>` : ''}${title}</h2>${sub ? `<p>${sub}</p>` : ''}</header>
      <div class="sec-b">${skeletonRow()}</div>
    </section>`;
  }

  function fill(id, html) { const el = document.getElementById(id); if (el) $('.sec-b', el).innerHTML = html; }
  function fail(id, err) { fill(id, `<p class="empty">Kon niet laden: ${esc(err.message)}</p>`); if (err.status === 401) openSettings(err.message); }

  // ---------- Data ophalen ----------
  const types = () => state.type === 'all' ? ['movie', 'tv'] : [state.type];

  async function topFor(provider) {
    const lists = await Promise.all(types().map(t => TMDB.top(t, provider)));
    return lists.flat().sort((a, b) => b.popularity - a.popularity).slice(0, 10);
  }

  async function freshFor(provider, page = 1) {
    const res = await Promise.all(types().map(t => TMDB.fresh(t, provider, page)));
    const movies = (res[types().indexOf('movie')]?.items || []).sort((a, b) => b.date.localeCompare(a.date));
    const tv = res[types().indexOf('tv')]?.items || [];
    const out = [];
    for (let i = 0; i < Math.max(movies.length, tv.length); i++) { if (movies[i]) out.push(movies[i]); if (tv[i]) out.push(tv[i]); }
    return { items: out, more: res.some(r => r.totalPages > page) };
  }

  const nlDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
  function seasonLabel(s) {
    if (!s) return '';
    const part = s.includes(':') ? s.split(':').pop().trim() : s;
    return part.replace(/^Season (\d+)/i, 'Seizoen $1').replace(/^Limited Series/i, 'Miniserie').replace(/^Part (\d+)/i, 'Deel $1').replace(/^Volume (\d+)/i, 'Deel $1');
  }
  function officialSub(l) {
    return `<span class="off">Officiële lijst</span> ${nlDate(l.from)} – ${nlDate(l.to)} · <a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.source)}</a>`;
  }
  function listSub(l) {
    if (!l.all) return officialSub(l);
    const when = l.period === 'nu' ? 'populair nu' : `afgelopen ${esc(l.period)}`;
    return `<span class="src">${esc(l.source)}</span> ${when} · meetmethode niet vermeld · opgehaald ${nlDate(l.fetched)} · <a href="${esc(l.url)}" target="_blank" rel="noopener">bron</a>`;
  }
  const typeLabel = (t) => (t === 'tv' ? 'Serie' : t === 'movie' ? 'Film' : '');
  const imdbBadge = (e) => e.imdb
    ? `<a class="imdb" href="https://www.imdb.com/title/${esc(e.imdb)}/" target="_blank" rel="noopener" title="Bekijk op IMDb">IMDb${e.imdbRating ? ' ' + Number(e.imdbRating).toFixed(1) : ''}</a>`
    : `<a class="imdb" href="https://www.imdb.com/find/?q=${encodeURIComponent(e.title)}&amp;s=tt" target="_blank" rel="noopener" title="Zoek op IMDb">IMDb</a>`;

  // ---- Nieuwe releases per dienst (TVgids.nl, nieuwste eerst, zonder datum) ----
  const newList = (key) => official && official.newReleases && official.newReleases[key];
  function newSub(l) {
    return `<span class="src">${esc(l.source)}</span> recent toegevoegd, nieuwste eerst · geen datum vermeld · opgehaald ${nlDate(l.fetched)} · <a href="${esc(l.url)}" target="_blank" rel="noopener">bron</a>`;
  }
  const newItems = (l) => l.items.filter(e => state.type === 'all' || e.type === state.type);
  // Zonder sleutel: compacte kaarten met de gegevens uit de bron.
  function newCards(l, limit) {
    const q = state.query.toLowerCase();
    const items = newItems(l).filter(e => !q || e.title.toLowerCase().includes(q)).slice(0, limit);
    if (!items.length) return '<p class="empty">Geen titels van dit type.</p>';
    return `<ul class="row nrow">${items.map(e => `
      <li class="ncard" title="${esc(e.description || '')}">
        <span class="nimg"><a href="${esc(e.url)}" target="_blank" rel="noopener" aria-label="${esc(e.title)} op TVgids.nl">${e.image ? `<img src="${esc(e.image)}" alt="" loading="lazy">` : ''}</a>${heartBtn(entryItem(e))}</span>
        <span class="t">${esc(e.title)}</span>
        <span class="s">${esc([typeLabel(e.type), e.year, (e.genres || [])[0]].filter(Boolean).join(' · '))}</span>
        <span class="nlinks">${e.trailer ? `<a class="trailer" href="${esc(e.trailer)}" target="_blank" rel="noopener" title="Video op YouTube" aria-label="Video van ${esc(e.title)}">▶</a>` : ''}${imdbBadge(e)}</span>
      </li>`).join('')}</ul>`;
  }
  // Met sleutel: koppelen aan TMDB (via IMDb-ID), anders kaart met link naar de bron.
  async function newResolved(l, limit) {
    const items = newItems(l).slice(0, limit);
    const rows = await Promise.all(items.map(async e => {
      let it = null;
      try { it = e.imdb ? await TMDB.findImdb(e.imdb, e.type) : null; } catch {}
      if (!it) { try { it = await TMDB.find(e.title, e.type); } catch {} }
      return { e, it };
    }));
    return rows.map(({ e, it }) => {
      const sub = esc([typeLabel(e.type), e.year, e.imdbRating ? `IMDb ${Number(e.imdbRating).toFixed(1)}` : ''].filter(Boolean).join(' · '));
      const base = entryItem(e);
      return it ? card({ ...it, favKey: base.favKey, imdb: e.imdb }, { sub }) : card({ ...base, poster: e.image }, { sub, href: e.url, hrefName: l.source });
    });
  }

  // Binge-lijst (films en series door elkaar) met TMDB-sleutel: koppelen via IMDb-ID, anders op naam.
  async function bingeRow(list) {
    const entries = list.all.filter(e => state.type === 'all' || e.type === state.type);
    const rows = await Promise.all(entries.map(async e => {
      let it = null;
      try { it = e.imdb ? await TMDB.findImdb(e.imdb, e.type) : null; } catch {}
      if (!it) { try { it = await TMDB.find(e.title, e.type); } catch {} }
      return { e, it };
    }));
    if (!rows.length) return '<p class="empty">Geen titels van dit type in deze lijst.</p>';
    return `<div class="row ranked">${rows.map(({ e, it }) => {
      const sub = esc([typeLabel(e.type), e.year, e.imdbRating ? `IMDb ${Number(e.imdbRating).toFixed(1)}` : ''].filter(Boolean).join(' · '));
      const base = entryItem(e);
      if (it) return card({ ...it, favKey: base.favKey, imdb: e.imdb }, { rank: e.rank, sub });
      // Geen TMDB-match: toon de eigen afbeelding van de bron en link ernaartoe.
      return card({ ...base, poster: e.image }, { rank: e.rank, sub, href: e.url, hrefName: list.source });
    }).join('')}</div>`;
  }

  async function officialRow(list, type) {
    const rows = await Promise.all(list[type].slice(0, 10).map(async e => {
      let it = null;
      try { it = await TMDB.find(e.title, type); } catch {}
      return { e, it };
    }));
    const ok = rows.filter(r => r.it);
    if (!ok.length) return '<p class="empty">Geen lijst beschikbaar.</p>';
    return `<div class="row ranked">${ok.map(({ e, it }) => {
      const bits = [seasonLabel(e.season) || (type === 'tv' ? 'Serie' : 'Film'), e.weeks > 1 ? `${e.weeks} wk in top 10` : 'Nieuw binnen'];
      return card({ ...it, favKey: entryKey(e, type) }, { rank: e.rank, sub: esc(bits.join(' · ')) });
    }).join('')}</div>`;
  }

  // Top 10-secties voor een dienst: officieel waar beschikbaar, anders TMDB-populariteit.
  function topSections(p, prefix, compact) {
    const off = official && official.lists && official.lists[p.key];
    const word = (t) => (t === 'movie' ? 'films' : 'series');
    if (off && off.all) return [{
      id: `${prefix}-all`, title: 'Top 10', sub: listSub(off),
      load: () => bingeRow(off),
    }];
    if (off) return types().map(t => ({
      id: `${prefix}-${t}`, title: `Top 10 ${word(t)}`, sub: officialSub(off),
      load: () => officialRow(off, t),
    }));
    const sub = 'Populair op TMDB · geen openbare top 10 beschikbaar';
    if (compact) return [{ id: `${prefix}-all`, title: 'Top 10', sub, load: () => topFor(p).then(rankRow) }];
    return types().map(t => ({
      id: `${prefix}-${t}`, title: `Top 10 ${word(t)}`, sub,
      load: () => TMDB.top(t, p).then(it => rankRow(it.slice(0, 10))),
    }));
  }
  function loadSections(list, tok) {
    list.forEach(s => s.load()
      .then(html => tok === renderToken && fill(s.id, html))
      .catch(e => tok === renderToken && fail(s.id, e)));
  }

  // Favorieten bovenaan: op de startpagina alles, op een dienstpagina alleen wat daar te zien is.
  function favSectionHtml() {
    return `<section class="sec favs" id="favs" ${favs.length ? '' : 'hidden'}>
      <header class="sec-h"><h2><span class="heart">♥</span> Mijn favorieten</h2><p>Bewaard in deze browser</p></header>
      <div class="sec-b"></div></section>`;
  }
  async function refreshFavSection() {
    const sec = document.getElementById('favs');
    if (!sec) return;
    const tok = renderToken;
    let list = favs.filter(f => state.type === 'all' || f.type === state.type);
    if (!list.length) { sec.hidden = true; return; }
    // Favorieten van zonder sleutel hebben geen TMDB-id: opzoeken via IMDb, anders op naam.
    const resolved = await Promise.all(list.map(async f => {
      if (f.id) return { ...f, favKey: f.key };
      let it = null;
      try { it = f.imdb ? await TMDB.findImdb(f.imdb, f.type) : await TMDB.find(f.title, f.type); } catch {}
      return it ? { ...it, favKey: f.key, imdb: f.imdb } : { ...f, favKey: f.key, poster: f.image };
    }));
    const avail = await Promise.all(resolved.map(f => typeof f.id === 'number' ? TMDB.availability(f.type, f.id).catch(() => ({ ours: [] })) : Promise.resolve({ ours: [] })));
    if (tok !== renderToken) return;
    let rows = resolved.map((f, i) => ({ it: f, provs: avail[i].ours }));
    if (state.provider !== 'all') rows = rows.filter(r => r.provs.some(p => p.key === state.provider));
    sec.hidden = !rows.length;
    $('.sec-b', sec).innerHTML = `<div class="row">${rows.map(r => typeof r.it.id === 'number' ? card(r.it, { provs: r.provs }) : card(r.it, { href: r.it.url || `https://www.imdb.com/title/${r.it.imdb}/`, hrefName: 'de bron' })).join('')}</div>`;
  }

  const rankRow = (items) => items.length ? `<div class="row ranked">${items.map((it, i) => card(it, { rank: i + 1 })).join('')}</div>` : '<p class="empty">Niets gevonden.</p>';
  const plainRow = (items, opts = {}) => items.length ? `<div class="row">${items.map(it => card(it, opts)).join('')}</div>` : '<p class="empty">Niets gevonden.</p>';

  // ---------- Views ----------
  async function render() {
    const tok = ++renderToken;
    await officialReady;
    if (tok !== renderToken) return;
    if (!TMDB.hasAccess()) { main.innerHTML = renderNoKey(); return; }
    if (state.query) return renderSearch(tok);
    if (state.provider === 'all') return renderHome(tok);
    return renderProvider(tok);
  }

  const typeWord = () => ({ all: 'titels', movie: 'films', tv: 'series' })[state.type];

  function renderHome(tok) {
    const tops = Object.fromEntries(PROVIDERS.map(p => [p.key, topSections(p, 'top-' + p.key, true)]));
    main.innerHTML = `
      <div class="intro"><h1>Wat is er nieuw?</h1><p>De populairste en nieuwste ${typeWord()} op zes Nederlandse streamingdiensten.</p></div>
      ${favSectionHtml()}
      ${PROVIDERS.map(p => `
        <div class="block" style="--c:${p.color}">
          <div class="block-h"><h2><i></i>${esc(p.name)}</h2><button class="more" data-p="${p.key}">Alles op ${esc(p.name)} →</button></div>
          ${tops[p.key].map(s => section(s.id, s.title, s.sub)).join('')}
          ${section('new-' + p.key, 'Net verschenen', newList(p.key) ? newSub(newList(p.key)) : 'Recent uitgekomen volgens TMDB', null)}
        </div>`).join('')}`;
    refreshFavSection();
    PROVIDERS.forEach(p => {
      loadSections(tops[p.key], tok);
      const nl = newList(p.key);
      (nl ? newResolved(nl, 20).then(cards => cards.length ? `<div class="row">${cards.join('')}</div>` : '<p class="empty">Geen titels van dit type.</p>')
          : freshFor(p).then(r => plainRow(r.items.slice(0, 20), { fresh: true })))
        .then(html => tok === renderToken && fill('new-' + p.key, html)).catch(e => tok === renderToken && fail('new-' + p.key, e));
    });
  }

  function renderProvider(tok) {
    const p = providerByKey(state.provider);
    const tops = topSections(p, 'top', false);
    main.innerHTML = `
      <div class="intro" style="--c:${p.color}"><h1><i></i>${esc(p.name)}</h1><p>Top 10 en nieuwe releases in Nederland.</p></div>
      ${favSectionHtml()}
      ${tops.map(s => section(s.id, s.title, s.sub)).join('')}
      <section class="sec" id="newgrid"><header class="sec-h"><h2>Net verschenen op ${esc(p.name)}</h2><p>${newList(p.key) ? newSub(newList(p.key)) : 'Recent uitgekomen volgens TMDB'}</p></header>
        <div class="grid" id="grid"></div><div class="loadmore"></div></section>`;
    loadSections(tops, tok);
    refreshFavSection();
    if (newList(p.key)) {
      $('#grid').innerHTML = '<span class="spinner"></span>';
      newResolved(newList(p.key), 20).then(cards => {
        if (tok !== renderToken) return;
        $('#grid').innerHTML = cards.length ? cards.join('') : '<p class="empty">Geen titels van dit type.</p>';
      }).catch(e => { if (tok === renderToken) $('#grid').innerHTML = `<p class="empty">Kon niet laden: ${esc(e.message)}</p>`; });
      return;
    }

    let page = 1;
    const grid = $('#grid'), lm = $('.loadmore');
    const seen = new Set();
    const load = () => {
      lm.innerHTML = '<span class="spinner"></span>';
      freshFor(p, page).then(r => {
        if (tok !== renderToken) return;
        const items = r.items.filter(it => !seen.has(it.type + it.id));
        items.forEach(it => seen.add(it.type + it.id));
        grid.insertAdjacentHTML('beforeend', items.map(it => card(it, { fresh: true })).join(''));
        if (!seen.size) grid.innerHTML = '<p class="empty">Niets gevonden.</p>';
        lm.innerHTML = r.more ? '<button class="ghost">Meer laden</button>' : '';
        const b = $('button', lm); if (b) b.onclick = () => { page++; load(); };
      }).catch(e => { if (tok === renderToken) lm.innerHTML = `<p class="empty">Kon niet laden: ${esc(e.message)}</p>`; });
    };
    load();
  }

  async function renderSearch(tok) {
    const scope = state.provider === 'all' ? 'alle diensten' : providerByKey(state.provider).name;
    main.innerHTML = `
      <div class="intro"><h1>Zoeken: “${esc(state.query)}”</h1>
        <p>Op ${esc(scope)}${state.type !== 'all' ? ' · alleen ' + typeWord() : ''}</p>
        <label class="toggle"><input type="checkbox" id="onlyOurs" ${state.onlyOurs ? 'checked' : ''}> Alleen titels die op deze diensten staan</label>
      </div>
      <div class="grid" id="grid">${'<div class="card sk"><span class="poster"></span><span class="meta"><span class="t"></span></span></div>'.repeat(12)}</div>
      <div class="loadmore"></div>`;
    $('#onlyOurs').onchange = (e) => { state.onlyOurs = e.target.checked; render(); };

    const grid = $('#grid'), lm = $('.loadmore');
    let page = 1, shown = 0;
    const load = async () => {
      try {
        const r = await TMDB.search(state.query, page);
        let items = r.items.filter(it => state.type === 'all' || it.type === state.type);
        const avail = await Promise.all(items.map(it => TMDB.availability(it.type, it.id).catch(() => ({ ours: [] }))));
        if (tok !== renderToken) return;
        let rows = items.map((it, i) => ({ it, provs: avail[i].ours }));
        if (state.provider !== 'all') rows = rows.filter(r => !state.onlyOurs || r.provs.some(p => p.key === state.provider));
        else if (state.onlyOurs) rows = rows.filter(r => r.provs.length);
        const fs = favSet();
        rows.sort((a, b) => fs.has(favKey(b.it)) - fs.has(favKey(a.it)));
        if (page === 1) grid.innerHTML = '';
        grid.insertAdjacentHTML('beforeend', rows.map(r => card(r.it, { provs: r.provs })).join(''));
        shown += rows.length;
        if (!shown && r.totalPages <= page) grid.innerHTML = `<p class="empty">Geen resultaten${state.onlyOurs ? ' op deze diensten. Zet het vinkje uit om alles te zien.' : '.'}</p>`;
        lm.innerHTML = r.totalPages > page ? '<button class="ghost">Meer resultaten</button>' : '';
        const b = $('button', lm); if (b) b.onclick = () => { page++; lm.innerHTML = '<span class="spinner"></span>'; load(); };
        // Weinig treffers na filteren? Haal automatisch de volgende pagina op.
        if (shown < 8 && r.totalPages > page && page < 3) { page++; load(); }
      } catch (e) {
        if (tok !== renderToken) return;
        grid.innerHTML = `<p class="empty">Zoeken mislukt: ${esc(e.message)}</p>`;
        if (e.status === 401) openSettings(e.message);
      }
    };
    load();
  }

  // Waar staat een favoriet nu in de openbare lijsten? (top 10 met plek, of "nieuw op")
  function whereNow(f) {
    const out = [];
    const same = (e, t) => entryKey(e, t) === f.key;
    for (const p of PROVIDERS) {
      const l = official && official.lists && official.lists[p.key];
      if (l) {
        const hit = l.all ? l.all.find(e => same(e)) : ['movie', 'tv'].map(t => (l[t] || []).find(e => same(e, t))).find(Boolean);
        if (hit) out.push({ p, label: `${p.name} top 10 #${hit.rank}` });
      }
      const nl = newList(p.key);
      if (nl && nl.items.some(e => same(e))) out.push({ p, label: `Nieuw op ${p.name}` });
    }
    return out;
  }
  function noKeyFavs() {
    let list = favs.filter(f => state.type === 'all' || f.type === state.type);
    const rows = list.map(f => ({ f, where: whereNow(f) }))
      .filter(r => state.provider === 'all' || r.where.some(w => w.p.key === state.provider));
    if (!rows.length) return '<section id="favs" hidden></section>';
    return `<section class="block favs" id="favs">
      <div class="block-h"><h2><span class="heart">♥</span> Mijn favorieten</h2></div>
      <p class="favs-sub">Bewaard in deze browser. Bij elke titel staat in welke lijst hij nu staat.</p>
      <ul class="row nrow">${rows.map(({ f, where }) => {
        const it = { ...f, favKey: f.key }; registry.set(f.key, it);
        const img = f.image || (f.poster ? TMDB.img(f.poster, 'w342') : '');
        const link = f.url || (f.imdb ? `https://www.imdb.com/title/${f.imdb}/` : '');
        return `<li class="ncard">
          <span class="nimg">${link ? `<a href="${esc(link)}" target="_blank" rel="noopener" aria-label="${esc(f.title)}">` : ''}${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span class="noimg">${esc(f.title)}</span>`}${link ? '</a>' : ''}${heartBtn(it)}</span>
          <span class="t">${esc(f.title)}</span>
          <span class="s">${esc([typeLabel(f.type), year(f.date)].filter(Boolean).join(' · '))}</span>
          <span class="where">${where.length ? where.map(w => `<b style="--c:${w.p.color}">${esc(w.label)}</b>`).join('') : '<em>Nu in geen enkele lijst</em>'}</span>
          <span class="nlinks">${f.trailer ? `<a class="trailer" href="${esc(f.trailer)}" target="_blank" rel="noopener" title="Video op YouTube" aria-label="Video van ${esc(f.title)}">▶</a>` : ''}${f.imdb || f.title ? imdbBadge(f) : ''}</span>
        </li>`;
      }).join('')}</ul>
    </section>`;
  }

  // Zonder TMDB-sleutel: alleen de openbare lijsten, als tekst. Niets verzonnen, geen nepposters.
  function renderNoKey() {
    const lists = (official && official.lists) || {};
    const q = state.query.toLowerCase();
    const provs = state.provider === 'all' ? PROVIDERS : [providerByKey(state.provider)];
    const withList = provs.filter(p => lists[p.key]);
    const without = provs.filter(p => !lists[p.key]);
    const word = (t) => (t === 'movie' ? 'films' : 'series');
    const cta = window.SW_PREVIEW
      ? 'Met een TMDB-sleutel in je eigen versie van de app krijg je ook posters bij de Netflix-lijst, nieuwe releases per dienst, zoeken in alle titels en trailers in de app.'
      : '<button class="primary" data-open-settings>TMDB-sleutel instellen</button> voor posters bij de Netflix-lijst, nieuwe releases per dienst, zoeken in alle titels en trailers in de app.';

    const row = (e, t) => {
      const bits = [seasonLabel(e.season) || (t === 'tv' ? 'Serie' : 'Film'), e.weeks > 1 ? `${e.weeks} weken in top 10` : 'nieuw binnen'];
      return `<li>
        <span class="r">${e.rank}</span>
        <span class="tl-main"><span class="t">${esc(e.title)}</span><span class="s">${esc(bits.join(' · '))}</span></span>
        <span class="tl-links">${imdbBadge(e)}${heartBtn(entryItem(e, t))}</span>
      </li>`;
    };
    const rowB = (e) => `<li title="${esc(e.description || '')}">
        <span class="r">${e.rank}</span>
        ${e.image ? `<img class="thumb" src="${esc(e.image)}" alt="" loading="lazy">` : ''}
        <span class="tl-main"><span class="t">${esc(e.title)}</span><span class="s">${esc([typeLabel(e.type), e.year, (e.genres || [])[0]].filter(Boolean).join(' · '))}</span></span>
        <span class="tl-links">${e.trailer ? `<a class="trailer" href="${esc(e.trailer)}" target="_blank" rel="noopener" title="Video op YouTube" aria-label="Video van ${esc(e.title)}">▶</a>` : ''}${imdbBadge(e)}${heartBtn(entryItem(e))}</span>
      </li>`;
    const newBlock = (p) => {
      const nl = newList(p.key);
      if (!nl) return '';
      return `<div class="tlists"><div class="tlist">
        <h3>Net verschenen</h3>
        <p class="sub">${newSub(nl)}</p>
      </div></div>${newCards(nl, 20)}`;
    };
    const blocks = withList.map(p => {
      const l = lists[p.key];
      if (l.all) {
        const rows = l.all.filter(e => (state.type === 'all' || e.type === state.type) && (!q || e.title.toLowerCase().includes(q)));
        return `<div class="block" style="--c:${p.color}">
          <div class="block-h"><h2><i></i>${esc(p.name)}</h2></div>
          <div class="tlists"><div class="tlist">
            <h3>Top 10</h3>
            <p class="sub">${listSub(l)}</p>
            ${rows.length ? `<ol>${rows.map(rowB).join('')}</ol>` : '<p class="empty">Geen treffers.</p>'}
          </div></div>
          ${newBlock(p)}
        </div>`;
      }
      const cols = types().map(t => {
        const rows = (l[t] || []).filter(e => !q || e.title.toLowerCase().includes(q));
        return `<div class="tlist">
          <h3>Top 10 ${word(t)}</h3>
          <p class="sub">${officialSub(l)}</p>
          ${rows.length ? `<ol>${rows.map(e => row(e, t)).join('')}</ol>` : '<p class="empty">Geen treffers.</p>'}
        </div>`;
      }).join('');
      return `<div class="block" style="--c:${p.color}">
        <div class="block-h"><h2><i></i>${esc(p.name)}</h2></div>
        <div class="tlists">${cols}</div>
        ${newBlock(p)}
      </div>`;
    }).join('');
    const missing = without.length ? `<div class="block nolist">
        <p><strong>${without.map(p => esc(p.name)).join(', ').replace(/, ([^,]*)$/, ' en $1')}</strong>
        ${without.length > 1 ? 'hebben' : 'heeft'} geen openbare top 10 die StreamWijzer kan gebruiken, dus die blijft hier leeg.</p>
      </div>` : '';
    return `
      <div class="intro">
        <h1>${q ? `Zoeken: “${esc(state.query)}”` : 'Top 10 in Nederland'}</h1>
        <p>${q ? 'In de openbare lijsten.' : 'Wat Nederland nu het meest kijkt, uit openbare lijsten. Bij elke lijst staat de bron.'}</p>
      </div>
      ${noKeyFavs()}
      ${blocks}
      ${missing}
      <p class="keycta">${cta}</p>`;
  }
  main.addEventListener('click', e => {
    if (e.target.closest('[data-open-settings]')) return openSettings();
    const more = e.target.closest('.more[data-p]');
    if (more) { state.provider = more.dataset.p; update(); scrollTo({ top: 0 }); return; }
    const f = e.target.closest('[data-fav]');
    if (f) { const it = registry.get(f.dataset.fav); if (it) toggleFav(it); return; }
    const c = e.target.closest('.open[data-id]');
    if (c) openDetail(c.dataset.type, +c.dataset.id);
  });

  // ---------- Detail ----------
  const dlg = $('#detail');
  function pickTrailer(videos) {
    const v = (videos?.results || []).filter(x => x.site === 'YouTube');
    const score = x => (x.type === 'Trailer' ? 4 : x.type === 'Teaser' ? 2 : 0) + (x.iso_639_1 === 'nl' ? 1 : 0) + (x.official ? 0.5 : 0);
    return v.sort((a, b) => score(b) - score(a))[0];
  }

  async function openDetail(type, id) {
    dlg.innerHTML = '<div class="d-load"><span class="spinner"></span></div>';
    if (!dlg.open) dlg.showModal();
    try {
      const d = await TMDB.details(type, id);
      const av = TMDB.parseProviders(d['watch/providers']);
      const tr = pickTrailer(d.videos);
      const title = TMDB.displayTitle(d);
      const local = d.title || d.name;
      const imdbId = d.external_ids?.imdb_id || d.imdb_id || '';
      const favItem = { id: d.id, type, title, poster: d.poster_path, date: d.release_date || d.first_air_date || '', vote: d.vote_average || 0,
        imdb: imdbId, favKey: imdbId ? `imdb:${imdbId}` : undefined };
      registry.set(favKey(favItem), favItem);
      const date = d.release_date || d.first_air_date;
      const facts = [
        type === 'tv' ? 'Serie' : 'Film',
        year(date),
        d.runtime ? `${Math.floor(d.runtime / 60)}u ${d.runtime % 60}m` : '',
        d.number_of_seasons ? `${d.number_of_seasons} seizoen${d.number_of_seasons > 1 ? 'en' : ''}` : '',
        d.vote_average ? `<span class="star">★</span> ${d.vote_average.toFixed(1)}` : '',
      ].filter(Boolean).join(' · ');
      const cast = (d.credits?.cast || []).slice(0, 6).map(c => c.name).join(', ');
      const back = TMDB.img(d.backdrop_path, 'w1280');
      dlg.innerHTML = `
        <button class="close" aria-label="Sluiten">×</button>
        <div class="d-hero" ${back ? `style="background-image:url('${back}')"` : ''}>
          <div class="d-media" id="dMedia"></div>
        </div>
        <div class="d-body">
          ${d.poster_path ? `<img class="d-poster" src="${TMDB.img(d.poster_path, 'w342')}" alt="">` : ''}
          <div class="d-info">
            <h2>${esc(title)}</h2>
            ${local && local !== title ? `<p class="aka">Nederlandse titel: ${esc(local)}</p>` : ''}
            ${d.tagline ? `<p class="tagline">${esc(d.tagline)}</p>` : ''}
            <p class="facts">${facts}</p>
            <div class="imdb-row">
              ${imdbId ? `<a class="imdb" href="https://www.imdb.com/title/${esc(imdbId)}/" target="_blank" rel="noopener">IMDb</a><span id="imdbScore" class="muted">${TMDB.hasOmdb() ? 'IMDb-score laden…' : ''}</span>` : '<span class="muted">Niet gevonden op IMDb</span>'}
            </div>
            ${(d.genres || []).length ? `<p class="genres">${d.genres.map(g => `<span>${esc(g.name)}</span>`).join('')}</p>` : ''}
            <div class="where">
              <h3>Te zien op</h3>
              ${av.ours.length ? av.ours.map(p => `<span class="pchip" style="--c:${p.color}"><i></i>${esc(p.name)}</span>`).join('') : '<span class="muted">Niet op Netflix, HBO Max, SkyShowtime, Prime Video, Videoland of Disney+ (abonnement).</span>'}
              ${av.link ? `<a class="jw" href="${esc(av.link)}" target="_blank" rel="noopener">Alle kijkopties →</a>` : ''}
            </div>
            <div class="d-actions">
              ${tr ? `<button class="primary play" data-yt="${esc(tr.key)}">▶ Trailer bekijken</button>` : '<span class="muted">Geen trailer beschikbaar.</span>'}
              <button class="ghost fav-lg${isFav(favItem) ? ' on' : ''}" data-fav="${favKey(favItem)}" aria-pressed="${isFav(favItem)}">${favLabel(isFav(favItem))}</button>
            </div>
            <p class="overview">${esc(d.overview) || '<span class="muted">Geen beschrijving beschikbaar.</span>'}${d.overviewLang === 'en' ? ' <span class="muted">(Engels)</span>' : ''}</p>
            ${cast ? `<p class="cast"><strong>Met</strong> ${esc(cast)}</p>` : ''}
          </div>
        </div>`;
      if (imdbId && TMDB.hasOmdb()) {
        TMDB.imdb(imdbId).then(r => {
          const el = document.getElementById('imdbScore'); if (!el) return;
          if (!r || !r.rating) { el.textContent = 'Nog geen IMDb-score'; return; }
          const bits = [`<strong>${esc(r.rating)}</strong>/10${r.votes ? ` · ${esc(r.votes)} stemmen` : ''}`];
          if (r.rt) bits.push(`Rotten Tomatoes ${esc(r.rt)}`);
          if (r.meta) bits.push(`Metascore ${esc(r.meta)}`);
          el.className = ''; el.innerHTML = bits.join(' · ');
        }).catch(err => { const el = document.getElementById('imdbScore'); if (el) el.textContent = err.status === 401 ? 'OMDb-sleutel ongeldig' : 'IMDb-score niet beschikbaar'; });
      }
    } catch (e) {
      dlg.innerHTML = `<button class="close" aria-label="Sluiten">×</button><p class="empty" style="padding:2rem">Kon details niet laden: ${esc(e.message)}</p>`;
    }
  }
  dlg.addEventListener('click', e => {
    if (e.target === dlg || e.target.closest('.close')) return dlg.close();
    const f = e.target.closest('[data-fav]');
    if (f) { const it = registry.get(f.dataset.fav); if (it) toggleFav(it); return; }
    const play = e.target.closest('[data-yt]');
    if (play) {
      const m = $('#dMedia');
      m.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(play.dataset.yt)}?autoplay=1&rel=0" title="Trailer" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
      m.parentElement.classList.add('playing');
      m.parentElement.scrollIntoView({ behavior: 'smooth' });
    }
  });
  dlg.addEventListener('close', () => { dlg.innerHTML = ''; });

  // ---------- Instellingen ----------
  const sdlg = $('#settings');
  function openSettings(msg) {
    $('#keyErr').hidden = !msg; $('#keyErr').textContent = msg || '';
    $('#keyInput').value = '';
    $('#omdbInput').value = '';
    $('#keyInput').placeholder = TMDB.hasKey() ? 'Opgeslagen · laat leeg om te houden' : 'bijv. 3f2a… of eyJhbGciOi…';
    $('#omdbInput').placeholder = TMDB.hasOmdb() ? 'Opgeslagen · laat leeg om te houden' : 'bijv. a1b2c3d4';
    if (!sdlg.open) sdlg.showModal();
  }
  $('#settingsBtn').onclick = () => openSettings();
  $('#settingsForm').addEventListener('submit', async e => {
    e.preventDefault();
    const k = $('#keyInput').value.trim(), o = $('#omdbInput').value.trim();
    const showErr = (m) => { $('#keyErr').hidden = false; $('#keyErr').textContent = m; };
    if (!k && !TMDB.hasKey()) return showErr('Vul een TMDB-sleutel in.');
    $('#saveKey').disabled = true; $('#saveKey').textContent = 'Controleren…';
    try {
      if (k) {
        try { await TMDB.verify(k); } catch (err) { throw new Error(err.status === 401 ? 'Deze TMDB-sleutel wordt niet geaccepteerd.' : 'Kon TMDB niet bereiken: ' + err.message); }
        TMDB.setKey(k);
      }
      if (o) {
        try { await TMDB.verifyOmdb(o); } catch (err) { throw new Error(err.status === 401 ? 'Deze OMDb-sleutel wordt niet geaccepteerd.' : 'Kon OMDb niet bereiken: ' + err.message); }
        TMDB.setOmdb(o);
      }
      sdlg.close(); update();
    } catch (err) {
      showErr(err.message);
    } finally { $('#saveKey').disabled = false; $('#saveKey').textContent = 'Opslaan'; }
  });
  sdlg.addEventListener('click', e => { if (e.target === sdlg) sdlg.close(); });

  // Afbeelding die niet laadt: weghalen in plaats van een kapot icoon.
  document.addEventListener('error', e => {
    const el = e.target;
    if (el && el.tagName === 'IMG') { if (el.classList.contains('thumb')) el.remove(); else el.style.visibility = 'hidden'; }
  }, true);

  // ---------- Start ----------
  readHash();
  $('#q').value = state.query;
  renderChips();
  render();
})();
