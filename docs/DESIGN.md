# Visual identity & design tokens

Decided 2026-11-30 (P0-07x). Source of truth for colours, type, shape and the logo. P0-07a turns the tokens into CSS custom properties and the Tailwind theme; P0-08a generates the PWA icons from the logo files.

Related: [PLAN](PLAN.md) · [ARCHITECTURE](ARCHITECTURE.md) · [features/](features/)

## 1. Name & direction
- **Name:** `My Space`, used for the manifest `name` and `short_name` and for the label under the home-screen icon.
- **Direction:** minimal and muted, red and black. A warm graphite neutral and one crimson accent. The accent is rare, so it reads as "this needs you".

## 2. Colour tokens
Every colour in the UI comes from these tokens. No literal colours in components. Dark mode follows `prefers-color-scheme` (P0-07a).

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | `#F6F5F4` | `#121111` | Page background |
| `surface` | `#FFFFFF` | `#1B1A1A` | Cards, sheets, nav bar |
| `border` | `#E4E1DF` | `#2B2828` | Hairlines, card borders, separators |
| `text` | `#171515` | `#EDEAE8` | Primary text and icons |
| `muted` | `#6B6463` | `#A19A98` | Secondary text, labels, inactive nav |
| `accent` | `#B4262F` | `#E5565D` | Accent as text or graphic: due-soon labels, links, active nav, focus ring, hidden-result marker |
| `fill` | `#B4262F` | `#B8333A` | Background of primary buttons and selected controls |
| `on-fill` | `#FFFFFF` | `#FFFFFF` | Text and icons on `fill` |
| `soft` | `#F6E4E4` | `#331A1C` | Tinted background behind accent content (chips, banners) |
| `success` | `#2F7D4F` | `#5DBB82` | Confirmations, healthy system status |
| `warning` | `#8F5B00` | `#E0A440` | Degraded states, stale data |

In dark mode `accent` and `fill` are different on purpose. The lighter red stays readable as text on dark surfaces. The deeper red keeps white button text above 4.5:1.

### Rules
- **The accent marks attention only.** It goes on a deadline that is due soon, the hidden-result marker, the one primary action on a screen and the active nav item. It is never decoration, never used for headings and never used for whole cards.
- **Danger uses the accent hue.** A destructive action uses `fill`, and its label says exactly what happens ("Delete passkey"). It never relies on colour alone.
- Status is shown with a word or icon as well as colour (`success`, `warning`, `accent`).
- Numbers that line up (times, scores, money, countdowns) use `font-variant-numeric: tabular-nums`.

### Contrast (WCAG 2.2 AA, verified)
| Pair | Light | Dark | Minimum |
|---|---|---|---|
| `text` on `bg` | 16.70 | 15.74 | 4.5 |
| `muted` on `surface` | 5.79 | 6.28 | 4.5 |
| `accent` on `surface` | 6.44 | 4.81 | 4.5 |
| `accent` on `bg` | 5.92 | 5.23 | 3 (graphic) / 4.5 (text) |
| `on-fill` on `fill` | 6.44 | 5.88 | 4.5 |
| `success` on `surface` / `bg` | 5.04 / 4.63 | 7.36 / 7.99 | 4.5 |
| `warning` on `surface` / `bg` | 5.73 / 5.26 | 7.90 / 8.58 | 4.5 |

Re-check this table when a token changes.

### Subject colours
Subjects (`subject.color`, DATA-MODEL) are picked from this preset list. Values are lowercase to satisfy the column's `CHECK`. They avoid red so they never compete with the accent. Each one carries white chip text at ≥ 4.5:1 in both themes, because the chip paints its own background.

| Name | Value | White text |
|---|---|---|
| Blue | `#3f6e9a` | 5.37 |
| Green | `#4f7f5c` | 4.64 |
| Teal | `#2f7a7a` | 5.02 |
| Violet | `#6b5b9a` | 5.85 |
| Ochre | `#8a6a1f` | 5.05 |
| Rose | `#9a4f6b` | 5.67 |
| Slate | `#5a6470` | 6.01 |
| Umber | `#7a5a44` | 6.23 |

