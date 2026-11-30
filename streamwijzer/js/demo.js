// Demomodus: verzonnen titels met gegenereerde posters, zodat de app zonder API-sleutel te bekijken is.
window.DEMO = (() => {
  let seed = 42;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (a) => a[Math.floor(rnd() * a.length)];

  const A = ['De Laatste', 'Stille', 'Verloren', 'Noorderlicht', 'Rode', 'Het Geheim van', 'Nachtelijke', 'Zilveren', 'Koude', 'Gebroken', 'Wilde', 'Duistere'];
  const B = ['Haven', 'Polder', 'Getuige', 'Kust', 'Stad', 'Erfenis', 'Grens', 'Storm', 'Dijk', 'Vlucht', 'Zomer', 'Code', 'Rivier', 'Echo'];
  const GM = [28, 35, 18, 53, 878, 27, 10749, 80, 99, 16];
  const GT = [10759, 35, 18, 9648, 80, 10765, 99, 16];
  const hues = [350, 20, 45, 160, 200, 230, 270, 300];

  function poster(title, hue, w = 342, h = 513) {
    const words = title.split(' ');
    const lines = [];
    words.forEach(wd => { const l = lines[lines.length - 1]; if (l && (l + ' ' + wd).length < 12) lines[lines.length - 1] = l + ' ' + wd; else lines.push(wd); });
    const x = (t) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const text = lines.map((l, i) => `<text x="24" y="${h - 40 - (lines.length - 1 - i) * 38}" font-family="Georgia,serif" font-size="34" font-weight="700" fill="#fff">${x(l)}</text>`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,45%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},60%,12%)"/></linearGradient></defs>
      <rect width="100%" height="100%" fill="url(#g)"/>
      <circle cx="${w * 0.7}" cy="${h * 0.32}" r="${w * 0.28}" fill="hsla(${(hue + 30) % 360},90%,70%,.35)"/>
      <rect x="24" y="${h - 40 - lines.length * 38 - 18}" width="40" height="4" fill="#fff"/>${text}</svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  const today = new Date();
  const items = [];
  for (let i = 0; i < 90; i++) {
    const type = i % 2 ? 'tv' : 'movie';
    const title = `${pick(A)} ${pick(B)}`;
    const hue = pick(hues);
    const age = Math.floor(rnd() * (i < 40 ? 120 : 1500));
    const d = new Date(today); d.setDate(d.getDate() - age);
    const provs = PROVIDERS.filter(() => rnd() < 0.3).map(p => p.ids[0]);
    if (!provs.length) provs.push(pick(PROVIDERS).ids[0]);
    items.push({
      id: 9000 + i, media_type: type,
      [type === 'movie' ? 'title' : 'name']: title,
      [type === 'movie' ? 'release_date' : 'first_air_date']: d.toISOString().slice(0, 10),
      poster_path: poster(title, hue),
      backdrop_path: poster(title, hue, 780, 440),
      vote_average: Math.round((5 + rnd() * 4) * 10) / 10,
      vote_count: Math.floor(rnd() * 3000),
      popularity: Math.round(rnd() * 1000),
      genre_ids: [pick(type === 'movie' ? GM : GT)],
      overview: 'Dit is een verzonnen demotitel. Voeg je eigen TMDB-sleutel toe via het tandwiel rechtsboven om echte films en series te zien, met afbeeldingen, trailers en actuele beschikbaarheid.',
      _age: age, _provs: provs,
    });
  }

  // Item voor een titel van buiten de demodata, met gegenereerde poster (komt uit een Netflix-lijst).
  function makeItem(title, type) {
    let h = 0; for (const c of title + type) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const hue = hues[h % hues.length];
    const it = {
      id: 20000 + (h % 1e6), media_type: type,
      [type === 'movie' ? 'title' : 'name']: title,
      [type === 'movie' ? 'release_date' : 'first_air_date']: '',
      poster_path: poster(title, hue), backdrop_path: poster(title, hue, 780, 440),
      vote_average: 0, vote_count: 0, popularity: 0, genre_ids: [],
      overview: 'Deze titel staat in de officiële Netflix top 10 voor Nederland. In de demo zijn poster en beschrijving niet echt; met een TMDB-sleutel zie je de echte gegevens en trailer.',
      _age: 0, _provs: [8],
    };
    if (!items.some(x => x.id === it.id)) items.push(it);
    return it;
  }

  const providersFor = (it) => ({ results: { NL: { link: '', flatrate: it._provs.map(id => ({ provider_id: id })) } } });
  const delay = (v) => new Promise(r => setTimeout(() => r(JSON.parse(JSON.stringify(v))), 120));

  function get(path, params) {
    let m;
    if ((m = path.match(/^\/discover\/(movie|tv)$/))) {
      const ids = String(params.with_watch_providers).split('|').map(Number);
      let list = items.filter(it => it.media_type === m[1] && it._provs.some(p => ids.includes(p)));
      if (params['primary_release_date.gte'] || params['air_date.gte']) list = list.filter(it => it._age <= (m[1] === 'movie' ? 150 : 60));
      list.sort((a, b) => b.popularity - a.popularity);
      const page = Number(params.page || 1);
      return delay({ results: list.slice((page - 1) * 20, page * 20), total_pages: Math.max(1, Math.ceil(list.length / 20)) });
    }
    if ((m = path.match(/^\/search\/(movie|tv)$/))) {
      const q = String(params.query);
      let res = items.filter(it => it.media_type === m[1] && (it.title || it.name).toLowerCase() === q.toLowerCase());
      if (!res.length) res = [makeItem(q, m[1])];
      return delay({ results: res });
    }
    if (path === '/search/multi') {
      const q = String(params.query).toLowerCase();
      return delay({ results: items.filter(it => (it.title || it.name).toLowerCase().includes(q)), total_pages: 1 });
    }
    if ((m = path.match(/^\/(movie|tv)\/(\d+)\/watch\/providers$/))) {
      return delay(providersFor(items.find(it => it.id === +m[2])));
    }
    if ((m = path.match(/^\/(movie|tv)\/(\d+)$/))) {
      const it = items.find(x => x.id === +m[2]);
      const extra = m[1] === 'movie' ? { runtime: 90 + (it.id % 50) } : { number_of_seasons: 1 + (it.id % 4), number_of_episodes: 8 + (it.id % 12), episode_run_time: [45] };
      return delay({
        ...it, ...extra,
        genres: it.genre_ids.map(id => ({ id, name: GENRES[id] })),
        tagline: '',
        videos: { results: [] },
        credits: { cast: [{ name: 'Demo Acteur' }, { name: 'Voorbeeld Actrice' }], crew: [] },
        'watch/providers': providersFor(it),
      });
    }
    if (path.startsWith('/genre/')) return delay({ genres: Object.entries(GENRES).map(([id, name]) => ({ id: +id, name })) });
    return delay({});
  }

  const GENRES = { 28: 'Actie', 35: 'Komedie', 18: 'Drama', 53: 'Thriller', 878: 'Sciencefiction', 27: 'Horror', 10749: 'Romantiek', 80: 'Misdaad', 99: 'Documentaire', 16: 'Animatie', 10759: 'Actie & Avontuur', 9648: 'Mysterie', 10765: 'Sci-Fi & Fantasy' };

  return { get };
})();
