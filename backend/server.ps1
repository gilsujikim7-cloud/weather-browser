param(
  [int]$Port = 8080,
  [int]$CacheTtlMinutes = 10
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web
[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12

$RootDir = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $PSScriptRoot 'data'
if (-not (Test-Path $DataDir)) {
  New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}

$WeatherCacheFile = Join-Path $DataDir 'weather_cache.json'
$GeocodeCacheFile = Join-Path $DataDir 'geocode_cache.json'
$FavoritesFile    = Join-Path $DataDir 'favorites.json'
$ObservationsFile = Join-Path $DataDir 'observations.jsonl'

$SeedCities = @(
  @{ name = '서울'; region = '대한민국'; lat = 37.5665; lon = 126.9780 },
  @{ name = '부산'; region = '대한민국'; lat = 35.1796; lon = 129.0756 },
  @{ name = '제주'; region = '대한민국'; lat = 33.4996; lon = 126.5312 },
  @{ name = '인천'; region = '대한민국'; lat = 37.4563; lon = 126.7052 },
  @{ name = '도쿄'; region = '일본';     lat = 35.6762; lon = 139.6503 }
)

$MimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.png'  = 'image/png'
  '.ico'  = 'image/x-icon'
}

function ConvertTo-Hashtable {
  param([Parameter(ValueFromPipeline = $true)]$InputObject)
  if ($null -eq $InputObject) { return $null }
  if ($InputObject -is [System.Collections.IDictionary]) {
    $ht = @{}
    foreach ($k in $InputObject.Keys) {
      $ht[$k] = ConvertTo-Hashtable $InputObject[$k]
    }
    return $ht
  }
  if ($InputObject -is [System.Management.Automation.PSObject]) {
    $ht = @{}
    foreach ($prop in $InputObject.PSObject.Properties) {
      $ht[$prop.Name] = ConvertTo-Hashtable $prop.Value
    }
    return $ht
  }
  if ($InputObject -is [System.Collections.IEnumerable] -and -not ($InputObject -is [string])) {
    $list = New-Object System.Collections.ArrayList
    foreach ($item in $InputObject) {
      [void]$list.Add((ConvertTo-Hashtable $item))
    }
    Write-Output -NoEnumerate $list
    return
  }
  return $InputObject
}

function Read-JsonStore {
  param([string]$Path, $DefaultValue)
  if (-not (Test-Path $Path)) { return $DefaultValue }
  try {
    $raw = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8)
    if ([string]::IsNullOrWhiteSpace($raw)) { return $DefaultValue }
    $parsed = $raw | ConvertFrom-Json
    return (ConvertTo-Hashtable $parsed)
  } catch {
    return $DefaultValue
  }
}

function Write-JsonStore {
  param([string]$Path, $Data)
  $json = ConvertTo-Json -InputObject $Data -Depth 20 -Compress
  $utf8NoBom = New-Object System.Text.UTF8Encoding $false
  [System.IO.File]::WriteAllText($Path, $json, $utf8NoBom)
}

function Invoke-Utf8GetJson {
  param([string]$Url)
  $wc = New-Object System.Net.WebClient
  $wc.Encoding = [System.Text.Encoding]::UTF8
  $wc.Headers.Add('User-Agent', 'WeatherNav-Backend/1.0')
  try {
    $text = $wc.DownloadString($Url)
    return (ConvertTo-Hashtable ($text | ConvertFrom-Json))
  } finally {
    $wc.Dispose()
  }
}

function Get-CoordKey {
  param([double]$Lat, [double]$Lon)
  return ('{0:F2},{1:F2}' -f $Lat, $Lon)
}

function Resolve-LocationName {
  param([double]$Lat, [double]$Lon)
  $url = "https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=$Lat&longitude=$Lon&localityLanguage=ko"
  try {
    $data = Invoke-Utf8GetJson $url
    $city = $data['city']
    if ([string]::IsNullOrWhiteSpace($city)) { $city = $data['locality'] }
    if ([string]::IsNullOrWhiteSpace($city)) { $city = $data['principalSubdivision'] }
    $parts = @()
    foreach ($candidate in @($data['principalSubdivision'], $data['countryName'])) {
      if (-not [string]::IsNullOrWhiteSpace($candidate) -and $candidate -ne $city -and ($parts -notcontains $candidate)) {
        $parts += $candidate
      }
    }
    if (-not [string]::IsNullOrWhiteSpace($city)) {
      return @{
        name   = $city
        region = if ($parts.Count -gt 0) { $parts -join ', ' } else { '현재 좌표' }
      }
    }
  } catch {}
  return @{
    name   = ('위도 {0:F2}, 경도 {1:F2}' -f $Lat, $Lon)
    region = '좌표 기반 위치'
  }
}

