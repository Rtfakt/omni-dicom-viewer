# X-Ray AI Harness: план работ

Документ отвечает на вопрос «как сделать харнесс для рентгеновских изображений»,
чтобы DICOM был максимально понятен LLM / VLM / MLLM. Он опирается на то, что
реально есть в этом репозитории (OHIF v3 fork «Omni»), и намеренно не предлагает
переписывать core.

Термин «харнесс» здесь используется в двух смыслах, и оба нужны:

1. **Data harness** — слой, который превращает исследование (набор `.dcm`) в
   детерминированный, самодостаточный, машинно-читаемый пакет: JSON-контекст +
   нормализованные изображения + аннотации + провенанс. Это то, что уходит в
   модель.
2. **Eval harness** — слой, который прогоняет пакет через модель и проверяет
   ответ: схема, отсутствие выдуманных фактов, попадание в референсные описания,
   воспроизводимость рендера.

Без первого второй бессмысленен. Сейчас в репозитории нет ни одного пути, который
отдаёт данные в модель; единственный существующий экспорт изображения — PNG из
`html2canvas` (DOM, не пиксели), а единственный источник метаданных —
`naturalizedDataset` на несколько тысяч тегов. Если подключить модель прямо к
ним, любая метрика будет измерять шум.

---

## Коротко: с чего начать

Если нужен один абзац вместо документа:

1. Сначала **данные, потом модель**. Собрать `StudyContextBundle` — версионированный
   JSON (L0 визитка → L1 серии → L2 теги по запросу) с провенансом каждого факта и
   **явным списком того, чего в DICOM нет** (`unknowns`) — §4.
2. Изображения отдавать только через `pixels-exact`-рендер из `IImage.getPixelData()`,
   а не `html2canvas`; всегда писать в пакет полярность, VOI, rescale, ориентацию — §5.
3. Нормализовать текст (cp1251, PN, `_`→пробел) и отдавать `CodeSequence` тройкой — §6.
4. Учесть рентген-специфику: `ViewPosition`, `Laterality`, `PresentationIntentType`,
   коллимационные поля, пресеты окон для `CR`/`DX` — §7.
5. Дальше — панель в `extensions/ai`, режим `modes/xray`, SR/GSPS, анонимизация,
   eval на golden-наборе — §13, десять PR по возрастанию сложности.

Решения зафиксированы 2026-11-05 в §15: UID `remap` по умолчанию (§11.3),
пакет = всё исследование целиком, все серии и кадры (§4.1), SR файлом рядом
с пакетом, а не в PACS (§8.2), **харнесс не вызывает модели** — он отдаёт
`prompt.json`/`prompt.txt` + PNG, а ответ пользователь приносит файлом и
прогоняет через `eval/score.ts`; лимиты модели задаются `ModelProfile` (§9.1,
§12.4).

Первые три PR (схема + нормализатор + CLI) не трогают UI вообще и дают
проверяемый результат на папке с `.dcm`.

---

## 1. Что значит «понятно для LLM»

Семь требований, из которых дальше выводится вся архитектура. Каждое — проверяемое.

| # | Требование | Антипаттерн, который есть сегодня |
|---|---|---|
| 1 | **Однозначность пикселей.** Модель должна знать, что именно она видит: полярность, VOI, rescale, кадрирование. | PNG из вьюпорта: окно/уровень зависит от того, что пользователь покрутил мышью. `html2canvas` вообще снимает DOM, а не пиксели. |
| 2 | **Гранулярность.** Три уровня детализации вместо «всё или ничего»: визитка исследования, дайджест по сериям, полный дамп по запросу. | `DicomMetadataStore` хранит и отдаёт инстанс целиком (`getInstance`), без проекции «только нужное». |
| 3 | **Провенанс.** У каждого факта — путь к тегу `(0018,5101)` и UID инстанса, чтобы модель могла сослаться, а проверка — найти источник. | `SeriesDescription` попадает в overlay как есть (`viewportOverlayCustomization.tsx`), без пометки, какой тег его дал. Тем же способом `'Rо ОГК'` (латинская `R` + кириллическая `о`) уходит в отчёт как валидный текст. |
| 4 | **Нормализация текста.** Кириллица в cp1251, PN как `ФАМИЛИЯ^ИМЯ^ОТЧЕСТВО`, `_` вместо пробелов, `LO` с padding. | В репозитории уже есть `repairWindows1251`, но он применяется не везде и не к тому, что уходит в модель. |
| 5 | **Разделение фактов и выводов.** Что посчитано из тегов (`ViewPosition=AP`), что выведено эвристикой (`вероятно, прямая проекция`), что придумала модель. | Всё идёт одним куском текста. |
| 6 | **Детерминизм.** Один и тот же `.dcm` даёт байт-в-байт тот же пакет: тот же PNG, тот же JSON, тот же порядок ключей. | Рендер зависит от GPU, `devicePixelRatio`, порядка загрузки и текущего размера вьюпорта. |
| 7 | **PHI-safe по умолчанию.** Анонимизация — не опция после экспорта, а стадия конвейера, с решением по `BurnedInAnnotation`. | В репозитории нет вызовов `dcmjs.anonymizer` (он есть в зависимости, но не используется). |

---

## 2. Инвентаризация: что уже готово и что переиспользовать

### 2.1 Расширение `extensions/ai`

Структурно это по-прежнему **только панель**: `extensions/ai/src/index.ts`
(7 строк) экспортирует `id` + `getPanelModule`, сервисов, команд,
viewport-модулей и customization-модуля нет — слой харнесса можно наращивать
без конфликтов. Но содержимое панели с момента первого наброска этого плана
выросло в полноценный «лист описания» (description sheet):

- `getPanelModule.tsx` регистрирует две вкладки (`aiChat`, `aiConstructor`);
  переключение между ними — это выбор вкладки правой панели, а её шапку
  (`panels/AiRightPanelHeader.tsx`) ставит кастомизация `ohif.sidePanelHeader`.
- **Профили модальности**: `logic/modalityProfiles.ts` (`ai.modalityProfile`
  customization; сейчас `classic`, `mammo`, `cbct`), `useModalityProfile.ts`,
  слоты `ai`/`constructor` в `panels/modalityProfilePanels.tsx`. Профиль
  проставляется режимом (`modes/longitudinal/src/index.ts:66` —
  `'ai.modalityProfile': this.modalityProfile ?? 'classic'`).
- **Конструктор отчётов «classic»**: `panels/classic/ClassicConstructorPanel.tsx`
  → выбор зоны на силуэте (`BodyRegionPicker.tsx`, зоны-хиты в
  `bodyRegionHits.ts`) → конструктор зоны из `regionRegistry.ts` (16 зон:
  голова, 3 отдела позвоночника, лёгкие, живот, таз + 9 парных: плечо…стопа) →
  пресеты фраз в `regions/*Constructor.tsx`.
- **Латеральность**: `bodySide.ts` — `BodySide = 'right' | 'left'`, маркеры
  `R`/`L` в радиографическом порядке, `RegionSideSelector.tsx`.
- **Лист описания**: `components/DescriptionSheet.tsx` + zustand-стор
  `stores/useDescriptionSheetStore.ts` (текст + `TextProtocol`), копирование в
  буфер.
- **Протокол текста**: `protocols/textProtocol.ts` — `TextProtocol { region,
  paragraphs, conclusion }`, plain-text, clipboard-HTML в терминах Word
  (`mso-*`), чтобы вставка в Word/Pages не теряла типографику.
- **Связь с активным пациентом**: `logic/useActivePatientKey.ts` — ключ
  пациента через `HangingProtocolService` (`PROTOCOL_CHANGED`), чтобы
  конструктор сбрасывался при переключении пациента.
- Тесты: 3 сьюта, 31 тест, зелёные (`textProtocol.test.ts`,
  `ClassicConstructorPanel.test.ts`, `useActivePatientKey.test.ts`).

Что из этого напрямую работает на харнесс:

| Актив | Как используется харнессом |
|---|---|
| `TextProtocol` + `protocolToPlainText`/`protocolToHtml` | **целевая схема структурированного отчёта.** Модель отвечает объектом этой формы (или её JSON-расширением `facts[]`), а не свободным текстом; тот же код кладёт результат в лист описания и копирует в Word |
| `REGION_REGISTRY` / `BodyRegionId` + `bodySide.ts` | готовый словарь «зона × сторона» для `BodyPartExamined`-fallback (§7.1) и для валидатора ответа модели (зона/сторона должны лежать в этом словаре) |
| `useDescriptionSheetStore` | приёмник вывода модели в UI: `setProtocol()` вместо ручного текста |
| `useActivePatientKey` | скоупинг пакета: bundle/кэш ключуется по пациенту, а не по вьюпорту |
| `modalityProfiles` | профиль `xray` (§7.3) подключается тем же механизмом, что `classic`/`mammo` |
| `LUNGS_NORMAL_PROTOCOL.region` | пример, почему §6.1 обязателен: строка `'Rо ОГК (обзорная прямая):'` содержит латинскую `R` + кириллическую `о` (`LungsConstructor.tsx:23`) |

