const { readJson, writeJson, fetchJson, sendJson } = require('../_store');

module.exports = async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const q = (url.searchParams.get('q') || '').trim();
    if (!q) {
      return sendJson(res, 200, { cacheHit: true, results: [] });
    }

    const cache = readJson('geocode_cache.json', {});
    const qKey = q.toLowerCase();
    const cached = cache[qKey];
    if (cached && Date.now() < Date.parse(cached.expiresAt)) {
      return sendJson(res, 200, { cacheHit: true, results: cached.results || [] });
    }

    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=ko&format=json`;
    const geoData = await fetchJson(geoUrl);
    const results = geoData.results || [];

    cache[qKey] = {
      cachedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      results,
    };
    writeJson('geocode_cache.json', cache);

    return sendJson(res, 200, { cacheHit: false, results });
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Search failed' });
  }
};
