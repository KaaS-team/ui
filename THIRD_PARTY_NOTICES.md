# Third-party notices

This repo has no third-party runtime dependencies.

- `scripts/kaas/` is vendored from the KaaS engineering kit (same owner, Apache License 2.0).
- Default font stacks name Geist and Inter. The fonts are not bundled here; a consumer that serves them carries their licence (SIL Open Font License 1.1).
- `catalogue/fonts/` holds four unmodified DejaVu 2.37 fonts (DejaVu Sans and DejaVu Sans Mono, regular and bold) from github.com/dejavu-fonts/dejavu-fonts. Only the screenshot check loads them; the npm package leaves them out and the Go package does not embed them. Their licence (Bitstream Vera and Arev font licences, DejaVu changes in the public domain) is `catalogue/fonts/LICENSE`.
