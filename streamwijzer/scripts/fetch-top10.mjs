#!/usr/bin/env node
// Haalt openbare Nederlandse top 10-lijsten op en schrijft ze naar data/top10.json.
// De app leest dat bestand; browsers mogen deze bronnen zelf niet direct ophalen (CORS).
//
// Gebruik:  node scripts/fetch-top10.mjs            (vanuit de map streamwijzer)
//           node scripts/fetch-top10.mjs --file x.tsv   (lokaal TSV-bestand i.p.v. downloaden)
//
// Bronnen:
//   Netflix: officiële wekelijkse top 10 per land (Netflix Tudum), country_iso2 = NL.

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

async function main() {
  const fileArg = process.argv.indexOf('--file');
  const localFile = fileArg > -1 ? process.argv[fileArg + 1] : null;

  let previous = { lists: {} };
  try { previous = JSON.parse(await readFile(OUT, 'utf8')); } catch {}

  const out = { updated: new Date().toISOString(), country: COUNTRY, lists: { ...previous.lists } };
  const errors = [];

  for (const [key, fn] of Object.entries({ netflix })) {
    try {
      out.lists[key] = await fn(localFile);
      console.log(`✓ ${key}: ${out.lists[key].movie.length} films, ${out.lists[key].tv.length} series (t/m ${out.lists[key].to})`);
    } catch (e) {
      errors.push(`${key}: ${e.message}`);
      console.error(`✗ ${key}: ${e.message} (vorige lijst blijft staan)`);
    }
  }

  if (!Object.keys(out.lists).length) { console.error('Geen enkele lijst opgehaald.'); process.exit(1); }
  if (JSON.stringify(out.lists) === JSON.stringify(previous.lists)) {
    console.log('Geen wijzigingen, bestand niet aangepast.');
    return;
  }
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log('Geschreven:', OUT);
}

main();
