const fs = require('fs');
const path = require('path');

const CACHE_TTL_MINUTES = 10;
const BUNDLED_DATA_DIR = path.join(process.cwd(), 'backend', 'data');
const RUNTIME_DATA_DIR = '/tmp/weathernav';

const SEED_CITIES = [
  { name: '서울', region: '대한민국', lat: 37.5665, lon: 126.978 },
  { name: '부산', region: '대한민국', lat: 35.1796, lon: 129.0756 },
  { name: '제주', region: '대한민국', lat: 33.4996, lon: 126.5312 },
  { name: '인천', region: '대한민국', lat: 37.4563, lon: 126.7052 },
  { name: '도쿄', region: '일본', lat: 35.6762, lon: 139.6503 },
];

function ensureRuntimeSeeded() {
  if (!fs.existsSync(RUNTIME_DATA_DIR)) {
    fs.mkdirSync(RUNTIME_DATA_DIR, { recursive: true });
  }
  const files = ['weather_cache.json', 'geocode_cache.json', 'favorites.json', 'observations.jsonl'];
  for (const file of files) {
    const dest = path.join(RUNTIME_DATA_DIR, file);
    if (!fs.existsSync(dest)) {
      const src = path.join(BUNDLED_DATA_DIR, file);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, dest);
      } else {
        const defaultContent =
          file === 'favorites.json' ? '{"items":[]}' : file.endsWith('.jsonl') ? '' : '{}';
        fs.writeFileSync(dest, defaultContent, 'utf8');
      }
    }
  }
}

function readJson(file, fallback) {
  ensureRuntimeSeeded();
  const full = path.join(RUNTIME_DATA_DIR, file);
  try {
    const raw = fs.readFileSync(full, 'utf8');
    return raw.trim() ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  ensureRuntimeSeeded();
  const full = path.join(RUNTIME_DATA_DIR, file);
  fs.writeFileSync(full, JSON.stringify(data), 'utf8');
}

function getObservations(limit = 15, filterKey = '') {
  ensureRuntimeSeeded();
  const full = path.join(RUNTIME_DATA_DIR, 'observations.jsonl');
  try {
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/).filter(Boolean);
    const total = lines.length;
    const records = [];
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const obj = JSON.parse(lines[i]);
        if (!filterKey || obj.key === filterKey) {
          records.push(obj);
          if (records.length >= limit) break;
        }
      } catch {}
    }
    return { total, records };
  } catch {
    return { total: 0, records: [] };
  }
}

function appendObservation(record) {
  ensureRuntimeSeeded();
  const full = path.join(RUNTIME_DATA_DIR, 'observations.jsonl');
  fs.appendFileSync(full, JSON.stringify(record) + '\n', 'utf8');
}

function coordKey(lat, lon) {
  return `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'WeatherNav-Vercel/1.0' } });
  if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
  return res.json();
}

async function resolveLocationName(lat, lon) {
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=ko`;
    const data = await fetchJson(url);
    const city = data.city || data.locality || data.principalSubdivision;
    const parts = [data.principalSubdivision, data.countryName].filter(
      (v, i, arr) => v && v !== city && arr.indexOf(v) === i
    );
    if (city) {
      return { name: city, region: parts.join(', ') || '현재 좌표' };
    }
  } catch {}
  return {
    name: `위도 ${Number(lat).toFixed(2)}, 경도 ${Number(lon).toFixed(2)}`,
    region: '좌표 기반 위치',
  };
}

async function fetchAndStoreWeather({ lat, lon, name = '', region = '', source = 'search', force = false }) {
  const cache = readJson('weather_cache.json', {});
  const key = coordKey(lat, lon);
  const nowMs = Date.now();

  if (!force && cache[key]) {
    const cached = cache[key];
    const expMs = Date.parse(cached.expiresAt);
    if (!Number.isNaN(expMs) && nowMs < expMs) {
      const locOut = name
        ? { name, region, lat, lon, source }
        : { name: cached.location?.name || key, region: cached.location?.region || '', lat, lon, source };
      const { total } = getObservations(1);
      return {
        cacheHit: true,
        ingestedAt: cached.fetchedAt,
        expiresAt: cached.expiresAt,
        provider: cached.provider,
        location: locOut,
        weather: cached.weather,
        airQuality: cached.airQuality,
        observationCount: total,
        cachedLocations: Object.keys(cache).length,
      };
    }
  }

  let resolvedName = name;
  let resolvedRegion = region;
  if (!resolvedName) {
    const place = await resolveLocationName(lat, lon);
    resolvedName = place.name;
    resolvedRegion = place.region;
  }

  const weatherUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m` +
    `&hourly=temperature_2m,precipitation_probability,weather_code,is_day` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,wind_speed_10m_max` +
    `&timezone=auto&forecast_days=7`;

  const airUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
    `&current=pm10,pm2_5,us_aqi&timezone=auto`;

  const [weatherRes, airRes] = await Promise.allSettled([fetchJson(weatherUrl), fetchJson(airUrl)]);
  if (weatherRes.status !== 'fulfilled') {
    throw new Error('공식 기상 데이터를 가져오지 못했습니다.');
  }

  const weather = weatherRes.value;
  const airQuality = airRes.status === 'fulfilled' ? airRes.value : null;
  const fetchedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + CACHE_TTL_MINUTES * 60 * 1000).toISOString();
  const provider = 'Open-Meteo Official NWP (Best Match / CAMS Air Quality)';

  cache[key] = {
    fetchedAt,
    expiresAt,
    provider,
    location: { name: resolvedName, region: resolvedRegion, lat, lon },
    weather,
    airQuality,
  };
  writeJson('weather_cache.json', cache);

  const cur = weather.current || {};
  const aqCur = airQuality?.current || null;
  appendObservation({
    ingestedAt: fetchedAt,
    key,
    name: resolvedName,
    region: resolvedRegion,
    lat,
    lon,
    tempC: cur.temperature_2m,
    apparentC: cur.apparent_temperature,
    humidity: cur.relative_humidity_2m,
    windMs: cur.wind_speed_10m != null ? Math.round((cur.wind_speed_10m / 3.6) * 10) / 10 : null,
    pressureHpa: cur.pressure_msl,
    weatherCode: cur.weather_code,
    usAqi: aqCur ? aqCur.us_aqi : null,
    pm25: aqCur ? aqCur.pm2_5 : null,
    pm10: aqCur ? aqCur.pm10 : null,
    provider,
  });

  const { total } = getObservations(1);
  return {
    cacheHit: false,
    ingestedAt: fetchedAt,
    expiresAt,
    provider,
    location: { name: resolvedName, region: resolvedRegion, lat, lon, source },
    weather,
    airQuality,
    observationCount: total,
    cachedLocations: Object.keys(cache).length,
  };
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

module.exports = {
  CACHE_TTL_MINUTES,
  SEED_CITIES,
  readJson,
  writeJson,
  getObservations,
  coordKey,
  fetchJson,
  fetchAndStoreWeather,
  sendJson,
};
