# StreamWijzer

Eén overzicht van **Netflix, HBO Max, SkyShowtime, Prime Video, Videoland en Disney+** (aanbod in Nederland):

- **Top 10** per dienst (films, series of allebei)
- **Net verschenen**: per dienst wat er recent is toegevoegd (volgens TVgids.nl)
- **Zoeken over alle diensten tegelijk**, met per titel bij welke dienst(en) hij staat
- Detailvenster met afbeeldingen, beschrijving, genres, cast, beschikbaarheid en **trailer** (YouTube)
- **Originele titels** (bij talen met een ander schrift, zoals Japans of Koreaans, de vertaalde titel); de Nederlandse titel staat in het detailvenster
- Alleen titels die echt bestaan en een poster hebben; niet-gekoppelde titels uit de officiële lijst worden overgeslagen
- **IMDb**: link naar de IMDb-pagina bij elke titel, en met een optionele gratis [OMDb-sleutel](https://www.omdbapi.com/apikey.aspx) ook de IMDb-score, Rotten Tomatoes en Metascore
- **Favorieten**: tik op het hartje, ook zonder TMDB-sleutel. Favorieten staan bovenaan, met erbij in welke lijst ze nu staan (bijv. "Netflix top 10 #3" of "Nieuw op Prime Video"); op een dienstpagina alleen wat op die dienst staat, en eerst in zoekresultaten. Ze worden herkend aan het IMDb-nummer en in je browser bewaard

Gebouwd in gewone HTML/CSS/JavaScript, zonder build-stap.

## Starten

```bash
cd streamwijzer
python3 -m http.server 8000
```

Open daarna `http://localhost:8000`. Klik op het tandwiel en vul een gratis **TMDB API-sleutel** in
(account aanmaken op themoviedb.org, daarna Instellingen → API). Je kunt een v3 *API Key* of een v4 *Read Access Token* gebruiken.
De sleutel wordt alleen in je eigen browser bewaard (localStorage). Zonder sleutel toont de app alleen de officiële openbare lijsten (nu: Netflix) als tekst. De app verzint nooit titels of afbeeldingen.

## Hoe de lijsten tot stand komen

De data komt van [TMDB](https://www.themoviedb.org/); de beschikbaarheid per dienst komt van JustWatch (regio NL).

- **Top 10, officieel (Netflix)**: de wekelijkse top 10 van Netflix voor Nederland, uit de openbare
  bestanden van Netflix Tudum. `scripts/fetch-top10.mjs` haalt die op en schrijft `data/top10.json`;
  de app koppelt de titels aan TMDB voor posters en details. Bij de lijst staat de week en de bron.
- **Top 10, Prime Video en Videoland**: de toplijsten van [Binge.nl](https://www.binge.nl/toplijsten)
  (Prime Video: afgelopen week, Videoland: afgelopen maand). Binge vermeldt niet hoe ze meten; dat staat ook
  bij de lijst in de app. Binge's robots.txt staat automatisch ophalen toe. Per titel komen ook IMDb-ID en -score,
  genres, beschrijving, afbeelding en trailerlink mee.
- **Disney+, HBO Max en SkyShowtime**: de lijsten "Populair op …" van [TVgids.nl](https://www.tvgids.nl/streaming/populair/)
  (zelfde uitgever als Binge; robots.txt staat alles toe). Elke titel wordt aangevuld met de gegevens die Binge.nl
  voor hetzelfde ID heeft (type, jaar, IMDb, genres, beschrijving, afbeelding) en de trailer van de TV Gids-pagina.
  Ook hier staat de meetmethode niet vermeld.
- **Net verschenen**: per dienst de nieuwste 20 titels uit de lijsten "Nieuw op …" van TVgids.nl
  (nieuwste eerst). TV Gids vermeldt geen datum van toevoeging, dus de app toont ook geen datum.
  Elke titel wordt aangevuld met Binge's gegevens (IMDb, afbeelding) en de trailer van de TV Gids-pagina.
  Zonder deze lijst (bijvoorbeeld als het ophalen mislukt) valt de app met een TMDB-sleutel terug op
  "recent uitgekomen volgens TMDB", en zegt dat er ook bij.
- De app verzint nooit titels, afbeeldingen of cijfers. Wat er niet is, blijft leeg.

## Officiële lijsten bijwerken

```bash
cd streamwijzer
node scripts/fetch-top10.mjs
```

Zit je achter een proxy, start het dan met `NODE_USE_ENV_PROXY=1` (Node 22.21 of nieuwer).

De workflow `.github/workflows/streamwijzer-top10.yml` doet dit dagelijks en commit `data/top10.json`
als er iets veranderd is. GitHub draait geplande workflows alleen op de **standaardbranch**, dus de workflow
werkt pas als deze code daar staat. Daarna kun je hem ook met de hand starten via *Actions → Run workflow*.

## Bestanden

```
index.html        Pagina-opzet en dialogen
css/app.css       Styling (donker thema, responsive)
js/providers.js   Diensten + TMDB provider-ID's (aanpasbaar)
js/tmdb.js        TMDB-client met cache
js/app.js         Weergaven, zoeken, filters, detailvenster
scripts/fetch-top10.mjs  Haalt officiële top 10-lijsten op → data/top10.json
```
