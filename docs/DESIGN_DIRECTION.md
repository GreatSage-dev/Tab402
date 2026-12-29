# Tab402 — Design Direction (`docs/DESIGN_DIRECTION.md`)

- **Product:** Prepaid HTTP 402 bar tabs on Stellar Protocol 30 that settle 20–100 signed API calls in <200ms and close with an atomic split + refund in 1 TX.
- **Character:** Exact, crisp, mechanical.
- **Physical Metaphor:** Thermal till receipt & darkroom chronometer — warm archival paper (`#f7f6f2`), dotted leader lines connecting labels to right-aligned `tabular-nums` figures, perforated divider above final settled total.
- **Palette:** Light `#f7f6f2` paper / `#ffffff` receipt slip / `#111318` ink / `#4b515c` secondary / `#767d8a` muted; Dark `#0c0e12` obsidian / `#13161d` slip / `#f4f5f7` ink; Single accent `#047857` (dark mode `#10b981`) for verified fast-lane & primary action; semantic `#b91c1c` (`#f87171` dark) strictly for slow 5s stalls and blocked attacks.
- **Typography (2 families max):** `Instrument Sans` (`400`, `500`, `600`, sentence case everywhere) + `JetBrains Mono` (`400`, `500`, `tabular-nums` for figures, W-addresses, digests, and code).
- **Signature Detail:** Dotted receipt leaders (`Call #01 ...... $0.01`) + GPU-accelerated `scaleX()` chronometer race.
- **Motion:** `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`, `transform`/`opacity` only, `@media (hover: hover)` hover gating, `prefers-reduced-motion: reduce` instant state.
