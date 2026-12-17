# WeatherNav — 위치 기반 풀스택 날씨 브라우저

API 키 없이 공식 기상 모델 데이터를 수집·적재하는 **백엔드 스토리지 파이프라인**과 **위치 기반 프론트엔드 대시보드**가 연동되는 웹 애플리케이션입니다.

## 아키텍처

- **프론트엔드 (`index.html`, `styles.css`, `app.js`)**:
  - 브라우저 Geolocation GPS 현재 위치 감지 + BigDataCloud 역지오코딩
  - OpenStreetMap + Leaflet 기반 인터랙티브 위치 탐색 지도 (지도 클릭으로 좌표별 날씨 조회)
  - 24시간 기온 SVG 차트, 7일 주간 예보, 대기질(US AQI · PM2.5 · PM10), 풍향 나침반, 일출·일몰 진행 바
  - 로컬 백엔드 연결 시 REST API(`/api/*`) 통신, 정적 호스팅(GitHub Pages 등)에서는 자동 직접 API 폴백 지원
- **백엔드 (`backend/server.ps1`, `start-backend.bat`)**:
  - Windows 기본 PowerShell(`System.Net.HttpListener`) 기반 Zero-dependency REST API 서버
  - API 키 없이 **Open-Meteo Official NWP (Best Match)** 및 **CAMS Air Quality** 공식 데이터 수집
  - 수집 데이터를 `backend/data/`에 영구 적재:
    - `weather_cache.json`: 지역별 TTL(10분) 기상·대기질 캐시
    - `observations.jsonl`: 시간순 누적 관측 로그 (Append-only 시계열 적재)
    - `geocode_cache.json`: 도시 검색 결과 캐시
    - `favorites.json`: 즐겨찾기 위치 영구 저장

## 백엔드 API 엔드포인트

- `GET /api/health` — 서버 상태, 캐시 지역 수, 누적 관측 로그 건수
- `GET /api/weather?lat=...&lon=...&name=...&region=...&source=...&force=0|1` — 캐시 조회 또는 공식 API 수집·적재 후 반환
- `GET /api/locations/search?q=...` — 도시 검색 (지오코딩 캐시 우선)
- `GET /api/history?limit=12` — `observations.jsonl` 기반 최근 적재 관측 이력 조회
- `POST /api/ingest` — 주요 도시 일괄 수집·적재 실행
- `GET / POST / DELETE /api/favorites` — 백엔드 즐겨찾기 관리

## 실행 방법

1. `start-backend.bat` 더블클릭 (또는 PowerShell에서 `.\backend\server.ps1` 실행)
2. 브라우저에서 `http://localhost:8080/` 접속