### Browser & manifest colours
- `<meta name="theme-color">`: `#F6F5F4` with `media="(prefers-color-scheme: light)"`, and `#121111` with `media="(prefers-color-scheme: dark)"`.
- Manifest `theme_color` and `background_color`: `#121111`, the same as the icon background, so the iOS splash screen matches the icon.

## 3. Typography
- **Font:** the system stack `-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`. That is SF Pro on the iPhone and Segoe UI on Windows. It feels native, it doesn't download a webfont and it doesn't need a CSP change. Monospace (code, IPs, subnets): `ui-monospace, "SF Mono", Consolas, monospace`.
- **Scale (px):** 11 · 13 · 15 (body) · 17 · 22 · 28. Line height 1.5 for body text and 1.2 for headings.
- **Weights:** 400 body · 600 labels and buttons · 650 card titles · 700 page titles and wordmark.
- **Headings:** letter-spacing `-0.015em`, `text-wrap: balance`.
- **Labels:** 11 px, uppercase, `letter-spacing: 0.08em`, weight 600, colour `muted`.
- Body text in `rem` so iOS text-size settings apply. Running text is at most ~65 characters wide.

## 4. Shape & spacing
- **Spacing:** 4 px base, scale 4 · 8 · 12 · 16 · 20 · 24 · 32 · 48. Sibling groups use `gap`, not margins.
- **Radius:** 6 px chips and badges · 12 px buttons and inputs · 16 px cards · full for pills.
- **Elevation:** flat surfaces separated by `border`. Shadows only for floating layers (sheets, menus, toasts).
- **Touch targets:** at least 44 × 44 px.
- **Focus:** 2 px `accent` outline with a 2 px offset, on `:focus-visible`.
- **Motion:** transitions of 150 ms or less, colour and opacity only. Nothing moves when `prefers-reduced-motion: reduce` is set.

## 5. Spoiler presentation
When the spoiler rule (`core-domain/spoiler`) hides a result, the UI renders a pill in place of the score: `soft` background, `text` label ("Result hidden" from `core-i18n`) and a 6 px `accent` dot. Next to it is a "Reveal" text button in `accent`. Nothing about the result (score, winner, position) appears until the user reveals it. That includes colour, so the marker looks the same whatever the outcome.

## 6. Logo
**Concept "m.":** a lowercase geometric *m* followed by a crimson full stop, a short statement about the day. Two colours and three strokes, so it stays legible at 16 px.

### Geometry (100 × 100 viewBox)
- *m*: path `M23 66 V44 a10 10 0 0 1 20 0 V66 M43 44 a10 10 0 0 1 20 0 V66`, stroke width 8, round caps and joins, no fill.
- Full stop: circle `cx 75 cy 62 r 5.5`.
- The whole mark sits within a radius of 37 of the centre, inside the 40-radius safe zone of a maskable icon.

### Files
| File | Content | Use |
|---|---|---|
| `apps/web/public/icons/icon.svg` | Full-bleed square, `#121111` background, *m* `#EDEAE8`, dot `#E5565D` | Source for every PNG in P0-08a (192, 512, maskable 512, apple-touch-icon 180) and the SVG favicon |
| `apps/web/src/features/shell/app-logo.tsx` (`AppLogo`) | Mark only, transparent, inline SVG; *m* uses the `text` token and the dot the `accent` token, so it switches with the page's light/dark tokens. Not an `<img>`: iOS does not reliably apply `prefers-color-scheme` inside SVG images, which showed a dark *m* on the dark background | In-app header and auth pages |

### Rules
- The app icon is always the black variant. iOS and the maskable mask round the corners, so the source stays square and unrounded.
- The wordmark is the mark followed by "My Space" in the system font, weight 700, letter-spacing `-0.015em`, with a gap of 0.35 × the mark height.
- The dot is always `accent`, and the *m* is always `text`. No other colours, outlines, gradients or effects.
- Keep clear space of at least the dot's diameter on every side. Minimum size 16 px.
