#!/usr/bin/env node
// Haalt openbare Nederlandse top 10-lijsten op en schrijft ze naar data/top10.json.
// De app leest dat bestand; browsers mogen deze bronnen zelf niet direct ophalen (CORS).
//
// Gebruik:  node scripts/fetch-top10.mjs            (vanuit de map streamwijzer)
//           node scripts/fetch-top10.mjs --file x.tsv   (lokaal TSV-bestand i.p.v. downloaden)
//
// Bronnen:
//   Netflix:              officiële wekelijkse top 10 per land (Netflix Tudum), country_iso2 = NL.
//   Prime Video, Videoland: toplijsten van Binge.nl (robots.txt staat automatisch ophalen toe).
//   Disney+, HBO Max, SkyShowtime: "Populair op …" van TVgids.nl (zelfde uitgever als Binge, robots.txt
//                         staat alles toe), per titel aangevuld met de gegevens van Binge.nl.
//   Binge en TV Gids vermelden niet hoe de lijsten gemeten worden; dat staat ook zo in de app.

import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'top10.json');
const COUNTRY = 'NL';

const NETFLIX_TSV = 'https://www.netflix.com/tudum/top10/data/all-weeks-countries.tsv';

async function netflix(localFile) {
  const text = localFile
    ? await readFile(localFile, 'utf8')
    : await fetch(NETFLIX_TSV, { headers: { 'user-agent': 'streamwijzer-top10/1.0' } }).then(r => {
        if (!r.ok) throw new Error(`Netflix TSV: HTTP ${r.status}`);
        return r.text();
      });

  const lines = text.split(/\r?\n/).filter(Boolean);
  const head = lines.shift().split('\t');
  const col = (name) => {
    const i = head.indexOf(name);
    if (i < 0) throw new Error(`Netflix TSV: kolom "${name}" ontbreekt (kolommen: ${head.join(', ')})`);
    return i;
  };
  const C = {
    iso: col('country_iso2'), week: col('week'), cat: col('category'), rank: col('weekly_rank'),
    title: col('show_title'), season: col('season_title'), weeks: col('cumulative_weeks_in_top_10'),
  };

  const rows = lines.map(l => l.split('\t')).filter(r => r[C.iso] === COUNTRY);
  if (!rows.length) throw new Error('Netflix TSV: geen rijen voor ' + COUNTRY);
  const latest = rows.reduce((m, r) => (r[C.week] > m ? r[C.week] : m), '');

  const list = (cat) => rows
    .filter(r => r[C.week] === latest && r[C.cat].toLowerCase().startsWith(cat))
    .map(r => ({
      rank: +r[C.rank],
      title: r[C.title],
      season: r[C.season] && r[C.season] !== 'N/A' ? r[C.season] : '',
      weeks: +r[C.weeks] || 1,
    }))
    .sort((a, b) => a.rank - b.rank);

  // "week" is de zondag waarop de week (maandag t/m zondag) eindigt.
  const end = new Date(latest + 'T00:00:00Z');
  const start = new Date(end); start.setUTCDate(end.getUTCDate() - 6);
  return {
    source: 'Netflix Tudum (officieel)',
    url: 'https://www.netflix.com/tudum/top10/netherlands',
    period: 'week',
    from: start.toISOString().slice(0, 10),
    to: latest,
    movie: list('film'),
    tv: list('tv'),
  };
}

// ---- Binge.nl ----
const BINGE = {
  prime:     'https://www.binge.nl/lijst/133/top-10-prime-video',
  videoland: 'https://www.binge.nl/lijst/123/top-10-videoland',
};

