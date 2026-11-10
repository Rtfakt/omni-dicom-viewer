---
sidebar_position: 13
---

# X-ray harness (DICOM for models)

The harness turns a radiograph study into a package that a language or vision model
can read: a versioned JSON context, deterministic PNGs, and a prompt. It runs
offline in two places — a CLI over a folder of `.dcm` files, and a panel in the
viewer — and produces byte-identical output in both.

The full plan and the record of what is implemented live next to the code:

- `XRAY_AI_HARNESS_PLAN.md` — architecture and rationale;
- `XRAY_HARNESS_PROGRESS.md` — status and the remaining steps;
- `tools/xray-harness/README.md` — CLI reference.

## Quick start (CLI)

```bash
# synthetic studies, no patient data
npm run harness:fixtures -- /tmp/xray-fixtures

# one folder in, one folder per study out
OMNI_HARNESS_SALT=dev-salt npm run harness:export -- \
  --in /tmp/xray-fixtures --out /tmp/xray-out
```

Each study produces:

```
<bundleId>/
  bundle.json      # study, series, facts with provenance, unknowns, images
  img_01.png …     # 8-bit grayscale, MONOCHROME2 semantics, sha256 in the manifest
  prompt.json      # system/user text + image refs, ready for any model
  prompt.txt       # the same request as one pasteable document
  manifest.sha256  # sha256 of every file, so a rerun can prove it matches
```

## Why the bundle looks the way it does

**Facts carry provenance.** Every value is `tag` (read from DICOM), `derived`
(computed from other tags) or `heuristic` (guessed from free text, with a
confidence). A model may state the first two plainly and must hedge the third;
the scorer treats a `heuristic` quoted as fact as an error.

**Absent data is explicit.** `unknowns[]` names what DICOM does not contain
(`ViewPosition`, `Laterality`, `PixelSpacing`…). Without it, a model fills the gap
with a plausible guess — the most common and most dangerous failure on radiographs.

**Pixels are deterministic.** Polarity is normalized to `MONOCHROME2` (with
`invertedForDisplay` recorded), the window is taken from the dataset or from a
0.5–99.5 percentile and applied once per series, and the PNG encoder is pinned, so
the same file always produces the same bytes.

## Scoring an answer

The harness never calls a model. You take `prompt.txt` and the PNGs to whatever
model you are testing, save the answer as `report.json`, and score it offline:

```bash
npm run harness:score -- --bundle out/<bundleId> --init-report   # template
npm run harness:score -- --bundle out/<bundleId>                  # score
npm run harness:golden                                           # regression gate
```

| metric | question it answers |
|---|---|
| `schemaValidity` | did the answer parse and match the requested shape? |
| `factPrecision` | does every cited fact key exist and come from a tag or a derivation? |
| `factFindingPrecision` | are there findings that rest only on solid facts? |
| `unknownRespect` | did the model avoid filling in what DICOM does not have? |
| `accuracy` | do projection / laterality / body part match `expected.json`? |
| `reproducible` | do the manifest and the image hashes still match? |

## Panel

With an X-ray study open, the **Export for model** panel builds the same bundle
from the study the viewer has loaded, shows the facts, the assumptions and the
unknowns before export, and downloads the package as a zip.

## Limits

- Compressed transfer syntaxes are decoded when the optional WASM codecs are
  present (`@cornerstonejs/codec-libjpeg-turbo-8bit`, `-openjpeg`, `-charls`);
  otherwise the instance is reported as skipped rather than silently dropped.
- Annotation geometry is exported in patient space and in rendered pixels; the
  viewer-side wiring is in place, the measurement service hook is not yet
  connected.
- CT/MR slice selection (`--frame-spacing`, `--frame-max`) is available; the
  bundle records exactly which slices were kept and why.
