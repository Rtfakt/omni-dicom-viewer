# X-Ray Harness: что сделано и что делать дальше

Документ-спутник [XRAY_AI_HARNESS_PLAN.md](XRAY_AI_HARNESS_PLAN.md). Там —
архитектура и обоснования; здесь — состояние кода на сегодня и пошаговый план
дальнейших работ с критериями готовности.

Дата среза: 2026-11-05.

---

## 1. Коротко

Сделан весь план: DICOM → нормализованный пакет → детерминированные PNG →
готовый промпт → скоринг ответа, плюс браузерная панель, режим `xray`, SR,
кодеки, выбор срезов и golden-гейт. Всё офлайн, без вызовов моделей, без сети и
без изменений в `platform/core`.

```bash
# синтетические исследования (8 файлов, без PHI)
npm run harness:fixtures -- /tmp/xray-fixtures

# экспорт пакетов (--sr, --zip, --frame-spacing для КТ/МРТ)
OMNI_HARNESS_SALT=dev-salt npm run harness:export -- \
  --in /tmp/xray-fixtures --out /tmp/xray-out

# что получилось
ls /tmp/xray-out/<bundleId>/
# bundle.json img_01.png prompt.json prompt.txt manifest.sha256 [report.dcm]

# проверка ответа модели (офлайн)
npm run harness:score -- --bundle /tmp/xray-out/<bundleId> --report report.json

# golden-гейт (5 кейсов, без сети)
npm run harness:golden
```

Проверено на 8 файлах (CR два вида, DX колено, CR без тегов проекции, RF
многокадровый, MG MONOCHROME1, CR с private-тегом, JPEG-сжатый CR):

- 7 исследований проходят валидатор, 1 (DX с `BurnedInAnnotation=YES`)
  блокируется без `--allow-burned-in`;
- повторный прогон даёт **те же** `bundleId` и **те же** sha256 у всех PNG;
- `manifest.sha256` сходится с фактическим содержимым файлов;
- тексты на кириллице читаются (`Грудная клетка, 2 проекции`), а не `Ð“Ñ€ÑƒÐ´Ð½Ð°Ñ`;
- JPEG-сжатая фикстура декодируется и даёт изображение (до шага 6 давала 0);
- тесты: **254 в `extensions/ai` (19 сьютов) + 8 в `extensions/default`**
  (маршрутизация), плюс сьюты, которые уже были в репозитории;
- `npm run harness:golden` — 5/5 кейсов, падает при подмене `bundleId`, хеша PNG
  или манифеста.

**Проверено вручную (командой, не в браузере):**

- 7 исследований экспортируются с `--sr --zip --raw`, все файлы на месте;
- JPEG-сжатый CR даёт изображение (до шага 6 — ноль);
- КТ-стек из 20 срезов с `--frame-spacing 10` даёт 6 срезов, `scope = subset`,
  `selectionPolicy` с UID и причиной;
- `--now` делает **все** файлы побайтово идентичными между прогонами
  (bundle.json, PNG, report.dcm, manifest), без него совпадают `bundleId` и PNG;
- скоринг: корректный ответ → PASS, пустой шаблон → FAIL (exit 1);
- golden 5/5, порча `bundleId`/PNG ломает прогон.

**Не проверено в этой сессии:** сборка приложения (`yarn dev`), живой запуск
панели и режима `xray`, Playwright-спека. Синтаксис, типы и юнит-тесты новых
файлов зелёные, но интеграция с вьюером требует ручного прогона — это первый
пункт списка ниже.

---

## 2. Что реализовано

### 2.1 Контракт данных

| Файл | Что делает |
|---|---|
| `extensions/ai/src/harness/schema/bundle.ts` | `StudyContextBundle`, `BundleScope`, `Fact`, `Unknown`, `ImageManifest`, `SeriesDigest`, `PrivacyReport` |
| `extensions/ai/src/harness/schema/validate.ts` | ручной валидатор: версия схемы, `scope`, согласованность счётчиков, `facts`/`unknowns` не пересекаются, `heuristic` без `confidence` — ошибка, burned-in без override — ошибка |
| `extensions/ai/src/harness/schema/modelProfile.ts` | `ModelProfile`, встроенные профили + `registerModelProfiles()` для JSON |
| `extensions/ai/src/harness/schema/rawInstance.ts` | промежуточное представление инстанса (без `dcmjs`) |
| `extensions/ai/src/harness/profiles/*.json` | `conservative-1568`, `small-vlm-768`, `text-only` — данные, не код |

