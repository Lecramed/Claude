// Streamingdiensten in Nederland, met hun TMDB/JustWatch provider-ID's.
// Meerdere ID's per dienst omdat sommige diensten een apart "met reclame"-abonnement hebben.
window.PROVIDERS = [
  { key: 'netflix',     name: 'Netflix',      short: 'N',   color: '#e50914', ids: [8, 1796] },
  { key: 'hbo',         name: 'HBO Max',      short: 'HBO', color: '#7b3ff2', ids: [1899, 384] },
  { key: 'skyshowtime', name: 'SkyShowtime',  short: 'SKY', color: '#f2711c', ids: [1773] },
  { key: 'prime',       name: 'Prime Video',  short: 'P',   color: '#00a8e1', ids: [119, 9, 2100] },
  { key: 'videoland',   name: 'Videoland',    short: 'V',   color: '#ff3d71', ids: [72] },
  { key: 'disney',      name: 'Disney+',      short: 'D+',  color: '#2b5cff', ids: [337] },
];

window.REGION = 'NL';
window.LANG = 'nl-NL';

window.providerById = (id) => window.PROVIDERS.find(p => p.ids.includes(id));
window.providerByKey = (key) => window.PROVIDERS.find(p => p.key === key);