function Append-ObservationRecord {
  param($Record)
  $line = ($Record | ConvertTo-Json -Depth 10 -Compress) + "`n"
  $utf8NoBom = New-Object System.Text.UTF8Encoding $false
  [System.IO.File]::AppendAllText($ObservationsFile, $line, $utf8NoBom)
}

function Get-ObservationHistory {
  param([string]$FilterKey = '', [int]$Limit = 25)
  if (-not (Test-Path $ObservationsFile)) { return @() }
  $lines = [System.IO.File]::ReadAllLines($ObservationsFile, [System.Text.Encoding]::UTF8)
  $records = New-Object System.Collections.ArrayList
  for ($i = $lines.Length - 1; $i -ge 0; $i--) {
    $line = $lines[$i]
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try {
      $obj = ConvertTo-Hashtable ($line | ConvertFrom-Json)
      if ([string]::IsNullOrWhiteSpace($FilterKey) -or $obj['key'] -eq $FilterKey) {
        [void]$records.Add($obj)
        if ($records.Count -ge $Limit) { break }
      }
    } catch {}
  }
  return ,$records.ToArray()
}

function Get-ObservationCount {
  if (-not (Test-Path $ObservationsFile)) { return 0 }
  $lines = [System.IO.File]::ReadAllLines($ObservationsFile, [System.Text.Encoding]::UTF8)
  $count = 0
  foreach ($l in $lines) {
    if (-not [string]::IsNullOrWhiteSpace($l)) { $count++ }
  }
  return $count
}

$script:WeatherCache = Read-JsonStore -Path $WeatherCacheFile -DefaultValue @{}
$script:GeocodeCache = Read-JsonStore -Path $GeocodeCacheFile -DefaultValue @{}
if (-not (Test-Path $FavoritesFile) -or ([string]::IsNullOrWhiteSpace([System.IO.File]::ReadAllText($FavoritesFile)))) {
  Write-JsonStore -Path $FavoritesFile -Data @{ items = (New-Object System.Collections.ArrayList) }
}

function Fetch-AndStoreWeather {
  param(
    [double]$Lat,
    [double]$Lon,
    [string]$Name = '',
    [string]$Region = '',
    [string]$Source = 'search',
    [switch]$ForceRefresh
  )

  $key = Get-CoordKey -Lat $Lat -Lon $Lon
  $nowUtc = [DateTime]::UtcNow

  if (-not $ForceRefresh -and $script:WeatherCache.ContainsKey($key)) {
    $cached = $script:WeatherCache[$key]
    try {
      $expires = [DateTime]::Parse($cached['expiresAt']).ToUniversalTime()
      if ($nowUtc -lt $expires) {
        $locOut = if (-not [string]::IsNullOrWhiteSpace($Name)) {
          @{ name = $Name; region = $Region; lat = $Lat; lon = $Lon; source = $Source }
        } else {
          $cLoc = $cached['location']
          @{ name = $cLoc['name']; region = $cLoc['region']; lat = $Lat; lon = $Lon; source = $Source }
        }
        return @{
          cacheHit    = $true
          ingestedAt  = $cached['fetchedAt']
          expiresAt   = $cached['expiresAt']
          provider    = $cached['provider']
          location    = $locOut
          weather     = $cached['weather']
          airQuality  = $cached['airQuality']
        }
      }
    } catch {}
  }

  if ([string]::IsNullOrWhiteSpace($Name)) {
    $resolved = Resolve-LocationName -Lat $Lat -Lon $Lon
    $Name = $resolved['name']
    $Region = $resolved['region']
  }

  $weatherUrl = "https://api.open-meteo.com/v1/forecast?latitude=$Lat&longitude=$Lon" +
    "&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m" +
    "&hourly=temperature_2m,precipitation_probability,weather_code,is_day" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max,wind_speed_10m_max" +
    "&timezone=auto&forecast_days=7"

  $airUrl = "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=$Lat&longitude=$Lon" +
    "&current=pm10,pm2_5,us_aqi&timezone=auto"

  $weatherData = Invoke-Utf8GetJson $weatherUrl
  $airData = $null
  try {
    $airData = Invoke-Utf8GetJson $airUrl
  } catch {
    $airData = $null
  }

  $fetchedIso = $nowUtc.ToString('o')
  $expiresIso = $nowUtc.AddMinutes($CacheTtlMinutes).ToString('o')
  $provider = 'Open-Meteo Official NWP (Best Match / CAMS Air Quality)'

  $entry = @{
    fetchedAt  = $fetchedIso
    expiresAt  = $expiresIso
    provider   = $provider
    location   = @{
      name   = $Name
      region = $Region
      lat    = $Lat
      lon    = $Lon
    }
    weather    = $weatherData
    airQuality = $airData
  }

  $script:WeatherCache[$key] = $entry
  Write-JsonStore -Path $WeatherCacheFile -Data $script:WeatherCache

  $cur = $weatherData['current']
  $aqCur = if ($null -ne $airData) { $airData['current'] } else { $null }
  Append-ObservationRecord @{
    ingestedAt  = $fetchedIso
    key         = $key
    name        = $Name
    region      = $Region
    lat         = $Lat
    lon         = $Lon
    tempC       = $cur['temperature_2m']
    apparentC   = $cur['apparent_temperature']
    humidity    = $cur['relative_humidity_2m']
    windMs      = [Math]::Round(($cur['wind_speed_10m'] / 3.6), 1)
    pressureHpa = $cur['pressure_msl']
    weatherCode = $cur['weather_code']
    usAqi       = if ($null -ne $aqCur) { $aqCur['us_aqi'] } else { $null }
    pm25        = if ($null -ne $aqCur) { $aqCur['pm2_5'] } else { $null }
    pm10        = if ($null -ne $aqCur) { $aqCur['pm10'] } else { $null }
    provider    = $provider
  }

  return @{
    cacheHit   = $false
    ingestedAt = $fetchedIso
    expiresAt  = $expiresIso
    provider   = $provider
    location   = @{
      name   = $Name
      region = $Region
      lat    = $Lat
      lon    = $Lon
      source = $Source
    }
    weather    = $weatherData
    airQuality = $airData
  }
}