### 2.2 Нормализация

| Файл | Что делает |
|---|---|
| `normalize/text.ts` | Windows-1251 и UTF-8-mojibake, `_`→пробел, padding, `findScriptMix` (ловит `Rо`) |
| `normalize/pn.ts` | PN → `family/given/middle` + `formatted` |
| `normalize/codes.ts` | `CodeSequence` тройкой, не только `CodeMeaning` |
| `normalize/xray.ts` | цепочки `tag → derived → heuristic` для проекции, латеральности, зоны, геометрии, экспозиции, презентации; `unknowns` для отсутствующего |
| `normalize/study.ts` | `StudyCard` + `SeriesDigest[]`; **факты скоупированы по серии** (`series.1.*`, `series.2.*`) |
| `normalize/collector.ts` | инварианты: ключ один раз, `tag` всегда с `tagPath`, `heuristic` всегда с `confidence` |
| `normalize/anonymize.ts` | basic-профиль, удаление private-тегов, `remap` UID (`2.25.*`), псевдоним пациента, `assertNoPhi()` |

### 2.3 Рендер (`pixels-exact`)

| Файл | Что делает |
|---|---|
| `render/voi.ts` | rescale → VOI (тег или перцентиль 0.5–99.5) → 8 бит; MONOCHROME1 → MONOCHROME2 с записью `invertedForDisplay` |
| `render/resample.ts` | area-average даунскейл, без апскейла, сохранение аспекта |
| `render/png.ts` | детерминированный PNG-энкодер (stored deflate), без native-зависимостей |
| `render/orientation.ts` | `ImageOrientationPatient` → анатомические метки верха/лева |
| `render/renderStudy.ts` | окно считается один раз на серию, multi-frame, блокировка burned-in, коллимация и маркеры |
| `render/collimation.ts` | детектор коллимации по резкому перепаду у края (не по градиенту), кроп для display-копии |

Байт-идентичность PNG между прогонами проверена на всех изображениях набора.

### 2.3а Ввод, кодеки и выбор срезов

| Файл | Что делает |
|---|---|
| `io/dicom.ts` | `readDicom` (синхронный, метаданные) и `readDicomAsync` (с декодированием), единственное место, знающее про `dcmjs` |
| `io/codecs.ts` | JPEG baseline / JPEG 2000 / JPEG-LS через `@cornerstonejs/codec-*`, RLE своей реализацией; разбор Basic Offset Table, сведение цвета к яркости |
| `bundle/frameSelection.ts` | выбор срезов КТ/МРТ по расстоянию или количеству, последний срез сохраняется, `selectionPolicy` с причиной |
| `bundle/zip.ts` | свой ZIP-энкодер (store), чтобы браузерная панель не тянула зависимость |
| `report/toSr.ts` | Comprehensive SR: UTF-8 + `ISO_IR 192`, evidence из серий, детерминированные UID |
| `annotations/geometry.ts` | `patient mm → DICOM pixel → rendered pixel` |
| `annotations/fromMeasurements.ts` | измерения → `AnnotationSet`, адаптер объекта OHIF |

### 2.4 Пакет и промпт

| Файл | Что делает |
|---|---|
| `bundle/buildBundle.ts` | сборка, `buildRawDump` (L2, никогда не в промпт) |
| `prompt/compilePrompt.ts` | `CompiledPrompt`: system/user, факты/предположения/unknowns разделены, схема ответа JSON, `estimateTokens` (кириллица весит больше латиницы), `renderPromptText` для вставки в чат |

### 2.5 CLI и фикстуры