Чего по-прежнему нет (это и есть работа по плану): `harness/` (schema,
normalize, render, bundle, prompt), сервиса `AiHarnessService`, команд, CLI,
анонимизации, eval. Проверено: папки `extensions/ai/src/harness` в дереве нет.

**Важно:** `modes/ai` существует как пакет, но **не зарегистрирован** в
`platform/app/pluginConfig.json` (блок `modes` содержит только
`longitudinal`, `mammo`, `cbct`, `basic`, `segmentation`, `tmtv`,
`microscopy`, `preclinical-4d`, `test`). То есть режим мёртвый, а
`extensions/ai` живёт потому, что его рендерят `longitudinal` и `mammo`
(`modes/longitudinal/src/index.ts:29` —
`'@ohif/extension-ai': '^3.0.0'`, `rightPanels: [ai.chat, ai.constructor, ...]`).
`modes/xray` не существует.

### 2.2 Сервисы, на которые опирается харнесс

| Сервис | API | Роль в харнессе |
|---|---|---|
| `DicomMetadataStore` (`platform/core/src/services/DicomMetadataStore/DicomMetadataStore.ts:311-317`) | `getStudy`, `getSeries`, `getInstance`, `getInstanceByImageId`, `getStudyInstanceUIDs` | источник фактов (теги) |
| `DisplaySetService` | `getDisplaySetByUID`, `getActiveDisplaySets` | группировка инстансов в серии/кадры |
| `CornerstoneViewportService` | `getCornerstoneViewport(viewportId):628`, `getViewportDisplaySets:1788`, `getViewportInfo:648` | доступ к живому viewport и его display sets |
| `CornerstoneCacheService` | `createViewportData`, `stackImageIds` | оффскрин-загрузка без вьюпорта |
| `MeasurementService` | `getMeasurements`, `getMeasurement` | аннотации → в пакет |
| `HangingProtocolService` | `getActiveProtocol().activeStudy` | текущее исследование (так уже делает `useActivePatientKey`) |
| `CustomizationService` | `getCustomization('ai.*')` | конфиг харнесса без пересборки |

### 2.3 Готовые утилиты, которые нельзя дублировать

- `platform/core/src/utils/repairWindows1251.js` — восстановление кириллицы,
  ошибочно прочитанной как Latin-1. Обязательна для всего текста, попадающего в
  промпт.
- `platform/core/src/utils/addProxyFields.js:5-9` — проксирование
  `ImagePositionPatient` / `ImageOrientationPatient` / `PixelSpacing` для
  multiframe: без него у DX/MG с несколькими кадрами эти теги «пропадают».
- `platform/core/src/utils/formatPN.js` — PN → «Фамилия, Имя Отчество», уже с
  repair внутри.
- `extensions/default/src/utils/dicomWriter.ts` — `RUNTIME_INSTANCE_PROPERTY_KEYS`,
  `setNonEnumerableInstanceProperty`, `datasetToDicomBlob`: нужны при обратной
  записи SR/GSPS, чтобы runtime-поля OHIF не попали в датасет.
- `extensions/default/src/Panels/getImageSrcFromImageId.js:8-13` — эталон
  оффскрин-рендера: `cornerstone.utilities.loadImageToCanvas({ canvas, imageId, thumbnail })`.
- `extensions/cornerstone/src/utils/CornerstoneViewportDownloadForm.tsx:215-260` —
  существующий экспорт вьюпорта, но через `html2canvas`; для харнесса не годится
  (см. §5.1).

### 2.4 Пробелы, которые придётся закрыть

1. **Пресеты окон для рентгена.** `defaultWindowLevelPresets` содержит только
   `CT` и `PT` (`extensions/cornerstone/src/components/WindowLevelActionMenu/defaultWindowLevelPresets.ts`).
   Для CR/DX/MG/XA/RF пресетов нет — значит нет и «эталонного» вида.
2. **Нет режима для рентгена.** `inferModalityRoute`
   (`extensions/default/src/utils/inferModalityRoute.ts`) знает только `mammo`,
   `cbct`, иначе `viewer`. CR/DX попадают в `viewer` с CT-ориентированной
   раскладкой.
3. **Нет сервиса и команд** в `extensions/ai`.
4. **Нет оффлайн-пути.** Всё завязано на браузер; для корпусов нужен CLI.
5. **Нет анонимизации.**
6. **Нет контракта.** Нет ни схемы пакета, ни версии этой схемы.

### 2.5 Доступное окружение (проверено)

- Node **24.21** с `process.features.typescript === 'strip'` → `.ts` можно
  запускать напрямую (`node file.ts`), без сборки. Ограничение strip-режима: без
  `enum`, `namespace`, parameter properties.
- `dcmjs@0.52.0`: `data.DicomMessage`, `data.DicomMetaDictionary`
  (`naturalizeDataset` / `denaturalizeDataset` / `nameMap` на 5163 тега),
  `derivations.StructuredReport` (c `derive`), `derivations.DerivedPixels`,
  `anonymizer.cleanTags` / `getTagsNameToEmpty` (221 тег), `sr.templates`.
- `@cornerstonejs/core@5.8.2`: `viewport.getCanvas()` (`Viewport.js:712`),
  `utilities.loadImageToCanvas`, `utilities.renderToCanvasCPU` /
  `renderToCanvasGPU`, `utilities.getViewportImageIds`.
- `sharp@0.35.4` и `fflate` присутствуют в `node_modules` (тянутся как
  postinstall-артефакты hoisted-раскладки, **не** как объявленная зависимость
  репозитория — в `pnpm-lock.yaml` они приходят транзитивно). Для CLI их нужно
  объявить явно в `tools/xray-harness/package.json`, иначе сборка на чистой машине
  упадёт.
- Playwright-инфраструктура: `tests/`, `tests/globalSetup.ts`, `data-cy`.

---

## 3. Целевая архитектура

Три слоя сборки данных (A, B, C) плюс отдельный контур проверки (D). Каждый
ставится и проверяется отдельно.

```
                 ┌─────────────────────────────────────────────┐
   .dcm / PACS → │  A. Normalizer (pure functions, no DOM)     │
                 │  dcmjs → NormalizedStudy                    │
                 └───────────────┬─────────────────────────────┘
                                 │
                 ┌─────────────────────────────────────────────┐
                 │  B. Renderer                                │
                 │  браузер: cornerstone3D                     │
                 │  node:    кодеки (openjpeg/charls) + sharp  │
                 │  NormalizedStudy + RenderPlan → PNGs        │
                 └───────────────┬─────────────────────────────┘
                                 │
                 ┌─────────────────────────────────────────────┐
                 │  C. Bundle Assembler + Prompt Compiler      │
                 │  → StudyContextBundle (JSON, versioned)     │
                 └───────────────┬─────────────────────────────┘
                                 │
                 ┌─────────────────────────────────────────────┐
                 │  D. Экспорт запроса + скоринг               │
                 │  prompt.json/txt → (модель у пользователя)  │
                 │  report.json → метрики + diff               │
                 └─────────────────────────────────────────────┘
```

Слой A — чистые функции: их можно тестировать в jest без браузера и без
WebGL. Это ключевое решение: **вся логика «что мы говорим модели» живёт в A и
C, а не в React**. Слой B — единственное место, где нужен графический стек, и
именно поэтому у него два взаимозаменяемых бэкенда (браузер и node), а golden-тесты
привязаны только к `pixels-exact`.

### 3.1 Куда что кладём

| Компонент | Путь | Почему здесь |
|---|---|---|
| Типы и схема пакета | `extensions/ai/src/harness/schema/` | рядом с тем, что потребляет |
| Нормализатор (A) | `extensions/ai/src/harness/normalize/` | чистые функции, jest без DOM |
| Рендерер (B), браузер | `extensions/ai/src/harness/render/` | нужен cornerstone3D |
| Сборщик пакета (C) | `extensions/ai/src/harness/bundle/` | чистые функции + вход от B |
| Компилятор промпта | `extensions/ai/src/harness/prompt/` | RU/EN шаблоны |
| Сервис `aiHarnessService` | `extensions/ai/src/services/` | доступ из панели и команд |
| Команды | `extensions/ai/src/getCommandsModule.ts` | новый модуль расширения |
| Панель | `extensions/ai/src/panels/xray/` | новый `ModalityProfileId` |
| CLI (A + B на node) | `tools/xray-harness/` | новые пакеты не нужны |
| Eval | `tools/xray-harness/eval/` + `tests/XRayHarness.spec.ts` | рядом с существующими тестами |
| Режим | `modes/xray/` | по образцу `modes/cbct` |

