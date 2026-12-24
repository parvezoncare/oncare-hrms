# Prompt for Claude: the best way to build an animated, 3D org chart

Copy everything below the line into Claude.

---

You are a senior front-end engineer who has shipped data-visualisation and interaction-heavy UIs (org charts, graph editors, maps). I want your most opinionated, best-of-the-best recommendation for an **animated, 3D-feeling organisation chart** in a web HRMS, plus working code for it. Do not give me a generic list of options. Compare briefly, pick one, and defend the pick.

## The product

- Oncare Cancer Care Centre's HR system. Next.js 16 (App Router, React 19, TypeScript strict), Tailwind CSS, TanStack Query. No Redux. Desktop first, but HR managers and employees also open it on phones and tablets.
- The chart shows **about 90 people today and must stay smooth at 500**. Each person has: id, name, designation, department, centre (about 10 centres plus a head office), employee code, an optional photo, and a reporting manager id. Some people have no manager. The top of the tree is a virtual root "Oncare". Some managers have 20 or more direct reports who are leaf nodes (for example doctors under one director).
- The data arrives as a flat list from an API and I build the tree on the client.

## What I have now

A hand-built tree of connected cards (flexbox plus SVG or CSS connectors). It already has:
- Cards tilt in 3D toward the pointer, driven by a requestAnimationFrame spring (not CSS transitions).
- Hovering a person lights up their reporting line up to the root and dims everyone else.
- Zoom at the pointer position (Ctrl+wheel and pinch), drag to pan with momentum, click opens a details panel, a Chart/Directory toggle, and a "find a person" search.
- Teams of three or more leaf-only reports are stacked down a rail instead of spread sideways.

What still feels weak: it looks like a flat tree with a tilt effect rather than a real 3D space. Expand and collapse have no choreography. Large teams are hard to read. Zoom uses the CSS `zoom` property, which I suspect is not the right tool.

## What I want from you

1. **A decision, not a menu.** Compare these for this exact use case and pick one primary architecture (and say when you would pick another):
   - DOM cards with CSS 3D transforms (`perspective`, `preserve-3d`, `translateZ`)
   - SVG with a layout library
   - Canvas 2D
   - WebGL (three.js / react-three-fiber, or a lighter option such as OGL or regl)
   - A hybrid (for example WebGL or Canvas for edges and background depth, DOM for cards and text)
   Judge on: visual quality, text sharpness (text must stay crisp at every zoom level), accessibility, hit-testing, bundle size, mobile GPU cost, how hard it is to maintain, and how well it fits React.
2. **Layout.** Recommend the layout algorithm and library (d3-hierarchy tidy tree, ELK, dagre, a custom radial or "layered depth" layout, and so on). Show how to handle 20+ leaf children without a 3000px-wide row, how to keep positions stable when someone expands or collapses (so nodes glide instead of jumping), and how to handle multiple roots.
3. **The 3D idea.** Tell me what "3D" should actually mean here so it helps people read the chart instead of being decoration. For example: depth by level, parallax layers, focus-plus-context (the selected person's chain comes forward while the rest recedes and blurs), a camera that flies to a person. Pick the few ideas worth doing and say what to skip.
4. **Motion design.** Specify the animation system: spring physics versus easing, a library choice (Motion/Framer Motion, GSAP, react-spring, or raw rAF), FLIP for layout changes, staggered expand and collapse, the camera "fly to person" animation, and how to keep everything on the compositor (transform and opacity only). Give concrete durations, stiffness and damping values, and say what to do when `prefers-reduced-motion` is set.
5. **Camera and input.** Pan, zoom-to-cursor, pinch, momentum, double-click to focus, keyboard control, a minimap, and "fit to screen". Explain why you would use `transform: scale` or a real camera instead of CSS `zoom`, and how to avoid blurry text.
6. **Performance plan.** Virtualise or cull off-screen nodes, level-of-detail (show only a dot or initials when zoomed far out, full card when close), avoid layout thrash, memoisation, `will-change` use, and how to measure it. Give a frame-time budget for a mid-range Android phone with 500 nodes.
7. **Accessibility.** A screen-reader and keyboard-friendly structure (tree roles, roving tabindex, arrow-key navigation, live announcements), contrast on dimmed nodes, and the Directory view as a real fallback.
8. **Code.** Provide a working, typed React component skeleton for your chosen approach: data to tree, layout, node component, edge rendering, camera controller, the animation loop, and the focus-and-context behaviour. Keep it self-contained, with a clear separation between layout, rendering and interaction. Note any Next.js 16 client-component or SSR pitfalls (hydration, `window` access, dynamic import for heavy libraries).
9. **Pitfalls.** List the traps for this specific design (Safari `preserve-3d` bugs, text blur under 3D transforms, z-fighting between cards and connectors, hit-testing through tilted elements, `overflow` clipping 3D children, high-DPI canvas, GPU memory on phones) and how to avoid each.
10. **Testing.** How to test it: unit tests for the layout, Playwright for interaction, visual regression, and a performance test.

## Constraints

- No paid libraries. Open source with a permissive licence only.
- Keep added dependencies small. Justify every one.
- It must degrade gracefully: no WebGL, low-power devices and `prefers-reduced-motion` should still give a usable, calm chart.
- Employee photos are private. They load through an authenticated endpoint, so I cannot assume public image URLs, and textures in WebGL need CORS-safe handling.

## How to answer

- Start with a short recommendation (five lines at most), then the comparison table, then the design, then the code, then the pitfalls and testing.
- If something is a judgment call, say what you would choose and why. Ask at most three clarifying questions, and only at the end.
- Prefer concrete numbers (durations, spring values, pixel sizes, node budgets) over adjectives.