function Invoke-SeedIngestion {
  $ingested = @()
  foreach ($city in $SeedCities) {
    try {
      $res = Fetch-AndStoreWeather -Lat $city['lat'] -Lon $city['lon'] -Name $city['name'] -Region $city['region'] -Source 'ingest' -ForceRefresh
      $ingested += @{
        name  = $city['name']
        tempC = $res['weather']['current']['temperature_2m']
      }
    } catch {}
  }
  return $ingested
}

function Send-JsonResponse {
  param($Context, [int]$StatusCode, $Payload)
  $json = ConvertTo-Json -InputObject $Payload -Depth 20 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $Context.Response.StatusCode = $StatusCode
  $Context.Response.ContentType = 'application/json; charset=utf-8'
  $Context.Response.Headers.Add('Cache-Control', 'no-store')
  $Context.Response.ContentLength64 = $bytes.Length
  $Context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
}

function Read-RequestJsonBody {
  param($Request)
  $reader = New-Object System.IO.StreamReader($Request.InputStream, [System.Text.Encoding]::UTF8)
  try {
    $raw = $reader.ReadToEnd()
    if ([string]::IsNullOrWhiteSpace($raw)) { return @{} }
    return (ConvertTo-Hashtable ($raw | ConvertFrom-Json))
  } finally {
    $reader.Dispose()
  }
}

# Initial data ingestion on startup if no observations exist yet
if ((Get-ObservationCount) -eq 0) {
  Write-Host '[Backend] Initial official weather ingestion for seed cities...'
  $seeded = Invoke-SeedIngestion
  Write-Host "[Backend] Seeded $($seeded.Count) cities into backend/data/."
}

$Prefix = "http://localhost:$Port/"
$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Prefix)
$Listener.Start()

Write-Host "=================================================="
Write-Host " WeatherNav Backend Server running at $Prefix"
Write-Host " Data Directory: $DataDir"
Write-Host " Press Ctrl+C to stop."
Write-Host "=================================================="

