---
name: "Farmer AI — Botanical Intelligence"
description: "Dark botanical glassmorphic design system for the Farmer AI voice advisor and smart farming platform."
---

## Overview

Farmer AI is a bilingual (English & Urdu) AI voice advisor and smart farming web platform built for growers, agronomists, and field managers. The interface pairs a deep, grounded dark-moss canvas with translucent botanical glass surfaces, luminous leaf-green telemetry accents, and crisp white active controls—preserving the calm, organic clarity of the Smart Farming Dashboard reference while anchoring every view around the Farmer AI brand mark.

The default theme polarity is **dark mode** (`dark` class on `<html>`), evoking early-morning field conditions with high-contrast legible typography and zero visual clutter.

## Colors

The palette derives from the Farmer AI logo's deep forest green and fresh leaf green (`#78B83C`), paired with deep olive-moss dark surfaces (`#11150C` to `#272B22`) and crisp white (`#FFFFFF`) active pill highlights.

- **Primary (`#96D959` dark / `#396A00` light):** Luminous leaf green for AI voice orb accents, active health indicators, chart fills, and primary interactive highlights.
- **Primary Container (`#78B83C`):** Signature Farmer AI brand leaf green for high-emphasis badges, voice activity rings, and progress bars.
- **Surface & Containers:** Deep olive-moss neutrals (`#11150C` base, `#191D14` low, `#1D2118` container, `#272B22` high) layered with subtle translucent borders (`#424939`) to create depth without heavy shadows.
- **Inverse / Active Pill (`#E0E4D6` / `#FFFFFF`):** Crisp light pills for active navigation tabs and primary voice/action triggers.
- **Semantic Status:** Leaf green for optimal crop health, amber for advisory warnings, and coral red for critical pest or moisture alerts.

```yaml
colors:
  brand-forest: "#154C28"
  brand-leaf: "#78B83C"
  success: "#78B83C"
  on-success: "#1B3700"
  warning: "#EAB308"
  on-warning: "#271F00"
  light:
    primary: "#396A00"
    on-primary: "#FFFFFF"
    primary-container: "#78B83C"
    on-primary-container: "#234500"
    secondary: "#4C6634"
    on-secondary: "#FFFFFF"
    secondary-container: "#CBE9AB"
    on-secondary-container: "#506A38"
    tertiary: "#A0317E"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#F87BCB"
    on-tertiary-container: "#740259"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F7FBEC"
    on-background: "#191D14"
    surface: "#F7FBEC"
    surface-dim: "#D8DCCD"
    surface-bright: "#F7FBEC"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F2F5E6"
    surface-container: "#ECEFE1"
    surface-container-high: "#E6EADB"
    surface-container-highest: "#E0E4D6"
    on-surface: "#191D14"
    surface-variant: "#DEE6CF"
    on-surface-variant: "#424939"
    outline: "#727A67"
    outline-variant: "#C1C9B4"
    inverse-surface: "#2E3228"
    inverse-on-surface: "#EFF2E4"
    inverse-primary: "#96D959"
  dark:
    primary: "#96D959"
    on-primary: "#1B3700"
    primary-container: "#78B83C"
    on-primary-container: "#234500"
    secondary: "#B2D094"
    on-secondary: "#20360A"
    secondary-container: "#385021"
    on-secondary-container: "#A4C287"
    tertiary: "#FFAEDD"
    on-tertiary: "#600049"
    tertiary-container: "#F87BCB"
    on-tertiary-container: "#740259"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#11150C"
    on-background: "#E0E4D6"
    surface: "#11150C"
    surface-dim: "#11150C"
    surface-bright: "#363B31"
    surface-container-lowest: "#0B0F08"
    surface-container-low: "#191D14"
    surface-container: "#1D2118"
    surface-container-high: "#272B22"
    surface-container-highest: "#32362C"
    on-surface: "#E0E4D6"
    surface-variant: "#424939"
    on-surface-variant: "#C1C9B4"
    outline: "#8C9480"
    outline-variant: "#424939"
    inverse-surface: "#E0E4D6"
    inverse-on-surface: "#2E3228"
    inverse-primary: "#396A00"
```

## Typography

**Wix Madefor Display** anchors headlines and large telemetry figures with crisp geometric clarity. **Instrument Sans** handles all UI labels, conversational voice transcripts, and advisory body copy for effortless scanning. **Source Code Pro** formats sensor readings, moisture percentages, and tabular metrics.

```yaml
typography:
  display-lg:
    fontFamily: "Wix Madefor Display"
    fontSize: 44px
    fontWeight: 700
    lineHeight: 52px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Wix Madefor Display"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 40px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Wix Madefor Display"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 40px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Wix Madefor Display"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.15px
  title-lg:
    fontFamily: "Wix Madefor Display"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: 0px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "Source Code Pro"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop web views use a **12-column Fluid Grid** inside a `1440px` max-width frame with `24px` page margins and `16px`–`24px` card gutters. Dashboard views pair a slim `64px` left vertical icon rail with a floating top pill navigation bar. Below `1024px`, multi-column dashboard grids collapse cleanly to single-column stacks while preserving card order.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

## Elevation & Depth

Depth is achieved through **translucent botanical tonal layers** (`surface-container-low` and `surface-container` with subtle `outline-variant` 1px borders at low opacity) over a rich dark field backdrop. Active navigation pills and primary voice triggers lift forward using crisp `inverse-surface` fills rather than heavy drop shadows.

## Shapes

Generous, organic rounded corners soften technical telemetry: `24px` (`xl`) for main dashboard cards and voice hub panels, `16px` (`lg`) for nested metric tiles and action cards, `12px` (`md`) for inputs and thumbnails, and `9999px` (`full`) for navigation pills, language switches, and voice buttons.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion feels calm and responsive, like a living botanical sensor. Micro-interactions settle within `150ms`, while voice hub panels and diagnostic drawers decelerate smoothly over `250ms`. Only `transform`, `opacity`, and color properties animate.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 250ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  voice-pulse:
    duration: 1800ms
    delay: 0ms
    timingFunction: ease-in-out
```

## Voice & Content Strategy

- **Tone of voice:** Practical, encouraging, and clear—written like a trusted local agronomist speaking directly to a farmer. Avoid jargon where plain field terms work ("Leaf Rust" over "Puccinia striiformis").
- **Bilingual readiness:** Support instant English / Urdu (`EN | اردو`) switching in the top bar, keeping labels concise so either language fits cleanly.
- **Action labels:** Use direct verb phrases ("Ask by Voice", "Upload Crop Photo", "Ask a Question", "Check Field Moisture").
- **Numbers & units:** Format temperatures in `°C`, moisture and health scores as `tabular-nums` percentages (`78%`), and area in hectares or acres consistently.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
