# myRT — my research tree

Turn a citation network (your papers plus the papers they relate to) into a **single, self-contained, interactive HTML page** for google sites.

Zoomed out, each research topic is a glowing, translucent neon light beam running through time (old papers at the bottom, new at the top). Related topics merge into one wider beam. Zoom in and the beams give way to individual papers and the citation lines between them.

- **Examples:** https://iron-lion.github.io/myRT/ (built from `examples/tree.json`)
- **Live demo:** https://www.yjpark.net/publications/topic


## Features
- **Light:** Python standard library for the build step, vanilla JS and Canvas 2D for the viewer. No npm, no bundler, no network access at view time. The output is one `.html` file, small enough to paste into a Google Sites embed.
- **Fast data structures:** integer-indexed arrays and CSR (compressed sparse row) edges. Search, neighbor lookup and filtering are linear time.
- **Semantic zoom:** topic beams, then citation lines and nodes. Topics can be nested, and parent beams split into their children as you zoom in.
- **Interaction:** pan and zoom with limits, search, hover, and click a paper to see what it cites and what cites it, with distinct colors and shapes.
- **Themeable:** all colors, widths and zoom thresholds live in a theme JSON (`myrt/themes/`). The default is `dark-neon`.
- **Log-scaled time axis:** years before 2015 are compressed, so classic papers don't stretch the page.

## Quick start
```
python -m myrt build examples/tree.json -o out/tree.html
python -m myrt build examples/tree.json -o out/tree.html --theme dark-neon
python -m unittest discover -s tests
```
Open the generated HTML in a browser.

## Input format
A source JSON with three lists:
```json
{
  "themes": [{"id": "ml", "label": "ML", "color": "#00e5ff"},
             {"id": "dl", "label": "Deep learning", "color": "#4aa8ff", "parent": "ml"}],
  "papers": [{"id": "p1", "title": "…", "authors": ["…"], "year": 2018, "theme": "dl", "mine": true}],
  "cites":  [["p2", "p1"]]
}
```
`cites` entries are `[citing_id, cited_id]`. Papers belong to leaf themes only, and `mine: true` marks your own papers. Input is validated, and errors name the offending id.

## Importing from OpenAlex
`tools/openalex_import.py` builds a source JSON from a hand-written list of your own papers plus the landmark papers they cite (filtered by citation count), using real reference lists from OpenAlex. It needs network access.

## Layout
```
myrt/           build step (schema, compile, build, CLI), themes, web viewer
examples/       sample source files
tools/          OpenAlex importer
tests/          unit tests
```
