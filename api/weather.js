const { fetchAndStoreWeather, sendJson } = require('./_store');

module.exports = async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const lat = Number(url.searchParams.get('lat'));
    const lon = Number(url.searchParams.get('lon'));
    if (Number.isNaN(lat) || Number.isNaN(lon) || !url.searchParams.get('lat') || !url.searchParams.get('lon')) {
      return sendJson(res, 400, { error: 'lat and lon query parameters are required' });
    }
    const name = url.searchParams.get('name') || '';
    const region = url.searchParams.get('region') || '';
    const source = url.searchParams.get('source') || 'search';
    const forceParam = url.searchParams.get('force');
    const force = forceParam === '1' || forceParam === 'true';

    const result = await fetchAndStoreWeather({ lat, lon, name, region, source, force });
    return sendJson(res, 200, result);
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
};
