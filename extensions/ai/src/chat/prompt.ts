import { bundleContextLines, estimateTokens } from '../harness/prompt/compilePrompt';
import type { StudyContextBundle } from '../harness/schema/bundle';
import type { ChatProvider } from './types';

/**
 * The chat's system prompt and per-turn context.
 *
 * Same rules as the report prompt — no invented values, unknowns stay unknown,
 * heuristics are flagged as assumptions — but the task is a free-form question
 * instead of a JSON schema. The study context is appended once to the system
 * prompt, not to every turn: repeating a whole bundle for each message would
 * multiply the cost of a conversation by its length.
 */

export type ChatLanguage = 'ru' | 'en';

export interface ChatPromptInput {
  bundle?: StudyContextBundle;
  provider: ChatProvider;
  language?: ChatLanguage;
  /** Images actually attached this turn; they define what the model may describe. */
  imageCount: number;
  /** True when the study has series the profile could not send. */
  framesTruncated?: boolean;
}

const CHAT_SYSTEM_RU = `Ты — ассистент рентгенолога внутри просмотрщика DICOM. Тебе доступны контекст исследования и, если приложены, изображения.
Правила:
1. Отвечай на вопрос пользователя по существу, а не по шаблону. Если вопрос про конкретную находку — говори о ней, а не описывай всё исследование.
2. Используй только контекст и то, что видно на приложенных изображениях. Не додумывай отсутствующие данные.
3. Всё, что перечислено в разделе "Неизвестно", в DICOM отсутствует. Не подставляй такие значения; если без них ответ невозможен — так и скажи.
4. Факты с source "tag" или "derived" можно утверждать прямо; факт с source "heuristic" — это предположение, помечай его как предположение.
5. Если изображения не приложены — не описывай снимок, опирайся только на текстовый контекст и скажи об этом.
6. Не выдавай заключение за диагноз: это описание и помощь в чтении, окончательное решение за врачом.
7. Отвечай кратко и структурированно; объём — по вопросу, без воды.`;

const CHAT_SYSTEM_EN = `You are a radiology assistant inside a DICOM viewer. You have the study context and, when attached, the images.
Rules:
1. Answer the user's question directly, not with a template. If the question is about one finding, discuss that finding, not the whole study.
2. Use only the context and what is visible on the attached images. Do not invent missing values.
3. Everything listed under "Unknown" is absent from DICOM. Do not fill it in; if the answer is impossible without it, say so.
4. Facts with source "tag" or "derived" may be stated plainly; a fact with source "heuristic" is an assumption and must be marked as such.
5. If no images are attached, do not describe the image; rely on the text context only and say so.
6. Do not present the report as a diagnosis: this is description and reading support, the final decision belongs to the physician.
7. Be concise and structured; length should match the question.`;

export interface CompiledChatPrompt {
  system: string;
  estimatedTokens: number;
  bundleId?: string;
  /** Notes shown under the answer: missing pixels, truncation, text-only model. */
  warnings: string[];
}

export function compileChatPrompt(input: ChatPromptInput): CompiledChatPrompt {
  const { bundle, provider, imageCount } = input;
  const language = input.language ?? 'ru';
  const ru = language === 'ru';
  const warnings: string[] = [];

  const parts: string[] = [ru ? CHAT_SYSTEM_RU : CHAT_SYSTEM_EN];

  if (bundle) {
    // `bundle.images` describes everything the study *could* send; the images
    // section must describe what was actually attached this turn, so the model is
    // told "no images" instead of reading a manifest of images it cannot see.
    const visibleImages = imageCount > 0 ? bundle.images.slice(0, imageCount) : [];

    parts.push(bundleContextLines(bundle, visibleImages, language).join('\n'));

    if (!provider.supportsImages) {
      warnings.push(
        ru
          ? 'Модель работает только с текстом: снимки не отправлены.'
          : 'Text-only model: no images were sent.'
      );
    } else if (imageCount === 0) {
      warnings.push(
        ru
          ? 'Нет декодированных пикселей: отправлен только текстовый контекст.'
          : 'No decoded pixels: only the text context was sent.'
      );
    } else if (bundle.images.length > imageCount) {
      warnings.push(
        ru
          ? `Отправлено ${imageCount} из ${bundle.images.length} изображений.`
          : `Sent ${imageCount} of ${bundle.images.length} images.`
      );
    }
  } else {
    parts.push(
      ru
        ? '# Исследование\nКонтекст не собран: исследование не открыто.'
        : '# Study\nNo context: no study is open.'
    );
    warnings.push(
      ru
        ? 'Контекст исследования недоступен — открывается ли исследование?'
        : 'Study context is unavailable — is a study open?'
    );
  }

  const system = parts.join('\n\n');

  return {
    system,
    estimatedTokens: estimateTokens(system),
    bundleId: bundle?.bundleId,
    warnings,
  };
}

/**
 * Questions a reader asks most often, used as one-click starters.
 *
 * They are phrased as questions rather than commands so the answer stays tied to
 * what the user actually wants to know.
 */
export const CHAT_STARTER_QUESTIONS: Array<{ id: string; ru: string; en: string }> = [
  { id: 'describe', ru: 'Опиши исследование по этому снимку', en: 'Describe this study' },
  { id: 'findings', ru: 'Есть ли на снимке патологические изменения?', en: 'Are there any abnormal findings?' },
  { id: 'quality', ru: 'Оцени качество укладки и снимка', en: 'Assess positioning and image quality' },
  { id: 'compare', ru: 'Сравни серии между собой', en: 'Compare the series' },
];
