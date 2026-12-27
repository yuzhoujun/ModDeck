#!/usr/bin/env node
/**
 * Automated 2x Retina Screenshot Pipeline for ModDeck (Zero-intrusion IPC mock sandbox).
 * Uses Windows built-in Microsoft Edge + playwright-core — zero browser download, zero app code changes.
 *
 * Usage:
 *   npm run docs:screenshots
 *   node scripts/screenshots/capture.mjs --format png --covers-dir path/to/covers
 */

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')
const MOCK_IPC_PATH = path.join(__dirname, 'mock-ipc.js')
const OUT_DIR = path.join(ROOT, 'docs', 'screenshots')
const TMP_DIR = path.join(ROOT, '.tmp-screenshots')
const PORT = 4173
const BASE_URL = `http://127.0.0.1:${PORT}`

function parseArgs() {
  const args = process.argv.slice(2)
  let format = 'webp'
  let coversDir = null
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--format' && args[i + 1]) format = args[++i].toLowerCase()
    if (args[i] === '--covers-dir' && args[i + 1]) coversDir = args[++i]
  }
  return { format: format === 'png' ? 'png' : 'webp', coversDir }
}

function findEdgeExecutable() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  throw new Error('Microsoft Edge executable not found.')
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`Vite dev server did not start within ${timeoutMs}ms at ${url}`)
}

function runPython(code, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn('python', ['-c', code, ...args], { stdio: 'inherit' })
    child.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`Python exited with ${code}`))
    })
    child.on('error', reject)
  })
}

async function convertPng(srcPng, dstPath, format) {
  if (format === 'png') {
    fs.copyFileSync(srcPng, dstPath)
    return
  }
  const py = `
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB")
im.save(sys.argv[2], format="WEBP", quality=90, method=6)
`
  await runPython(py, [srcPng, dstPath])
}

async function stitchOverlayPair(mainPng, detailPng, dstPath, format) {
  const py = `
import sys
from PIL import Image, ImageDraw
m = Image.open(sys.argv[1]).convert("RGBA")
d = Image.open(sys.argv[2]).convert("RGBA")
pad = 48
gap = 32
w = pad * 2 + m.width + gap + d.width
h = pad * 2 + max(m.height, d.height)
canvas = Image.new("RGBA", (w, h), (9, 13, 20, 255))
draw = ImageDraw.Draw(canvas)
draw.rounded_rectangle((pad - 3, pad - 3, pad + m.width + 3, pad + m.height + 3), radius=24, outline=(56, 72, 98, 200), width=2)
canvas.alpha_composite(m, (pad, pad))
dx = pad + m.width + gap
dy = pad + (max(m.height, d.height) - d.height) // 2
draw.rounded_rectangle((dx - 3, dy - 3, dx + d.width + 3, dy + d.height + 3), radius=24, outline=(56, 72, 98, 200), width=2)
canvas.alpha_composite(d, (dx, dy))
out = sys.argv[3]
fmt = sys.argv[4]
if fmt == "webp":
    canvas.convert("RGB").save(out, format="WEBP", quality=90, method=6)
else:
    canvas.convert("RGB").save(out, format="PNG", optimize=True)
`
  await runPython(py, [mainPng, detailPng, dstPath, format])
}

async function newMockPage(browser, mockScript, mockCfg, width, height) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    locale: mockCfg.language
  })
  const page = await ctx.newPage()
  await page.addInitScript((cfg) => {
    window.__MODDECK_MOCK__ = cfg
  }, mockCfg)
  await page.addInitScript(mockScript)
  return { ctx, page }
}

async function settle(page, ms = 650) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(ms)
}

