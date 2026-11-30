# Loops

A small system dynamics tool and figure style for william-teo.com. You write a model as stocks, flows and feedback, and Loops simulates it. It draws the stock-and-flow diagram and shows which feedback loop drives the behaviour at each moment.

- App: `/loops/` (this folder, served as static files)
- In a post: the `loops` shortcode (`layouts/shortcodes/loops.html`)
- Test sheet: `content/page/loops-figures.md` (draft; `hugo server -D`, then `/page/loops-figures/`)

## Files

| File | What it does |
|---|---|
| `loops-engine.js` | Model language, Euler simulation, causal graph, link polarity, loop finding (Johnson), loop dominance (Loops That Matter). No DOM; runs in Node too. |
| `loops-render.js` | Diagram, chart, dominance ribbon, sliders, drag-to-arrange, SVG and PNG export, share links, and the code that mounts figures in posts. |
| `loops.css` | Figure style. Self-hosts Lora and Open Sans from the theme's `/fonts/`. |
| `index.html`, `app.js`, `examples.js` | The editor app and its example models. |

## In a post

```
{{< loops caption="**The credibility loop.** Drag across the chart to see which loop drives the lab." >}}
title The credibility loop
time 0 to 72 step 0.25 unit months
stock Credibility = 10
...
{{< /loops >}}
```

Options: `src="model.loops"` reads the model from a file in the page bundle; `controls="false"` hides the sliders. The app's "Copy for a post" button writes the shortcode for you.

## Model language

```
title <text>
time <start> to <end> step <dt> unit <word>
stock <Name> = <initial value>
flow <name>: <From> -> <To> = <rate>      # leave a side empty for a cloud
<name> = <expression>                      # auxiliary
const <name> = <number> in <low> to <high> # "in … to …" adds a slider
plot <A>, <B>
loop "<label>": <A>, <B>                   # names the shortest loop through them
hide <a>, <b>   |   hide constants
at <Name or loop id> <x> <y>               # written for you when you drag
curve <A> -> <B> <bend>
```

Functions: `min max abs exp ln sqrt clamp if step pulse ramp`, and `smooth(input, delay_time)`, a first-order delay drawn with a delay mark.

## The figure style

- Variable names in Lora italic, numbers and controls in Open Sans, ink `#3a3a3a` on white.
- Reinforcing loops in ochre `#b7791f` (they compound), balancing loops in the site's teal `#0085a1`.
- Standard notation: boxed stocks, double-line pipes with valves and clouds, curved links with +/− at the head, ∥ on delays, and loop markers whose arrow turns the way the loop runs.
- The dominance ribbon under the chart shows which loop drives the system at each moment. As you scrub through time, that loop lights up on the diagram.

## How loop dominance is computed

The Loops That Matter method (Schoenberg, Davidsen and Eberlein, 2020):

- **Link score of x → z:** the share of z's change that x alone caused, |Δₓz / Δz|, with the sign of Δₓz / Δx.
- **Flow into a stock:** the flow's share of the change in net flow, signed + for an inflow and − for an outflow.
- **Loop score:** the product of the link scores along the loop.
- **Relative score:** each loop score divided by the sum of the absolute loop scores.

The inner adjustment loop of each `smooth()` counts towards that sum but is not drawn. On the ribbon it shows as "delay".

Check: in logistic growth the reinforcing loop hands over to the balancing loop at half the carrying capacity, which is the textbook result.
