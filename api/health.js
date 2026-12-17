const { CACHE_TTL_MINUTES, readJson, getObservations, sendJson } = require('./_store');

module.exports = async (req, res) => {
  const cache = readJson('weather_cache.json', {});
  const { total } = getObservations(1);
  sendJson(res, 200, {
    ok: true,
    service: 'WeatherNav Vercel Serverless API',
    cacheTtlMinutes: CACHE_TTL_MINUTES,
    cachedLocations: Object.keys(cache).length,
    observationCount: total,
    serverTimeUtc: new Date().toISOString(),
  });
};
