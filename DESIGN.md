---
name: Sonic Catalyst
colors:
  surface: '#0b1326'
  surface-dim: '#0b1326'
  surface-bright: '#31394d'
  surface-container-lowest: '#060e20'
  surface-container-low: '#131b2e'
  surface-container: '#171f33'
  surface-container-high: '#222a3d'
  surface-container-highest: '#2d3449'
  on-surface: '#dae2fd'
  on-surface-variant: '#cbc3d7'
  inverse-surface: '#dae2fd'
  inverse-on-surface: '#283044'
  outline: '#958ea0'
  outline-variant: '#494454'
  surface-tint: '#d0bcff'
  primary: '#d0bcff'
  on-primary: '#3c0091'
  primary-container: '#a078ff'
  on-primary-container: '#340080'
  inverse-primary: '#6d3bd7'
  secondary: '#4cd7f6'
  on-secondary: '#003640'
  secondary-container: '#03b5d3'
  on-secondary-container: '#00424e'
  tertiary: '#ffafd3'
  on-tertiary: '#620040'
  tertiary-container: '#e364a7'
  on-tertiary-container: '#560038'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#e9ddff'
  primary-fixed-dim: '#d0bcff'
  on-primary-fixed: '#23005c'
  on-primary-fixed-variant: '#5516be'
  secondary-fixed: '#acedff'
  secondary-fixed-dim: '#4cd7f6'
  on-secondary-fixed: '#001f26'
  on-secondary-fixed-variant: '#004e5c'
  tertiary-fixed: '#ffd8e7'
  tertiary-fixed-dim: '#ffafd3'
  on-tertiary-fixed: '#3d0026'
  on-tertiary-fixed-variant: '#85145a'
  background: '#0b1326'
  on-background: '#dae2fd'
  surface-variant: '#2d3449'
typography:
  display-xl:
    fontFamily: Inter
    fontSize: 48px
    fontWeight: '700'
    lineHeight: '1.1'
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter
    fontSize: 32px
    fontWeight: '600'
    lineHeight: '1.2'
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: '1.3'
  body-lg:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '400'
    lineHeight: '1.6'
  body-md:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '400'
    lineHeight: '1.6'
  label-caps:
    fontFamily: Space Grotesk
    fontSize: 12px
    fontWeight: '500'
    lineHeight: '1'
    letterSpacing: 0.1em
  mono-data:
    fontFamily: Space Grotesk
    fontSize: 14px
    fontWeight: '400'
    lineHeight: '1.4'
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  unit: 4px
  xs: 0.5rem
  sm: 1rem
  md: 1.5rem
  lg: 2rem
  xl: 4rem
  gutter: 1.5rem
  container-max: 1440px
---

## Brand & Style

The design system is engineered to feel like a high-end digital workstation for the next generation of music production. It targets a demographic of tech-forward creators who demand professional-grade tools that don't sacrifice inspiration for utility. 

The aesthetic sits at the intersection of **Glassmorphism** and **High-Tech Minimalism**. It leverages depth through translucent layers, simulating a multi-dimensional workspace where AI-generated elements float over a deep, infinite void. The emotional response is one of "focused power"—a quiet, dark environment where vibrant accents signal intelligence, activity, and creative potential.

## Colors

The palette is anchored in a deep midnight-to-charcoal spectrum to reduce eye strain during long creative sessions. 

- **Primary & Secondary:** Electric Violet and Cyan are used exclusively for interaction points, active states, and AI-generated content. They should never be used for large background areas, only as surgical strikes of color.
- **Gradients:** Use linear gradients (45-degree angle) transitioning from Violet to Cyan to represent "Processing" or "AI Synthesis" states.
- **Functional Neutrals:** Use varying opacities of white (10% to 90%) for text and borders to maintain the glass effect against the dark background.

## Typography

This design system utilizes **Inter** for its unparalleled legibility in complex interfaces. For technical data, timestamps, and metadata, **Space Grotesk** is introduced to provide a subtle "lab" or "studio" feel that complements the high-tech narrative.

- **Contrast:** Maintain high contrast for body copy (White at 90% opacity) against dark backgrounds. 
- **Hierarchy:** Use the Label Caps style for section headers and button labels to create a distinct modular look.
- **Letter Spacing:** Headlines should be slightly tightened, while technical labels should be tracked out for a precision-engineered appearance.

## Layout & Spacing

The layout follows a **12-column fluid grid** system optimized for wide-screen studio monitors. 

- **Rhythm:** Use a 4px baseline grid to ensure all components align with mathematical precision.
- **Density:** The interface should feel "information-rich" but not "cluttered." Use generous outer margins (4rem) to frame the studio workspace, while keeping internal component padding tight (1rem to 1.5rem) to maximize the visibility of waveforms and sequencing tools.
- **Grouping:** Use the "md" spacing (1.5rem) to separate distinct functional blocks like the Mixer, Timeline, and Asset Library.

## Elevation & Depth

Depth in the design system is achieved through **Backdrop Blurs** and **Internal Glows** rather than traditional drop shadows.

- **Level 1 (Base):** Deep Midnight Blue background.
- **Level 2 (Cards/Panels):** Glassmorphism effect—Background blur (20px to 40px), 10% white fill, and a 1px border at 15% white opacity.
- **Level 3 (Modals/Popovers):** Increased fill opacity (20%) and a subtle outer glow using the primary accent color at very low opacity (5-10%) to suggest the element is "powered on."
- **Visual Stacking:** Higher elevation levels should have slightly lighter border treatments to simulate light catching the edge of the "glass."

## Shapes

The shape language is **Refined and Rounded**. While the overall feel is technical, the use of `rounded-lg` (1rem) for main containers prevents the UI from feeling aggressive or overly industrial.

- **Standard Elements:** Buttons and input fields use a consistent 0.5rem radius.
- **Large Containers:** Cards and main workspace segments use 1rem or 1.5rem to create a softer, more premium "hardware" feel.
- **Interactive States:** Use subtle scale transforms (e.g., 98% scale on click) to reinforce the tactile nature of the interface.

## Components

- **Glass Cards:** The primary container. Must include a `backdrop-filter: blur(24px)` and a top-down linear gradient border (White 20% to Transparent).
- **Action Buttons:**
    - *Primary:* Solid Electric Violet with a subtle Cyan inner glow on the top edge. 
    - *Secondary:* Ghost style with Cyan 1px border and text.
- **AI Waveform Visualizers:** Use dynamic gradients (Violet to Cyan) with a "neon wireframe" look.
- **Inputs:** Dark charcoal backgrounds with a 1px border that glows Electric Violet when focused. 
- **Segmented Controls:** Pill-shaped glass containers with a sliding "active state" high-contrast background.
- **Knobs & Sliders:** Modern interpretation of studio hardware. Use Cyan for the "filled" track and a glowing Violet thumb/indicator.
- **Status Chips:** Small, semi-transparent capsules with a leading "pulse" dot to indicate AI processing or live recording states.