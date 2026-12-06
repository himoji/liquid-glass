# Liquid Glass for React

Apple's Liquid Glass as React components, fitted against SwiftUI's `.glassEffect()` captures. One shared WebGL2 renderer draws every glass from its live on-screen box, so each glass scrolls, lays out and animates with its element. Chromium and WebKit render the same pixels.

```bash
npx degit himoji/liquid-glass/src/lib liquid-glass
```

```jsx
import { LiquidGlass } from './liquid-glass'

<img src="hero.jpg" data-glass-backdrop />
<LiquidGlass preset="button">Save</LiquidGlass>
```

No provider is needed. A browser can't read its own pixels, so the glass refracts what you mark with `data-glass-backdrop` (an image, video, canvas, coloured box, or `="text"` for text).

| prop | values |
| --- | --- |
| `preset` | `button` `pill` `toolbar` `circle` `card` `sheet` `thumb` `lens` |
| `variant` | `regular` `clear` |
| `scheme` | `auto` `dark` `light` |
| `squish` | `apple` `glisse` `oc0` `aave` `none` (`squishAmount` 0 to 2) |
| `interactive`, `draggable` | press response, follows the pointer |
| `onDragStart`, `onDragEnd` | `onDragEnd({ dx, dy, vx, vy })`: drag distance and throw velocity. Providing it hands the position to you (the offset resets to 0) |
| `params` | engine overrides, see `src/lib/glass-engine.js` |

`<LiquidGlassGroup spacing={24}>` melts members that come closer than `spacing`. `<LiquidGlassProvider>` sets a page-wide scheme, backdrop or overrides.

## Develop

```bash
npm install
npm run dev     # the demo site
npm run build   # dist/, deployed to Vercel
```

`bench/` holds the tools that fit the shader against native captures and score it (ffmpeg SSIM and PSNR). `src/v1/` is the original renderer.

## Credits

Background photo: [Osaka Dotonbori yoru](https://commons.wikimedia.org/wiki/File:Osaka_Dotonbori_yoru.jpg) by Sakai Yayoi, CC0.

## License

MIT