Новый пакет создавать **не обязательно** на первом этапе: `extensions/ai` уже
зарегистрирован в сборке (`platform/app/pluginConfig.json:70`,
`platform/app/src/pluginImports.js:14,85-88`), а `modes/ai` — нет. Если понадобится
отдельный `extensions/xray-harness`, это две строки в `pluginConfig.json` — файл
`pluginImports.js` генерируется сборкой (`platform/app/.webpack/writePluginImportsFile.js:259`),
руками его править не нужно.

---

## 4. Контракт данных: `StudyContextBundle`

Главный артефакт. Версионируется, лежит рядом с PNG, хешируется.

```ts
// extensions/ai/src/harness/schema/bundle.ts
export const BUNDLE_SCHEMA_VERSION = '1.0.0';

export interface StudyContextBundle {
  schemaVersion: string;          // '1.0.0' — ломающие изменения только при мажоре
  bundleId: string;               // sha256 канонизированного JSON без bundleId
  generatedAt: string;            // ISO, но исключён из bundleId
  generator: { name: 'omni-xray-harness'; version: string };
  scope: BundleScope;             // §4.1 — что именно попало в пакет
  privacy: PrivacyReport;         // §11
  study: StudyCard;               // L0
  series: SeriesDigest[];         // L1
  images: ImageManifest[];        // что именно отрендерено и как
  annotations: AnnotationSet;     // §8
  facts: Fact[];                  // §4.2
  unknowns: Unknown[];            // §4.3 — то, чего в DICOM нет
  raw?: RawTagDump;               // L2, только по запросу
}

/**
 * Область пакета. В v1 — всегда всё исследование целиком: все серии, все
 * кадры. Для CR/DX/RF/MG серия и есть снимок (или набор кадров одной
 * проекции), поэтому «серия целиком» = «снимок целиком» и ничего резать не
 * нужно. Поля ниже существуют, чтобы КТ/МРТ позже добавлялись без ломающей
 * смены схемы: `frameSelection: 'subset'` + `selectionPolicy` описывают,
 * какие именно срезы попали в пакет и почему.
 */
export interface BundleScope {
  level: 'study';                    // v1: только исследование
  seriesSelection: 'all';            // v1: все серии
  frameSelection: 'all' | 'subset';  // v1: 'all'; 'subset' — задел под КТ/МРТ
  selectionPolicy?: {
    kind: 'sequential' | 'spacing' | 'roi' | 'view';
    params: Record<string, string | number>;
    selectedSopInstanceUIDs: string[];
    /** Почему выбраны именно эти кадры — чтобы eval мог это проверить. */
    reason: string;
  };
}
```

### 4.1 Уровни детализации

| Уровень | Что внутри | Бюджет токенов | Когда отдаём |
|---|---|---|---|
| **L0** `study` | пациент (анонимизированный), дата, модальность, `StudyDescription`, число серий, оборудование | ~300–400 | всегда |
| **L1** `series[]` + `images[]` | проекция, зона, латеральность, параметры съёмки, размеры, VOI | ~800–1500 | всегда |
| **L2** `raw` | полный дамп тегов с путями | 5k–50k | по запросу инструментом `get_tags(seriesUid, filter)` |

Правило: **L2 никогда не попадает в промпт целиком**. Он живёт в пакете и
достаётся по требованию — иначе контекст съедают приватные теги вендора.

**Область пакета — решено 2026-11-05:** один пакет = одно исследование, и в
него входят **все серии и все кадры** (для `CR`/`DX`/`RF`/`MG` серия и есть
снимок или набор кадров одной проекции). Никакой отбраковки кадров в v1 нет:
пакет должен описывать то, что реально лежит в исследовании, иначе eval будет
мерить неполные данные.

Для будущих `CT`/`MRI` появится выбор подмножества срезов — по одному на N мм,
по ROI или по «ключевым» срезам. Схема это уже допускает:
`scope.frameSelection: 'subset'` + `scope.selectionPolicy`, где перечислены
выбранные `SOPInstanceUID` и причина выбора. Пока поле всегда `'all'`, а
валидатор отвергает `'subset'` до появления самой логики — так схема не
сломается при добавлении КТ.

CLI при этом умеет собрать пакет по одной серии (`--series <uid>`) — это
инструмент отладки, а не режим по умолчанию.

### 4.2 `Fact` — факт с провенансом

```ts
export interface Fact {
  key: string;                   // 'study.viewPosition' | 'series.laterality' | ...
  value: string | number | boolean | null;
  /** 'tag' — прочитано из DICOM; 'derived' — посчитано; 'heuristic' — оценка. */
  source: 'tag' | 'derived' | 'heuristic';
  confidence?: number;           // только для 'heuristic'
  /** DICOM keyword, откуда значение. Для derived — формула. */
  from: string;                  // 'ViewPosition' | 'derived:orientation(0020,0037)'
  tagPath?: string;              // '(0018,5101)' | '(0028,0010)'
  sopInstanceUID?: string;       // для instance-level фактов
  note?: string;
}
```

Три источника — не педантизм. Именно на них строится метрика галлюцинаций:
модель может ссылаться только на `source: 'tag' | 'derived'`, а `heuristic`
обязана маркироваться в ответе как предположение.

### 4.3 `Unknown` — явные пустоты

Самая недооценённая часть. Для рентгена половина полезных тегов часто пуста:
`ViewPosition`, `BodyPartExamined`, `ImageLaterality`, `PatientOrientation`,
`DistanceSourceToDetector`. Если не сказать модели «этого нет» явно, она
заполнит пробел правдоподобной выдумкой.

```ts
export interface Unknown {
  key: string;
  reason: 'absent' | 'empty' | 'ambiguous' | 'private-tag' | 'unsupported-vr';
  /** Что мы пробовали, чтобы вывести значение. */
  attemptedFrom?: string[];
  /** Что домысливать запрещено. */
  mustNotGuess: boolean;
}
```

### 4.4 Пример (сокращённо)

```json
{
  "schemaVersion": "1.0.0",
  "scope": { "level": "study", "seriesSelection": "all", "frameSelection": "all" },
  "study": {
    "studyInstanceUID": "1.2.840...",
    "studyDate": "2026-10-14",
    "modality": "CR",
    "description": "Грудная клетка, 2 проекции",
    "seriesCount": 2,
    "equipment": { "manufacturer": "Philips", "model": "..." }
  },
  "series": [{
    "seriesInstanceUID": "1.2.840...",
    "seriesNumber": 1,
    "modality": "CR",
    "viewPosition": "AP",
    "bodyPart": "CHEST",
    "laterality": null,
    "projection": { "value": "AP", "source": "tag", "from": "ViewPosition" },
    "acquisition": { "kvp": 120, "mas": 2.5, "detectorType": "..." },
    "geometry": { "rows": 2670, "columns": 2140, "pixelSpacingMm": [0.139, 0.139] },
    "instances": 1
  }],
  "images": [{
    "imageId": "wadouri:...",
    "renderId": "img_01",
    "file": "img_01.png",
    "width": 1568, "height": 1233,
    "rendering": {
      "polarity": "MONOCHROME2",
      "invertedForDisplay": false,
      "voi": { "windowCenter": 2048, "windowWidth": 4096, "function": "LINEAR", "origin": "dicom-tag" },
      "rescale": { "slope": 1, "intercept": -1024 },
      "bitDepth": 8,
      "orientation": { "row": "L", "column": "P", "normalized": true },
      "burnedInLabels": ["R"],
      "collimationMaskApplied": false
    }
  }],
  "facts": [
    { "key": "series.projection", "value": "AP", "source": "tag", "from": "ViewPosition", "tagPath": "(0018,5101)", "sopInstanceUID": "1.2..." }
  ],
  "unknowns": [
    { "key": "series.laterality", "reason": "absent", "mustNotGuess": true }
  ]
}
```

---

## 5. Контракт изображений

### 5.1 Почему не `html2canvas`

Текущий экспорт (`CornerstoneViewportDownloadForm.tsx:215-260`) снимает DOM через
`html2canvas` (`:226`, `:241`). Следствия: зависит от `devicePixelRatio`, от
размера окна, от наложенных overlay, от текущего зума и от того, включён ли
`showAnnotations`. Для харнесса нужен рендер из пикселей, а не из DOM.

### 5.2 Три варианта рендера и когда какой