const UA = { 'user-agent': 'Mozilla/5.0 (compatible; streamwijzer-top10/1.0)' };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function getHtml(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${new URL(url).host}: HTTP ${r.status}`);
  return r.text();
}
const payloadsOf = (html) => [...html.matchAll(/<script class="payload"[^>]*>([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
const num = (v) => (v == null || v === '' ? null : Number(v));

// Eén titel uit Binge's data, in het formaat van de app.
function fromPayload(p, rank) {
  const tv = p.is_series === true || p.is_series === 'true' || p.item_type !== 'film';
  const rating = tv ? (num(p.rating_series) ?? num(p.rating_program)) : (num(p.rating_program) ?? num(p.rating_series));
  return {
    rank,
    title: p.title,
    type: tv ? 'tv' : 'movie',
    year: p.year || '',
    imdb: p.imdb_url_series && tv ? p.imdb_url_series : (p.imdb || p.imdb_url_program || ''),
    imdbRating: rating,
    genres: p.genres || [],
    description: p.short_description || p.description || '',
    image: p.formatted_image || '',
    trailer: /^https:\/\/www\.youtube\.com\/watch\?v=/.test(p.trailer || '') ? p.trailer : '',
    seasons: p.seasons_amount || '',
    url: p.deeplink || '',
  };
}

async function binge(url) {
  const html = await getHtml(url);
  const payloads = payloadsOf(html);
  if (payloads.length < 5) throw new Error(`Binge: maar ${payloads.length} titels gevonden, paginaopbouw veranderd?`);
  const period = (html.match(/afgelopen (week|maand)/) || [])[1] || '';
  const all = payloads
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .slice(0, 10)
    .map((p, i) => fromPayload(p, i + 1));
  return {
    source: 'Binge.nl',
    url,
    period: period || 'onbekend',
    method: 'Binge.nl vermeldt niet hoe deze lijst gemeten wordt.',
    fetched: new Date().toISOString().slice(0, 10),
    all,
  };
}

// ---- TVgids.nl "Populair op …" ----
const TVGIDS = {
  disney:      'https://www.tvgids.nl/streaming/disney_plus',
  hbo:         'https://www.tvgids.nl/streaming/hbo-max',
  skyshowtime: 'https://www.tvgids.nl/streaming/skyshowtime',
};

async function tvgids(url) {
  const html = await getHtml(url);
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const graph = ld.flatMap(d => d['@graph'] || [d]);
  const list = graph.find(x => x['@type'] === 'ItemList' && /^Populair op/.test(x.name || ''));
  if (!list || !list.itemListElement || list.itemListElement.length < 5) throw new Error('TV Gids: lijst "Populair op …" niet gevonden, paginaopbouw veranderd?');

  const all = [];
  for (const e of list.itemListElement.sort((a, b) => a.position - b.position).slice(0, 10)) {
    const m = (e.url || '').match(/\/binge-kijktip\/(\d+)\/([^/?#]+)/);
    let item = null;
    if (m) {
      // Aanvullen met Binge's gegevens voor deze titel (zelfde ID).
      try {
        await sleep(300);
        const p = payloadsOf(await getHtml(`https://www.binge.nl/serie/${m[1]}/${m[2]}`)).find(x => String(x.id) === m[1]);
        if (p) item = fromPayload(p, e.position);
      } catch (err) { console.error(`  (geen extra gegevens voor ${e.name}: ${err.message})`); }
    }
    // Trailer staat vaak alleen op de TV Gids-pagina van de titel (in het trailerblok).
    if (item && !item.trailer && e.url) item.trailer = await trailerFrom(e.url);
    // Zonder Binge-gegevens: alleen wat TV Gids zelf geeft.
    all.push(item ? { ...item, title: e.name || item.title, url: e.url, image: item.image || e.item?.image || '' }
                  : { rank: e.position, title: e.name, type: '', year: '', imdb: '', imdbRating: null, genres: [], description: '', image: e.item?.image || '', trailer: '', seasons: '', url: e.url });
  }
  return {
    source: 'TVgids.nl',
    url,
    period: 'nu',
    method: 'TVgids.nl vermeldt niet hoe deze lijst gemeten wordt.',
    fetched: new Date().toISOString().slice(0, 10),
    all,
  };
}

// Trailer uit het trailerblok van een TV Gids-titelpagina (leeg als er geen is).
async function trailerFrom(url) {
  try {
    await sleep(300);
    const page = await getHtml(url);
    const i = page.indexOf('tip-trailer');
    const yt = i >= 0 && page.slice(i, i + 4000).match(/youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})/);
    return yt ? `https://www.youtube.com/watch?v=${yt[1]}` : '';
  } catch { return ''; }
}

