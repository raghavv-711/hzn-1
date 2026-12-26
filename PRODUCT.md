# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Anyone curious about flights: people who look up at a contrail, track a relative's plane, or wonder how much fuel an airliner burns. They arrive with no aviation or chip-design background and decide within seconds whether the site is worth exploring. Technical readers (engineers, professors, recruiters) are a secondary audience who dig into the model, data and silicon pages after the first screen has done its job.

## Product Purpose

hzn1.com shows every airliner in the sky on a globe with an estimate of how much fuel each one has left, explains how that estimate is made and how accurate it is, and presents HZN-1, a design concept for a chip that could do the same job from a single antenna. Success: a first-time visitor understands what they are looking at within one screen, finds a plane that interests them, and leaves knowing which parts are working software, which part was built in silicon, and which parts are concepts.

## Positioning

Flight trackers show where planes are. Fuel Horizon estimates what is left in each plane's tanks, from public broadcast data and a per-aircraft fuel model checked against published figures. HZN-1 asks how that could run on one small chip; one block of it exists as a real chip layout.

## Operating Context

- Flight data comes from the OpenSky Network (with adsb.lol for aircraft OpenSky doesn't hear, and the ADS-B Exchange aircraft database). GitHub drops most scheduled runs, so a self-restarting check workflow (`refresh-tick.yml`) starts a refresh whenever the data is 55+ minutes old; in practice a snapshot lands about once an hour (measured 2026-12-21: 21:09, 22:13, 23:17 UTC). It is still a snapshot, not live, and the site must always say how old it is.
- The site is static files in `docs/`, served by GitHub Pages at hzn1.com. Sub-pages are generated from `site-src/` by `site-src/build_site.py`; the landing page and `docs/assets/` are edited directly.
- Visitors arrive on desktop and on phones.

## Capabilities and Constraints

Status of each part, which every page must keep straight:
- **Running:** the globe (search, Ask the globe, airport boards, top routes by fuel, 24-hour replay, shareable links), the fuel and CO2 dashboard with what-if scenarios, and the fuel model accuracy check.
- **Built, not fabricated:** one HZN-1 block, a Mode S CRC-24 checker laid out for SkyWater SKY130 via Tiny Tapeout. It passes Tiny Tapeout's precheck and runs in the browser. Design, tests and GDS live in raghavv-711/hzn-1-silicon.
- **Concept:** the full HZN-1 chip (process, die size, clock, floorplan and layer stack are design figures, not a built part).
- **Idea:** Fuel Horizon for ride-hail drivers (simulated city and prices).

Fuel Horizon runs on ground-receiver data and a Python model, not on the chip. Decoder messages shown on the site are rebuilt in the real ADS-B identification format (with a real 24-bit check code) from each flight's callsign; they were not received off the air.

## Brand Commitments

- Name and logo are open to change (owner, 2026-12-14). The domain is hzn1.com.
- Credit stays low-key: the maker's name appears in the footer and on an About page, not in the first screen.
- Owner's direction for the redesign: less "vibecoded" (no gradient text, glass, glow or decorative effects), simpler to use, and easier to understand what the project is. The home page leads with the globe.

## Evidence on Hand

- Fuel model accuracy: within about 5% of 126 published fuel-burn figures it was not fitted to (`docs/model/`).
- Live snapshot numbers: `docs/assets/live.json` (flights in the air, fuel burn), `docs/globe/data.js` (every flight with its fuel estimate), `docs/assets/globe-points.json` (land and flight points for a light globe).
- Real silicon layout images: `docs/silicon/layout.png`, `docs/silicon/layout-zoom.webp`.
- Scenario sources: `site-src/scenario-sources.md`.
- There are no testimonials, press, users or partners. Do not invent any.

## Product Principles

1. Show the planes first; explain the chip second.
2. Say what is real every time it could be mistaken: running, built, concept, idea.
3. Every number carries its age and its source.
4. Plain words before technical ones; define a term where it first appears.
5. Fewer, clearer choices on every screen.