| Режим | Как | Детерминизм | Когда |
|---|---|---|---|
| `pixels-exact` | `IImage.getPixelData()` + `slope/intercept` → собственный LUT → PNG | **байт-в-байт** | эталонные корпуса, eval, регрессия |
| `cs3d-cpu` | `utilities.renderToCanvasCPU(canvas, image, modality, engineId, viewportOptions)` — рисует переданный `IImage` в 2D-canvas, без WebGL | высокий | нужен «как в вьюпорте», но без GPU-разброса |
| `cs3d-viewport` | `viewport.getCanvas()` (`Viewport.js:712`) | низкий (GPU) | только для «что видит врач»-скриншотов |

По умолчанию — `pixels-exact`. Он же единственный, который работает в CLI на
node: `renderToCanvasCPU` принимает `HTMLCanvasElement`, а в node его нет (для
node-пути пиксели кодируются в PNG через `sharp`/`fflate`, кодеки — `@cornerstonejs/codec-openjpeg`,
`codec-charls`, `codec-libjpeg-turbo-8bit`).

### 5.3 Правила нормализации пикселей

1. **Полярность.** Всегда экспортируем в `MONOCHROME2`-семантике (яркое =
   высокая плотность). Для `PhotometricInterpretation = MONOCHROME1` инвертируем
   и пишем `invertedForDisplay: true`. Для MG дополнительно отдаём
   `img_01.raw.png` без инверсии — маммограммы читаются в исходной полярности.
   *Проверено в коде:* инверсия MONOCHROME1 есть в
   `node_modules/@cornerstonejs/core/dist/esm/RenderingEngine/StackViewport.js:1686`,
   но она display-only; в пакет нужно экспортировать решение явно.
2. **VOI.** Всегда пишем, откуда взялось окно: `dicom-tag`
   (`WindowCenter`/`WindowWidth`), `presentation-lut-shape`
   (`PresentationLUTShape=INVERSE`, актуально для DX/CR), `preset` (наш пресет),
   `auto` (перцентили). Для рентгена добавляем пресеты в
   `cornerstone.windowLevelPresets` для `CR`/`DX`/`XA`/`RF`, иначе получим
   «auto», который у разных серий даст разный вид.
3. **Глубина.** 8 бит на выходе + перцентильный стретч (p0.5–p99.5), но
   сохраняем 16-битный исходник отдельным файлом для воспроизводимости.
4. **Полярность яркости не должна «уплывать» между проекциями одной серии**:
   VOI считается один раз на серию и применяется ко всем её кадрам.
5. **Кадрирование.** Для CR/DX почти всегда есть коллимационные чёрные поля. Их
   надо (а) обнаружить, (б) записать в `collimationMaskApplied` и границы в
   пикселях, (в) не обрезать в PNG, но сообщить модели — иначе она опишет
   «затемнение по краям» как находку.
6. **Ориентация.** Приводим к анатомической ориентации из
   `ImageOrientationPatient`; пишем `orientation.row/column` (L/R, H/F, A/P).
   Маркеры `R`/`L` выжигаем по краю **только в отдельной display-копии**, не в
   `pixels-exact`.
7. **Размер.** Длинная сторона ≤ 1568 px (типичный бюджет VLM), aspect
   сохраняется, ресемплинг — area-average, не nearest. Для очень крупных CR
   (2670×2140) дополнительно отдаём тайлы 2×2 с 10% перекрытием.
8. **`BurnedInAnnotation = YES`** — флаг, блокирующий экспорт в внешнюю модель
   без явного подтверждения (§11).

### 5.4 `ImageManifest` — что именно получила модель

Каждый PNG обязан иметь запись с: `imageId`, `sopInstanceUID`, `frameNumber`,
размером, `rendering` (полностью), `file`, `sha256`. Без `sha256` нельзя
утверждать, что eval прогонялся на тех же картинках.

---

## 6. Нормализация текста и кодов

Это самый дешёвый по трудозатратам и самый большой по эффекту пункт.

### 6.1 Текст

| Проблема | Решение | Где |
|---|---|---|
| Кириллица как Latin-1 мусор | `repairWindows1251Metadata` на **всех** строках пакета, включая `StudyDescription`, `SeriesDescription`, `ProtocolName`, `CodeMeaning` | `platform/core/src/utils/repairWindows1251.js` |
| PN `ФАМИЛИЯ^ИМЯ^ОТЧЕСТВО` | отдавать и `formatted` (`formatPN`), и `components: { family, given, middle }` | `formatPN.js` |
| Подчёркивания вместо пробелов в `LO` | `replace(/_/g, ' ')` + trim, в `normalizeText()` | новое |
| Трейлинг-пробелы и padding | trim, `\s+` → `' '` | новое |
| Пустая строка vs `null` | различать `absent` / `empty` (§4.3) | новое |

Проверять надо и уже существующие данные: в
`extensions/ai/src/panels/classic/regions/LungsConstructor.tsx` `region` =
`'Rо ОГК (обзорная прямая):'` — первый символ латинская `R`, второй
кириллическая `о`. Для человека неотличимо, для сопоставления с шаблоном и для
поиска — нет. Такую же проверку (скрипт-миксдетектор) стоит поставить в CI на
файлы шаблонов отчётов.

### 6.2 Коды

`CodeSequence` (`CodeValue` + `CodingSchemeDesignator` + `CodeMeaning`) — отдавать
тройкой и **никогда** только `CodeMeaning`: `CodeMeaning` бывает на национальном
языке и различается между PACS. Для частых находок в рентгене полезно иметь
локальный словарь соответствий RU↔EN. Часть словаря уже есть в коде как
`REGION_REGISTRY` (16 зон, `extensions/ai/src/panels/classic/regionRegistry.ts`)
и `BODY_SIDE_MARKERS`/`BODY_SIDE_LABEL_KEYS` (`bodySide.ts`) — их надо
экспортировать из пакета и дополнить EN-эквивалентами зон.

### 6.3 Словарь тегов для промпта

`dcmjs.data.DicomMetaDictionary.nameMap` содержит 5163 записи вида
`{ tag, vr, vm, name, version }`. Из него генерируется **компактный whitelist**
(~120 тегов для рентгена) с человекочитаемыми подписями. Генератор — скрипт,
результат — JSON в репозитории, чтобы промпт не тянул весь словарь в бандл.

---

## 7. Рентген-специфика

Модальности: `CR`, `DX`, `MG`, `XA`, `RF`, `PX` (private), плюс `BMD`/`IO`
для отдельных задач. В коде уже есть различие «одно изображение = один display
set» для `CR|MG|DX` (`extensions/default/src/getSopClassHandlerModule.js:164`),
и это надо учитывать в нумерации — у CR не будет «срезов».

### 7.1 Что выводим из тегов

| Поле | Источник | Fallback |
|---|---|---|
| `ViewPosition` | `(0018,5101)` `AP/PA/LL/RL/...` | `PatientOrientation` `(0020,0020)`, затем имя файла — **с пометкой `heuristic`** |
| `BodyPartExamined` | `(0018,0015)` | `ProtocolName`, `StudyDescription` (regex-словарь RU/EN) |
| `Laterality` | `(0020,0060)` | `ImageLaterality` `(0020,0062)`, затем `null` + `Unknown` |
| Проекция MG | `ViewCodeSequence` | `ViewPosition` |
| Направление пучка | `DistanceSourceToDetector`, `DistanceSourceToPatient` | `null` |
| Экспозиция | `KVP`, `ExposureTime`, `XRayTubeCurrent`, `Exposure`/`ExposureInmAs` | `null` |
| Детектор | `DetectorType`, `ImagerPixelSpacing` vs `PixelSpacing` | — |
| Обработка | `PresentationIntentType` (`FOR PRESENTATION` / `FOR PROCESSING`), `PresentationLUTShape` | — |

`FOR PROCESSING` vs `FOR PRESENTATION` — критично: обработанное изображение уже
«выглядит как на плёнке», и модель, описывающая его, описывает чужой постпроцессинг.

### 7.2 Пресеты окон по модальности

Добавить в `extensions/cornerstone/src/customizations/windowLevelPresetsCustomization.ts`
ветки для `CR`/`DX`/`XA` — не менее двух на модальность: «как есть»
(из тегов) и «широкое окно» (полный диапазон). Без этого `setWindowLevelPreset`
(`extensions/cornerstone/src/commandsModule.ts:1076-1097`) для рентгена просто
выходит по `!modality`/`!presetForModality`.

### 7.3 Режим `modes/xray`

По образцу `modes/cbct/src/index.ts` (он минимален: 40 строк, наследует
`longitudinal`, переопределяет `routeName`, `modalityProfile`,
`toolbarSections`):

```ts
// modes/xray/src/index.ts
export const modeInstance = {
  ...longitudinalModeInstance,
  id,
  routeName: 'xray',
  displayName: i18n.t('Modes:XRay'),
  modalityProfile: 'xray',
  excludedModalities: [],
  modeModalities: ['CR', 'DX', 'XA', 'RF'],
  toolbarSections: toolbarSectionsWithPrimary(XRAY_PRIMARY_TOOLBAR),
  routes: [xrayRoute],
  extensions: { ...extensionDependencies, '@ohif/extension-ai': '^3.0.0' },
};
```