// ---- TVgids.nl "Nieuw op …" (recent toegevoegd, nieuwste eerst; zonder datum) ----
const TVGIDS_NEW = {
  netflix:     'https://www.tvgids.nl/streaming/nieuw/netflix',
  prime:       'https://www.tvgids.nl/streaming/nieuw/amazon-prime-video',
  videoland:   'https://www.tvgids.nl/streaming/nieuw/videoland',
  disney:      'https://www.tvgids.nl/streaming/nieuw/disney_plus',
  hbo:         'https://www.tvgids.nl/streaming/nieuw/hbo-max',
  skyshowtime: 'https://www.tvgids.nl/streaming/nieuw/skyshowtime',
};
const NEW_MAX = 20;
const decode1 = (t) => t.replace(/&amp;/g, '&').replace(/&#39;|&#039;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&eacute;/g, 'é').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).trim();
// TV Gids codeert soms dubbel (&amp;amp;), dus decoderen tot er niets meer verandert.
const decode = (t) => { let prev; do { prev = t; t = decode1(t); } while (t !== prev); return t; };

async function tvgidsNew(url) {
  const html = await getHtml(url);
  if (!/Nieuw op /.test(html)) throw new Error('TV Gids: geen "Nieuw op"-pagina');
  // Elk item: link naar /film/… of /serie/…, type, genre, jaar, beschrijving en het ID in de MijnGids-knop.
  const blocks = html.split('<div class="list-item">').slice(1);
  const items = [];
  for (const b of blocks) {
    // Link is /film/slug, /serie/slug of /binge-kijktip/ID/slug.
    const href = b.match(/<a href="\/(film|serie|binge-kijktip\/\d+)\/([^"?#\/]+)">/) || [];
    const id = (b.match(/data-id="(\d+)"/) || [])[1];
    const title = (b.match(/<h2[^>]*>([\s\S]*?)<\/h2>/) || [])[1];
    if (!href[1] || !title) continue;
    const kind = ((b.match(/class="detail-meta__type">([^<]*)</) || [])[1] || '').trim().toLowerCase();
    const isFilm = kind ? kind === 'film' : href[1] === 'film';
    const metas = [...b.matchAll(/class="detail-meta__genre[^"]*">([^<]*)</g)].map(m => decode(m[1]));
    items.push({
      title: decode(title),
      type: isFilm ? 'movie' : 'tv',
      genres: metas.filter(x => !/^\d{4}$/.test(x)),
      year: metas.find(x => /^\d{4}$/.test(x)) || '',
      description: decode(((b.match(/<div class="list-item__descr">([\s\S]*?)<\/div>/) || [])[1] || '').replace(/<[^>]+>/g, '')),
      url: `https://www.tvgids.nl/${href[1]}/${href[2]}`,
      ldUrl: `https://www.tvgids.nl/${href[1]}/${href[2]}`,
      id, slug: href[2],
    });
    if (items.length >= NEW_MAX) break;
  }
  if (!items.length) throw new Error('TV Gids: geen titels gevonden, paginaopbouw veranderd?');

  // Plaatjes uit de gestructureerde lijst (in de HTML staat een placeholder).
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1])).flatMap(d => d['@graph'] || [d]);
  const list = ld.find(x => x['@type'] === 'ItemList');
  const imgByUrl = new Map((list?.itemListElement || []).map(e => [e.url, e.item?.image || '']));

  const out = [];
  for (const it of items) {
    let extra = null;
    if (it.id) {
      try {
        await sleep(300);
        const p = payloadsOf(await getHtml(`https://www.binge.nl/${it.type === 'movie' ? 'film' : 'serie'}/${it.id}/${it.slug}`)).find(x => String(x.id) === it.id);
        if (p) extra = fromPayload(p, 0);
      } catch {}
    }
    out.push({
      title: it.title,
      type: it.type,
      year: it.year || extra?.year || '',
      genres: it.genres.length ? it.genres : (extra?.genres || []),
      description: it.description || extra?.description || '',
      imdb: extra?.imdb || '',
      imdbRating: extra?.imdbRating ?? null,
      image: extra?.image || imgByUrl.get(it.ldUrl) || '',
      trailer: extra?.trailer || await trailerFrom(it.url),
      url: it.url,
    });
  }
  return {
    source: 'TVgids.nl',
    url,
    note: 'Recent toegevoegd, nieuwste eerst. TV Gids vermeldt geen datum van toevoeging.',
    fetched: new Date().toISOString().slice(0, 10),
    items: out,
  };
}

async function main() {
  const fileArg = process.argv.indexOf('--file');
  const localFile = fileArg > -1 ? process.argv[fileArg + 1] : null;

  let previous = { lists: {} };
  try { previous = JSON.parse(await readFile(OUT, 'utf8')); } catch {}

  const out = { updated: new Date().toISOString(), country: COUNTRY, lists: { ...previous.lists } };
  const errors = [];

  const sources = {
    netflix: () => netflix(localFile),
    ...(localFile ? {} : Object.fromEntries(Object.entries(BINGE).map(([k, url]) => [k, () => binge(url)]))),
    ...(localFile ? {} : Object.fromEntries(Object.entries(TVGIDS).map(([k, url]) => [k, () => tvgids(url)]))),
  };
  for (const [key, fn] of Object.entries(sources)) {
    try {
      const l = await fn();
      // Ophaaldatum telt niet als wijziging; alleen de lijst zelf.
      const prev = previous.lists[key];
      if (prev && l.fetched && JSON.stringify({ ...prev, fetched: 0 }) === JSON.stringify({ ...l, fetched: 0 })) l.fetched = prev.fetched;
      out.lists[key] = l;
      const n = l.all ? `${l.all.length} titels (${l.period})` : `${l.movie.length} films, ${l.tv.length} series (t/m ${l.to})`;
      console.log(`✓ ${key}: ${n}`);
    } catch (e) {
      errors.push(`${key}: ${e.message}`);
      console.error(`✗ ${key}: ${e.message} (vorige lijst blijft staan)`);
    }
  }

  // Nieuwe releases per dienst
  out.newReleases = { ...(previous.newReleases || {}) };
  if (!localFile) for (const [key, url] of Object.entries(TVGIDS_NEW)) {
    try {
      const l = await tvgidsNew(url);
      const prev = previous.newReleases?.[key];
      if (prev && JSON.stringify({ ...prev, fetched: 0 }) === JSON.stringify({ ...l, fetched: 0 })) l.fetched = prev.fetched;
      out.newReleases[key] = l;
      console.log(`✓ nieuw ${key}: ${l.items.length} titels`);
    } catch (e) {
      console.error(`✗ nieuw ${key}: ${e.message} (vorige lijst blijft staan)`);
    }
  }

  if (!Object.keys(out.lists).length) { console.error('Geen enkele lijst opgehaald.'); process.exit(1); }
  if (JSON.stringify([out.lists, out.newReleases]) === JSON.stringify([previous.lists, previous.newReleases || {}])) {
    console.log('Geen wijzigingen, bestand niet aangepast.');
    return;
  }
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log('Geschreven:', OUT);
}

main();