function loadLocalCovers(coversDir) {
  const result = { endfield: {}, 'silver-palace': {} }
  if (!coversDir || !fs.existsSync(coversDir)) return result

  // Supports both canonical English names (e.g. "Perlica.png") and common Endfield shorthand packs.
  const endfieldAliases = {
    zfy: 'Zhuang Fangyi',
    'zhuang fangyi': 'Zhuang Fangyi',
    zhuangfangyi: 'Zhuang Fangyi',
    nvguan: 'Endmin F',
    endmin: 'Endmin F',
    'endmin f': 'Endmin F',
    perlica: 'Perlica',
    shazilong: 'Chen Qianyu',
    'chen qianyu': 'Chen Qianyu',
    yifeng: 'Yvonne',
    yvonne: 'Yvonne',
    elt: 'Estella',
    estella: 'Estella',
    tangtang: 'Tangtang',
    yujin: 'Ember',
    ember: 'Ember'
  }
  const spAliases = {
    alf: 'Alf',
    ashley: 'Ashley',
    cordelia: 'Cordelia',
    feys: 'Feys',
    munin: 'Munin',
    rosy: 'Rosy',
    firtho: 'Firtho'
  }

  for (const file of fs.readdirSync(coversDir)) {
    const ext = path.extname(file).toLowerCase()
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) continue
    const stem = path.basename(file, ext).toLowerCase().trim()
    const mime = ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : 'image/jpeg'
    const full = path.join(coversDir, file)
    if (!fs.statSync(full).isFile()) continue
    const dataUrl = `data:${mime};base64,${fs.readFileSync(full).toString('base64')}`
    if (endfieldAliases[stem]) {
      result.endfield[endfieldAliases[stem]] = dataUrl
    }
    if (spAliases[stem]) {
      result['silver-palace'][spAliases[stem]] = dataUrl
    }
  }
  return result
}

async function captureLocale(browser, mockScript, locale, shortTag, format, covers) {
  const isEn = locale === 'en-US'
  const outExt = format

  // 1. Library XXMI (Endfield)
  {
    const { ctx, page } = await newMockPage(
      browser,
      mockScript,
      { language: locale, gameId: 'endfield', windowLabel: 'main', covers },
      1280,
      800
    )
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' })
    await settle(page, 900)
    const tmp = path.join(TMP_DIR, `library-xxmi.${shortTag}.png`)
    await page.screenshot({ path: tmp })
    await convertPng(tmp, path.join(OUT_DIR, `library-xxmi.${shortTag}.${outExt}`), format)

    // 4. Conflict Audit modal (opened straight from XXMI library)
    const auditBtn = page.getByRole('button', { name: isEn ? /Conflict Audit/i : /冲突审计/ })
    if (await auditBtn.count()) {
      await auditBtn.first().click()
      await settle(page, 500)
      const tmpAudit = path.join(TMP_DIR, `conflict-audit.${shortTag}.png`)
      await page.screenshot({ path: tmpAudit })
      await convertPng(tmpAudit, path.join(OUT_DIR, `conflict-audit.${shortTag}.${outExt}`), format)
    }

    // 5. Settings -> Engines & Environment
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    const closeBtn = page.locator('.modal-foot button.btn.primary')
    if (await closeBtn.count()) await closeBtn.first().click()
    await page.waitForTimeout(200)
    await page.getByRole('button', { name: isEn ? /^Settings$/i : /^设置$/ }).click()
    await settle(page, 350)
    await page.getByRole('button', { name: isEn ? /Engines/i : /引擎与环境/ }).click()
    await settle(page, 600)
    const tmpEnv = path.join(TMP_DIR, `settings-env.${shortTag}.png`)
    await page.screenshot({ path: tmpEnv })
    await convertPng(tmpEnv, path.join(OUT_DIR, `settings-env.${shortTag}.${outExt}`), format)

    await ctx.close()
  }

  // 2. Library UE Pak (Silver Palace) & 3. Character + Details Panel
  {
    const { ctx, page } = await newMockPage(
      browser,
      mockScript,
      { language: locale, gameId: 'silver-palace', windowLabel: 'main', covers },
      1280,
      800
    )
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' })
    await settle(page, 900)
    const tmpUe = path.join(TMP_DIR, `library-ue.${shortTag}.png`)
    await page.screenshot({ path: tmpUe })
    await convertPng(tmpUe, path.join(OUT_DIR, `library-ue.${shortTag}.${outExt}`), format)

    // Click Ashley card to open CharacterView + ModDetailsPanel
    const ashleyCard = page.locator('.char-card', { hasText: isEn ? 'Ashley' : '厄什栗' })
    if (await ashleyCard.count()) {
      await ashleyCard.first().click()
      await settle(page, 600)
      const modRow = page.locator('.mod-row', { hasText: 'Ashley_Mod1' })
      if (await modRow.count()) await modRow.first().click()
      await page.mouse.move(0, 0)
      await settle(page, 600)
      const tmpDet = path.join(TMP_DIR, `details-ue.${shortTag}.png`)
      await page.screenshot({ path: tmpDet })
      await convertPng(tmpDet, path.join(OUT_DIR, `details-ue.${shortTag}.${outExt}`), format)
    }
    await ctx.close()
  }

  // 6. Overlay Main + Detail Side Window stitched pair
  {
    const p1 = await newMockPage(
      browser,
      mockScript,
      { language: locale, gameId: 'silver-palace', windowLabel: 'overlay', covers },
      460,
      620
    )
    await p1.page.goto(`${BASE_URL}/?mode=overlay`, { waitUntil: 'domcontentloaded' })
    await settle(p1.page, 700)
    const mainTmp = path.join(TMP_DIR, `overlay-main.${shortTag}.png`)
    await p1.page.screenshot({ path: mainTmp })
    await p1.ctx.close()

    const p2 = await newMockPage(
      browser,
      mockScript,
      { language: locale, gameId: 'silver-palace', windowLabel: 'overlay-detail', covers },
      340,
      460
    )
    const overlayChar = isEn ? 'AU GRP - Ashley' : 'AU GRP - 厄什栗'
    const detailUrl = `${BASE_URL}/?mode=overlay-detail&gameId=silver-palace&character=${encodeURIComponent(overlayChar)}&mod=${encodeURIComponent('Ashley_Mod1')}`
    await p2.page.goto(detailUrl, { waitUntil: 'domcontentloaded' })
    await settle(p2.page, 700)
    const detTmp = path.join(TMP_DIR, `overlay-detail.${shortTag}.png`)
    await p2.page.screenshot({ path: detTmp })
    await p2.ctx.close()

    await stitchOverlayPair(
      mainTmp,
      detTmp,
      path.join(OUT_DIR, `overlay.${shortTag}.${outExt}`),
      format
    )
  }
}