и ветка в `inferModalityRoute` (`extensions/default/src/utils/inferModalityRoute.ts`),
чтобы локально открытые CR/DX шли в `xray`, а не в `viewer`.
Регистрация: две записи в `platform/app/pluginConfig.json` (`modes` + при
необходимости `extensions`), затем пересборка — `pluginImports.js` сгенерируется
сам.

### 7.4 Layout для рентгена

У CR/DX/микрофокуса типичный сценарий — «2 проекции рядом», а не стопка срезов.
Hanging protocol с двумя viewport'ами и `displaySetsToDisplay` по `ViewPosition`
(AP/PA + LAT). Существующие протоколы (`fourUp`, `primaryAxial`, ...) в
`extensions/cornerstone/src/hps/` ориентированы на объёмные модальности.

---

## 8. Аннотации как данные

### 8.1 Что уже есть и что нужно

`MeasurementService` (`platform/core/src/services/MeasurementService/MeasurementService.ts:185-200`)
даёт `getMeasurements()` / `getMeasurement(uid)`. В пакет нужно выгрузить
**геометрию в двух пространствах**:

```ts
export interface AnnotationSet {
  measurements: Array<{
    uid: string;
    label: string;
    toolName: string;                 // Length, Angle, EllipticalROI, ...
    value: number;
    unit: string;
    frameOfReferenceUID: string;
    /** Точки в пикселях кадра — то, что модели проще всего сверять с PNG. */
    pointsPixels: Array<[number, number]>;
    /** Точки в mm (patient space) — для сверки с PACS и SR. */
    pointsWorld: Array<[number, number, number]>;
    sliceIndex: number;
    sopInstanceUID: string;
    /** Отдельно: текстовые комментарии, введённые врачом. */
    text?: string;
  }>;
  /** Геометрия в нормализованных координатах PNG — если картинка ресайзилась. */
  transformedTo: { imageId: string; scale: number; offset: [number, number] }[];
}
```

Нормализованные координаты обязательны: PNG уменьшен в ~1.7 раза, и сырые
пиксельные координаты из DICOM не совпадут с тем, что видит модель.

### 8.2 Обратная запись

- **Куда пишем — решено 2026-11-05:** в PACS ничего не отправляется. Пакет,
  изображения и отчёт — это файлы в выходной папке (`--out <dir>`), рядом друг
  с другом:

  ```
  out/<bundleId>/
    bundle.json          # StudyContextBundle (L0+L1+images+facts+unknowns)
    raw.json             # L2, только если запрошен
    img_01.png … img_NN.png
    prompt.json          # запрос целиком: system, user, imageRefs+sha256, профиль
    prompt.txt           # тот же запрос одним текстом — для ручной вставки в чат
    # ↓ появляется после того, как модель ответила (кладёт человек или скрипт)
    report.json          # ответ модели по схеме
    report.txt           # человекочитаемый текст для листа описания
    report.dcm           # DICOM SR (File Meta + dataset), если запрошен
    manifest.sha256
  # опционально: export --zip → <bundleId>.zip со всем содержимым папки,
  # чтобы переносить пакет на другую машину или отдавать коллеге одним файлом
  ```

  DICOM SR собирается через `dcmjs.derivations.StructuredReport`
  (+ `dcmjs.sr.templates`) и сохраняется файлом — его можно открыть в OHIF,
  стороннем viewer'е или отправить в PACS вручную. При записи помнить про
  `RUNTIME_INSTANCE_PROPERTY_KEYS` из
  `extensions/default/src/utils/dicomWriter.ts` — иначе runtime-поля OHIF
  попадут в датасет и dcmjs упадёт на `datasetToDict`.
- **GSPS** — словарь уже содержит
  `GrayscaleSoftcopyPresentationStateStorage`
  (`platform/core/src/utils/sopClassDictionary.js:35`), но рендера/записи GSPS в
  репозитории нет. Для харнесса GSPS важен как способ зафиксировать «эталонный
  вид»: если PACS хранит presentation state, нужно применять его к PNG. Запись
  GSPS — не входит в v1 (только чтение и учёт в `rendering.voi.origin`).

---

## 9. Сборка промпта

### 9.1 Компилятор

Модели не фиксированы: пользователь будет экспериментировать с разными,
включая специализированные. Поэтому компилятор не знает ни одной конкретной
модели — он принимает **`ModelProfile`** (конфиг возможностей), а всё
остальное (пределы, бюджет, размер картинки) приходит из него.

```ts
// extensions/ai/src/harness/schema/modelProfile.ts
export interface ModelProfile {
  id: string;                      // 'openai-gpt-4o' | 'qwen2.5-vl-7b' | 'local-ollama'
  label: string;
  /** Поддерживает ли изображения. Для text-only моделей bundle собирается без PNG. */
  supportsImages: boolean;
  maxImagesPerRequest: number;     // 1 — одна проекция за запрос
  maxImageSidePx: number;          // длинная сторона; 768 / 1024 / 1568 / 2048
  imageFormat: 'png' | 'jpeg';
  maxContextTokens: number;
  /** Модель умеет строгий JSON-ответ (JSON mode / grammar). */
  supportsJsonMode: boolean;
  /** Тарифные/квотные ограничения, если важны для бюджета. */
  notes?: string;
}

export interface PromptInput {
  bundle: StudyContextBundle;
  task: 'describe' | 'structured-report' | 'qa' | 'triage';
  language: 'ru' | 'en';
  /** Всё, что зависит от модели, — только отсюда. */
  model: ModelProfile;
  /** Необязательный ручной переопределяющий бюджет. */
  tokenBudgetOverride?: number;
  includeImages: boolean;
}

export interface CompiledPrompt {
  system: string;
  user: string;
  imageRefs: Array<{ renderId: string; role: 'primary' | 'comparison' }>;
  /** Какой уровень детализации реально попал в контекст. */
  includedLevels: Array<'L0' | 'L1' | 'L2'>;
  truncated: string[];       // что выкинули из-за бюджета
  estimatedTokens: number;
  /** В какой профиль собрано: позволяет сравнивать прогоны между моделями. */
  modelProfileId: string;
}
```

Профили — это данные, а не код: JSON-файлы в одном месте —
`extensions/ai/src/harness/profiles/` (`conservative-1568`, `small-vlm-768`,
`text-only`, …). Их читают и браузерная панель, и CLI, поэтому путь один.
Новая модель — это новый JSON: компилятор и схема пакета не меняются. Если
позже появится сетевая интеграция, провайдер добавится одной реализацией
`ModelClient` (§12.4), тоже без правки компилятора.

### 9.2 Правила

1. **Порядок**: system-инструкции → L0 → L1 → картинки → задача. Модель,
   читающая тег `ViewPosition` **после** картинки, чаще его игнорирует.
2. **Явные запреты**: «не выводи `heuristic` как факт», «если `unknowns`
   содержит ключ — не заполняй его», «ссылайся на `tagPath`».
3. **Схема ответа** — JSON по фиксированному контракту, а не свободный текст:
   иначе eval невозможен.
4. **Бюджет**: `estimatedTokens` считается по словарю тегов, а не грубым /4;
   при превышении режем `L2` → `L1.optional` → тайлы изображений.
5. **Мультиязычность**: факты всегда RU+EN, `CodeMeaning` — как в DICOM, без
   перевода (иначе теряется соответствие PACS).
6. **Никогда** не вставлять в промпт `raw` целиком, даже если «помещается»:
   приватные теги вендора часто содержат PHI и мусор.
7. **Размер картинки диктует профиль, а не харнесс.** Канонический пакет
   рендерится один раз профилем `conservative-1568`; при прогоне под другую
   модель PNG пересобираются из того же 16-битного источника по
   `model.maxImageSidePx` (детерминированно, sha256 пишется в манифест
   прогона). Поэтому менять харнесс при смене модели не нужно — только JSON
   профиля.

### 9.3 Что отдавать модели про изображение

Минимально необходимый набор в тексте, дублирующий то, что видно на картинке:

- проекция и латеральность (или явно «неизвестно»);
- полярность и VOI;
- ориентация («верх = головной конец» и т. п.);
- размер в пикселях и физический размер (`ImagerPixelSpacing`);
- является ли это presentation- или processing-изображением;
- тайл это или целое изображение.

Без этого модель путает AP/PA и L/R — одна из самых частых ошибок на рентгене.

---

## 10. Детерминизм и версионирование

