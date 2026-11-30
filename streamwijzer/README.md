# StreamWijzer

Eén overzicht van **Netflix, HBO Max, SkyShowtime, Prime Video en Videoland** (aanbod in Nederland):

- **Top 10** per dienst (films, series of allebei)
- **Net verschenen**: recent uitgekomen films en series met nieuwe afleveringen
- **Zoeken over alle diensten tegelijk**, met per titel bij welke dienst(en) hij staat
- Detailvenster met afbeeldingen, beschrijving, genres, cast, beschikbaarheid en **trailer** (YouTube)

Gebouwd in gewone HTML/CSS/JavaScript, zonder build-stap.

## Starten

```bash
cd streamwijzer
python3 -m http.server 8000
```

Open daarna `http://localhost:8000`. Klik op het tandwiel en vul een gratis **TMDB API-sleutel** in
(account aanmaken op themoviedb.org, daarna Instellingen → API). Je kunt een v3 *API Key* of een v4 *Read Access Token* gebruiken.
De sleutel wordt alleen in je eigen browser bewaard (localStorage). Zonder sleutel kun je de **demo** bekijken met verzonnen titels.

## Hoe de lijsten tot stand komen

De data komt van [TMDB](https://www.themoviedb.org/); de beschikbaarheid per dienst komt van JustWatch (regio NL).

- **Top 10**: de populairste titels volgens TMDB die in NL in het abonnement van die dienst zitten.
  Dit is *niet* de officiële Top 10 van Netflix of een andere dienst; daar bestaat geen openbare API voor.
- **Net verschenen**: films die de afgelopen ~5 maanden uitkwamen en series met afleveringen in de afgelopen 30 dagen,
  gesorteerd op populariteit. TMDB houdt niet bij op welke datum een titel aan een dienst is toegevoegd.

## Bestanden

```
index.html        Pagina-opzet en dialogen
css/app.css       Styling (donker thema, responsive)
js/providers.js   Diensten + TMDB provider-ID's (aanpasbaar)
js/tmdb.js        TMDB-client met cache
js/demo.js        Demodata zonder sleutel
js/app.js         Weergaven, zoeken, filters, detailvenster
```