async function main() {
  const { format, coversDir } = parseArgs()
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.mkdirSync(TMP_DIR, { recursive: true })

  const covers = loadLocalCovers(coversDir)
  const loadedCount =
    Object.keys(covers.endfield).length + Object.keys(covers['silver-palace']).length
  if (coversDir) {
    console.log(`[SCREENSHOT] Loaded ${loadedCount} local character cover(s) from ${coversDir}`)
  }

  const mockScript = fs.readFileSync(MOCK_IPC_PATH, 'utf-8')
  const edgePath = findEdgeExecutable()
  console.log(`[SCREENSHOT] Using Edge: ${edgePath}`)
  console.log(`[SCREENSHOT] Starting Vite dev server on port ${PORT}...`)

  const viteProc = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['vite', '--config', 'vite.config.ts', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { cwd: ROOT, stdio: 'pipe', shell: process.platform === 'win32' }
  )

  let browser
  try {
    await waitForServer(BASE_URL, 25000)
    browser = await chromium.launch({
      executablePath: edgePath,
      headless: true,
      args: ['--disable-gpu-sandbox', '--no-sandbox']
    })

    for (const [locale, tag] of [
      ['zh-CN', 'zh'],
      ['en-US', 'en']
    ]) {
      console.log(`[SCREENSHOT] Capturing ${locale} (${format.toUpperCase()} @2x)...`)
      await captureLocale(browser, mockScript, locale, tag, format, covers)
    }

    const files = fs.readdirSync(OUT_DIR).filter((f) => f.endsWith(`.${format}`)).sort()
    console.log(`[DONE] Generated ${files.length} screenshot(s) in ${OUT_DIR}:`)
    for (const f of files) {
      const sz = fs.statSync(path.join(OUT_DIR, f)).size
      console.log(`  - ${f} (${(sz / 1024).toFixed(1)} KB)`)
    }
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (viteProc && viteProc.pid) {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', String(viteProc.pid), '/T', '/F'], { stdio: 'ignore' })
      } else {
        viteProc.kill('SIGTERM')
      }
    }
    fs.rmSync(TMP_DIR, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
