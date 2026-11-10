import type { StudyContextBundle, Fact } from '../schema/bundle';
import type { ModelProfile } from '../schema/modelProfile';
import { BUNDLE_SCHEMA_VERSION } from '../schema/bundle';

/**
 * Turns a bundle into a request that can be pasted into any model.
 *
 * The compiler knows nothing about a concrete model: limits come from
 * `ModelProfile`, and every statement about the image comes from the bundle,
 * not from this file. Two rules shape the text:
 * - facts and unknowns are separated explicitly, so the model can tell
 *   "tag says AP" from "we could not find the projection";
 * - the answer is requested as JSON in the shape the report sheet consumes,
 *   which is what makes automatic scoring possible.
 */

export type PromptTask = 'describe' | 'structured-report';
export type PromptLanguage = 'ru' | 'en';

export interface PromptInput {
  bundle: StudyContextBundle;
  task?: PromptTask;
  language?: PromptLanguage;
  model: ModelProfile;
  /** Do not split into several parts even if the profile allows one image. */
  allowImageParts?: boolean;
}

export interface CompiledPrompt {
  modelProfileId: string;
  task: PromptTask;
  language: PromptLanguage;
  system: string;
  user: string;
  imageRefs: Array<{
    renderId: string;
    file: string;
    sha256: string;
    role: 'primary' | 'comparison';
  }>;
  includedLevels: Array<'L0' | 'L1'>;
  truncated: string[];
  estimatedTokens: number;
  bundleId: string;
  schemaVersion: string;
}

const SYSTEM_RU = `Ты — ассистент рентгенолога. Тебе дан пакет данных исследования (JSON-контекст) и изображения.
Правила, которые нельзя нарушать:
1. Используй только сведения из контекста и с того, что видно на изображении. Не додумывай отсутствующие данные.
2. Если в разделе "unknowns" указан ключ — значит, этого значения в DICOM нет. Не подставляй его. При необходимости напиши, что данных нет.
3. Факты с source "tag" или "derived" можно утверждать прямо. Факт с source "heuristic" — это предположение: помечай его как предположение.
4. Ссылайся на источник факта (например, "(0018,5101)"), когда утверждаешь проекцию, латеральность или зону.
5. Не описывай затемнение по краям снимка как находку, если в манифесте изображения указано collimationMaskApplied.
6. Отвечай JSON по схеме из задания. Без текста вне JSON.`;

const SYSTEM_EN = `You are a radiology assistant. You receive a study context bundle (JSON) and the images.
Rules that must not be broken:
1. Use only the context and what is visible on the image. Do not invent missing values.
2. If a key is listed under "unknowns", the value is absent from DICOM. Do not fill it in; say the data is unavailable if needed.
3. Facts with source "tag" or "derived" may be stated plainly. A fact with source "heuristic" is an assumption and must be marked as such.
4. Cite the source of a fact (e.g. "(0018,5101)") when stating projection, laterality or body part.
5. Do not report dark bands at the image edges as findings when the image manifest says collimationMaskApplied.
6. Answer with JSON matching the schema in the task. No text outside the JSON.`;

const ANSWER_SCHEMA_RU = `Схема ответа:
{
  "region": "зона исследования, как в листе описания",
  "paragraphs": ["абзацы описания"],
  "conclusion": "заключение",
  "findings": [
    {
      "statement": "утверждение",
      "factKeys": ["ключи facts, на которые опирается утверждение"],
      "confidence": "high | medium | low",
      "basedOn": "tag | derived | heuristic | image"
    }
  ],
  "limitations": ["чего не хватает для уверенного ответа"]
}`;

const ANSWER_SCHEMA_EN = `Answer schema:
{
  "region": "study region, as in the report sheet",
  "paragraphs": ["description paragraphs"],
  "conclusion": "conclusion",
  "findings": [
    {
      "statement": "statement",
      "factKeys": ["fact keys the statement relies on"],
      "confidence": "high | medium | low",
      "basedOn": "tag | derived | heuristic | image"
    }
  ],
  "limitations": ["what is missing for a confident answer"]
}`;

export function compilePrompt(input: PromptInput): CompiledPrompt {
  const bundle = input.bundle;
  const model = input.model;
  const language = input.language ?? 'ru';
  const task = input.task ?? 'structured-report';
  const truncated: string[] = [];

  const images = model.supportsImages
    ? bundle.images.slice(0, Math.max(1, model.maxImagesPerRequest))
    : [];

  if (model.supportsImages && bundle.images.length > images.length) {
    truncated.push(
      `images: ${images.length} of ${bundle.images.length} (profile limit ${model.maxImagesPerRequest})`
    );
  }

  if (!model.supportsImages) {
    truncated.push('images: none (profile is text-only)');
  }

  const lines: string[] = bundleContextLines(bundle, images, language);

  lines.push('');
  lines.push(language === 'ru' ? '# Задание' : '# Task');
  lines.push(
    language === 'ru'
      ? 'Опиши исследование по схеме ниже. Если чего-то не хватает — перечисли это в limitations.'
      : 'Describe the study according to the schema below. If something is missing, list it in limitations.'
  );
  lines.push('');
  lines.push(language === 'ru' ? ANSWER_SCHEMA_RU : ANSWER_SCHEMA_EN);

  const user = lines.join('\n');
  const system = language === 'ru' ? SYSTEM_RU : SYSTEM_EN;

  const compiled: CompiledPrompt = {
    modelProfileId: model.id,
    task,
    language,
    system,
    user,
    imageRefs: images.map(image => ({
      renderId: image.renderId,
      file: image.file,
      sha256: image.sha256,
      role: 'primary' as const,
    })),
    includedLevels: ['L0', 'L1'],
    truncated,
    estimatedTokens: estimateTokens(system) + estimateTokens(user),
    bundleId: bundle.bundleId,
    schemaVersion: BUNDLE_SCHEMA_VERSION,
  };

  return compiled;
}

