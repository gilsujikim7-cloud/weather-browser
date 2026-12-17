const { readJson, writeJson, sendJson } = require('./_store');

function readBody(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

module.exports = async (req, res) => {
  const store = readJson('favorites.json', { items: [] });
  let list = Array.isArray(store.items) ? store.items : [];

  if (req.method === 'GET') {
    return sendJson(res, 200, { favorites: list });
  }

  if (req.method === 'POST') {
    const body = await readBody(req);
    const lat = Number(body.lat);
    const lon = Number(body.lon);
    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      return sendJson(res, 400, { error: 'Invalid lat/lon' });
    }
    const exists = list.some((f) => Math.abs(f.lat - lat) < 0.02 && Math.abs(f.lon - lon) < 0.02);
    if (exists) {
      list = list.filter((f) => !(Math.abs(f.lat - lat) < 0.02 && Math.abs(f.lon - lon) < 0.02));
    } else {
      list.unshift({
        name: String(body.name || ''),
        region: String(body.region || ''),
        lat,
        lon,
      });
      if (list.length > 10) list.pop();
    }
    writeJson('favorites.json', { items: list });
    return sendJson(res, 200, { favorites: list, toggledAdded: !exists });
  }

  if (req.method === 'DELETE') {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const lat = Number(url.searchParams.get('lat'));
    const lon = Number(url.searchParams.get('lon'));
    list = list.filter((f) => !(Math.abs(f.lat - lat) < 0.02 && Math.abs(f.lon - lon) < 0.02));
    writeJson('favorites.json', { items: list });
    return sendJson(res, 200, { favorites: list });
  }

  return sendJson(res, 405, { error: 'Method not allowed' });
};