| Механизм | Деталь |
|---|---|
| `bundleId` | sha256 от канонического JSON (ключи отсортированы, `generatedAt` и `bundleId` исключены) |
| `renderId` | `img_01`, `img_02` — стабильная нумерация по `(seriesNumber, instanceNumber, frameNumber)` |
| Версия | `schemaVersion` (мажор только при ломающем изменении) + `generator.version` |
| Golden-файлы | `extensions/ai/src/harness/__golden__/cases.json` — записанные `bundleId` + sha256 каждого PNG на кейс; сами DICOM генерируются в tmp, в репозитории их нет |
| Фикстуры | синтетические DICOM генерируются скриптом, реальные PHI-файлы в репозиторий не попадают |
| Стабильность сортировки | всегда явная (`sortStudy` не полагается на порядок загрузки) |
| Зависимость от соли | при `uids: remap` `bundleId` стабилен **при той же соли**; в манифесте пишется `saltFingerprint` (sha256 соли, не сама соль), чтобы расхождение объяснялось одной строкой |
| Область | `scope` входит в `bundleId`: пакет по одной серии (`--series`) — другой пакет |

Существующий `testdata/` — git submodule (`https://github.com/OHIF/viewer-testdata-dicomweb.git`),
сейчас пуст. Для харнесса он не подходит: там нет рентгена с известными
`ViewPosition`/`Laterality`. Нужен маленький собственный набор из ~10
синтетических файлов, сгенерированных и закоммиченных как байты (они крошечные).

---

## 11. PHI и приватность

Стадия `anonymize` — обязательная, конфигурируемая, с отчётом.

1. **Профиль.** DICOM PS3.15 Basic Application Confidentiality Profile:
   `dcmjs.anonymizer.cleanTags` + `getTagsNameToEmpty()` (221 тег) — покрывает
   базовый набор, но **не** private tags и не burned-in.
2. **Private tags.** По умолчанию удалять все нечётные группы. Опция «оставить
   whitelist» — для research-корпусов.
3. **UID — решено 2026-11-05: по умолчанию `remap`.** Разбор, чтобы решение
   можно было пересмотреть осознанно:

   - `StudyInstanceUID`, `SeriesInstanceUID`, `SOPInstanceUID`,
     `FrameOfReferenceUID`, `MediaStorageSOPInstanceUID` — глобально
     уникальные идентификаторы. По PS3.15 они относятся к идентифицирующим
     данным: по UID исследование однозначно находится в архиве, а корень UID
     часто содержит идентификатор учреждения. Поэтому передача UID наружу —
     это утечка, даже если фамилия уже вырезана.
   - **`keep`** — оставить оригинальные UID. Плюс: пакет бьётся с PACS
     один-в-один, SR/GSPS ссылаются на реальные объекты, легко вернуться к
     исходному файлу. Минус: пакет формально деанонимизирован не полностью —
     в облачную модель его отправлять нельзя.
   - **`remap`** — заменить UID новыми. Здесь важен способ:
     - *детерминированный* хеш `HMAC-SHA256(salt, originalUID)` → число из
       диапазона UID (`2.25.<128-bit>`) даёт воспроизводимость: тот же
       исследовательский файл всегда даёт тот же пакет, `bundleId` стабилен,
       а SR, собранный из пакета, ссылается на те же (уже подменённые) UID.
     - *случайный* — ломает воспроизводимость; не используем.
   - **Рекомендация и дефолт:** `remap` с солью, которая хранится только на
     машине пользователя (файл `~/.omni-xray/salt` или переменная окружения
     `OMNI_HARNESS_SALT`). Соль не попадает ни в пакет, ни в лог. Тогда
     внешние модели получают пакет без идентификаторов, а свои прогоны
     остаются воспроизводимыми. `keep` доступен флагом
     `--uids keep` для локальной сверки и отладки; в `PrivacyReport`
     пишется `uidsRemapped: false`.
4. **Burned-in.** `BurnedInAnnotation = YES` → блокировка исходящего PNG по
   умолчанию; обход только через явное подтверждение оператора и запись в
   `PrivacyReport.overrides`.
5. **Отчёт** `PrivacyReport`:

```ts
export interface PrivacyReport {
  profile: 'basic' | 'clean-pixel' | 'none';
  removedTags: number;
  emptiedTags: number;
  privateTagsRemoved: number;
  uidsRemapped: boolean;
  burnedInAnnotation: 'no' | 'yes' | 'not-declared';
  pixelRedactionApplied: boolean;   // в v1 всегда false
  overrides: Array<{ key: string; reason: string; by: 'operator' }>;
}
```

6. **Аудит.** Каждый экспорт в внешнюю модель пишет локальную запись: `bundleId`,
   модель, бюджет, `PrivacyReport`, хеши картинок. Без сети, в `localStorage`/OPFS.

---

## 12. Eval harness

### 12.1 Уровни

| Уровень | Что проверяет | Инструмент |
|---|---|---|
| Unit | нормализатор, компилятор промпта, канонизация JSON | jest (`extensions/ai/jest.config.js`) |
| Golden | bundle + PNG побайтово | jest snapshots + sha256 |
| Contract | ответ модели валиден по схеме | jest + валидатор |
| Hallucination | факты в ответе ⊆ факты `source != 'heuristic'` | скрипт сверки |
| E2E | панель, экспорт, кнопка | Playwright (`tests/`) |
| Human | выборка 30–50 исследований, слепое сравнение | вне кода |

### 12.2 Метрики

1. **Schema validity** — доля ответов, прошедших валидатор. Целевой порог 100%.
2. **Fact precision** — доля утверждений ответа, подтверждаемых `facts`. Ниже
   0.95 — блокер релиза.
3. **Unknown respect** — доля ключей из `unknowns`, которые модель НЕ заполнила.
4. **Laterality/projection accuracy** — на размеченном наборе. Отдельно от
   общего качества: это самая частая и самая опасная ошибка.
5. **Finding recall** — против референсных заключений (нужен хотя бы
   минимальный размеченный набор).
6. **Reproducibility** — побитовое совпадение bundle/PNG при повторном прогоне.

### 12.3 Регрессия промпта

Каждое изменение шаблона промпта — PR с: (а) обновлёнными golden-файлами,
(б) прогоном eval на фиксированном наборе, (в) таблицей «было/стало» в описании
PR. Без этого харнесс деградирует за две недели.

### 12.4 Модели: харнесс не зовёт модель (решено 2026-11-05)

В v1 харнесс **не содержит сетевого кода и не вызывает модели**. Он собирает
переносимый пакет и промпт, а модель пользователь запускает сам — любым
клиентом (чат, API, локальный сервер, специализированный сервис). Это снимает
вопрос ключей, провайдеров и ToS: приложение остаётся оффлайн-инструментом
подготовки данных.

Поток:

```
1. harness export  →  out/<bundleId>/ { bundle.json, img_*.png, prompt.json, prompt.txt }
2. человек/скрипт  →  отправляет prompt + картинки в любую модель
3. ответ модели    →  кладётся как out/<bundleId>/report.json (+ report.txt)
4. harness score   →  проверяет ответ по схеме и метрикам §12.2, пишет отчёт
```

Поэтому «клиент модели» в v1 — это **файл с ответом**. `ModelClient`
остаётся точкой расширения на будущее (когда появятся стабильные провайдеры),
но ни один PR его не реализует; интерфейс фиксируется в типах, чтобы потом
не менять ядро:

```ts
// extensions/ai/src/harness/eval/modelClient.ts — только интерфейс, без реализаций
export interface ModelClient {
  readonly profile: ModelProfile;
  complete(prompt: CompiledPrompt, images: ImageFile[]): Promise<ModelResponse>;
}
```

Профили (данные, не код): `extensions/ai/src/harness/profiles/` —
`conservative-1568.json` (дефолт), `small-vlm-768.json` (модели, которые
мылят крупные изображения), `text-only.json` (без картинок — проверка, что
модель не выдумывает по одним тегам), плюс по одному на каждую
экспериментальную модель. Профиль задаётся `--profile <id>` и влияет только
на бюджет промпта и размер PNG; `bundle.json` от профиля не зависит.

В `prompt.json` пишется всё, что нужно для воспроизведения запроса без
харнесса: `modelProfileId`, `system`, `user`, `imageRefs[]` (файл + sha256 +
роль), `task`, `language`, `estimatedTokens`. По нему же считается
«сколько токенов ушло», когда ответ пришёл от внешнего сервиса.

Если `profile.maxImagesPerRequest` меньше числа снимков в пакете (частый случай
для моделей «одна картинка за запрос»), экспорт пишет не один `prompt.json`, а
набор `prompt.part1.json … prompt.partN.json` — по одному снимку в каждом, с
одинаковым L0/L1-контекстом. `score.ts` принимает набор ответов
(`report.part1.json …`) и агрегирует метрики; `report.json` собирается из
частей склейкой по `seriesNumber`.