/**
 * One-file text form: exactly what a person would paste into a chat window.
 * The image list is kept as a comment so the reader knows which files to attach.
 */
export function renderPromptText(compiled: CompiledPrompt): string {
  const parts = [`[system]\n${compiled.system}`, `[user]\n${compiled.user}`];

  if (compiled.imageRefs.length) {
    parts.push(
      `[images]\n${compiled.imageRefs
        .map(ref => `${ref.renderId}: ${ref.file} (sha256 ${ref.sha256.slice(0, 12)}…)`)
        .join('\n')}`
    );
  }

  parts.push(
    `[meta]\nprofile=${compiled.modelProfileId} task=${compiled.task} language=${compiled.language} ` +
      `estimatedTokens=${compiled.estimatedTokens} bundle=${compiled.bundleId}`
  );

  return parts.join('\n\n');
}

/**
 * The study section of every prompt: what the model is told about the case.
 *
 * Shared by the structured-report prompt and the free-form chat prompt so a
 * fact, a projection or a collimation note cannot mean one thing in one place and
 * something else in the other. The chat adds its own task line on top; it never
 * re-derives the context.
 */
export function bundleContextLines(
  bundle: StudyContextBundle,
  images: StudyContextBundle['images'],
  language: PromptLanguage
): string[] {
  const lines: string[] = [];

  lines.push(language === 'ru' ? '# Исследование' : '# Study');
  lines.push(...studyLines(bundle, language));

  if (bundle.scope.frameSelection === 'subset' && bundle.scope.selectionPolicy) {
    const policy = bundle.scope.selectionPolicy;
    const total = bundle.series.reduce((sum, series) => sum + series.frameCount, 0);

    lines.push('');
    lines.push(
      language === 'ru'
        ? `ВНИМАНИЕ: показано подмножество кадров (${policy.selectedSopInstanceUIDs.length} из серии), ` +
            `отбор: ${policy.kind}. Не описывай не показанные срезы как отсутствующие или нормальные.`
        : `NOTE: only a subset of frames is included (${policy.selectedSopInstanceUIDs.length} per study), ` +
            `selection: ${policy.kind}. Do not describe the missing slices as absent or normal.`
    );
    if (total) {
      lines.push(`frames in bundle: ${total}`);
    }
  }

  lines.push('');
  lines.push(language === 'ru' ? '# Серии' : '# Series');
  bundle.series.forEach((series, index) => {
    lines.push(...seriesLines(series, index + 1, language));
  });

  lines.push('');
  lines.push(language === 'ru' ? '# Изображения' : '# Images');
  if (images.length === 0) {
    lines.push(language === 'ru' ? 'Изображения не приложены.' : 'No images attached.');
  } else {
    images.forEach(image => {
      lines.push(
        `- ${image.renderId}: ${image.width}x${image.height}, ${image.rendering.polarity}, ` +
          `VOI ${image.rendering.voi.windowCenter}/${image.rendering.voi.windowWidth} ` +
          `(${image.rendering.voi.origin}), ` +
          (language === 'ru'
            ? `инверсия: ${image.rendering.invertedForDisplay ? 'да' : 'нет'}`
            : `inverted: ${image.rendering.invertedForDisplay ? 'yes' : 'no'}`)
      );
    });
  }

  lines.push('');
  lines.push(
    language === 'ru' ? '# Факты (source: tag | derived)' : '# Facts (source: tag | derived)'
  );
  const solidFacts = bundle.facts.filter(fact => fact.source !== 'heuristic');
  lines.push(...factLines(solidFacts, language));

  const heuristicFacts = bundle.facts.filter(fact => fact.source === 'heuristic');
  if (heuristicFacts.length) {
    lines.push('');
    lines.push(
      language === 'ru'
        ? '# Предположения (source: heuristic, нельзя утверждать как факт)'
        : '# Assumptions (source: heuristic, must not be stated as fact)'
    );
    lines.push(...factLines(heuristicFacts, language));
  }

  if (bundle.unknowns.length) {
    lines.push('');
    lines.push(
      language === 'ru' ? '# Неизвестно (заполнять запрещено)' : '# Unknown (do not fill in)'
    );
    bundle.unknowns.forEach(unknown => {
      lines.push(
        `- ${unknown.key}: ${unknown.reason}` +
          (unknown.attemptedFrom?.length
            ? language === 'ru'
              ? `; пробовали: ${unknown.attemptedFrom.join(', ')}`
              : `; tried: ${unknown.attemptedFrom.join(', ')}`
            : '')
      );
    });
  }

  return lines;
}

