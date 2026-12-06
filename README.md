# Liquid Glass

Real-time liquid glass for the web: edge refraction, chromatic dispersion, blurred bodies, directional rim light, and surfaces that melt into each other. One WebGL2 fragment shader, no dependencies, no build step.

Any element with `data-glass` becomes a glass surface. Elements sharing a `data-group` merge into one blob.

```html
<canvas id="gl"></canvas>
<div data-glass style="border-radius: 28px">Hello</div>

<script type="module">
  import { LiquidGlass } from './src/liquid-glass.js'

  const glass = new LiquidGlass(document.getElementById('gl'))
  const frame = (t) => {
    glass.render(t / 1000, window.scrollY)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
</script>
```

## Attributes

| attribute | meaning |
| --- | --- |
| `data-glass` | draw this element as glass (box, radius and opacity are read every frame) |
| `data-group="id"` | fold elements with the same id into one surface |
| `data-spacing="px"` | blend radius of the merge |
| `data-variant="regular\|clear"` | material for this element |

`glass.overrides` takes `blur`, `refract`, `zone`, `exp`, `chroma`, `tint`, `sat`, `lift`, `rim`, `light`, `shadow`.

## Run

```bash
python3 -m http.server 8000
```

## License

MIT
