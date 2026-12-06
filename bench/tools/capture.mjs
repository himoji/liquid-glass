// Render every web implementation at the 54 grid positions of bench/geometry.json over bench/data/stage.png.
// Writes bench/data/<impl>[-webkit]_<variant>_<scheme>/fNN.png (full 2x frames, like the native captures).
// usage: node tools/capture.mjs [ours v1 glisse oc0 aave]   BROWSER=webkit for WebKit
import { chromium, webkit } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from './serve.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const data = path.resolve(here, '../data')
const geo = JSON.parse(fs.readFileSync(path.resolve(here, '../geometry.json'), 'utf8'))
const impls = process.argv.slice(2).length ? process.argv.slice(2) : ['ours', 'v1', 'glisse', 'oc0', 'aave']
const sets = [['regular', 'dark'], ['regular', 'light'], ['clear', 'dark']]
const engine = process.env.BROWSER || 'chromium'
const suffix = engine === 'chromium' ? '' : `-${engine}`

const srv = await serve()
const browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
for (const impl of impls) {
  const harness = impl === 'ours' || impl === 'v1'
  for (const [variant, scheme] of sets) {
    // the other libraries have no light/dark switch: their regular render is reused for both schemes
    const dir = path.join(data, `${impl}${suffix}_${variant}_${scheme}`)
    fs.mkdirSync(dir, { recursive: true })
    if (!harness && scheme === 'light') {
      for (const f of fs.readdirSync(path.join(data, `${impl}${suffix}_${variant}_dark`))) fs.copyFileSync(path.join(data, `${impl}${suffix}_${variant}_dark`, f), path.join(dir, f))
      continue
    }
    const page = await browser.newPage({ viewport: { width: geo.W, height: geo.H }, deviceScaleFactor: 2 })
    page.on('pageerror', (e) => console.error(impl, 'pageerror:', e.message))
    if (harness) {
      await page.goto(`${srv.url}/harness.html?impl=${impl === 'ours' ? 'after' : 'before'}&variant=${variant}&scheme=${scheme}`)
      await page.waitForFunction(() => window.harness)
      await page.evaluate(() => window.harness.init('/data/stage.png'))
    } else {
      await page.goto(`${srv.url}/rivals.html?lib=${impl}&variant=${variant}`)
      await page.waitForFunction(() => window.rivals, null, { timeout: 15000 })
      await page.waitForTimeout(1500)
    }
    for (let i = 0; i < geo.positions.length; i++) {
      await page.evaluate((i) => (window.harness ? window.harness.frame(i) : window.rivals.frame(i)), i)
      await page.screenshot({ path: path.join(dir, `f${String(i).padStart(2, '0')}.png`) })
    }
    await page.close()
    console.log('captured', path.basename(dir))
  }
}
await browser.close()
srv.close()
