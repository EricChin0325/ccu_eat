# CCU Eats Minimalist Map Styles (Light & Dark)

This directory stores version-controlled MapLibre Style Specification v8 definitions customized for **CCU Eats（中正吃什麼？）**:

- `lightStyle.json` — Low-contrast light minimalist basemap
- `darkStyle.json` — High-legibility dark minimalist basemap

## Design Principles
- Targets standard **OpenMapTiles** vector tile layers (`landcover`, `landuse`, `park`, `water`, `waterway`, `building`, `transportation`, `transportation_name`, `place`) directly without depending on brittle remote style layer IDs.
- Preserves roads, alleys (`service`, `minor`), pedestrian paths (`path`, `track`), and building footprints.
- Excludes irrelevant commercial POIs, attractions, and excessive clutter labels.
- Campus landmarks (`data/landmarks.json`) and restaurant markers are attached as independent sources/layers at runtime.

## Sources & License Attributions
- **Style definitions (`lightStyle.json`, `darkStyle.json`)**: MIT License (CCU Eats)
- **Vector tile hosting**: [OpenFreeMap](https://openfreemap.org/) (MIT License)
- **Vector tile schema**: [OpenMapTiles](https://openmaptiles.org/) (Code: BSD-3-Clause, Design: CC BY 4.0)
- **Map data**: `© OpenStreetMap contributors` ([ODbL](https://opendatacommons.org/licenses/odbl/))
- **Fonts**: Noto Sans (SIL Open Font License 1.1) + local CJK ideograph rendering fallback
