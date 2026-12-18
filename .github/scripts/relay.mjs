import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '')
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
const VIDEO_ID = String(process.env.VIDEO_ID || '').trim()
const SOURCE_URLS = (process.env.SOURCE_URLS || '')
  .split(',')
  .map((u) => u.trim())
  .filter(Boolean)
const MANUAL_RAW_URL = (process.env.MANUAL_RAW_URL || '').trim()
const TARGET_HOSTS = Array.from(
  new Set(
    (process.env.TARGET_HOST || '')
      .split(',')
      .map((s) => s.toLowerCase().trim())
      .filter(Boolean)
  )
)
const VIDEO_TITLE = (process.env.VIDEO_TITLE || 'video').trim()

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

const DEFAULT_DOMAINS = {
  vidara: 'https://vidara.so',
  byse: 'https://byse.sx',
  lulu: 'https://lulustream.com',
  voe: 'https://voe.sx',
  dood: 'https://dood.to',
}

if (!SUPABASE_URL || !SUPABASE_KEY) {
  throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in GitHub Secrets.')
}
if (TARGET_HOSTS.length === 0) {
  throw new Error('Missing TARGET_HOST.')
}

function deriveFallbackDomain(hostType, baseUrl = '') {
  if (DEFAULT_DOMAINS[hostType]) return DEFAULT_DOMAINS[hostType]
  if (baseUrl) {
    try {
      const parsed = new URL(baseUrl)
      const rootHost = parsed.hostname.replace(/^api\./i, '')
      if (rootHost) return `${parsed.protocol}//${rootHost}`
    } catch {
      // ignore
    }
  }
  return `https://${hostType}.com`
}

function isTransferCode(code) {
  return /^ru[a-z0-9_-]+$/i.test(String(code || '').trim())
}

function isDecoyOrAdUrl(u) {
  if (!u || typeof u !== 'string') return true
  const lower = u.toLowerCase()
  return (
    lower.includes('test-videos.co.uk') ||
    lower.includes('big_buck_bunny') ||
    lower.includes('bigbuckbunny') ||
    /(doubleclick|googlesyndication|adservice|popads|exoclick|juicyads|trafficjunky|vast|ima3)/i.test(
      lower
    )
  )
}

function unwrapItem(res, preferredCode = '') {
  if (!res || typeof res !== 'object') return null
  if (Array.isArray(res)) return res[0] || null

  const raw = res.result ?? res.data ?? res.file ?? res.files ?? res.videos
  if (Array.isArray(raw)) return raw[0] || null
  if (raw && typeof raw === 'object') {
    if (preferredCode && raw[preferredCode] && typeof raw[preferredCode] === 'object') {
      return raw[preferredCode]
    }
    return raw
  }
  return res
}

