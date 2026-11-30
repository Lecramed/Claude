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
    const target = it.id ? `data-id="${it.id}" data-type="${it.type}"` : `data-q="${esc(it.title)}"`;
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
    return `
      <button class="card" ${target} title="${esc(it.title)}">
        ${opts.rank ? `<span class="rank">${opts.rank}</span><span class="col">${body}</span>` : body}
      </button>`;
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
  async function officialRow(list, type) {
    const rows = await Promise.all(list[type].slice(0, 10).map(async e => {
      let it = null;
      try { it = await TMDB.find(e.title, type); } catch {}
      return { e, it: it || { id: null, type, title: e.title } };
    }));
    if (!rows.length) return '<p class="empty">Geen lijst beschikbaar.</p>';
    return `<div class="row ranked">${rows.map(({ e, it }) => {
      const bits = [seasonLabel(e.season) || (type === 'tv' ? 'Serie' : 'Film'), e.weeks > 1 ? `${e.weeks} wk in top 10` : 'Nieuw binnen'];
      return card(it, { rank: e.rank, sub: esc(bits.join(' · ')) });
    }).join('')}</div>`;
  }

  // Top 10-secties voor een dienst: officieel waar beschikbaar, anders TMDB-populariteit.
  function topSections(p, prefix, compact) {
    const off = official && official.lists && official.lists[p.key];
    const word = (t) => (t === 'movie' ? 'films' : 'series');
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

  const rankRow = (items) => items.length ? `<div class="row ranked">${items.map((it, i) => card(it, { rank: i + 1 })).join('')}</div>` : '<p class="empty">Niets gevonden.</p>';
  const plainRow = (items, opts = {}) => items.length ? `<div class="row">${items.map(it => card(it, opts)).join('')}</div>` : '<p class="empty">Niets gevonden.</p>';

  // ---------- Views ----------
  async function render() {
    const tok = ++renderToken;
    await officialReady;
    if (tok !== renderToken) return;
    if (!TMDB.hasAccess()) { main.innerHTML = welcome(); return; }
    $('#modeNote').textContent = TMDB.isDemo() ? ' · Demomodus: verzonnen titels.' : '';
    if (state.query) return renderSearch(tok);
    if (state.provider === 'all') return renderHome(tok);
    return renderProvider(tok);
  }

  const typeWord = () => ({ all: 'titels', movie: 'films', tv: 'series' })[state.type];

  function renderHome(tok) {
    const tops = Object.fromEntries(PROVIDERS.map(p => [p.key, topSections(p, 'top-' + p.key, true)]));
    main.innerHTML = `
      <div class="intro"><h1>Wat is er nieuw?</h1><p>De populairste en nieuwste ${typeWord()} op vijf Nederlandse streamingdiensten.</p></div>
      ${PROVIDERS.map(p => `
        <div class="block" style="--c:${p.color}">
          <div class="block-h"><h2><i></i>${esc(p.name)}</h2><button class="more" data-p="${p.key}">Alles op ${esc(p.name)} →</button></div>
          ${tops[p.key].map(s => section(s.id, s.title, s.sub)).join('')}
          ${section('new-' + p.key, 'Net verschenen', '', null)}
        </div>`).join('')}`;
    PROVIDERS.forEach(p => {
      loadSections(tops[p.key], tok);
      freshFor(p).then(r => tok === renderToken && fill('new-' + p.key, plainRow(r.items.slice(0, 20), { fresh: true }))).catch(e => tok === renderToken && fail('new-' + p.key, e));
    });
  }

  function renderProvider(tok) {
    const p = providerByKey(state.provider);
    const tops = topSections(p, 'top', false);
    main.innerHTML = `
      <div class="intro" style="--c:${p.color}"><h1><i></i>${esc(p.name)}</h1><p>Top 10 en nieuwe releases in Nederland.</p></div>
      ${tops.map(s => section(s.id, s.title, s.sub)).join('')}
      <section class="sec" id="newgrid"><header class="sec-h"><h2>Net verschenen op ${esc(p.name)}</h2><p>Recent uitgekomen films en series met nieuwe afleveringen</p></header>
        <div class="grid" id="grid"></div><div class="loadmore"></div></section>`;
    loadSections(tops, tok);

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

  function welcome() {
    return `<div class="welcome">
      <h1>Alle streamingdiensten, één lijst.</h1>
      <p>Zie de top 10 en de nieuwste films en series van Netflix, HBO Max, SkyShowtime, Prime Video en Videoland, en zoek in alles tegelijk.</p>
      <div class="actions"><button class="primary" data-open-settings>TMDB-sleutel instellen</button><button class="ghost" data-demo>Bekijk demo</button></div>
    </div>`;
  }
  main.addEventListener('click', e => {
    if (e.target.closest('[data-open-settings]')) return openSettings();
    if (e.target.closest('[data-demo]')) { TMDB.setDemo(true); return update(); }
    const more = e.target.closest('.more[data-p]');
    if (more) { state.provider = more.dataset.p; update(); scrollTo({ top: 0 }); return; }
    const q = e.target.closest('.card[data-q]');
    if (q) { state.query = q.dataset.q; $('#q').value = state.query; state.onlyOurs = false; update(); scrollTo({ top: 0 }); return; }
    const c = e.target.closest('.card[data-id]');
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
      const title = d.title || d.name;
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
            ${d.tagline ? `<p class="tagline">${esc(d.tagline)}</p>` : ''}
            <p class="facts">${facts}</p>
            ${(d.genres || []).length ? `<p class="genres">${d.genres.map(g => `<span>${esc(g.name)}</span>`).join('')}</p>` : ''}
            <div class="where">
              <h3>Te zien op</h3>
              ${av.ours.length ? av.ours.map(p => `<span class="pchip" style="--c:${p.color}"><i></i>${esc(p.name)}</span>`).join('') : '<span class="muted">Niet op Netflix, HBO Max, SkyShowtime, Prime Video of Videoland (abonnement).</span>'}
              ${av.link ? `<a class="jw" href="${esc(av.link)}" target="_blank" rel="noopener">Alle kijkopties →</a>` : ''}
            </div>
            ${tr ? `<button class="primary play" data-yt="${esc(tr.key)}">▶ Trailer bekijken</button>` : '<p class="muted">Geen trailer beschikbaar.</p>'}
            <p class="overview">${esc(d.overview) || '<span class="muted">Geen beschrijving beschikbaar.</span>'}${d.overviewLang === 'en' ? ' <span class="muted">(Engels)</span>' : ''}</p>
            ${cast ? `<p class="cast"><strong>Met</strong> ${esc(cast)}</p>` : ''}
          </div>
        </div>`;
    } catch (e) {
      dlg.innerHTML = `<button class="close" aria-label="Sluiten">×</button><p class="empty" style="padding:2rem">Kon details niet laden: ${esc(e.message)}</p>`;
    }
  }
  dlg.addEventListener('click', e => {
    if (e.target === dlg || e.target.closest('.close')) return dlg.close();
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
    if (!sdlg.open) sdlg.showModal();
  }
  $('#settingsBtn').onclick = () => openSettings();
  $('#settingsForm').addEventListener('submit', async e => {
    e.preventDefault();
    const k = $('#keyInput').value.trim();
    if (!k) { $('#keyErr').hidden = false; $('#keyErr').textContent = 'Vul een sleutel in.'; return; }
    $('#saveKey').disabled = true; $('#saveKey').textContent = 'Controleren…';
    try {
      await TMDB.verify(k);
      TMDB.setKey(k); sdlg.close(); update();
    } catch (err) {
      $('#keyErr').hidden = false;
      $('#keyErr').textContent = err.status === 401 ? 'Deze sleutel wordt niet geaccepteerd door TMDB.' : 'Kon TMDB niet bereiken: ' + err.message;
    } finally { $('#saveKey').disabled = false; $('#saveKey').textContent = 'Opslaan'; }
  });
  $('#demoBtn').onclick = () => { TMDB.setDemo(true); sdlg.close(); update(); };
  sdlg.addEventListener('click', e => { if (e.target === sdlg) sdlg.close(); });

  // ---------- Start ----------
  readHash();
  $('#q').value = state.query;
  renderChips();
  render();
})();
