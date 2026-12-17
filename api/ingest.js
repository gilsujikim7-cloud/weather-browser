const { SEED_CITIES, fetchAndStoreWeather, readJson, getObservations, sendJson } = require('./_store');

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  const results = await Promise.allSettled(
    SEED_CITIES.map((city) =>
      fetchAndStoreWeather({
        lat: city.lat,
        lon: city.lon,
        name: city.name,
        region: city.region,
        source: 'ingest',
        force: true,
      })
    )
  );
  const ingested = results
    .filter((r) => r.status === 'fulfilled')
    .map((r) => ({
      name: r.value.location.name,
      tempC: r.value.weather?.current?.temperature_2m,
    }));

  const cache = readJson('weather_cache.json', {});
  const { total } = getObservations(1);
  return sendJson(res, 200, {
    ok: true,
    ingestedCount: ingested.length,
    ingested,
    totalObservations: total,
    cachedLocations: Object.keys(cache).length,
  });
};