async function sbFetch(sbPath, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${sbPath}`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    // ignore
  }
  if (!res.ok) {
    throw new Error(`Supabase error (${res.status}): ${text.slice(0, 200)}`)
  }
  return json
}

function getValidFileSize(filePath) {
  try {
    if (!fs.existsSync(filePath)) return 0
    return fs.statSync(filePath).size
  } catch {
    return 0
  }
}

function cleanupLocalFiles() {
  for (const name of fs.readdirSync('.')) {
    if (/^(video|raw_video)\.(mp4|mkv|webm|ts|mov|m4v|part|ytdl)$/i.test(name)) {
      try {
        fs.unlinkSync(name)
      } catch {
        // ignore
      }
    }
  }
  if (fs.existsSync('hls_tmp')) {
    try {
      fs.rmSync('hls_tmp', { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
}

function ensureMp4Output() {
  if (getValidFileSize('video.mp4') > 50000) return true

  const candidates = fs
    .readdirSync('.')
    .filter((f) => /^(video|raw_video)\.(mp4|mkv|webm|ts|mov|m4v)$/i.test(f))
    .sort((a, b) => getValidFileSize(b) - getValidFileSize(a))

  if (candidates.length === 0) return false
  const best = candidates[0]
  if (getValidFileSize(best) <= 50000) return false

  if (best === 'video.mp4') return true

  console.log(`Remuxing ${best} -> video.mp4...`)
  const remux = spawnSync('ffmpeg', ['-y', '-i', best, '-c', 'copy', 'video.mp4'], {
    stdio: 'inherit',
  })
  if (remux.status === 0 && getValidFileSize('video.mp4') > 50000) return true

  const transcode = spawnSync(
    'ffmpeg',
    ['-y', '-i', best, '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', 'video.mp4'],
    { stdio: 'inherit' }
  )
  return transcode.status === 0 && getValidFileSize('video.mp4') > 50000
}

function downloadWithYtDlp(url, referer = '', cookieHeader = '') {
  cleanupLocalFiles()
  const args = [
    '--no-warnings',
    '--no-playlist',
    '--no-check-certificates',
    '--user-agent',
    CHROME_UA,
    '-f',
    'bv*+ba/b',
    '--merge-output-format',
    'mp4',
    '-o',
    'video.%(ext)s',
  ]
  if (referer) {
    args.push('--referer', referer)
  }
  if (cookieHeader) {
    args.push('--add-header', `Cookie: ${cookieHeader}`)
  }
  args.push(url)

  console.log(`Running yt-dlp on: ${url.slice(0, 90)}...`)
  const res = spawnSync('yt-dlp', args, { stdio: 'inherit' })
  if (res.status === 0 && ensureMp4Output()) {
    return true
  }
  return false
}

function downloadWithFfmpeg(streamUrl, referer = '', cookieHeader = '') {
  cleanupLocalFiles()
  let headerStr = `User-Agent: ${CHROME_UA}\r\n`
  if (referer) {
    try {
      const origin = new URL(referer).origin
      headerStr += `Referer: ${referer}\r\nOrigin: ${origin}\r\n`
    } catch {
      headerStr += `Referer: ${referer}\r\n`
    }
  }
  if (cookieHeader) {
    headerStr += `Cookie: ${cookieHeader}\r\n`
  }

  console.log(`Running ffmpeg on: ${streamUrl.slice(0, 90)}...`)
  const copyArgs = [
    '-y',
    '-headers',
    headerStr,
    '-i',
    streamUrl,
    '-c',
    'copy',
    '-bsf:a',
    'aac_adtstoasc',
    'video.mp4',
  ]
  let res = spawnSync('ffmpeg', copyArgs, { stdio: 'inherit' })
  if (res.status === 0 && getValidFileSize('video.mp4') > 50000) return true

  cleanupLocalFiles()
  res = spawnSync(
    'ffmpeg',
    ['-y', '-headers', headerStr, '-i', streamUrl, '-c', 'copy', 'video.mp4'],
    { stdio: 'inherit' }
  )
  return res.status === 0 && getValidFileSize('video.mp4') > 50000
}

function downloadWithCurl(directUrl, referer = '', cookieHeader = '') {
  cleanupLocalFiles()
  const args = ['-L', '-sS', '-A', CHROME_UA]
  if (referer) args.push('-e', referer)
  if (cookieHeader) args.push('-H', `Cookie: ${cookieHeader}`)
  args.push('-o', 'video.mp4', directUrl)

  console.log(`Running curl on: ${directUrl.slice(0, 90)}...`)
  const res = spawnSync('curl', args, { stdio: 'inherit' })
  if (res.status !== 0 || getValidFileSize('video.mp4') <= 50000) return false

  const head = fs.readFileSync('video.mp4').subarray(0, 200).toString('utf8').toLowerCase()
  if (head.includes('<html') || head.includes('<!doctype')) {
    cleanupLocalFiles()
    return false
  }
  return true
}

function downloadStreamCandidate(streamUrl, referer = '', cookieHeader = '') {
  if (!streamUrl || isDecoyOrAdUrl(streamUrl)) return false
  if (downloadWithYtDlp(streamUrl, referer, cookieHeader)) return true
  if (downloadWithFfmpeg(streamUrl, referer, cookieHeader)) return true
  if (!streamUrl.toLowerCase().includes('.m3u8')) {
    if (downloadWithCurl(streamUrl, referer, cookieHeader)) return true
  }
  return false
}

function isLikelyVideoStream(u) {
  if (!u || typeof u !== 'string' || !u.startsWith('http')) return false
  if (isDecoyOrAdUrl(u)) return false
  const lower = u.toLowerCase()
  if (/\.(jpg|jpeg|png|webp|gif|svg|css|js|woff|woff2|vtt|srt|ico|json)(\?|$)/i.test(lower)) {
    return false
  }
  return (
    /\.(m3u8|mp4|webm|mov|mkv)(\?|$)/i.test(lower) ||
    lower.includes('master.m3u8') ||
    lower.includes('/hls/')
  )
}

function collectCookiesIntoMap(res, cookieMap) {
  const rawList =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : res.headers.get('set-cookie')
      ? [res.headers.get('set-cookie')]
      : []

  for (const raw of rawList) {
    const firstPart = String(raw || '').split(';')[0]
    const eqIdx = firstPart.indexOf('=')
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim()
      const val = firstPart.slice(eqIdx + 1).trim()
      if (name) cookieMap.set(name, val)
    }
  }
}

function formatCookieMap(cookieMap) {
  return Array.from(cookieMap.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
}

// Confirmed FileHost / VE /v/{code} 3-step direct MP4 extractor
async function extractFileHostDirectMp4(embedUrl) {
  let watchUrl = embedUrl.trim()
  try {
    const parsed = new URL(watchUrl)
    const watchPath = parsed.pathname.replace(/^\/(?:e|d|f)\//i, '/v/')
    if (watchPath === parsed.pathname && !watchPath.startsWith('/v/')) {
      return false
    }
    watchUrl = `${parsed.origin}${watchPath}`
  } catch {
    return false
  }

  console.log(`Checking /v/ protected download flow: ${watchUrl}`)
  const cookieMap = new Map()

  const pageRes = await fetch(watchUrl, {
    headers: { 'User-Agent': CHROME_UA },
  }).catch(() => null)
  if (!pageRes || !pageRes.ok) return false

  collectCookiesIntoMap(pageRes, cookieMap)
  const html = await pageRes.text().catch(() => '')
  if (!html) return false

  const csrfMatch = html.match(/var\s+downloadCsrfToken\s*=\s*["']([^"']+)["']/i)
  const reqUrlMatch = html.match(/var\s+downloadRequestUrl\s*=\s*["']([^"']+)["']/i)
  const resUrlMatch = html.match(/var\s+downloadResolveUrl\s*=\s*["']([^"']+)["']/i)
  const actUrlMatch = html.match(/var\s+downloadActionUrl\s*=\s*["']([^"']+)["']/i)
  const waitMatch = html.match(/var\s+downloadWaitSeconds\s*=\s*(\d+)/i)

  if (!csrfMatch?.[1] || !reqUrlMatch?.[1] || !resUrlMatch?.[1] || !actUrlMatch?.[1]) {
    return false
  }

  const csrf = csrfMatch[1]
  const downloadRequestUrl = reqUrlMatch[1]
  const downloadResolveUrl = resUrlMatch[1]
  const downloadActionUrl = actUrlMatch[1]
  const waitSeconds = Number(waitMatch?.[1] ?? 30)

  const reqHeaders = {
    'User-Agent': CHROME_UA,
    Referer: watchUrl,
    Accept: 'application/json',
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    Cookie: formatCookieMap(cookieMap),
  }

  const reqRes = await fetch(downloadRequestUrl, {
    method: 'POST',
    headers: reqHeaders,
    body: new URLSearchParams({ token: csrf }).toString(),
  }).catch(() => null)
  if (!reqRes) return false
  collectCookiesIntoMap(reqRes, cookieMap)

  const reqJson = await reqRes.json().catch(() => null)
  if (!reqJson || reqJson.status !== 'ok') {
    console.log('FileHost download/request rejected:', reqJson)
    return false
  }

  let downloadToken = reqJson.ready === true ? reqJson.download_token || '' : ''
  const requestToken = reqJson.request_token || ''

  if (!downloadToken) {
    if (!requestToken) return false
    const actualWait = Math.max(1, Number(reqJson.remaining_seconds ?? waitSeconds) + 1)
    console.log(`Waiting ${actualWait}s for FileHost download countdown...`)
    await new Promise((r) => setTimeout(r, actualWait * 1000))

    for (let attempt = 0; attempt < 3; attempt++) {
      const resolveRes = await fetch(downloadResolveUrl, {
        method: 'POST',
        headers: { ...reqHeaders, Cookie: formatCookieMap(cookieMap) },
        body: new URLSearchParams({ token: csrf, request_token: requestToken }).toString(),
      }).catch(() => null)
      if (!resolveRes) break
      collectCookiesIntoMap(resolveRes, cookieMap)

      const resolveJson = await resolveRes.json().catch(() => null)
      if (resolveJson?.status === 'ok' && resolveJson?.ready === true && resolveJson?.download_token) {
        downloadToken = resolveJson.download_token
        break
      }
      const extraWait = Math.max(2, Number(resolveJson?.remaining_seconds || 2) + 1)
      await new Promise((r) => setTimeout(r, extraWait * 1000))
    }
  }

  if (!downloadToken) {
    console.log('Failed to obtain FileHost download_token.')
    return false
  }

  const actionRes = await fetch(downloadActionUrl, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'User-Agent': CHROME_UA,
      Referer: watchUrl,
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: formatCookieMap(cookieMap),
    },
    body: new URLSearchParams({
      download_token: downloadToken,
      token: csrf,
      download_context: 'inline',
      pops: '2',
    }).toString(),
  }).catch(() => null)

  if (!actionRes) return false
  const directMp4Url = actionRes.headers.get('location') || ''
  if (!directMp4Url || !directMp4Url.startsWith('http')) {
    console.log('FileHost /download/ did not return a Location header. Status:', actionRes.status)
    return false
  }

  console.log('Got FileHost direct MP4 URL! Downloading via curl with CHROME_UA...')
  return downloadWithCurl(directMp4Url, watchUrl)
}

function decodeVoeJsonPayload(encoded) {
  if (!encoded || typeof encoded !== 'string') return null
  try {
    let step1 = encoded.replace(/[a-zA-Z]/g, (c) =>
      String.fromCharCode((c <= 'Z' ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26)
    )
    for (const tok of ['@$', '^^', '~@', '%?', '*~', '!!', '#_']) {
      step1 = step1.split(tok).join('_')
    }
    step1 = step1.replace(/_/g, '')
    const step3 = Buffer.from(step1, 'base64').toString('utf8')
    let step4 = ''
    for (let i = 0; i < step3.length; i++) {
      step4 += String.fromCharCode(step3.charCodeAt(i) - 3)
    }
    const reversed = step4.split('').reverse().join('')
    const jsonStr = Buffer.from(reversed, 'base64').toString('utf8')
    const parsed = JSON.parse(jsonStr)
    const hit = parsed?.source || parsed?.direct_access_url || parsed?.file || parsed?.hls
    if (typeof hit === 'string' && isLikelyVideoStream(hit)) {
      return hit
    }
  } catch {
    // ignore
  }
  return null
}

function unpackDeanEdwards(packedHtml) {
  const unpackedChunks = []
  const rx = /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([\s\S]*?)',\s*(\d+),\s*(\d+),\s*'([\s\S]*?)'\.split\('\|'\)/g
  let match
  while ((match = rx.exec(packedHtml)) !== null) {
    try {
      const p = match[1].replace(/\\'/g, "'")
      const a = Number(match[2])
      let c = Number(match[3])
      const k = match[4].split('|')
      const encode = (num) =>
        (num < a ? '' : encode(Math.floor(num / a))) +
        ((num = num % a) > 35 ? String.fromCharCode(num + 29) : num.toString(36))
      const dict = {}
      while (c--) {
        if (k[c]) dict[encode(c)] = k[c]
      }
      const unpacked = p.replace(/\b\w+\b/g, (w) => dict[w] || w)
      unpackedChunks.push(unpacked)
    } catch {
      // ignore malformed block
    }
  }
  return unpackedChunks.join('\n')
}

async function downloadHlsViaPlaywright(context, playlistUrl, initialText = '', referer = '') {
  try {
    cleanupLocalFiles()
    fs.mkdirSync('hls_tmp', { recursive: true })

    const fetchText = async (u) => {
      const r = await context.request.get(u, {
        headers: referer ? { Referer: referer, 'User-Agent': CHROME_UA } : { 'User-Agent': CHROME_UA },
        timeout: 20000,
      })
      if (!r.ok()) throw new Error(`HTTP ${r.status()} on ${u}`)
      return r.text()
    }

    let currentUrl = playlistUrl
    let text = initialText || (await fetchText(currentUrl))
    if (!text.includes('#EXTM3U')) return false

    if (text.includes('#EXT-X-STREAM-INF')) {
      const lines = text.split(/\r?\n/).map((l) => l.trim())
      let bestBw = -1
      let bestUri = ''
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
          const bwMatch = lines[i].match(/BANDWIDTH=(\d+)/i)
          const bw = bwMatch ? Number(bwMatch[1]) : 0
          const nextUri = lines[i + 1]
          if (nextUri && !nextUri.startsWith('#') && bw >= bestBw) {
            bestBw = bw
            bestUri = nextUri
          }
        }
      }
      if (!bestUri) return false
      currentUrl = new URL(bestUri, currentUrl).toString()
      text = await fetchText(currentUrl)
    }

    const lines = text.split(/\r?\n/)
    const outLines = []
    const downloadTasks = []
    let segIdx = 0
    let keyIdx = 0

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line) continue
      if (line.startsWith('#EXT-X-KEY') && line.includes('URI="')) {
        const uriMatch = line.match(/URI="([^"]+)"/)
        if (uriMatch?.[1]) {
          const absKey = new URL(uriMatch[1], currentUrl).toString()
          const localKey = `key_${keyIdx++}.key`
          downloadTasks.push({ url: absKey, file: path.join('hls_tmp', localKey) })
          outLines.push(line.replace(uriMatch[1], localKey))
          continue
        }
      }
      if (line.startsWith('#')) {
        outLines.push(line)
        continue
      }
      const absSeg = new URL(line, currentUrl).toString()
      const localSeg = `seg_${String(segIdx++).padStart(5, '0')}.ts`
      downloadTasks.push({ url: absSeg, file: path.join('hls_tmp', localSeg) })
      outLines.push(localSeg)
    }

    if (segIdx === 0) return false
    console.log(`Browser-side HLS downloading ${downloadTasks.length} files via Playwright context...`)

    const CONCURRENCY = 6
    let cursor = 0
    const worker = async () => {
      while (cursor < downloadTasks.length) {
        const idx = cursor++
        const task = downloadTasks[idx]
        const r = await context.request.get(task.url, {
          headers: referer ? { Referer: referer, 'User-Agent': CHROME_UA } : { 'User-Agent': CHROME_UA },
          timeout: 25000,
        })
        if (!r.ok()) throw new Error(`Segment HTTP ${r.status()} on ${task.url}`)
        const buf = await r.body()
        fs.writeFileSync(task.file, buf)
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, downloadTasks.length) }, () => worker()))

    const localM3u8 = path.join('hls_tmp', 'local.m3u8')
    fs.writeFileSync(localM3u8, outLines.join('\n'))

    const mergeRes = spawnSync(
      'ffmpeg',
      ['-y', '-allowed_extensions', 'ALL', '-i', localM3u8, '-c', 'copy', '-bsf:a', 'aac_adtstoasc', 'video.mp4'],
      { stdio: 'inherit' }
    )
    if (mergeRes.status === 0 && getValidFileSize('video.mp4') > 50000) {
      return true
    }

    const fallbackMerge = spawnSync(
      'ffmpeg',
      ['-y', '-allowed_extensions', 'ALL', '-i', localM3u8, '-c', 'copy', 'video.mp4'],
      { stdio: 'inherit' }
    )
    return fallbackMerge.status === 0 && getValidFileSize('video.mp4') > 50000
  } catch (err) {
    console.log('Browser-side HLS download failed:', err.message)
    cleanupLocalFiles()
    return false
  }
}

async function loadPlaywrightOnDemand() {
  let pw = null
  try {
    pw = await import('playwright')
  } catch {
    console.log('Playwright not installed yet — installing on demand...')
    execFileSync('npm', ['install', '--no-save', 'playwright'], { stdio: 'inherit' })
    pw = await import('playwright')
  }

  try {
    const execPath = pw.chromium.executablePath()
    if (!execPath || !fs.existsSync(execPath)) {
      console.log('Chromium binary not in cache — installing on demand...')
      execFileSync('npx', ['playwright', 'install', 'chromium'], { stdio: 'inherit' })
    }
  } catch {
    execFileSync('npx', ['playwright', 'install', 'chromium'], { stdio: 'inherit' })
  }

  return pw
}

async function extractViaPlaywright(embedUrl) {
  console.log(`Playwright sniffer opening: ${embedUrl}`)
  const { chromium } = await loadPlaywrightOnDemand()
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-blink-features=AutomationControlled'],
  })

  try {
    const context = await browser.newContext({
      userAgent: CHROME_UA,
      viewport: { width: 1280, height: 720 },
    })
    const page = await context.newPage()
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined })
    })

    const foundStreams = []
    const hlsTextCache = new Map()
    const recordCandidate = (u, reqHeaders = {}) => {
      if (!isLikelyVideoStream(u)) return
      if (!foundStreams.some((x) => x.url === u)) {
        foundStreams.push({
          url: u,
          referer: reqHeaders.referer || page.url() || embedUrl,
        })
      }
    }

    page.on('request', (req) => {
      recordCandidate(req.url(), req.headers())
    })
    page.on('response', async (res) => {
      const ct = (res.headers()['content-type'] || '').toLowerCase()
      const url = res.url()
      if (ct.includes('mpegurl') || ct.includes('video/mp4') || isLikelyVideoStream(url)) {
        if (url.toLowerCase().includes('.m3u8') || ct.includes('mpegurl')) {
          console.log(`[Playwright] ${res.status()} ${url.slice(0, 100)}`)
          if (res.ok()) {
            try {
              const txt = await res.text()
              if (txt.includes('#EXTM3U')) hlsTextCache.set(url, txt)
            } catch {
              // ignore
            }
          }
        }
        recordCandidate(url, res.request().headers())
      }
    })

    await page.goto(embedUrl, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {})
    await page.waitForTimeout(2500)

    if (foundStreams.length === 0) {
      await page.mouse.click(640, 360).catch(() => {})
      await page.waitForTimeout(1200)
      await page.mouse.click(640, 360).catch(() => {})

      for (const frame of page.frames()) {
        for (const sel of ['.vjs-big-play-button', '.plyr__control--overlaid', 'button[aria-label*="play" i]', '#play', '[class*="play"]']) {
          try {
            const btn = frame.locator(sel).first()
            if (await btn.isVisible({ timeout: 300 })) {
              await btn.click({ timeout: 800 }).catch(() => {})
            }
          } catch {
            // ignore
          }
        }
      }
      await page.waitForTimeout(4500)
    }

    for (const frame of page.frames()) {
      try {
        const srcs = await frame.evaluate(() =>
          Array.from(document.querySelectorAll('video, source'))
            .map((el) => el.getAttribute('src') || el.src || '')
            .filter(Boolean)
        )
        for (const s of srcs) recordCandidate(s, { referer: frame.url() || embedUrl })
      } catch {
        // ignore cross-origin frame
      }
    }

    const cookies = await context.cookies().catch(() => [])
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ')

    foundStreams.sort((a, b) => {
      const score = (u) =>
        u.includes('master.m3u8') ? 3 : u.includes('.m3u8') ? 2 : u.includes('.mp4') ? 1 : 0
      return score(b.url) - score(a.url)
    })

    for (const item of foundStreams) {
      if (downloadStreamCandidate(item.url, item.referer, cookieHeader)) {
        return true
      }
      if (item.url.toLowerCase().includes('.m3u8')) {
        const cachedTxt = hlsTextCache.get(item.url) || ''
        if (await downloadHlsViaPlaywright(context, item.url, cachedTxt, item.referer)) {
          return true
        }
      }
    }
    return false
  } finally {
    await browser.close().catch(() => {})
  }
}

async function extractViaHtmlAndApi(embedUrl) {
  console.log(`Checking HTML / Unpacker / API extractor: ${embedUrl}`)
  let currentUrl = embedUrl
  const candidates = []

  const codeMatch = embedUrl.match(/(?:\/e\/|\/v\/|\/)([a-zA-Z0-9_-]{8,})/i)
  const filecode = codeMatch?.[1] || ''
  if (filecode && (embedUrl.includes('vidara') || embedUrl.includes('giobeqw'))) {
    for (const origin of [new URL(embedUrl).origin, 'https://vidara.so']) {
      try {
        const res = await fetch(`${origin}/api/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': CHROME_UA, Referer: embedUrl },
          body: JSON.stringify({ filecode, device: 'web', codecs: [] }),
        }).then((r) => r.json())

        const list = [
          res?.streaming_url,
          res?.url,
          res?.stream_url,
          res?.hls,
          res?.mp4,
          ...(Array.isArray(res?.sources) ? res.sources.map((s) => s?.url || s?.file) : []),
        ]
        for (const u of list) {
          if (typeof u === 'string' && isLikelyVideoStream(u)) candidates.push(u)
        }
      } catch {
        // continue
      }
    }
  }

  for (let hop = 0; hop < 3; hop++) {
    const html = await fetch(currentUrl, {
      headers: { 'User-Agent': CHROME_UA, Referer: embedUrl },
    })
      .then((r) => r.text())
      .catch(() => '')

    if (!html) break

    const voeJsonMatch = html.match(/<script[^>]+type=["']application\/json["'][^>]*>\s*\[\s*"([^"]{20,})"\s*\]\s*<\/script>/i)
    if (voeJsonMatch?.[1]) {
      const decodedVoe = decodeVoeJsonPayload(voeJsonMatch[1])
      if (decodedVoe && !candidates.includes(decodedVoe)) {
        candidates.unshift(decodedVoe)
      }
    }

    const unpacked = unpackDeanEdwards(html)
    const decodedB64 = []
    const b64Rx = /atob\(\s*['"]([A-Za-z0-9+/=]{16,})['"]\s*\)/g
    let m
    while ((m = b64Rx.exec(html + '\n' + unpacked)) !== null) {
      try {
        decodedB64.push(Buffer.from(m[1], 'base64').toString('utf8'))
      } catch {
        // ignore
      }
    }

    const combined = [html, unpacked, ...decodedB64].join('\n')
    const urlRx = /(https?:\\?\/\\?\/[^\s"'<>\\]+\.(?:m3u8|mp4)(?:\?[^\s"'<>\\]*)?)/gi
    let uMatch
    while ((uMatch = urlRx.exec(combined)) !== null) {
      const cleaned = uMatch[1].replace(/\\\//g, '/').replace(/&amp;/g, '&')
      if (isLikelyVideoStream(cleaned) && !candidates.includes(cleaned)) {
        candidates.push(cleaned)
      }
    }

    const jsRedir =
      html.match(/window\.location(?:\.href)?\s*=\s*['"](https?:\/\/[^'"]+)['"]/i) ||
      html.match(/window\.location\.replace\(\s*['"](https?:\/\/[^'"]+)['"]\s*\)/i)

    if (jsRedir?.[1] && jsRedir[1] !== currentUrl && candidates.length === 0) {
      currentUrl = jsRedir[1]
      continue
    }
    break
  }

  for (const streamUrl of candidates) {
    if (downloadStreamCandidate(streamUrl, currentUrl)) return true
  }
  return false
}

async function acquireVideoFile(knownHostnames) {
  if (MANUAL_RAW_URL) {
    const ref = SOURCE_URLS[0] || ''
    if (downloadStreamCandidate(MANUAL_RAW_URL, ref)) return true
    throw new Error('Failed to download the provided manual raw link (likely IP-locked or expired).')
  }

  if (SOURCE_URLS.length === 0) {
    throw new Error('No source embed URL or manual raw link provided.')
  }

  for (const embedUrl of SOURCE_URLS) {
    const srcType = detectHostType(embedUrl, knownHostnames)
    console.log(`\n=== Trying active source (${srcType}): ${embedUrl} ===`)

    // 1. FileHost / VE /v/ protected direct MP4 flow (fast, no Playwright, no 403)
    if (srcType === 'filehost' || embedUrl.includes('filehost')) {
      if (await extractFileHostDirectMp4(embedUrl)) {
        console.log('Success via FileHost /v/ Direct MP4 Downloader!')
        return true
      }
    }

    // 2. Fast API / VOE JSON / HTML extractor (handles Vidara streaming_url + VOE payload)
    if (await extractViaHtmlAndApi(embedUrl)) {
      console.log('Success via HTML / API / VOE Extractor!')
      return true
    }

    // 3. Direct yt-dlp
    if (downloadWithYtDlp(embedUrl, embedUrl)) {
      console.log('Success via yt-dlp!')
      return true
    }

    // 4. Playwright sniffer + Browser-side HLS segment fallback (installed on demand)
    if (await extractViaPlaywright(embedUrl)) {
      console.log('Success via Playwright!')
      return true
    }

    // 5. Generic /v/ direct download check for any custom VE-based host
    if (srcType !== 'filehost' && !['vidara', 'byse', 'voe', 'dood', 'lulu'].includes(srcType)) {
      if (await extractFileHostDirectMp4(embedUrl)) {
        console.log('Success via Custom Host /v/ Direct MP4 Downloader!')
        return true
      }
    }
  }

  throw new Error('All extraction layers failed across all active embed URLs. Try pasting a fresh 1DM raw link.')
}

function cleanFilecode(val) {
  if (!val) return ''
  let s = String(val).trim().split('?')[0]
  const lastHttp = s.lastIndexOf('http')
  if (lastHttp > 0) s = s.slice(lastHttp)
  const match = s.match(/(?:\/e\/|\/v\/|\/file\/|\/d\/|\/f\/|\/embed\/)([a-zA-Z0-9_-]+)/i)
  if (match?.[1] && !match[1].startsWith('http')) return match[1]
  if (s.startsWith('http')) {
    const parts = s.split('/').filter(Boolean)
    return parts[parts.length - 1] || ''
  }
  return s
}

function extractReturnedFilecode(res) {
  if (!res) return ''
  if (typeof res.result === 'string' && res.result.length >= 5) return cleanFilecode(res.result)
  if (typeof res.data === 'string' && res.data.length >= 5) return cleanFilecode(res.data)
  const candidates = [
    Array.isArray(res.data) ? res.data[0] : res.data,
    Array.isArray(res.result) ? res.result[0] : res.result,
    Array.isArray(res.file) ? res.file[0] : res.file,
    Array.isArray(res.files) ? res.files[0] : res.files,
    Array.isArray(res.videos) ? res.videos[0] : res.videos,
    res,
  ]
  for (const obj of candidates) {
    if (!obj || typeof obj !== 'object') continue
    const raw =
      obj.final_file_code ||
      obj.filecode ||
      obj.file_code ||
      obj.code ||
      obj.video_code ||
      obj.protected_embed ||
      obj.embed_url ||
      obj.link ||
      obj.url
    const cleaned = cleanFilecode(raw)
    if (cleaned && cleaned.length >= 5) return cleaned
  }
  return ''
}

function buildFullEmbedUrl(embedDomain, hostType, filecode, infoObj = null, uploadRes = null, baseUrl = '') {
  const pureCode = cleanFilecode(filecode)
  const fallbackDom = deriveFallbackDomain(hostType, baseUrl)
  const cleanDomain = (embedDomain || fallbackDom).replace(/\/+$/, '')

  const objList = [infoObj, unwrapItem(infoObj), uploadRes, unwrapItem(uploadRes)].filter(
    (o) => o && typeof o === 'object'
  )

  for (const obj of objList) {
    const iframeSrcMatch =
      typeof obj.embed_code === 'string'
        ? obj.embed_code.match(/src=["']([^"']+)["']/i)?.[1]
        : ''
    const candidates = [
      obj.protected_embed,
      obj.embed_url,
      obj.file_embed_url,
      obj.player_url,
      obj.embed,
      iframeSrcMatch,
      obj.file_link,
      obj.link,
      obj.url,
    ].filter((u) => typeof u === 'string' && u.trim())

    for (const rawUrl of candidates) {
      try {
        const parsed = rawUrl.startsWith('http')
          ? new URL(rawUrl.trim())
          : new URL(rawUrl.trim(), cleanDomain)
        const pathname = parsed.pathname.replace(/^\/(?:d|v|f)\//i, '/e/')
        const candidateCode = cleanFilecode(pathname)
        if (
          pathname &&
          pathname !== '/' &&
          !pathname.includes('http') &&
          !isTransferCode(candidateCode) &&
          (!pureCode || isTransferCode(pureCode) || pathname.includes(pureCode))
        ) {
          return `${cleanDomain}${pathname}`
        }
      } catch {
        // ignore
      }
    }

    const realCode = cleanFilecode(
      obj.final_file_code || obj.file_code || obj.filecode || obj.code || pureCode
    )
    const slug = String(obj.slug || obj.file_slug || '').trim()
    if (slug && realCode && !isTransferCode(realCode)) return `${cleanDomain}/e/${realCode}/${slug}`
    if (realCode && !isTransferCode(realCode) && realCode !== pureCode) {
      return `${cleanDomain}/e/${realCode}`
    }
  }

  return `${cleanDomain}/e/${pureCode}`
}

function detectHostType(url, knownHostnames) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    const bareHost = host.replace(/^www\./, '')
    if (knownHostnames[host]) return knownHostnames[host]
    if (knownHostnames[bareHost]) return knownHostnames[bareHost]
    if (host.includes('vidara')) return 'vidara'
    if (host.includes('byse')) return 'byse'
    if (host.includes('lulu')) return 'lulu'
    if (host.includes('voe')) return 'voe'
    if (
      host.includes('dood') ||
      host.includes('ds2play') ||
      host.includes('d000d') ||
      host.includes('do7go')
    ) {
      return 'dood'
    }
  } catch {
    // ignore
  }
  return 'unknown'
}

async function uploadToTargetHost(apiRow, activeDomain) {
  const hostType = apiRow.host_type.toLowerCase().trim()
  const baseUrl = apiRow.base_url.replace(/\/+$/, '')
  const key = apiRow.api_key.trim()

  const serverEndpoint =
    hostType === 'vidara'
      ? `${baseUrl}/upload/server?api_key=${encodeURIComponent(key)}`
      : `${baseUrl}/upload/server?key=${encodeURIComponent(key)}`

  console.log(`Fetching upload server for ${hostType}...`)
  const srvRes = await fetch(serverEndpoint, { cache: 'no-store' }).then((r) => r.json())
  let uploadUrl =
    (typeof srvRes?.result === 'string' ? srvRes.result : '') ||
    srvRes?.result?.upload_server ||
    srvRes?.data?.upload_server ||
    srvRes?.upload_server ||
    ''

  if (!uploadUrl || !uploadUrl.startsWith('http')) {
    throw new Error(`Invalid upload server response from ${hostType}: ${JSON.stringify(srvRes)}`)
  }

  if (hostType === 'dood' && !uploadUrl.includes('?')) {
    uploadUrl = `${uploadUrl}?${key}`
  }

  console.log(`Uploading video.mp4 (${Math.round((getValidFileSize('video.mp4') / 1024 / 1024) * 10) / 10} MB) to ${uploadUrl}...`)

  const curlArgs = ['-sS', '-X', 'POST']
  if (hostType === 'vidara' || hostType === 'dood') {
    curlArgs.push('-F', `api_key=${key}`)
  } else {
    curlArgs.push('-F', `key=${key}`)
  }
  if (VIDEO_TITLE && hostType !== 'vidara' && hostType !== 'dood') {
    curlArgs.push('-F', `file_title=${VIDEO_TITLE}`)
    curlArgs.push('-F', `title=${VIDEO_TITLE}`)
  }
  curlArgs.push('-F', 'file=@video.mp4', uploadUrl)

  const rawUploadOut = execFileSync('curl', curlArgs, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
  let uploadJson = null
  try {
    uploadJson = JSON.parse(rawUploadOut)
  } catch {
    // ignore
  }

  let newFilecode = extractReturnedFilecode(uploadJson)
  if (!newFilecode) {
    const fallbackMatch = rawUploadOut.match(/name=["']fn["'][^>]*>([^<]+)</i)
    if (fallbackMatch?.[1]) newFilecode = fallbackMatch[1].trim()
  }

  if (!newFilecode) {
    throw new Error(`Upload to ${hostType} did not return filecode: ${rawUploadOut.slice(0, 300)}`)
  }

  let infoObj = null
  if (hostType === 'vidara') {
    if (VIDEO_TITLE) {
      await fetch(
        `${baseUrl}/video/rename?api_key=${encodeURIComponent(key)}&filecode=${encodeURIComponent(newFilecode)}&title=${encodeURIComponent(VIDEO_TITLE)}`
      ).catch(() => {})
    }
  } else if (hostType === 'byse') {
    if (VIDEO_TITLE) {
      await fetch(
        `${baseUrl}/file/edit?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(newFilecode)}&file_title=${encodeURIComponent(VIDEO_TITLE)}&title=${encodeURIComponent(VIDEO_TITLE)}`
      ).catch(() => {})
    }
    const infoRes = await fetch(
      `${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(newFilecode)}`
    ).then((r) => r.json()).catch(() => null)
    infoObj = Array.isArray(infoRes?.result) ? infoRes.result[0] : infoRes?.result
  } else {
    if (VIDEO_TITLE) {
      await fetch(
        `${baseUrl}/file/rename?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(newFilecode)}&title=${encodeURIComponent(VIDEO_TITLE)}`
      ).catch(() => {})
    }
    const infoRes = await fetch(
      `${baseUrl}/file/info?key=${encodeURIComponent(key)}&file_code=${encodeURIComponent(newFilecode)}`
    ).then((r) => r.json()).catch(() => null)
    infoObj = unwrapItem(infoRes, newFilecode)
  }

  const newEmbedUrl = buildFullEmbedUrl(
    activeDomain,
    hostType,
    newFilecode,
    infoObj,
    uploadJson,
    baseUrl
  )
  console.log(`Uploaded to ${hostType} successfully! New embed URL: ${newEmbedUrl}`)
  return newEmbedUrl
}

async function main() {
  const [apis, domains] = await Promise.all([
    sbFetch('host_apis?is_active=eq.true'),
    sbFetch('host_domains?select=domain,host_type,is_active'),
  ])

  const apiByType = {}
  for (const api of apis || []) {
    const t = String(api.host_type || '').toLowerCase().trim()
    if (t && t !== 'myvidster' && !apiByType[t]) apiByType[t] = api
  }

  const validTargets = TARGET_HOSTS.filter((t) => Boolean(apiByType[t]?.api_key))
  if (validTargets.length === 0) {
    throw new Error(`No active API found in Supabase host_apis for: ${TARGET_HOSTS.join(', ')}`)
  }

  const knownHostnames = {}
  const activeDomainByType = {}
  for (const row of domains || []) {
    const t = String(row.host_type || '').toLowerCase()
    const dom = String(row.domain || '').trim().replace(/\/+$/, '')
    if (!dom) continue
    try {
      const h = new URL(dom).hostname.toLowerCase()
      knownHostnames[h] = t
      knownHostnames[h.replace(/^www\./, '')] = t
      if (row.is_active) activeDomainByType[t] = dom
    } catch {
      // ignore
    }
  }

  for (const [t, api] of Object.entries(apiByType)) {
    try {
      const derived = deriveFallbackDomain(t, api.base_url)
      const h = new URL(derived).hostname.toLowerCase()
      if (!knownHostnames[h]) knownHostnames[h] = t
    } catch {
      // ignore
    }
  }

  await acquireVideoFile(knownHostnames)

  const uploadedResults = []
  const errors = []

  for (const targetHost of validTargets) {
    try {
      const newEmbedUrl = await uploadToTargetHost(apiByType[targetHost], activeDomainByType[targetHost] || '')
      uploadedResults.push({ targetHost, newEmbedUrl })
    } catch (err) {
      console.error(`Failed uploading to ${targetHost}:`, err.message)
      errors.push(`${targetHost}: ${err.message}`)
    }
  }

  if (uploadedResults.length > 0 && VIDEO_ID && VIDEO_ID !== 'manual') {
    const rows = await sbFetch(`videos?id=eq.${encodeURIComponent(VIDEO_ID)}&select=id,video_url`)
    let mergedUrls = String(rows?.[0]?.video_url || '')
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean)

    for (const { targetHost, newEmbedUrl } of uploadedResults) {
      let replaced = false
      mergedUrls = mergedUrls.map((u) => {
        const t = detectHostType(u, knownHostnames)
        if (!replaced && t === targetHost) {
          replaced = true
          return newEmbedUrl
        }
        return u
      })

      if (!replaced) {
        if (targetHost === 'vidara') mergedUrls.unshift(newEmbedUrl)
        else mergedUrls.push(newEmbedUrl)
      }
    }

    await sbFetch(`videos?id=eq.${encodeURIComponent(VIDEO_ID)}`, {
      method: 'PATCH',
      body: JSON.stringify({ video_url: mergedUrls.join(',') }),
    })
    console.log(`Updated Supabase video #${VIDEO_ID} with ${uploadedResults.length} host(s)!`)
  }

  if (errors.length > 0) {
    throw new Error(`Some uploads failed: ${errors.join(' | ')}`)
  }
}

main().catch((err) => {
  console.error('RELAY FAILED:', err.message)
  process.exit(1)
})