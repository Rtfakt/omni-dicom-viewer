# X-ray harness (CLI)

Offline pipeline: a folder of `.dcm` files → a bundle that a model can read.

Nothing here calls a model or the network. The output is meant to be carried to
whatever model you are testing — a chat window, an API, a local server.

## Quick start

```bash
# 1. synthetic studies (no patient data, 7 files)
node --experimental-strip-types --experimental-loader ./tools/xray-harness/loader.mjs \
  tools/xray-harness/fixtures.ts /tmp/xray-fixtures

# 2. export bundles
OMNI_HARNESS_SALT=dev-salt \
node --experimental-strip-types --experimental-loader ./tools/xray-harness/loader.mjs \
  tools/xray-harness/cli.ts --in /tmp/xray-fixtures --out /tmp/xray-out

# 3. take /tmp/xray-out/<bundleId>/prompt.txt and the PNGs to your model,
#    put the answer back as report.json, then score it (see "Scoring")
```

The `--experimental-loader` flag is needed because the harness sources live in
`extensions/ai/src/harness` and are imported without file extensions, the way the
rest of the repository does it. Node runs the TypeScript directly (type
stripping), so there is no build step.

## What lands in the output folder

```
out/<bundleId>/
  bundle.json       # StudyContextBundle: study, series, facts, unknowns, images
  img_01.png ...    # deterministic 8-bit grayscale, MONOCHROME2 semantics
  prompt.json       # system/user text + image refs + token estimate
  prompt.txt        # the same request as one pasteable document
  manifest.sha256   # sha256 of every file above
  raw.json          # optional: full tag dump (--raw), never sent to a model
```

Everything except `generatedAt` takes part in `bundleId`, so re-running the same
folder with the same salt produces the same directory name and the same PNG
bytes. That is what makes golden tests possible.

## Flags

| Flag | Meaning |
|---|---|
| `--in`, `--out` | input folder (recursive), output folder |
| `--profile <id>` | model profile; `--list-profiles` prints them |
| `--uids remap\|keep` | `remap` (default) rewrites UIDs to `2.25.*` |
| `--salt <v>` | salt for remapping; default `$OMNI_HARNESS_SALT` or `~/.omni-xray/salt` (created on first run) |
| `--series <uid>` | debug: one series only |
| `--raw` | also write `raw.json` (L2) |
| `--zip` | also write `<bundleId>.zip` (stored-only, deterministic) |
| `--sr` | also write `report.dcm` (DICOM SR) from `report.json` if present |
| `--frame-spacing <mm>` | CT/MR: keep slices ~every N mm |
| `--frame-max <n>` | CT/MR: keep at most N slices per series |
| `--now <iso>` | pin `generatedAt` and the SR content date, so the archive is byte-reproducible |
| `--allow-burned-in` | export studies with `BurnedInAnnotation=YES` (recorded as an override) |
| `--keep-mono1` | keep mammography polarity instead of normalizing it |
| `--task`, `--lang` | `structured-report`/`describe`, `ru`/`en` |
| `--verbose` | per-file progress and validator warnings |

## What is guaranteed

- **Polarity is explicit.** `MONOCHROME1` is inverted into `MONOCHROME2`
  semantics and the decision is written into `images[].rendering`.
- **The window is decided per series**, from `WindowCenter`/`WindowWidth` when
  present, otherwise from a 0.5–99.5 percentile; `voi.origin` says which.
- **Two projections of one study keep separate facts** (`series.1.*`,
  `series.2.*`), so a lateral view cannot overwrite the AP one.
- **Absent data is listed, not invented.** `unknowns[]` names what DICOM does not
  have, with `mustNotGuess: true`.
- **Text is repaired.** Windows-1251 and UTF-8-misread mojibake are decoded;
  `_` becomes a space; words mixing Cyrillic and Latin are detectable.
- **De-identification is on by default**: identifying attributes are emptied,
  private tags dropped, UIDs remapped with a local salt, and the bundle is
  refused if it still looks identifiable.
- **Compressed pixels are decoded** (JPEG baseline, JPEG 2000, JPEG-LS through
  the optional `@cornerstonejs/codec-*` WASM modules; RLE natively). A missing
  decoder is reported as `skipped`, never as an empty image list.
- **Subsets say so.** When CT/MR slice selection is used, `scope.frameSelection`
  is `subset`, `selectionPolicy` lists the kept `SOPInstanceUID`s and the reason,
  and the prompt warns the model that only some slices are shown.
- **Collimation is a step, not a slope.** A dark margin is reported only when the
  edge is near black *and* the content just inside is much brighter; a smooth
  gradient is left alone, so ordinary radiographs do not get a false mask flag.

## Scoring an answer

An answer is expected as `report.json` in the bundle directory:

```json
{
  "region": "Rо ОГК (обзорная прямая):",
  "paragraphs": ["..."],
  "conclusion": "ЗАКЛЮЧЕНИЕ: ...",
  "findings": [
    { "statement": "Грудная клетка, прямая проекция",
      "factKeys": ["series.1.viewPosition"], "confidence": "high", "basedOn": "tag" }
  ],
  "limitations": ["нет латеральной проекции"]
}
```

```bash
# create a template pre-filled with the study's available fact keys
npm run harness:score -- --bundle <dir> --init-report

# score it (offline; no keys, no network)
npm run harness:score -- --bundle <dir>

# machine-readable, for CI
npm run harness:score -- --bundle <dir> --json

# compare against an earlier run of the same study
npm run harness:score -- --bundle <dir> --baseline <otherBundleDir>

# golden gate: 5 committed cases, exit 1 on any change
npm run harness:golden
```

| metric | what it means |
|---|---|
| `schemaValidity` | share of report files that parse and pass the shape check |
| `factPrecision` | share of cited fact keys that exist and are `tag`/`derived` |
| `factFindingPrecision` | share of findings whose every cited key is solid |
| `unknownRespect` | share of `unknowns` the answer did **not** fill in |
| `accuracy` | projection/laterality/body part vs `expected.json`, when present |
| `reproducible` | manifest recomputes and `bundleId`/PNG match the baseline |

A metric that cannot be computed is `n/a`, not `0`: a purely visual finding has
no key to cite, and a study without unknowns cannot fail "unknown respect". An
empty answer fails regardless.

Exit codes: `0` pass, `1` metric failure or regression, `2` usage error.

## Layout## Layout

```
extensions/ai/src/harness/
  schema/      bundle.ts, modelProfile.ts, validate.ts, rawInstance.ts
  normalize/   text, pn, codes, xray, study, collector, anonymize
  render/      voi, resample, png, orientation, renderStudy
  prompt/      compilePrompt
  bundle/      buildBundle
  crypto/      sha256 (pinned, so bundleId matches everywhere)
  io/          dicom (the only dcmjs-aware module)
tools/xray-harness/
  cli.ts, fixtures.ts, pipeline.ts, loader.mjs
  eval/score.ts, eval/golden.ts
```

Golden expectations live in `extensions/ai/src/harness/__golden__/cases.json`
(ids and hashes only — the DICOM fixtures are generated at run time).

## Limits of v1

- Compressed transfer syntaxes (JPEG, JPEG-LS, JPEG 2000, RLE) are detected but
  not decoded: those instances are reported as skipped.
- Multi-sample (colour) images are not rendered.
- No collimation detection yet (`collimationMaskApplied` is always `false`).
- No annotations yet (`annotations` is always empty).
- Text probes for `unknownRespect` and `accuracy` are conservative: a phrasing they
  do not recognise counts as "not stated", never as a wrong statement.
- No CT/MR frame selection: `scope.frameSelection` is always `all`.