| Файл | Что делает |
|---|---|
| `tools/xray-harness/cli.ts` | `--in/--out`, `--profile`, `--uids remap\|keep`, `--salt`, `--series`, `--raw`, `--zip`, `--sr`, `--frame-spacing`, `--frame-max`, `--now`, `--allow-burned-in`, `--keep-mono1`, `--task`, `--lang`, `--verbose`; рекурсивный обход, отчёт по каждому исследованию, `Exit ≠ 0` при ошибке валидации |
| `tools/xray-harness/pipeline.ts` | общий конвейер CLI и golden: чтение → анонимизация → выбор срезов → рендер → сборка |
| `tools/xray-harness/fixtures.ts` | 8 синтетических исследований (включая JPEG-сжатое) |
| `tools/xray-harness/loader.mjs` | резолвит extensionless импорты, чтобы Node запускал `.ts` из `extensions/ai` без сборки |
| `tools/xray-harness/README.md` | как запускать, что в выходной папке, что гарантируется |

### 2.6 Скоринг ответов (шаг 2 — выполнен)

| Файл | Что делает |
|---|---|
| `extensions/ai/src/harness/eval/report.ts` | схема ответа, парсер (чистый JSON / ```json / JSON в прозе / сбалансированные скобки), валидатор формы, слияние `report.partN.json` |
| `extensions/ai/src/harness/eval/probes.ts` | текстовые пробы: проекция, латеральность, зона, размер пикселя, дата — извлекают утверждение и цитату-доказательство |
| `extensions/ai/src/harness/eval/scoreReport.ts` | метрики, пороги, вердикт, markdown- и JSON-отчёт |
| `tools/xray-harness/eval/score.ts` | CLI: `--bundle`, `--report`, `--expected`, `--baseline`, `--json`, `--markdown`, `--init-report`, пороги |
| `tools/xray-harness/eval/golden.ts` | golden-гейт: 5 кейсов, `bundleId` + sha256 каждого PNG + скоринг эталонного ответа |
| `extensions/ai/src/harness/__golden__/cases.json` | 5 кейсов с записанными хешами и эталонными ответами |
| `tools/xray-harness/pipeline.ts` | общий конвейер для CLI и golden, чтобы порядок стадий не разъехался |

Метрики и как они считаются:

| Метрика | Формула | `n/a`, когда |
|---|---|---|
| `schemaValidity` | валидные файлы ответов / найденные | никогда (0 файлов → 0) |
| `factPrecision` | подтверждённые ключи / все цитированные ключи | ничего не цитируется |
| `factFindingPrecision` | findings, где **все** ключи solid / findings с ключами | нет findings с ключами |
| `unknownRespect` | 1 − (заполненные unknowns / все unknowns) | в пакете нет unknowns |
| `accuracy` | совпавшие поля / поля `expected.json` | нет `expected.json` |
| `reproducible` | манифест сходится и `bundleId`/PNG совпали с baseline | нет манифеста и baseline |

Три решения, которые определяют смысл вердикта:

1. **`n/a` — не ноль.** Чисто визуальная находка не обязана цитировать факт, а в
   исследовании без `unknowns` нечего «уважать». Такие метрики исключаются из
   вердикта, а не тянут его вниз.
2. **Пустой ответ не проходит.** Если в ответе нет ни findings, ни текста — это
   провал, даже когда все метрики оказались `n/a`.
3. **Цитирование `heuristic` как факта — нарушение**, даже если ключ существует:
   модель выдала предположение за установленный факт.

### 2.6а Браузер: сервис, панель, режим

| Файл | Что делает |
|---|---|
| `extensions/ai/src/services/AiHarnessService.ts` | `buildBundle` из `DicomMetadataStore` + Cornerstone-кэша, `exportBundle` → zip, `getCapabilities` |
| `extensions/ai/src/panels/xray/XrayHarnessPanel.tsx` | профиль, режим кадров, сборка, копирование промпта, скачивание, показ facts/unknowns/assumptions |
| `modes/xray/` | режим `xray` (routeName, `modeModalities: CR/DX/XA/RF/PX`, свой тулбар) |
| `extensions/cornerstone/src/hps/xrayTwoViews.ts` | HP «две проекции рядом», матчинг по модальности |
| `extensions/cornerstone/src/customizations/xrayWindowLevelPresets.ts` | пресеты окон для CR/DX/PX/XA/RF/MG |
| `extensions/default/src/utils/inferModalityRoute.ts` | `CR|DX|XA|RF|PX` → `xray`, но не для КТ/МРТ с scout-снимком |

### 2.7 Тесты

`extensions/ai/src/harness/__tests__/` — 16 файлов тестов, 254 теста (19 сьютов с уже
существовавшими тестами расширения):

| Сьют | Покрывает |
|---|---|
| `sha256.test.ts` | свой SHA-256/HMAC против `node:crypto`, границы блоков, surrogate pairs |
| `canonical.test.ts` | канонизация JSON, стабильность `bundleId`, `remapUid`, `saltFingerprint` |
| `text.test.ts` | cp1251, mojibake, `_`, padding, детектор смеси алфавитов |
| `pn-codes.test.ts` | PN-компоненты, CodeSequence тройкой |
| `xray.test.ts` | три уровня провенанса, `unknowns`, «нет дублей ключей», «факт ≠ unknown» |
| `render.test.ts` | VOI/rescale/MONOCHROME1/перцентиль, ресемплинг, структура PNG |
| `bundle.test.ts` | сборка, детерминизм, валидатор (8 негативных кейсов), анонимизация |
| `prompt.test.ts` | разделение фактов и предположений, text-only, лимит картинок |
| `eval.test.ts` | парсер ответов (4 формата), валидатор формы, слияние частей, пробы, метрики, пороги |
| `annotations-collimation.test.ts` | геометрия patient→pixel→render, `buildAnnotationSet`, детектор коллимации |
| `collimation.step.test.ts` | коллимация только по резкому перепаду, градиент не считается маской |
| `codecs.test.ts` | классификация синтаксисов, разбор инкапсуляции, RLE, контракт загрузчика |
| `frameSelection.test.ts` | выбор по расстоянию/количеству, `subset` в валидаторе, фильтрация `images[]` |
| `sr.test.ts` | Comprehensive SR, UTF-8, детерминизм UID, пустой отчёт |
| `zip.test.ts` | запись/чтение архива, unicode-имена, детерминизм |
| `presets.test.ts` | полнота и форма пресетов окон |

Плюс `extensions/default/src/utils/inferModalityRoute.test.ts` — 8 тестов
маршрутизации, включая «КТ со scout-снимком не уходит в режим рентгена».

---

## 3. Что осталось (не «шаги плана», а проверки и долги)

| Что | Почему не сделано | Как закрыть |
|---|---|---|
| Живой прогон `yarn dev` | сборка занимает минуты, в этой сессии не запускалась | открыть CR → режим `xray`, проверить две проекции, пресеты, панель |
| Playwright `tests/XRayHarness.spec.ts` | требует поднятого сервера на 3335 | `npx playwright test tests/XRayHarness.spec.ts` |
| `MeasurementService` → `AnnotationSet` | слой данных готов, вызов сервиса — одна функция | добавить в `AiHarnessService.collectAnnotations()` |
| Цветные изображения | сводятся к яркости | отдельная ветка, если понадобится |
| `dcmjs` charset в sequence | ограничение библиотеки, не файла | ждать/патчить `dcmjs`, для скоринга авторитетен `report.json` |

## 4. Журнал шагов (что и как сделано)

Все шаги закрыты; раздел сохранён как запись решений — по нему видно, почему
код выглядит именно так. Каждый шаг был самодостаточен и проверялся отдельно.

### Шаг 2. Скоринг ответов (§12.2 плана) — выполнен

Сделано: `eval/report.ts`, `eval/probes.ts`, `eval/scoreReport.ts`,
`tools/xray-harness/eval/score.ts`, `tools/xray-harness/eval/golden.ts`,
`__golden__/cases.json` (5 кейсов). Подробности — §2.6.

```bash
npm run harness:score -- --bundle <dir> [--report <file|dir>] \
  [--expected expected.json] [--baseline <dir>] [--json] [--markdown out.md] [--init-report]
npm run harness:golden           # 5 кейсов, exit 1 при регрессии
npm run harness:golden -- --update   # перезаписать записанные хеши (осознанно)
```

**Критерий выполнен:** на golden-папке команда выдаёт отчёт с метриками,
падает при подмене `bundleId`/PNG/манифеста и не делает сетевых вызовов
(проверено: подмена `bundleId` → exit 1; дописанный байт в PNG → «manifest
does not match»).

### Шаг 3. Аннотации как данные (§8.1) — выполнено (слой данных)

- `harness/annotations/geometry.ts` — цепочка `patient mm → DICOM pixel → rendered
  pixel`: `PixelSpacing` не 1 мм и часто не квадратный, а PNG уменьшен, поэтому
  каждый шаг считается явно.
- `harness/annotations/fromMeasurements.ts` — `MeasurementInput` →
  `AnnotationMeasurement` (`pointsWorld` + `pointsPixels` + `transformedTo`),
  плюс адаптер `fromViewerMeasurement` для объекта OHIF.
- Если плоскость неизвестна или точка вне кадра — измерение остаётся в patient
  space и попадает в `skipped` с причиной. Обрезать координаты нельзя: рамка
  окажется на другой анатомии.

**Осталось:** подключить `MeasurementService` в `AiHarnessService` (одна функция,
сервис уже инжектится).

### Шаг 4. Сервис и панель экспорта (§13, PR 3/5) — выполнено

- `extensions/ai/src/services/AiHarnessService.ts` + `REGISTRATION`, регистрация
  в `extensions/ai/src/index.ts` через `preRegistration`.
- `buildBundle({ studyUID?, profileId?, frameSelection?, includeImages? })`,
  `exportBundle()`, `getCapabilities()`.
- Пиксели берутся из Cornerstone-кэша (`cache.getImage` /
  `imageLoader.loadAndCacheImage`), теги — из `DicomMetadataStore`; своего чтения
  DICOM в браузере нет.
- Сервис импортирует модули по отдельности, а не через `harness/index`, чтобы
  `dcmjs` (словарь на 5000 тегов) не попал в бандл вьюера.
- Панель `panels/xray/XrayHarnessPanel.tsx`: выбор профиля, режим кадров для
  КТ/МРТ, «Собрать пакет», «Копировать промпт», «Скачать пакет», показ facts /
  assumptions / unknowns до экспорта. Сети нет.

### Шаг 5. Коллимация и маркеры (§5.3) — выполнено

- `harness/render/collimation.ts`: полосы считаются по средним строк/столбцов,
  с тремя защитами — не более 25% измерения, минимум 3 px, и содержимое внутри
  рамки должно быть заметно светлее полос. Иначе полностью засвеченный снимок
  объявлял бы коллимацией весь кадр.
- `detectCollimation` подключён в `renderStudyImages`: `collimationMaskApplied` и
  прямоугольник в источниковых пикселях.
- `burnedInLabels` извлекаются из `ImageComments` / `SeriesDescription` /
  `ProtocolName`.

### Шаг 6. Сжатые transfer syntax — выполнено

- `harness/io/codecs.ts`: JPEG baseline, JPEG 2000, JPEG-LS через
  `@cornerstonejs/codec-*` (WASM, загружается лениво и только при необходимости),
  RLE — своя реализация.
- `readDicomAsync()` в `io/dicom.ts`; pipeline CLI теперь использует его.
- Разбор инкапсулированного потока учитывает Basic Offset Table и пустую таблицу.
- Цветные JPEG сводятся к яркости (BT.601): рендерер и модель видят один канал.

**Проверено:** `jpeg/cr_jpeg_chest.dcm` из фикстур декодируется и даёт 1
изображение (было 0 до шага).

### Шаг 7. Режим `modes/xray` и пресеты окон — выполнено

- `modes/xray/` (routeName `xray`, `modalityProfile: 'xray'`,
  `modeModalities: ['CR','DX','XA','RF','PX']`, свой тулбар без объёмных
  инструментов), `.webpack/*`, регистрация в `platform/app/pluginConfig.json`.
- `inferModalityRoute` → `xray` для `CR|DX|XA|RF|PX`; тест на 5 кейсов в
  `extensions/default/src/utils/inferModalityRoute.test.ts`.
- Пресеты `CR/DX/PX/XA/RF/MG` в
  `extensions/cornerstone/src/customizations/xrayWindowLevelPresets.ts`.
- HP `xrayTwoViews` (две проекции рядом, матчинг по модальности, а не по
  `ViewPosition`, которого часто нет).

**Не проверено:** реальный запуск `yarn dev` — сборка приложения не запускалась
(долгая), проверены синтаксис и юнит-тесты. Это первый пункт для ручной проверки.

### Шаг 8. SR-файл рядом с пакетом (§8.2) — выполнено

- `harness/report/toSr.ts` — Comprehensive SR (`.88.33`), UTF-8
  (`SpecificCharacterSet = ISO_IR 192`), evidence из серий, детерминированные
  UID от `bundleId`.
- `--sr` в CLI пишет `report.dcm` в папку пакета.
- Известное ограничение `dcmjs`: при чтении он не применяет charset внутри
  sequence items, поэтому в OHIF 3.14 кириллица в `TextValue` выглядит как
  mojibake. Байты на диске корректны; для скоринга авторитетным остаётся
  `report.json`.

### Шаг 9. КТ/МРТ: выбор срезов (§4.1) — выполнено

- `harness/bundle/frameSelection.ts`: `spacing` (по
  `ImagePositionPatient`) и `sequential` (по количеству), последний срез
  сохраняется всегда, короткие серии (<4) не режутся.
- `scope.frameSelection = 'subset'` + `selectionPolicy` (какие UID, почему);
  валидатор проверяет, что перечисленные UID есть в пакете.
- `buildBundle` фильтрует `images[]` по выбранным инстансам, промпт пишет
  предупреждение «показано подмножество».
- CLI: `--frame-spacing <mm>` / `--frame-max <n>`.

### Шаг 10. Golden-набор, E2E, документация — выполнено

- `extensions/ai/src/harness/__golden__/cases.json` + `tools/xray-harness/eval/golden.ts`.
- `tests/XRayHarness.spec.ts` (Playwright) — панель, сборка пакета, скачивание zip.
- `platform/docs/docs/platform/xray-harness.md` — страница документации.
- Golden-часть работает в CI без браузера; Playwright-спека требует поднятого
  `yarn dev` на 3335 и не запускалась в этой сессии.

## 4а. Как этим пользоваться на практике (цикл эксперимента)

```
1. экспорт:      npm run harness:export -- --in <папка с dcm> --out out/
2. шаблон:       npm run harness:score -- --bundle out/<id> --init-report
3. модель:       отправить prompt.txt + img_*.png в любую модель,
                 ответ положить как out/<id>/report.json
4. проверка:     npm run harness:score -- --bundle out/<id>
5. сравнение:    npm run harness:score -- --bundle out/<id> --baseline out_prev/<id>
```

Что смотреть в отчёте:

- `unknownRespect < 1` — модель дописала то, чего в DICOM нет. Это самый
  опасный класс ошибок, и он виден сразу.
- `factPrecision < 1` — модель сослалась на несуществующий ключ или выдала
  `heuristic` за факт.
- `accuracy < 1` — расхождение проекции/латеральности/зоны с `expected.json`.
- `reproducible: no` — пакет на диске изменился (или `--baseline` от другого
  исследования).

Для CI: `npm run harness:score -- --bundle <dir> --json --markdown report.md`
и смотреть на код возврата (0/1). Сети команда не требует, поэтому подходит для
любого пайплайна.

## 5. Порядок и зависимости

```
Шаг 2 (скоринг)      ✔ выполнен
Шаг 3 (аннотации)    ✔ слой данных; осталось подключить MeasurementService
Шаг 4 (сервис+панель)✔ выполнен
Шаг 5 (коллимация)   ✔ выполнен
Шаг 6 (кодеки)       ✔ выполнен (JPEG/JPEG2000/JPEG-LS/RLE)
Шаг 7 (режим xray)   ✔ выполнен; ручной запуск yarn dev не проводился
Шаг 8 (SR)           ✔ выполнен (--sr)
Шаг 9 (КТ/МРТ)       ✔ выполнен (--frame-spacing / --frame-max)
Шаг 10 (E2E+доки)    ✔ golden и документация; Playwright-спека не запускалась
```

Все шаги плана закрыты кодом. Что осталось — не «шаги», а проверки на живом
вьюере:

1. `yarn dev` → открыть CR/DX → режим `xray`, две проекции рядом, пресеты окон.
2. Панель «Экспорт для модели» → собрать пакет → скачать zip.
3. Подключить `MeasurementService` к `AiHarnessService` (одна функция).
4. `npx playwright test tests/XRayHarness.spec.ts` при поднятом сервере.

---

## 6. Риски, которые стоит проверить на реальных данных

| Риск | Как проверить |
|---|---|
| Декодер `dcmjs` спотыкается на нестандартных файлах | прогнать папку из своего PACS, смотреть `skipped`/`unreadable` в отчёте |
| Перцентильное окно расходится с тем, что показывает вьюпорт | сравнить `img_01.png` с `pixels-exact`-рендером cornerstone на тех же файлах |
| Разные PACS отдают кириллицу по-разному | `--verbose` + проверка `??` и `Ð` в `study.description` |
| `remap` UID ломает сверку с PACS | `--uids keep` для локальной сверки, `saltFingerprint` в пакете |
| Модель игнорирует `unknowns` | метрика `unknownRespect` из шага 2 |
| Один и тот же снимок рендерится по-разному в браузере и CLI | golden-тест на `pixels-exact` (шаг 10) |

---

## 7. Чек-лист приёмки

- [x] `bundle.json` проходит валидатор для всех читаемых исследований
- [x] `bundleId` совпадает между двумя независимыми запусками
- [x] PNG байт-идентичны между запусками
- [x] с `--now` весь архив (bundle.json, PNG, report.dcm, manifest) побайтово идентичен
- [x] `manifest.sha256` сходится с содержимым файлов
- [x] в пакете все серии и все кадры либо явный `scope.frameSelection = 'subset'`
      с `selectionPolicy`
- [x] `facts` покрывают модальность, проекцию, зону, латеральность, геометрию,
      VOI — либо есть `Unknown`
- [x] промпт L0+L1 укладывается в бюджет `conservative-1568` (≈900–1450 токенов
      на исследование)
- [x] `facts` и `unknowns` не пересекаются, `heuristic` помечен и не выдаётся за факт
- [x] PHI вычищен: ФИО/ID/учреждение пусты, private-теги удалены, UID `2.25.*`
- [x] burned-in исследование не экспортируется без явного override
- [x] скоринг ответов: 4 метрики + пороги + `--json`/`--markdown`, без сети
- [x] golden-гейт: 5 кейсов, `bundleId` и sha256 каждого PNG сравниваются с записанными
- [x] 262 теста зелёные (254 + 8)
- [x] `tsc --strict` по харнессу без ошибок, prettier по новым файлам чистый

---

## 8. Справочник

### Команды

```bash
npm run harness:fixtures -- <dir>        # синтетические DICOM
npm run harness:export -- --in <d> --out <d> [флаги]
npm run harness:profiles                 # список профилей
npm run harness:test                     # тесты харнесса
```

### Формат ответа модели (`report.json`)

```json
{
  "region": "Rо ОГК (обзорная прямая):",
  "paragraphs": ["..."],
  "conclusion": "ЗАКЛЮЧЕНИЕ: ...",
  "findings": [
    {
      "statement": "Грудная клетка, прямая проекция",
      "factKeys": ["series.1.viewPosition"],
      "confidence": "high",
      "basedOn": "tag"
    }
  ],
  "limitations": ["нет латеральной проекции"]
}
```

### Что считается ошибкой харнесса, а не модели

- `bundle.json` не проходит `validateBundle()`;
- два прогона на одних файлах дают разные `bundleId` при той же соли;
- PNG не совпадает с golden при `pixels-exact`;
- в пакете остались ФИО/ID/оригинальные UID;
- `unknowns` и `facts` пересекаются по ключу.