function studyLines(bundle: StudyContextBundle, language: PromptLanguage): string[] {
  const study = bundle.study;
  const lines = [
    `studyInstanceUID: ${study.studyInstanceUID}`,
    study.modalities.length > 1
      ? `${language === 'ru' ? 'модальности' : 'modalities'}: ${study.modalities.join(', ')}`
      : `${language === 'ru' ? 'модальность' : 'modality'}: ${study.modality}`,
    `${language === 'ru' ? 'серий' : 'series'}: ${study.seriesCount}, ${language === 'ru' ? 'снимков' : 'instances'}: ${study.instanceCount}`,
  ];

  if (study.studyDate) {
    lines.push(`${language === 'ru' ? 'дата' : 'date'}: ${study.studyDate}`);
  }
  if (study.description) {
    lines.push(`${language === 'ru' ? 'описание' : 'description'}: ${study.description}`);
  }
  if (study.patient?.sex) {
    lines.push(`${language === 'ru' ? 'пол' : 'sex'}: ${study.patient.sex}`);
  }
  if (study.patient?.birthDate) {
    lines.push(`${language === 'ru' ? 'дата рождения' : 'birthDate'}: ${study.patient.birthDate}`);
  }
  if (study.equipment.manufacturer || study.equipment.model) {
    lines.push(
      `${language === 'ru' ? 'аппарат' : 'equipment'}: ${[
        study.equipment.manufacturer,
        study.equipment.model,
      ]
        .filter(Boolean)
        .join(' ')}`
    );
  }

  return lines;
}

function seriesLines(
  series: StudyContextBundle['series'][number],
  index: number,
  language: PromptLanguage
): string[] {
  const ru = language === 'ru';
  const lines: string[] = [];

  lines.push(
    `## ${index}. ${series.modality}${series.seriesNumber ? ` #${series.seriesNumber}` : ''}`
  );
  if (series.description) {
    lines.push(`${ru ? 'описание серии' : 'series description'}: ${series.description}`);
  }
  if (series.viewPosition) {
    lines.push(`${ru ? 'проекция' : 'projection'}: ${series.viewPosition}`);
  }
  if (series.bodyPart) {
    lines.push(`${ru ? 'зона' : 'body part'}: ${series.bodyPart}`);
  }
  if (series.laterality) {
    lines.push(`${ru ? 'сторона' : 'laterality'}: ${series.laterality}`);
  }
  if (series.presentation.presentationIntentType) {
    lines.push(
      `${ru ? 'тип изображения' : 'presentation intent'}: ${series.presentation.presentationIntentType}`
    );
  }
  if (series.geometry.rows && series.geometry.columns) {
    lines.push(`${ru ? 'размер' : 'size'}: ${series.geometry.columns}x${series.geometry.rows}`);
  }
  if (series.geometry.pixelSpacingMm) {
    lines.push(
      `${ru ? 'пиксель' : 'pixel spacing'}: ${series.geometry.pixelSpacingMm.join(' x ')} mm`
    );
  }
  if (series.acquisition.kvp) {
    lines.push(`kVp: ${series.acquisition.kvp}`);
  }
  if (series.acquisition.exposureMas !== undefined) {
    lines.push(`mAs: ${series.acquisition.exposureMas}`);
  }
  lines.push(`${ru ? 'кадров' : 'frames'}: ${series.frameCount}`);

  return lines;
}

function factLines(facts: Fact[], language: PromptLanguage): string[] {
  return facts.map(fact => {
    // `from` already carries the `derived:` prefix; avoid "derived: derived:".
    const origin = fact.from.replace(/^(derived|heuristic):/, '');
    const source = fact.tagPath ? `${fact.from} ${fact.tagPath}` : origin;
    const confidence =
      fact.source === 'heuristic' && typeof fact.confidence === 'number'
        ? ` (confidence ${fact.confidence.toFixed(2)})`
        : '';

    return `- ${fact.key} = ${String(fact.value)} [${fact.source}: ${source}]${confidence}`;
  });
}

/**
 * Character-class weighted token estimate. A Cyrillic character costs roughly
 * twice as many tokens as a Latin one for common BPE vocabularies, so the
 * naive `length / 4` would undercount a Russian report by a factor of two.
 */
export function estimateTokens(text: string): number {
  let weight = 0;

  for (const char of text) {
    if (/[\u0400-\u04FF]/.test(char)) {
      weight += 0.5;
    } else if (/[A-Za-z0-9]/.test(char)) {
      weight += 0.25;
    } else if (char === '\n') {
      weight += 0.25;
    } else {
      weight += 0.15;
    }
  }

  return Math.max(1, Math.ceil(weight));
}