### 12.5 Playwright

Существующая инфраструктура: `playwright.config.ts` (`testIdAttribute: 'data-cy'`,
`baseURL: 3335`), `tests/globalSetup.ts`. Новый спец —
`tests/XRayHarness.spec.ts`: открыть локальный CR, дождаться панели, нажать
«Экспорт пакета», проверить скачанный JSON на `schemaVersion` и наличие
`images[].sha256`. Это единственный тест, который стоит писать на UI; всё
остальное — unit.

---

## 13. Пошаговый план работ

**Статус на момент последней сверки (2026-11-05):** все PR плана закрыты кодом —
схема, нормализатор, анонимизация, `pixels-exact`-рендер, промпт, CLI, фикстуры,
скоринг (PR 9a/9b), golden-набор (PR 10), аннотации (PR 7), сервис и панель
(PR 3/5), режим `xray` + пресеты + HP (PR 6), SR (PR 8), кодеки, выбор срезов для
КТ/МРТ, Playwright-спека и документация. Детали и что осталось проверить руками —
в [XRAY_HARNESS_PROGRESS.md](XRAY_HARNESS_PROGRESS.md). Не проверено в этой
сессии: `yarn dev`, живая панель в вьюере и Playwright-прогон (нужен поднятый
сервер).

Порядок выбран так, чтобы каждый шаг был полезен сам по себе и проверялся без
следующих.

### PR 1. Схема и нормализатор (без UI) — выполнено

- `extensions/ai/src/harness/schema/bundle.ts` — типы §4, включая `BundleScope`
  (v1: `level: 'study'`, `frameSelection: 'all'`).
- `extensions/ai/src/harness/schema/modelProfile.ts` — `ModelProfile` (§9.1);
  тип, без привязки к конкретной модели.
- `extensions/ai/src/harness/normalize/{text,tags,pn,codes}.ts` — чистые функции.
- `extensions/ai/src/harness/normalize/xray.ts` — извлечение §7.1 с `source`/`from`.
- Валидатор `validateBundle()` — ручной, без новых зависимостей; среди правил:
  `scope.frameSelection === 'subset'` отклоняется до появления логики выбора.
- Тесты: минимум по одному на каждое правило §6.1, плюс кейсы «тега нет»,
  «тег пуст», «тег в private-группе», «серия из нескольких кадров (RF/MG)».
- Все новые файлы `.ts` — без `enum`/`namespace`/parameter properties, чтобы их
  можно было запускать `node` напрямую в PR 2 (strip-types).

**Готово, когда:** из `naturalizedDataset` получается `StudyCard` + `SeriesDigest[]`
+ `Fact[]` + `Unknown[]` для исследования целиком (все серии, все кадры),
покрытие нормализатора ≥90%, `pnpm test:unit` зелёный.

### PR 2. CLI (слой A целиком, без браузера) — выполнено

- `tools/xray-harness/cli.ts`, Node 24 strip-types, без сборки. Здесь же
  `package.json` с явными `dcmjs`, `sharp`, `fflate` — в корне они не объявлены.

  ```bash
  node tools/xray-harness/cli.ts --in <dir> --out <dir> \
    [--uids remap|keep]        # по умолчанию remap (§11.3)
    [--series <uid>]           # отладка: только одна серия
    [--raw]                    # дописать raw.json (L2)
  ```

- Чтение `.dcm` через `dcmjs.data.DicomMessage.readFile` (как в
  `platform/app/src/routes/Local/dicomFileLoader.js`).
- Вывод по раскладке §8.2: `bundle.json` (L0+L1+scope+facts+unknowns, без PNG на
  этом шаге), `raw.json` при `--raw`. В пакет входят **все серии и все кадры**
  исследования; `scope.frameSelection` всегда `'all'`.
- Реюз `repairWindows1251` и `addProxyFields` — **не** копирование.

**Готово, когда:** папка с 10 синтетическими CR/DX (включая серию RF/MG из
нескольких кадров) даёт валидный `bundle.json` со `scope.frameSelection = 'all'`
и всеми кадрами; `bundleId` стабилен между запусками при той же соли.

### PR 3. Сервис в браузере — выполнено

- `extensions/ai/src/services/AiHarnessService.ts` + `REGISTRATION`
  (по образцу `CornerstoneViewportService.REGISTRATION`).
- Регистрация в `extensions/ai/src/index.ts` через `preRegistration`.
- API: `buildBundle({ studyUID?, profile? })`, `exportBundle()`,
  `renderImages(profile)`, `getCapabilities()`.
- Подписки на `DicomMetadataStore.EVENTS.SERIES_ADDED` и
  `ViewportGridService.EVENTS.GRID_STATE_CHANGED` (pub/sub, не `useEffect` — см.
  `AGENTS.md`).

**Готово, когда:** в консоли `servicesManager.services.aiHarnessService.buildBundle()`
возвращает тот же объект, что CLI на тех же файлах (кроме `generatedAt`).

### PR 4. Рендерер — выполнено

- `harness/render/pixels.ts` — `pixels-exact` (§5.2), общий для браузера и node.
- `harness/render/cs3d.ts` — `cs3d-cpu`: `loadImageToCanvas({ canvas, imageId })`
  (он сам зовёт `renderToCanvasCPU`/`renderToCanvasGPU`) плюс явный
  `renderToCanvasCPU(canvas, image, modality)` для случая, когда `IImage` уже загружен.
- `harness/render/collimation.ts` — детектор коллимационных полей (порог + морфология
  на уменьшенной копии, без CV-зависимостей).
- `ImageManifest` + sha256 (`crypto.subtle` в браузере, `node:crypto` в CLI).

**Готово, когда:** один и тот же `.dcm` даёт байт-идентичный PNG в браузере и в
CLI при `pixels-exact`.

### PR 5. Промпты и панель — выполнено

- `harness/prompt/{system.ru.ts,tasks.ts,compilePrompt.ts}` (§9) — компилятор
  принимает `ModelProfile` и не содержит ни одного модельного имени.
- `harness/profiles/` — стартовые JSON-профили: `conservative-1568`,
  `small-vlm-768`, `text-only` (§12.4); этот же каталог читает CLI.
- Новый `ModalityProfileId = 'xray'` в
  `extensions/ai/src/logic/modalityProfiles.ts` + ветки в
  `modalityProfilePanels.tsx` + ключ в `PROFILE_LABEL_KEYS`
  (`extensions/ai/src/panels/ModalitySlotPlaceholder.tsx:14`).
- Панель `panels/xray/` с превью пакета, выбором `ModelProfile` (из JSON,
  без пересборки), счётчиком токенов под выбранный профиль и кнопками
  «Скопировать L0+L1», «Скопировать промпт», «Экспорт пакета (bundle+PNG+
  prompt)», «Показать unknowns». Ни одной кнопки, которая ходит в сеть.
- i18n: ключи в `platform/i18n/src/locales/{ru,en-US}/AI.json`.

**Готово, когда:** на реальном CR панель показывает корректные проекцию,
латеральность и `unknowns`, а скопированный текст укладывается в бюджет.

### PR 6. Режим `modes/xray` + пресеты окон — выполнено

- `modes/xray/` по образцу `modes/cbct`, `XRAY_PRIMARY_TOOLBAR`.
- `inferModalityRoute` → `xray` для `CR|DX|XA|RF`.
- Пресеты `CR`/`DX`/`XA` в
  `extensions/cornerstone/src/customizations/windowLevelPresetsCustomization.ts`
  (через customization, а не правку core).
- Регистрация в `platform/app/pluginConfig.json`.
- i18n: ключ `XRay` в `platform/i18n/src/locales/{ru,en-US}/Modes.json`
  (рядом с существующими `Mammography`/`CBCT`).
- HP «две проекции» в `extensions/cornerstone/src/hps/`.

**Готово, когда:** CR-исследование, открытое локально, попадает в режим `xray`
с двумя проекциями рядом, и пресеты окон доступны в тулбаре.

### PR 7. Аннотации и обратная запись — выполнено

- Выгрузка измерений (§8.1) с трансформацией в координаты PNG.
- Отчёт в выходную папку (§8.2): `report.json` (ответ модели по схеме),
  `report.txt` (текст для листа описания), `report.dcm` — DICOM SR через
  `dcmjs.derivations.StructuredReport`, с `RUNTIME_INSTANCE_PROPERTY_KEYS`.
  **В PACS не пишем** (решено 2026-11-05).
- Чтение GSPS: если в серии есть presentation state, применить его VOI к PNG и
  записать `voi.origin = 'gsps'`. Запись GSPS — не в v1.

**Готово, когда:** `report.dcm` рядом с пакетом открывается в OHIF
(`extension-cornerstone-dicom-sr`) и в стороннем viewer'е, а `report.txt`
совпадает с тем, что показывает лист описания.