try {
  while ($Listener.IsListening) {
    $ctx = $Listener.GetContext()
    $req = $ctx.Request
    $path = $req.Url.AbsolutePath

    try {
      if ($path -eq '/api/health') {
        $payload = @{
          ok               = $true
          service          = 'WeatherNav Backend API'
          cacheTtlMinutes  = $CacheTtlMinutes
          cachedLocations  = $script:WeatherCache.Keys.Count
          observationCount = (Get-ObservationCount)
          serverTimeUtc    = [DateTime]::UtcNow.ToString('o')
        }
        Send-JsonResponse -Context $ctx -StatusCode 200 -Payload $payload
      }
      elseif ($path -eq '/api/weather') {
        $qs = [System.Web.HttpUtility]::ParseQueryString($req.Url.Query, [System.Text.Encoding]::UTF8)
        $latStr = $qs['lat']
        $lonStr = $qs['lon']
        if ([string]::IsNullOrWhiteSpace($latStr) -or [string]::IsNullOrWhiteSpace($lonStr)) {
          Send-JsonResponse -Context $ctx -StatusCode 400 -Payload @{ error = 'lat and lon query parameters are required' }
        } else {
          $lat = [double]::Parse($latStr, [System.Globalization.CultureInfo]::InvariantCulture)
          $lon = [double]::Parse($lonStr, [System.Globalization.CultureInfo]::InvariantCulture)
          $name = [string]$qs['name']
          $region = [string]$qs['region']
          $source = if ([string]::IsNullOrWhiteSpace($qs['source'])) { 'search' } else { [string]$qs['source'] }
          $force = ($qs['force'] -eq '1' -or $qs['force'] -eq 'true')
          $result = Fetch-AndStoreWeather -Lat $lat -Lon $lon -Name $name -Region $region -Source $source -ForceRefresh:$force
          $result['observationCount'] = Get-ObservationCount
          $result['cachedLocations'] = $script:WeatherCache.Keys.Count
          Send-JsonResponse -Context $ctx -StatusCode 200 -Payload $result
        }
      }
      elseif ($path -eq '/api/locations/search') {
        $qs = [System.Web.HttpUtility]::ParseQueryString($req.Url.Query, [System.Text.Encoding]::UTF8)
        $q = ([string]$qs['q']).Trim()
        if ([string]::IsNullOrWhiteSpace($q)) {
          Send-JsonResponse -Context $ctx -StatusCode 200 -Payload @{ cacheHit = $true; results = @() }
        } else {
          $qKey = $q.ToLowerInvariant()
          $hit = $false
          $results = @()
          if ($script:GeocodeCache.ContainsKey($qKey)) {
            $cachedGeo = $script:GeocodeCache[$qKey]
            try {
              $exp = [DateTime]::Parse($cachedGeo['expiresAt']).ToUniversalTime()
              if ([DateTime]::UtcNow -lt $exp) {
                $hit = $true
                $results = $cachedGeo['results']
              }
            } catch {}
          }
          if (-not $hit) {
            $encoded = [System.Uri]::EscapeDataString($q)
            $geoUrl = "https://geocoding-api.open-meteo.com/v1/search?name=$encoded&count=8&language=ko&format=json"
            $geoData = Invoke-Utf8GetJson $geoUrl
            $results = if ($null -ne $geoData['results']) { $geoData['results'] } else { @() }
            $script:GeocodeCache[$qKey] = @{
              cachedAt  = [DateTime]::UtcNow.ToString('o')
              expiresAt = [DateTime]::UtcNow.AddHours(24).ToString('o')
              results   = $results
            }
            Write-JsonStore -Path $GeocodeCacheFile -Data $script:GeocodeCache
          }
          Send-JsonResponse -Context $ctx -StatusCode 200 -Payload @{ cacheHit = $hit; results = $results }
        }
      }
      elseif ($path -eq '/api/history') {
        $qs = [System.Web.HttpUtility]::ParseQueryString($req.Url.Query, [System.Text.Encoding]::UTF8)
        $keyFilter = ''
        if (-not [string]::IsNullOrWhiteSpace($qs['lat']) -and -not [string]::IsNullOrWhiteSpace($qs['lon'])) {
          $lat = [double]::Parse($qs['lat'], [System.Globalization.CultureInfo]::InvariantCulture)
          $lon = [double]::Parse($qs['lon'], [System.Globalization.CultureInfo]::InvariantCulture)
          $keyFilter = Get-CoordKey -Lat $lat -Lon $lon
        }
        $limit = 15
        if (-not [string]::IsNullOrWhiteSpace($qs['limit'])) {
          [void][int]::TryParse($qs['limit'], [ref]$limit)
        }
        $records = Get-ObservationHistory -FilterKey $keyFilter -Limit $limit
        Send-JsonResponse -Context $ctx -StatusCode 200 -Payload @{
          totalObservations = (Get-ObservationCount)
          cachedLocations   = $script:WeatherCache.Keys.Count
          filterKey         = $keyFilter
          records           = $records
        }
      }
      elseif ($path -eq '/api/ingest' -and $req.HttpMethod -eq 'POST') {
        $ingested = Invoke-SeedIngestion
        Send-JsonResponse -Context $ctx -StatusCode 200 -Payload @{
          ok               = $true
          ingestedCount    = $ingested.Count
          ingested         = $ingested
          totalObservations = (Get-ObservationCount)
          cachedLocations   = $script:WeatherCache.Keys.Count
        }
      }
      elseif ($path -eq '/api/favorites') {
        $favStore = Read-JsonStore -Path $FavoritesFile -DefaultValue @{ items = @() }
        $favorites = if ($null -ne $favStore -and $favStore.ContainsKey('items') -and $null -ne $favStore['items']) { $favStore['items'] } else { @() }
        if ($req.HttpMethod -eq 'GET') {
          $outList = New-Object System.Collections.ArrayList
          foreach ($f in $favorites) { [void]$outList.Add($f) }
          Send-JsonResponse -Context $ctx -StatusCode 200 -Payload @{ favorites = $outList }
        }
        elseif ($req.HttpMethod -eq 'POST') {
          $body = Read-RequestJsonBody $req
          $lat = [double]$body['lat']
          $lon = [double]$body['lon']
          $newList = New-Object System.Collections.ArrayList
          $exists = $false
          foreach ($f in $favorites) {
            if ([Math]::Abs([double]$f['lat'] - $lat) -lt 0.02 -and [Math]::Abs([double]$f['lon'] - $lon) -lt 0.02) {
              $exists = $true
            } else {
              [void]$newList.Add($f)
            }
          }
          if (-not $exists) {
            $item = @{
              name   = [string]$body['name']
              region = [string]$body['region']
              lat    = $lat
              lon    = $lon
            }
            $newList.Insert(0, $item)
            if ($newList.Count -gt 10) { $newList.RemoveAt($newList.Count - 1) }
          }
          Write-JsonStore -Path $FavoritesFile -Data @{ items = $newList }
          Send-JsonResponse -Context $ctx -StatusCode 200 -Payload @{ favorites = $newList; toggledAdded = (-not $exists) }
        }
        elseif ($req.HttpMethod -eq 'DELETE') {
          $qs = [System.Web.HttpUtility]::ParseQueryString($req.Url.Query, [System.Text.Encoding]::UTF8)
          $lat = [double]::Parse($qs['lat'], [System.Globalization.CultureInfo]::InvariantCulture)
          $lon = [double]::Parse($qs['lon'], [System.Globalization.CultureInfo]::InvariantCulture)
          $newList = New-Object System.Collections.ArrayList
          foreach ($f in $favorites) {
            if (-not ([Math]::Abs([double]$f['lat'] - $lat) -lt 0.02 -and [Math]::Abs([double]$f['lon'] - $lon) -lt 0.02)) {
              [void]$newList.Add($f)
            }
          }
          Write-JsonStore -Path $FavoritesFile -Data @{ items = $newList }
          Send-JsonResponse -Context $ctx -StatusCode 200 -Payload @{ favorites = $newList }
        }
        else {
          Send-JsonResponse -Context $ctx -StatusCode 405 -Payload @{ error = 'Method not allowed' }
        }
      }
      else {
        # Static file serving
        $rel = $path.TrimStart('/')
        if ([string]::IsNullOrWhiteSpace($rel)) { $rel = 'index.html' }
        if ($rel.Contains('..') -or $rel.StartsWith('backend')) {
          $ctx.Response.StatusCode = 403
        } else {
          $fullPath = Join-Path $RootDir ($rel -replace '/', '\')
          if (Test-Path $fullPath -PathType Leaf) {
            $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
            $ctx.Response.ContentType = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { 'application/octet-stream' }
            $bytes = [System.IO.File]::ReadAllBytes($fullPath)
            $ctx.Response.ContentLength64 = $bytes.Length
            $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
          } else {
            $ctx.Response.StatusCode = 404
          }
        }
      }
    } catch {
      try {
        Send-JsonResponse -Context $ctx -StatusCode 500 -Payload @{ error = $_.Exception.Message }
      } catch {}
    } finally {
      $ctx.Response.Close()
    }
  }
} finally {
  $Listener.Stop()
  $Listener.Close()
}
