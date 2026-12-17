(() => {
  'use strict';

  const FAVORITES_KEY = 'weathernav_favorites_v1';
  const LAST_LOCATION_KEY = 'weathernav_last_loc_v1';
  const UNIT_KEY = 'weathernav_unit_v1';

  const PRESET_CITIES = [
    { name: '서울', region: '대한민국', lat: 37.5665, lon: 126.978, source: 'search' },
    { name: '부산', region: '대한민국', lat: 35.1796, lon: 129.0756, source: 'search' },
    { name: '제주', region: '대한민국', lat: 33.4996, lon: 126.5312, source: 'search' },
    { name: '인천', region: '대한민국', lat: 37.4563, lon: 126.7052, source: 'search' },
    { name: '도쿄', region: '일본', lat: 35.6762, lon: 139.6503, source: 'search' },
    { name: '뉴욕', region: '미국', lat: 40.7128, lon: -74.006, source: 'search' },
    { name: '런던', region: '영국', lat: 51.5074, lon: -0.1278, source: 'search' },
    { name: '파리', region: '프랑스', lat: 48.8566, lon: 2.3522, source: 'search' },
  ];

  const state = {
    unit: localStorage.getItem(UNIT_KEY) === 'F' ? 'F' : 'C',
    favorites: loadJSON(FAVORITES_KEY, []),
    currentLocation: null,
    weatherData: null,
    airData: null,
    searchResults: [],
    searchActiveIndex: -1,
    map: null,
    marker: null,
    accuracyCircle: null,
    clockTimer: null,
    backendAvailable: false,
    backendMeta: {
      cacheHit: false,
      cachedLocations: 0,
      observationCount: 0,
      provider: 'Open-Meteo Official NWP',
    },
    historyRecords: [],
  };

  // DOM References
  const el = {
    backendStatusPill: document.getElementById('backendStatusPill'),
    searchWrap: document.getElementById('searchWrap'),
    searchInput: document.getElementById('searchInput'),
    searchClearBtn: document.getElementById('searchClearBtn'),
    searchResults: document.getElementById('searchResults'),
    locateBtn: document.getElementById('locateBtn'),
    refreshBtn: document.getElementById('refreshBtn'),
    unitBtns: document.querySelectorAll('.unit-btn'),
    statusBanner: document.getElementById('statusBanner'),
    favoritesList: document.getElementById('favoritesList'),
    presetsList: document.getElementById('presetsList'),
    locationSourceBadge: document.getElementById('locationSourceBadge'),
    favoriteToggleBtn: document.getElementById('favoriteToggleBtn'),
    locationName: document.getElementById('locationName'),
    locationRegion: document.getElementById('locationRegion'),
    locationCoords: document.getElementById('locationCoords'),
    locationLocalTime: document.getElementById('locationLocalTime'),
    gpsAccuracy: document.getElementById('gpsAccuracy'),
    heroWeatherIcon: document.getElementById('heroWeatherIcon'),
    currentTemp: document.getElementById('currentTemp'),
    weatherCondition: document.getElementById('weatherCondition'),
    tempRange: document.getElementById('tempRange'),
    heroPrecipProb: document.getElementById('heroPrecipProb'),
    heroHumidity: document.getElementById('heroHumidity'),
    heroWind: document.getElementById('heroWind'),
    weatherMap: document.getElementById('weatherMap'),
    mapFallback: document.getElementById('mapFallback'),
    centerMapBtn: document.getElementById('centerMapBtn'),
    hourlyChartWrap: document.getElementById('hourlyChartWrap'),
    hourlyList: document.getElementById('hourlyList'),
    dailyList: document.getElementById('dailyList'),
    aqiValue: document.getElementById('aqiValue'),
    aqiBadge: document.getElementById('aqiBadge'),
    pmDetails: document.getElementById('pmDetails'),
    windSpeedDetail: document.getElementById('windSpeedDetail'),
    windArrow: document.getElementById('windArrow'),
    windDirText: document.getElementById('windDirText'),
    uvValue: document.getElementById('uvValue'),
    uvBadge: document.getElementById('uvBadge'),
    uvAdvice: document.getElementById('uvAdvice'),
    pressureValue: document.getElementById('pressureValue'),
    cloudCoverText: document.getElementById('cloudCoverText'),
    sunriseTime: document.getElementById('sunriseTime'),
    sunsetTime: document.getElementById('sunsetTime'),
    sunProgressFill: document.getElementById('sunProgressFill'),
    sunMarker: document.getElementById('sunMarker'),
    backendPipelineSub: document.getElementById('backendPipelineSub'),
    cacheStatusBadge: document.getElementById('cacheStatusBadge'),
    ingestNowBtn: document.getElementById('ingestNowBtn'),
    backendModeText: document.getElementById('backendModeText'),
    backendCachedCount: document.getElementById('backendCachedCount'),
    backendObsCount: document.getElementById('backendObsCount'),
    backendProviderText: document.getElementById('backendProviderText'),
    historyTableBody: document.getElementById('historyTableBody'),
    lastUpdated: document.getElementById('lastUpdated'),
  };

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors
    }
  }

  // Temperature formatting
  function convertTemp(celsius) {
    if (celsius == null || Number.isNaN(celsius)) return null;
    return state.unit === 'F' ? (celsius * 9) / 5 + 32 : celsius;
  }

  function formatTemp(celsius, withUnit = true) {
    const val = convertTemp(celsius);
    if (val == null) return '--°';
    const rounded = Math.round(val);
    return withUnit ? `${rounded}°${state.unit}` : `${rounded}°`;
  }

  function formatCoords(lat, lon) {
    const latDir = lat >= 0 ? 'N' : 'S';
    const lonDir = lon >= 0 ? 'E' : 'W';
    return `${Math.abs(lat).toFixed(4)}° ${latDir}, ${Math.abs(lon).toFixed(4)}° ${lonDir}`;
  }

  // WMO Weather Code Mapping (Korean)
  function describeWeatherCode(code, isDay = 1) {
    const map = {
      0: { label: '맑음', type: isDay ? 'clear-day' : 'clear-night', theme: isDay ? 'theme-day-clear' : 'theme-night' },
      1: { label: '대체로 맑음', type: isDay ? 'partly-day' : 'partly-night', theme: isDay ? 'theme-day-clear' : 'theme-night' },
      2: { label: '구름 조금', type: isDay ? 'partly-day' : 'partly-night', theme: isDay ? 'theme-day-cloudy' : 'theme-night' },
      3: { label: '흐림', type: 'cloudy', theme: isDay ? 'theme-day-cloudy' : 'theme-night' },
      45: { label: '안개', type: 'fog', theme: isDay ? 'theme-day-cloudy' : 'theme-night' },
      48: { label: '서리 안개', type: 'fog', theme: isDay ? 'theme-day-cloudy' : 'theme-night' },
      51: { label: '가벼운 이슬비', type: 'rain', theme: isDay ? 'theme-day-rain' : 'theme-night' },
      53: { label: '이슬비', type: 'rain', theme: isDay ? 'theme-day-rain' : 'theme-night' },
      55: { label: '강한 이슬비', type: 'rain', theme: isDay ? 'theme-day-rain' : 'theme-night' },
      56: { label: '어는 이슬비', type: 'snow', theme: 'theme-snow' },
      57: { label: '강한 어는 이슬비', type: 'snow', theme: 'theme-snow' },
      61: { label: '약한 비', type: 'rain', theme: isDay ? 'theme-day-rain' : 'theme-night' },
      63: { label: '비', type: 'rain', theme: isDay ? 'theme-day-rain' : 'theme-night' },
      65: { label: '강한 비', type: 'rain', theme: isDay ? 'theme-day-rain' : 'theme-night' },
      66: { label: '진눈깨비', type: 'snow', theme: 'theme-snow' },
      67: { label: '강한 진눈깨비', type: 'snow', theme: 'theme-snow' },
      71: { label: '약한 눈', type: 'snow', theme: 'theme-snow' },
      73: { label: '눈', type: 'snow', theme: 'theme-snow' },
      75: { label: '강한 눈', type: 'snow', theme: 'theme-snow' },
      77: { label: '싸락눈', type: 'snow', theme: 'theme-snow' },
      80: { label: '약한 소나기', type: 'rain', theme: isDay ? 'theme-day-rain' : 'theme-night' },
      81: { label: '소나기', type: 'rain', theme: isDay ? 'theme-day-rain' : 'theme-night' },
      82: { label: '강한 소나기', type: 'rain', theme: isDay ? 'theme-day-rain' : 'theme-night' },
      85: { label: '약한 눈보라', type: 'snow', theme: 'theme-snow' },
      86: { label: '강한 눈보라', type: 'snow', theme: 'theme-snow' },
      95: { label: '뇌우', type: 'thunder', theme: 'theme-day-rain' },
      96: { label: '우박 동반 뇌우', type: 'thunder', theme: 'theme-day-rain' },
      99: { label: '강한 우박 뇌우', type: 'thunder', theme: 'theme-day-rain' },
    };
    return map[code] || { label: '변동성 날씨', type: 'cloudy', theme: isDay ? 'theme-day-cloudy' : 'theme-night' };
  }

  // Crisp SVG Weather Icons
  function getWeatherSvg(type) {
    const sun = `<circle cx="32" cy="32" r="11" fill="#FFD166"/>
      <g stroke="#FFD166" stroke-width="3" stroke-linecap="round">
        <line x1="32" y1="10" x2="32" y2="15"/><line x1="32" y1="49" x2="32" y2="54"/>
        <line x1="10" y1="32" x2="15" y2="32"/><line x1="49" y1="32" x2="54" y2="32"/>
        <line x1="16.5" y1="16.5" x2="20" y2="20"/><line x1="44" y1="44" x2="47.5" y2="47.5"/>
        <line x1="47.5" y1="16.5" x2="44" y2="20"/><line x1="20" y1="44" x2="16.5" y2="47.5"/>
      </g>`;
    const moon = `<path d="M40 16a16 16 0 1 0 10 28 13 13 0 0 1-10-28Z" fill="#FDE68A"/>`;
    const cloud = `<path d="M19 46h26a9 9 0 0 0 1.4-17.89A12 12 0 0 0 23.2 25.5 9.5 9.5 0 0 0 19 46Z" fill="#F1F5F9" opacity="0.95"/>`;
    const cloudSmall = `<path d="M22 48h24a8 8 0 0 0 1.1-15.92A10.5 10.5 0 0 0 26.8 30a8.5 8.5 0 0 0-4.8 18Z" fill="#F8FAFC" opacity="0.96"/>`;

    let inner = cloud;
    switch (type) {
      case 'clear-day':
        inner = sun;
        break;
      case 'clear-night':
        inner = moon;
        break;
      case 'partly-day':
        inner = `<g transform="translate(-5,-5) scale(0.82)">${sun}</g>${cloudSmall}`;
        break;
      case 'partly-night':
        inner = `<g transform="translate(-3,-4) scale(0.82)">${moon}</g>${cloudSmall}`;
        break;
      case 'fog':
        inner = `<g transform="translate(0,-5)">${cloud}</g>
          <g stroke="#CBD5E1" stroke-width="3" stroke-linecap="round">
            <line x1="16" y1="47" x2="48" y2="47"/><line x1="20" y1="53" x2="44" y2="53"/>
          </g>`;
        break;
      case 'rain':
        inner = `<g transform="translate(0,-6)">${cloud}</g>
          <g stroke="#60C5FF" stroke-width="3" stroke-linecap="round">
            <line x1="24" y1="46" x2="21" y2="54"/><line x1="33" y1="46" x2="30" y2="54"/><line x1="42" y1="46" x2="39" y2="54"/>
          </g>`;
        break;
      case 'snow':
        inner = `<g transform="translate(0,-6)">${cloud}</g>
          <g fill="#E0F2FE">
            <circle cx="24" cy="50" r="2.5"/><circle cx="33" cy="53" r="2.5"/><circle cx="42" cy="49" r="2.5"/>
          </g>`;
        break;
      case 'thunder':
        inner = `<g transform="translate(0,-7)">${cloud}</g>
          <polygon points="33,40 26,50 32,50 29,59 40,47 34,47" fill="#FACC15"/>`;
        break;
      default:
        inner = cloud;
    }
    return `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
  }

  function showStatus(message, type = 'info', actionLabel = null, actionHandler = null) {
    el.statusBanner.className = `status-banner ${type}`;
    el.statusBanner.innerHTML = '';

    const textSpan = document.createElement('span');
    textSpan.textContent = message;
    el.statusBanner.appendChild(textSpan);

    const rightBox = document.createElement('div');
    rightBox.style.display = 'flex';
    rightBox.style.gap = '8px';
    rightBox.style.alignItems = 'center';

    if (actionLabel && actionHandler) {
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'btn-mini';
      actionBtn.textContent = actionLabel;
      actionBtn.addEventListener('click', actionHandler);
      rightBox.appendChild(actionBtn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', '알림 닫기');
    closeBtn.addEventListener('click', hideStatus);
    rightBox.appendChild(closeBtn);

    el.statusBanner.appendChild(rightBox);
    el.statusBanner.classList.remove('hidden');
  }

  function hideStatus() {
    el.statusBanner.classList.add('hidden');
  }

  // Reverse Geocode coordinates -> Korean location name
  async function reverseGeocode(lat, lon) {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=ko`;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Reverse geocode failed');
      const data = await res.json();
      const city = data.city || data.locality || data.principalSubdivision;
      const parts = [data.principalSubdivision, data.countryName].filter(
        (v, idx, arr) => v && v !== city && arr.indexOf(v) === idx
      );
      if (city) {
        return {
          name: city,
          region: parts.join(', ') || data.countryName || '현재 좌표',
        };
      }
    } catch {
      // Fallback below
    }
    return {
      name: `위도 ${lat.toFixed(2)}, 경도 ${lon.toFixed(2)}`,
      region: '좌표 기반 위치',
    };
  }

  // Backend Detection & Data Pipeline Helpers
  async function detectBackend() {
    if (!window.location.protocol.startsWith('http')) {
      setBackendOfflineMode();
      return false;
    }
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        setBackendOfflineMode();
        return false;
      }
      const data = await res.json();
      if (data && data.ok) {
        state.backendAvailable = true;
        state.backendMeta.cachedLocations = data.cachedLocations || 0;
        state.backendMeta.observationCount = data.observationCount || 0;
        updateBackendStatusUI();
        await Promise.all([syncFavoritesFromBackend(), loadBackendHistory()]);
        return true;
      }
    } catch {
      // Static mode fallback
    }
    setBackendOfflineMode();
    return false;
  }

  function setBackendOfflineMode() {
    state.backendAvailable = false;
    el.backendStatusPill.className = 'backend-pill backend-fallback';
    el.backendStatusPill.textContent = '정적 모드 (직접 API)';
    el.cacheStatusBadge.textContent = 'Static Fallback';
    el.backendModeText.textContent = '정적 호스팅 모드';
    el.backendCachedCount.textContent = '—';
    el.backendObsCount.textContent = '—';
    el.ingestNowBtn.disabled = true;
    el.ingestNowBtn.title = '로컬 백엔드 서버(start-backend.bat) 실행 시 사용 가능합니다';
    el.historyTableBody.innerHTML =
      '<tr><td colspan="7" class="muted">정적 호스팅(GitHub Pages/파일 열기) 환경입니다. 로컬에서 start-backend.bat을 실행하면 백엔드 데이터 적재 및 이력 조회가 활성화됩니다.</td></tr>';
  }

  function updateBackendStatusUI() {
    if (!state.backendAvailable) return;
    el.backendStatusPill.className = 'backend-pill backend-online';
    el.backendStatusPill.textContent = '백엔드 연결됨';
    el.ingestNowBtn.disabled = false;
    el.cacheStatusBadge.textContent = state.backendMeta.cacheHit
      ? 'Cache HIT (백엔드 적재)'
      : 'Fresh Ingest (공식 수집)';
    el.backendModeText.textContent = state.backendMeta.cacheHit ? '백엔드 캐시 응답' : '공식 API 수집 후 적재';
    el.backendCachedCount.textContent = `${state.backendMeta.cachedLocations}곳`;
    el.backendObsCount.textContent = `${state.backendMeta.observationCount}건`;
    el.backendProviderText.textContent = state.backendMeta.provider || 'Open-Meteo Official NWP';
  }

  async function syncFavoritesFromBackend() {
    if (!state.backendAvailable) return;
    try {
      const res = await fetch('/api/favorites', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.favorites)) {
        state.favorites = data.favorites;
        saveJSON(FAVORITES_KEY, state.favorites);
        updateFavoriteButtonState();
        renderLocationChips();
      }
    } catch {}
  }

  async function loadBackendHistory() {
    if (!state.backendAvailable) return;
    try {
      const res = await fetch('/api/history?limit=12', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      state.historyRecords = Array.isArray(data.records) ? data.records : [];
      state.backendMeta.observationCount = data.totalObservations ?? state.historyRecords.length;
      state.backendMeta.cachedLocations = data.cachedLocations ?? state.backendMeta.cachedLocations;
      updateBackendStatusUI();
      renderHistoryTable();
    } catch {}
  }

  function renderHistoryTable() {
    if (!state.backendAvailable) return;
    el.historyTableBody.innerHTML = '';
    if (!state.historyRecords.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 7;
      td.className = 'muted';
      td.textContent = '아직 적재된 관측 로그가 없습니다.';
      tr.appendChild(td);
      el.historyTableBody.appendChild(tr);
      return;
    }

    state.historyRecords.forEach((rec) => {
      const tr = document.createElement('tr');
      const timeStr = rec.ingestedAt
        ? new Date(rec.ingestedAt).toLocaleString('ko-KR', {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        : '—';

      const cols = [
        timeStr,
        rec.name || rec.key || '—',
        formatTemp(rec.tempC),
        formatTemp(rec.apparentC),
        rec.humidity != null ? `${Math.round(rec.humidity)}%` : '—',
        rec.windMs != null ? `${rec.windMs} m/s` : '—',
        rec.usAqi != null ? String(Math.round(rec.usAqi)) : '—',
      ];
      cols.forEach((val) => {
        const td = document.createElement('td');
        td.textContent = val;
        tr.appendChild(td);
      });
      el.historyTableBody.appendChild(tr);
    });
  }

  async function triggerBatchIngestion() {
    if (!state.backendAvailable) return;
    el.ingestNowBtn.disabled = true;
    el.ingestNowBtn.textContent = '수집 중...';
    try {
      const res = await fetch('/api/ingest', { method: 'POST' });
      if (!res.ok) throw new Error('일괄 수집 요청 실패');
      const data = await res.json();
      state.backendMeta.observationCount = data.totalObservations ?? state.backendMeta.observationCount;
      state.backendMeta.cachedLocations = data.cachedLocations ?? state.backendMeta.cachedLocations;
      state.backendMeta.cacheHit = false;
      updateBackendStatusUI();
      await loadBackendHistory();
      showStatus(`주요 ${data.ingestedCount}개 도시 공식 날씨 데이터를 백엔드에 적재했습니다.`, 'info');
    } catch (err) {
      showStatus(`일괄 수집 오류: ${err.message}`, 'error');
    } finally {
      el.ingestNowBtn.disabled = false;
      el.ingestNowBtn.textContent = '주요 도시 일괄 수집·적재';
    }
  }

  // Fetch Weather + Air Quality (Backend-first with static fallback)
  async function loadWeatherForLocation(location, forceRefresh = false) {
    state.currentLocation = { ...location };
    saveJSON(LAST_LOCATION_KEY, state.currentLocation);

    el.refreshBtn.classList.add('spinning');
    renderLocationHeader();
    updateMapMarker(location.lat, location.lon, location.name, location.accuracy);

    try {
      if (state.backendAvailable) {
        const params = new URLSearchParams({
          lat: String(location.lat),
          lon: String(location.lon),
          name: location.name || '',
          region: location.region || '',
          source: location.source || 'search',
          force: forceRefresh ? '1' : '0',
        });
        const res = await fetch(`/api/weather?${params.toString()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('백엔드 날씨 API 응답 오류');
        const payload = await res.json();
        state.weatherData = payload.weather;
        state.airData = payload.airQuality || null;
        if (payload.location) {
          state.currentLocation = { ...location, ...payload.location };
          renderLocationHeader();
        }
        state.backendMeta = {
          cacheHit: Boolean(payload.cacheHit),
          cachedLocations: payload.cachedLocations ?? state.backendMeta.cachedLocations,
          observationCount: payload.observationCount ?? state.backendMeta.observationCount,
          provider: payload.provider || 'Open-Meteo Official NWP',
        };
        updateBackendStatusUI();
        loadBackendHistory();
      } else {
        const weatherUrl =
          `https://api.open-meteo.com/v1/forecast?latitude=${location.lat}&longitude=${location.lon}` +
          `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m` +
          `&hourly=temperature_2m,precipitation_probability,weather_code,is_day` +
          `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,wind_speed_10m_max` +
          `&timezone=auto&forecast_days=7`;

        const airUrl =
          `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${location.lat}&longitude=${location.lon}` +
          `&current=pm10,pm2_5,us_aqi&timezone=auto`;

        const [weatherRes, airRes] = await Promise.allSettled([fetch(weatherUrl), fetch(airUrl)]);

        if (weatherRes.status !== 'fulfilled' || !weatherRes.value.ok) {
          throw new Error('날씨 API 응답을 받지 못했습니다.');
        }
        state.weatherData = await weatherRes.value.json();

        if (airRes.status === 'fulfilled' && airRes.value.ok) {
          state.airData = await airRes.value.json();
        } else {
          state.airData = null;
        }
      }

      renderAllWeather();
      const now = new Date();
      el.lastUpdated.textContent = `마지막 업데이트: ${now.toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })}`;
    } catch (err) {
      showStatus(
        `날씨 데이터를 불러오지 못했습니다. (${err.message})`,
        'error',
        '다시 시도',
        () => loadWeatherForLocation(state.currentLocation, forceRefresh)
      );
    } finally {
      el.refreshBtn.classList.remove('spinning');
    }
  }

  function renderLocationHeader() {
    const loc = state.currentLocation;
    if (!loc) return;

    el.locationName.textContent = loc.name;
    el.locationRegion.textContent = loc.region || '—';
    el.locationCoords.textContent = formatCoords(loc.lat, loc.lon);

    el.locationSourceBadge.className = 'badge';
    if (loc.source === 'gps') {
      el.locationSourceBadge.classList.add('badge-gps');
      el.locationSourceBadge.textContent = 'GPS 현재 위치';
    } else if (loc.source === 'map') {
      el.locationSourceBadge.classList.add('badge-map');
      el.locationSourceBadge.textContent = '지도 선택 위치';
    } else {
      el.locationSourceBadge.classList.add('badge-search');
      el.locationSourceBadge.textContent = '검색·저장 위치';
    }

    if (loc.source === 'gps' && loc.accuracy) {
      el.gpsAccuracy.textContent = `정확도 ±${Math.round(loc.accuracy)}m`;
      el.gpsAccuracy.classList.remove('hidden');
    } else {
      el.gpsAccuracy.classList.add('hidden');
    }

    updateFavoriteButtonState();
    renderLocationChips();
  }

  function renderAllWeather() {
    if (!state.weatherData) return;
    const { current, hourly, daily, utc_offset_seconds: offsetSec = 0 } = state.weatherData;

    const info = describeWeatherCode(current.weather_code, current.is_day);
    document.body.className = info.theme;

    // Hero section
    el.heroWeatherIcon.innerHTML = getWeatherSvg(info.type);
    el.currentTemp.textContent = formatTemp(current.temperature_2m, false);
    el.weatherCondition.textContent = info.label;

    const todayMax = daily.temperature_2m_max?.[0];
    const todayMin = daily.temperature_2m_min?.[0];
    el.tempRange.textContent = `최고 ${formatTemp(todayMax, false)} / 최저 ${formatTemp(todayMin, false)} · 체감 ${formatTemp(current.apparent_temperature)}`;

    const todayPop = daily.precipitation_probability_max?.[0] ?? 0;
    el.heroPrecipProb.textContent = `${todayPop}%`;
    el.heroHumidity.textContent = `${Math.round(current.relative_humidity_2m)}%`;
    el.heroWind.textContent = `${(current.wind_speed_10m / 3.6).toFixed(1)} m/s`;

    // Local clock at target location
    startLocationClock(offsetSec);

    // Update map popup with temperature
    if (state.marker && state.currentLocation) {
      state.marker
        .bindPopup(
          `<strong>${escapeHtml(state.currentLocation.name)}</strong><br/>${formatTemp(current.temperature_2m)} · ${info.label}`
        )
        .openPopup();
    }

    renderHourly(hourly, current.time);
    renderDaily(daily);
    renderDetails(current, daily, offsetSec);
  }

  function startLocationClock(utcOffsetSeconds) {
    if (state.clockTimer) clearInterval(state.clockTimer);

    const update = () => {
      const nowUtcMs = Date.now();
      const targetDate = new Date(nowUtcMs + utcOffsetSeconds * 1000);
      const hh = String(targetDate.getUTCHours()).padStart(2, '0');
      const mm = String(targetDate.getUTCMinutes()).padStart(2, '0');
      const month = targetDate.getUTCMonth() + 1;
      const day = targetDate.getUTCDate();
      const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
      const dow = weekdays[targetDate.getUTCDay()];
      el.locationLocalTime.textContent = `현지 ${month}/${day}(${dow}) ${hh}:${mm}`;
    };

    update();
    state.clockTimer = setInterval(update, 15000);
  }

  function renderHourly(hourly, currentIso) {
    if (!hourly || !hourly.time) return;

    // Find current hour index
    const currentPrefix = currentIso ? currentIso.slice(0, 13) : '';
    let startIdx = hourly.time.findIndex((t) => t.startsWith(currentPrefix));
    if (startIdx < 0) startIdx = 0;

    const sliceCount = 24;
    const items = [];
    for (let i = startIdx; i < Math.min(startIdx + sliceCount, hourly.time.length); i++) {
      items.push({
        time: hourly.time[i],
        tempC: hourly.temperature_2m[i],
        pop: hourly.precipitation_probability?.[i] ?? 0,
        code: hourly.weather_code[i],
        isDay: hourly.is_day?.[i] ?? 1,
        isNow: i === startIdx,
      });
    }

    renderHourlyChart(items);

    el.hourlyList.innerHTML = '';
    items.forEach((item) => {
      const card = document.createElement('div');
      card.className = `hourly-item${item.isNow ? ' now' : ''}`;

      const timeEl = document.createElement('span');
      timeEl.className = 'hourly-time';
      timeEl.textContent = item.isNow ? '지금' : `${item.time.slice(11, 13)}시`;

      const iconEl = document.createElement('div');
      iconEl.className = 'hourly-icon';
      iconEl.innerHTML = getWeatherSvg(describeWeatherCode(item.code, item.isDay).type);

      const tempEl = document.createElement('span');
      tempEl.className = 'hourly-temp';
      tempEl.textContent = formatTemp(item.tempC, false);

      const popEl = document.createElement('span');
      popEl.className = 'hourly-pop';
      popEl.textContent = item.pop > 0 ? `💧${item.pop}%` : '';

      card.append(timeEl, iconEl, tempEl, popEl);
      el.hourlyList.appendChild(card);
    });
  }

  function renderHourlyChart(items) {
    if (!items.length) {
      el.hourlyChartWrap.innerHTML = '';
      return;
    }

    const temps = items.map((i) => convertTemp(i.tempC));
    const minT = Math.min(...temps);
    const maxT = Math.max(...temps);
    const span = Math.max(maxT - minT, 2);

    const width = Math.max(720, items.length * 46);
    const height = 112;
    const padX = 24;
    const padTop = 24;
    const padBottom = 20;
    const plotH = height - padTop - padBottom;

    const points = items.map((item, idx) => {
      const x = padX + (idx / Math.max(items.length - 1, 1)) * (width - padX * 2);
      const val = convertTemp(item.tempC);
      const y = padTop + ((maxT - val) / span) * plotH;
      return { x, y, val: Math.round(val), label: idx === 0 ? '지금' : `${item.time.slice(11, 13)}h` };
    });

    const linePath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${height - 6} L ${points[0].x.toFixed(1)} ${height - 6} Z`;

    const dotsAndLabels = points
      .map((p, i) => {
        const showLabel = i % 2 === 0 || i === points.length - 1;
        return `
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${i === 0 ? 4.5 : 3}" fill="${i === 0 ? '#FFD166' : '#7DD3FC'}" />
          ${
            showLabel
              ? `<text x="${p.x.toFixed(1)}" y="${(p.y - 8).toFixed(1)}" text-anchor="middle" fill="#F8FBFF" font-size="11" font-family="Outfit, sans-serif" font-weight="600">${p.val}°</text>`
              : ''
          }
        `;
      })
      .join('');

    el.hourlyChartWrap.innerHTML = `
      <svg class="hourly-chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
        <defs>
          <linearGradient id="tempAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#60C5FF" stop-opacity="0.38" />
            <stop offset="100%" stop-color="#60C5FF" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        <path d="${areaPath}" fill="url(#tempAreaGrad)" />
        <path d="${linePath}" fill="none" stroke="#60C5FF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
        ${dotsAndLabels}
      </svg>
    `;
  }

  function renderDaily(daily) {
    if (!daily || !daily.time) return;

    const globalMin = Math.min(...daily.temperature_2m_min);
    const globalMax = Math.max(...daily.temperature_2m_max);
    const globalSpan = Math.max(globalMax - globalMin, 1);

    const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
    el.dailyList.innerHTML = '';

    daily.time.forEach((dateStr, i) => {
      const [y, m, d] = dateStr.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      const dayLabel = i === 0 ? '오늘' : `${m}/${d} (${weekdays[dt.getUTCDay()]})`;

      const minC = daily.temperature_2m_min[i];
      const maxC = daily.temperature_2m_max[i];
      const pop = daily.precipitation_probability_max?.[i] ?? 0;
      const code = daily.weather_code[i];

      const leftPct = ((minC - globalMin) / globalSpan) * 100;
      const widthPct = Math.max(((maxC - minC) / globalSpan) * 100, 6);

      const row = document.createElement('div');
      row.className = 'daily-row';

      const dayEl = document.createElement('span');
      dayEl.className = 'daily-day';
      dayEl.textContent = dayLabel;

      const iconEl = document.createElement('div');
      iconEl.className = 'daily-icon';
      iconEl.innerHTML = getWeatherSvg(describeWeatherCode(code, 1).type);

      const popEl = document.createElement('span');
      popEl.className = 'daily-pop';
      popEl.textContent = pop > 0 ? `💧${pop}%` : '—';

      const barWrap = document.createElement('div');
      barWrap.className = 'daily-temp-bar';

      const minSpan = document.createElement('span');
      minSpan.className = 'temp-min-lbl';
      minSpan.textContent = formatTemp(minC, false);

      const track = document.createElement('div');
      track.className = 'range-track';
      const fill = document.createElement('div');
      fill.className = 'range-fill';
      fill.style.left = `${leftPct.toFixed(1)}%`;
      fill.style.width = `${widthPct.toFixed(1)}%`;
      track.appendChild(fill);

      const maxSpan = document.createElement('span');
      maxSpan.className = 'temp-max-lbl';
      maxSpan.textContent = formatTemp(maxC, false);

      barWrap.append(minSpan, track, maxSpan);
      row.append(dayEl, iconEl, popEl, barWrap);
      el.dailyList.appendChild(row);
    });
  }

  function renderDetails(current, daily, utcOffsetSeconds) {
    // Air Quality
    const aq = state.airData?.current;
    if (aq && aq.us_aqi != null) {
      const aqi = Math.round(aq.us_aqi);
      el.aqiValue.textContent = aqi;
      const level = getAqiLevel(aqi);
      el.aqiBadge.textContent = level.label;
      el.aqiBadge.className = `aqi-pill ${level.cls}`;
      const pm25 = aq.pm2_5 != null ? aq.pm2_5.toFixed(1) : '--';
      const pm10 = aq.pm10 != null ? aq.pm10.toFixed(1) : '--';
      el.pmDetails.textContent = `초미세(PM2.5) ${pm25} · 미세(PM10) ${pm10} µg/m³`;
    } else {
      el.aqiValue.textContent = '--';
      el.aqiBadge.textContent = '정보 없음';
      el.aqiBadge.className = 'aqi-pill';
      el.pmDetails.textContent = '대기질 데이터를 지원하지 않는 좌표입니다';
    }

    // Wind
    const windMs = (current.wind_speed_10m / 3.6).toFixed(1);
    const windDeg = Math.round(current.wind_direction_10m || 0);
    el.windSpeedDetail.textContent = `${windMs} m/s`;
    el.windArrow.style.transform = `rotate(${windDeg}deg)`;
    el.windDirText.textContent = `풍향 ${windDeg}° (${degToCompassKo(windDeg)}) · 시속 ${Math.round(current.wind_speed_10m)} km/h`;

    // UV Index
    const uv = daily.uv_index_max?.[0];
    if (uv != null) {
      el.uvValue.textContent = uv.toFixed(1);
      const uvInfo = getUvLevel(uv);
      el.uvBadge.textContent = uvInfo.label;
      el.uvBadge.className = `aqi-pill ${uvInfo.cls}`;
      el.uvAdvice.textContent = uvInfo.advice;
    }

    // Pressure & Clouds
    el.pressureValue.textContent = `${Math.round(current.pressure_msl)} hPa`;
    el.cloudCoverText.textContent = `구름 양 ${Math.round(current.cloud_cover)}% · 현재 강수량 ${current.precipitation} mm`;

    // Sunrise / Sunset
    const sunriseIso = daily.sunrise?.[0];
    const sunsetIso = daily.sunset?.[0];
    if (sunriseIso && sunsetIso) {
      el.sunriseTime.textContent = sunriseIso.slice(11, 16);
      el.sunsetTime.textContent = sunsetIso.slice(11, 16);

      const riseMin = isoHourMinuteToMinutes(sunriseIso);
      const setMin = isoHourMinuteToMinutes(sunsetIso);
      const targetNow = new Date(Date.now() + utcOffsetSeconds * 1000);
      const nowMin = targetNow.getUTCHours() * 60 + targetNow.getUTCMinutes();

      let pct = 0;
      if (setMin > riseMin) {
        pct = ((nowMin - riseMin) / (setMin - riseMin)) * 100;
      }
      pct = Math.max(0, Math.min(100, pct));
      el.sunProgressFill.style.width = `${pct.toFixed(1)}%`;
      el.sunMarker.style.left = `${pct.toFixed(1)}%`;
    }
  }

  function isoHourMinuteToMinutes(iso) {
    const [h, m] = iso.slice(11, 16).split(':').map(Number);
    return h * 60 + m;
  }

  function getAqiLevel(aqi) {
    if (aqi <= 50) return { label: '좋음', cls: 'level-good' };
    if (aqi <= 100) return { label: '보통', cls: 'level-moderate' };
    if (aqi <= 150) return { label: '민감군 나쁨', cls: 'level-bad' };
    return { label: '나쁨', cls: 'level-very-bad' };
  }

  function getUvLevel(uv) {
    if (uv < 3) return { label: '낮음', cls: 'level-good', advice: '야외 활동에 무리가 없는 수준입니다' };
    if (uv < 6) return { label: '보통', cls: 'level-moderate', advice: '장시간 외출 시 선크림을 권장합니다' };
    if (uv < 8) return { label: '높음', cls: 'level-bad', advice: '자외선 차단제·선글라스를 착용하세요' };
    return { label: '매우 높음', cls: 'level-very-bad', advice: '한낮 직사광선 노출을 피하세요' };
  }

  function degToCompassKo(deg) {
    const dirs = ['북풍', '북동풍', '동풍', '남동풍', '남풍', '남서풍', '서풍', '북서풍'];
    return dirs[Math.round(deg / 45) % 8];
  }

  // Geolocation
  function requestCurrentPosition(isInitial = false) {
    if (!('geolocation' in navigator)) {
      if (!isInitial) {
        showStatus('이 브라우저는 위치 정보(Geolocation)를 지원하지 않습니다.', 'warn');
      }
      fallbackToDefaultLocation();
      return;
    }

    el.locateBtn.disabled = true;
    const labelSpan = el.locateBtn.querySelector('span:last-child');
    if (labelSpan) labelSpan.textContent = '탐색 중...';

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        hideStatus();
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const accuracy = pos.coords.accuracy;
        const place = await reverseGeocode(lat, lon);
        el.locateBtn.disabled = false;
        if (labelSpan) labelSpan.textContent = '내 위치';

        await loadWeatherForLocation({
          name: place.name,
          region: place.region,
          lat,
          lon,
          accuracy,
          source: 'gps',
        });
      },
      (err) => {
        el.locateBtn.disabled = false;
        if (labelSpan) labelSpan.textContent = '내 위치';

        const reasonMap = {
          1: '위치 권한이 거부되었습니다. 브라우저 주소창의 위치 권한을 허용하거나 도시를 검색해 주세요.',
          2: '현재 위치 정보를 확인할 수 없습니다.',
          3: '위치 탐색 시간이 초과되었습니다.',
        };
        const msg = reasonMap[err.code] || '위치 감지에 실패했습니다.';
        showStatus(`${msg} 기본 위치 날씨를 표시합니다.`, 'warn', '권한 재시도', () =>
          requestCurrentPosition(false)
        );
        if (!state.currentLocation) {
          fallbackToDefaultLocation();
        }
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 }
    );
  }

  function fallbackToDefaultLocation() {
    const saved = loadJSON(LAST_LOCATION_KEY, null);
    if (saved && typeof saved.lat === 'number' && typeof saved.lon === 'number') {
      loadWeatherForLocation(saved);
    } else {
      loadWeatherForLocation(PRESET_CITIES[0]);
    }
  }

  // City Search (Open-Meteo Geocoding)
  let searchDebounce = null;
  async function handleSearchInput() {
    const query = el.searchInput.value.trim();
    el.searchClearBtn.classList.toggle('hidden', query.length === 0);

    if (searchDebounce) clearTimeout(searchDebounce);
    if (query.length < 1) {
      closeSearchDropdown();
      return;
    }

    searchDebounce = setTimeout(async () => {
      try {
        const url = state.backendAvailable
          ? `/api/locations/search?q=${encodeURIComponent(query)}`
          : `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=8&language=ko&format=json`;
        const res = await fetch(url);
        if (!res.ok) throw new Error('Search failed');
        const data = await res.json();
        state.searchResults = data.results || [];
        state.searchActiveIndex = -1;
        renderSearchResults();
      } catch {
        state.searchResults = [];
        renderSearchResults(true);
      }
    }, 260);
  }

  function renderSearchResults(hasError = false) {
    el.searchResults.innerHTML = '';

    if (hasError) {
      const li = document.createElement('li');
      li.className = 'search-item';
      li.textContent = '검색 요청 중 오류가 발생했습니다.';
      el.searchResults.appendChild(li);
      el.searchResults.classList.remove('hidden');
      return;
    }

    if (state.searchResults.length === 0) {
      const li = document.createElement('li');
      li.className = 'search-item';
      li.textContent = '일치하는 지역을 찾지 못했습니다.';
      el.searchResults.appendChild(li);
      el.searchResults.classList.remove('hidden');
      return;
    }

    state.searchResults.forEach((item, idx) => {
      const li = document.createElement('li');
      li.className = `search-item${idx === state.searchActiveIndex ? ' active' : ''}`;
      li.setAttribute('role', 'option');

      const left = document.createElement('div');
      const main = document.createElement('div');
      main.className = 'search-item-main';
      main.textContent = item.name;

      const sub = document.createElement('div');
      sub.className = 'search-item-sub';
      sub.textContent = [item.admin1, item.country].filter(Boolean).join(', ') || '—';

      left.append(main, sub);

      const coords = document.createElement('span');
      coords.className = 'search-item-coords';
      coords.textContent = `${item.latitude.toFixed(2)}, ${item.longitude.toFixed(2)}`;

      li.append(left, coords);
      li.addEventListener('click', () => selectSearchItem(item));
      el.searchResults.appendChild(li);
    });

    el.searchResults.classList.remove('hidden');
  }

  function selectSearchItem(item) {
    closeSearchDropdown();
    el.searchInput.value = item.name;
    el.searchClearBtn.classList.remove('hidden');
    hideStatus();
    loadWeatherForLocation({
      name: item.name,
      region: [item.admin1, item.country].filter(Boolean).join(', '),
      lat: item.latitude,
      lon: item.longitude,
      source: 'search',
    });
  }

  function closeSearchDropdown() {
    el.searchResults.classList.add('hidden');
    state.searchActiveIndex = -1;
  }

  // Favorites Management
  function isSameLocation(a, b) {
    if (!a || !b) return false;
    return Math.abs(a.lat - b.lat) < 0.02 && Math.abs(a.lon - b.lon) < 0.02;
  }

  function updateFavoriteButtonState() {
    const loc = state.currentLocation;
    const isFav = loc && state.favorites.some((f) => isSameLocation(f, loc));
    el.favoriteToggleBtn.classList.toggle('active', Boolean(isFav));
    el.favoriteToggleBtn.textContent = isFav ? '★' : '☆';
  }

  async function toggleFavorite() {
    const loc = state.currentLocation;
    if (!loc) return;
    if (state.backendAvailable) {
      try {
        const res = await fetch('/api/favorites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: loc.name,
            region: loc.region,
            lat: loc.lat,
            lon: loc.lon,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          state.favorites = data.favorites || [];
          saveJSON(FAVORITES_KEY, state.favorites);
          updateFavoriteButtonState();
          renderLocationChips();
          return;
        }
      } catch {}
    }
    const idx = state.favorites.findIndex((f) => isSameLocation(f, loc));
    if (idx >= 0) {
      state.favorites.splice(idx, 1);
    } else {
      state.favorites.unshift({
        name: loc.name,
        region: loc.region,
        lat: loc.lat,
        lon: loc.lon,
        source: 'search',
      });
      if (state.favorites.length > 10) state.favorites.pop();
    }
    saveJSON(FAVORITES_KEY, state.favorites);
    updateFavoriteButtonState();
    renderLocationChips();
  }

  function renderLocationChips() {
    // Favorites
    el.favoritesList.innerHTML = '';
    if (state.favorites.length === 0) {
      const hint = document.createElement('span');
      hint.className = 'empty-hint';
      hint.textContent = '★ 버튼으로 위치를 저장하세요';
      el.favoritesList.appendChild(hint);
    } else {
      state.favorites.forEach((fav, idx) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `loc-chip${isSameLocation(fav, state.currentLocation) ? ' active' : ''}`;

        const label = document.createElement('span');
        label.textContent = fav.name;

        const rm = document.createElement('span');
        rm.className = 'chip-remove';
        rm.textContent = '✕';
        rm.title = '즐겨찾기 삭제';
        rm.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (state.backendAvailable) {
            try {
              const res = await fetch(
                `/api/favorites?lat=${encodeURIComponent(fav.lat)}&lon=${encodeURIComponent(fav.lon)}`,
                { method: 'DELETE' }
              );
              if (res.ok) {
                const data = await res.json();
                state.favorites = data.favorites || [];
                saveJSON(FAVORITES_KEY, state.favorites);
                updateFavoriteButtonState();
                renderLocationChips();
                return;
              }
            } catch {}
          }
          state.favorites.splice(idx, 1);
          saveJSON(FAVORITES_KEY, state.favorites);
          updateFavoriteButtonState();
          renderLocationChips();
        });

        chip.append(label, rm);
        chip.addEventListener('click', () => {
          hideStatus();
          loadWeatherForLocation({ ...fav, source: 'search' });
        });
        el.favoritesList.appendChild(chip);
      });
    }

    // Presets
    el.presetsList.innerHTML = '';
    PRESET_CITIES.forEach((city) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `loc-chip${isSameLocation(city, state.currentLocation) ? ' active' : ''}`;
      chip.textContent = city.name;
      chip.addEventListener('click', () => {
        hideStatus();
        loadWeatherForLocation(city);
      });
      el.presetsList.appendChild(chip);
    });
  }

  // Interactive Leaflet Map
  function initMap() {
    if (typeof L === 'undefined') {
      el.mapFallback.classList.remove('hidden');
      return;
    }

    try {
      state.map = L.map('weatherMap', {
        center: [37.5665, 126.978],
        zoom: 10,
        zoomControl: true,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; OpenStreetMap',
      }).addTo(state.map);

      state.map.on('click', async (e) => {
        const { lat, lng } = e.latlng;
        hideStatus();
        const place = await reverseGeocode(lat, lng);
        loadWeatherForLocation({
          name: place.name,
          region: place.region,
          lat,
          lon: lng,
          source: 'map',
        });
      });
    } catch {
      el.mapFallback.classList.remove('hidden');
    }
  }

  function updateMapMarker(lat, lon, label, accuracy = null) {
    if (!state.map || typeof L === 'undefined') return;

    state.map.setView([lat, lon], accuracy ? 12 : 10, { animate: true });

    if (state.marker) {
      state.marker.setLatLng([lat, lon]);
    } else {
      state.marker = L.marker([lat, lon]).addTo(state.map);
    }
    state.marker.bindPopup(`<strong>${escapeHtml(label)}</strong>`);

    if (state.accuracyCircle) {
      state.map.removeLayer(state.accuracyCircle);
      state.accuracyCircle = null;
    }
    if (accuracy && accuracy > 0) {
      state.accuracyCircle = L.circle([lat, lon], {
        radius: Math.min(accuracy, 5000),
        color: '#34d399',
        fillColor: '#34d399',
        fillOpacity: 0.14,
        weight: 1.5,
      }).addTo(state.map);
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Event Wiring
  function bindEvents() {
    el.locateBtn.addEventListener('click', () => requestCurrentPosition(false));

    el.refreshBtn.addEventListener('click', () => {
      if (state.currentLocation) loadWeatherForLocation(state.currentLocation, true);
    });

    el.ingestNowBtn.addEventListener('click', triggerBatchIngestion);

    el.favoriteToggleBtn.addEventListener('click', toggleFavorite);

    el.centerMapBtn.addEventListener('click', () => {
      if (state.map && state.currentLocation) {
        state.map.setView([state.currentLocation.lat, state.currentLocation.lon], 11, { animate: true });
      }
    });

    el.unitBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.unit === state.unit);
      btn.addEventListener('click', () => {
        const nextUnit = btn.dataset.unit;
        if (nextUnit === state.unit) return;
        state.unit = nextUnit;
        localStorage.setItem(UNIT_KEY, nextUnit);
        el.unitBtns.forEach((b) => b.classList.toggle('active', b.dataset.unit === state.unit));
        renderAllWeather();
        renderHistoryTable();
      });
    });

    el.searchInput.addEventListener('input', handleSearchInput);
    el.searchInput.addEventListener('keydown', (e) => {
      if (el.searchResults.classList.contains('hidden') || state.searchResults.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        state.searchActiveIndex = (state.searchActiveIndex + 1) % state.searchResults.length;
        renderSearchResults();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.searchActiveIndex =
          (state.searchActiveIndex - 1 + state.searchResults.length) % state.searchResults.length;
        renderSearchResults();
      } else if (e.key === 'Enter' && state.searchActiveIndex >= 0) {
        e.preventDefault();
        selectSearchItem(state.searchResults[state.searchActiveIndex]);
      } else if (e.key === 'Escape') {
        closeSearchDropdown();
      }
    });

    el.searchClearBtn.addEventListener('click', () => {
      el.searchInput.value = '';
      el.searchClearBtn.classList.add('hidden');
      closeSearchDropdown();
      el.searchInput.focus();
    });

    document.addEventListener('click', (e) => {
      if (!el.searchWrap.contains(e.target)) {
        closeSearchDropdown();
      }
    });
  }

  // Init
  async function init() {
    bindEvents();
    initMap();
    renderLocationChips();
    await detectBackend();
    requestCurrentPosition(true);
  }

  init();
})();
