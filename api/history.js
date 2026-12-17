const { readJson, getObservations, coordKey, sendJson } = require('./_store');

module.exports = async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const latStr = url.searchParams.get('lat');
  const lonStr = url.searchParams.get('lon');
  const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit')) || 15));
  const filterKey = latStr && lonStr ? coordKey(latStr, lonStr) : '';

  const cache = readJson('weather_cache.json', {});
  const { total, records } = getObservations(limit, filterKey);
  sendJson(res, 200, {
    totalObservations: total,
    cachedLocations: Object.keys(cache).length,
    filterKey,
    records,
  });
};