### PR 8. Приватность — выполнено

- `harness/privacy/anonymize.ts` (§11) + `PrivacyReport`.
- UID: `remap` по умолчанию — детерминированный `HMAC-SHA256(salt, uid)` в
  формат `2.25.<128-bit>`; соль из `~/.omni-xray/salt` или `OMNI_HARNESS_SALT`,
  в пакет/лог не попадает. Флаг `--uids keep` — для локальной сверки.
- Блокировка экспорта при `BurnedInAnnotation`.
- Локальный журнал экспортов (пишем всегда).

**Готово, когда:** прогон на файле с PHI даёт пакет без фамилии/ID, без
private-тегов и с UID формата `2.25.*`, не совпадающими с исходными; повторный
прогон с той же солью даёт тот же `bundleId`; попытка экспорта burned-in
исследования блокируется.

### PR 9. Экспорт запроса и скоринг ответов (без сети) — выполнено

Реализовано ровно в два шага, как и планировалось:

**9a. Экспорт запроса.** `harness export` дописывает в пакет `prompt.json` +
`prompt.txt`: system, user, `imageRefs[]` с sha256, `estimatedTokens`, профиль.

**9b. Скоринг.** `tools/xray-harness/eval/score.ts` — `schemaValidity`,
`factPrecision` (по ключам и по findings), `unknownRespect`, `accuracy`
(при наличии `expected.json`), `reproducibility` (манифест + `--baseline`),
пороги, `--json`, `--markdown`, `exit 1` при провале. Плюс
`tools/xray-harness/eval/golden.ts` — 5 кейсов с записанными `bundleId` и sha256.
Сетевых вызовов нет ни в одном файле.

**Готово:** да — golden-набор проходит 5/5, подмена `bundleId` или байта в PNG
роняет прогон с exit 1.

### PR 10. E2E и документация — выполнено

Golden-часть сделана: `extensions/ai/src/harness/__golden__/cases.json` +
`tools/xray-harness/eval/golden.ts` (5 кейсов, сравнение `bundleId` и sha256
каждого PNG). Осталось:

- `tests/XRayHarness.spec.ts` (Playwright) — после PR 3/5, когда появится панель.
- `platform/docs/docs/platform/…` — страница про харнесс.
- Скрипт-миксдетектор скриптов для шаблонов отчётов (см. баг `Rо`).

---

## 14. Критерии приёмки

Харнесс считается работающим, когда на наборе из ~20 рентген-исследований:

1. `bundle.json` проходит валидатор для 100% исследований.
2. `bundleId` совпадает между двумя независимыми запусками (браузер и CLI).
3. PNG байт-идентичны между запусками в режиме `pixels-exact`.
4. В каждом пакете `facts` покрывает: модальность, проекцию, зону, латеральность,
   геометрию, VOI — либо соответствующий `Unknown` присутствует.
5. Промпт L0+L1 укладывается в бюджет профиля `conservative-1568` для 100%
   исследований; для `small-vlm-768` — тот же `bundleId`, пересобранные PNG.
6. В пакете присутствуют **все** серии и все кадры исследования
   (`scope.frameSelection = 'all'`), включая многокадровые `RF`/`MG`.
7. `PrivacyReport.removedTags > 0` и `privateTagsRemoved > 0` для файлов с PHI;
   UID имеют вид `2.25.*` и не совпадают с исходными (при `--uids remap`).
8. В пакете лежат `prompt.json` и `prompt.txt` с `estimatedTokens`;
   `prompt.txt` можно скопировать в чат и получить осмысленный ответ без
   запуска харнесса.
9. `eval/score.ts` на golden-наборе эталонных `report.json` (сделанных руками
   или любыми моделями) даёт `schemaValidity = 1.0`, `factPrecision ≥ 0.95`,
   `unknownRespect ≥ 0.9` и **не делает сетевых вызовов**.
10. `report.dcm` открывается в OHIF; `report.txt` совпадает с листом описания.
11. Все тесты: `pnpm test:unit` + `pnpm exec playwright test tests/XRayHarness.spec.ts`.

---

## 15. Риски и открытые вопросы

| Риск | Влияние | Митигация |
|---|---|---|
| `pixels-exact` расходится с тем, что видит врач | модель описывает не тот вид | всегда экспортировать и display-копию, и `rendering`-метаданные; расхождение видно в манифесте |
| Рендер в браузере и в node разойдётся | невалидный golden | только `pixels-exact` в golden; `cs3d` — отдельный, не сравниваемый путь |
| Нет рентген-данных для eval | метрики на синтетике | синтетика для регрессии + небольшой деперсонализированный набор для качества |
| Модель всё равно выдумывает | клинический риск | `unknowns` + `mustNotGuess` + метрика `unknownRespect`; не использовать вывод без врача |
| `modes/ai` не зарегистрирован | режим мёртвый, путаница | решить отдельно: либо зарегистрировать, либо удалить (сейчас это неиспользуемый код) |
| Токен-бюджет съедается тегами вендора | обрезка полезного | private tags по умолчанию вырезаются |
| SR/GSPS round-trip ломает датасет | порча данных | писать только через `dcmjs` + `RUNTIME_INSTANCE_PROPERTY_KEYS`, покрыть тестом на reopen |

**Решения, принятые 2026-11-05 (вопросы 1–4 предыдущей версии):**

1. **UID — `remap` по умолчанию** (детерминированный `HMAC-SHA256` с локальной
   солью, формат `2.25.<128-bit>`), `keep` — флагом `--uids keep` для локальной
   сверки. Подробный разбор — §11.3.
2. **Область пакета — одно исследование целиком, все серии и все кадры.**
   Для `CR`/`DX`/`RF`/`MG` это и есть «вся серия»; отбраковки кадров в v1 нет.
   Для будущих `CT`/`MRI` схема уже содержит `scope.frameSelection` +
   `scope.selectionPolicy` — добавим логику подмножества срезов позже, без
   ломающей смены схемы (см. §4.1).
3. **SR — файлом рядом с пакетом** (`out/<bundleId>/report.dcm`), в PACS
   ничего не отправляем. GSPS в v1 только читаем (для `voi.origin = 'gsps'`),
   не пишем. См. §8.2.
4. **Целевые модели не фиксированы.** Харнесс собирает пакет и промпт по
   `ModelProfile` (JSON), но **сам модель не вызывает**: экспортирует
   `prompt.json`/`prompt.txt` + картинки, а ответ пользователь приносит
   обратно файлом `report.json` и прогоняет через `eval/score.ts`.
   `ModelClient` оставлен типом-заделом на будущее. См. §9.1, §12.4, PR 9.

**Уточнения, подтверждённые 2026-11-05 (вопросы follow-up):**

- Единица пакета — **исследование целиком, все серии** (для CR/DX обе
  проекции в одном пакете; сколько картинок уйдёт в один запрос, решает
  профиль модели, а не нарезка пакета).
- `remap` UID — подтверждён как дефолт.
- В v1 **нет вызовов моделей из приложения**: ни ключей, ни сетевого кода.

**Остающиеся допущения (можно менять без переделки):**

- Дефолтный профиль — `conservative-1568` (длинная сторона 1568 px, до 8
  изображений на запрос). Если эксперименты покажут, что модель лучше читает
  2048 px — правится один JSON, пакет не меняется.
- Соль для UID живёт в `~/.omni-xray/salt` (или `OMNI_HARNESS_SALT`); вопрос
  «нужно ли переносить пакеты между машинами с сохранением `bundleId`» пока
  не возникает, но решается копированием соли.
- Аудит экспортов (локальный журнал §11.6) пишем всегда, даже для локальных
  моделей — он дешёвый и потом нужен для сравнения прогонов.

---

## Приложение A. Быстрый старт проверки текущего состояния

```bash
# 1. что зарегистрировано в сборке
grep -n "extension-ai\|mode-ai" platform/app/pluginConfig.json

# 2. режим ai действительно не подключён
grep -c "mode-ai" platform/app/src/pluginImports.js   # 0

# 3. существующие тесты расширения (проверено: 3 сьюта, 31 тест, зелёные)
cd extensions/ai && ../../node_modules/.bin/jest --config jest.config.js

# 4. API, на которые опирается план
node -e "const d=require('dcmjs'); console.log(Object.keys(d.derivations))"
```

## Приложение B. Что не надо делать

- Не править `platform/core` для харнесса: всё закрывается расширением,
  сервисом и customization. `AGENTS.md` прямо запрещает обратное.
- Не использовать `html2canvas` для эталонных изображений.
- Не отдавать модели `naturalizedDataset` целиком.
- Не полагаться на `devicePixelRatio` и размер окна при экспорте.
- Не класть в репозиторий реальные DICOM с PHI.
