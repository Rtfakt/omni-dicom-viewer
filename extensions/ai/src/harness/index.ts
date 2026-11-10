/**
 * Public surface of the X-ray harness.
 *
 * Everything is pure data + pure functions except `readDicom`, which wraps
 * `dcmjs`. The browser panel, the CLI and the tests use the same entry point, so
 * there is exactly one implementation of "what we tell a model about a study".
 */

export type {
  AnnotationSet,
  BundleScope,
  Fact,
  ImageManifest,
  ImageRendering,
  PrivacyReport,
  RawTagDump,
  SeriesDigest,
  StudyCard,
  StudyContextBundle,
  Unknown,
} from './schema/bundle';
export {
  BUNDLE_SCHEMA_VERSION,
  GENERATOR_NAME,
  GENERATOR_VERSION,
  emptyAnnotationSet,
} from './schema/bundle';

export type { RawInstance, RawPixelFrame } from './schema/rawInstance';

export type { ModelProfile } from './schema/modelProfile';
export {
  BUILT_IN_PROFILES,
  DEFAULT_MODEL_PROFILE_ID,
  listModelProfiles,
  normalizeProfile,
  registerModelProfiles,
  resolveModelProfile,
} from './schema/modelProfile';

export { validateBundle } from './schema/validate';
export type { ValidationResult } from './schema/validate';

export { canonicalJson, computeBundleId, remapUid, saltFingerprint } from './canonical';
export { hmacSha256, sha256Hex } from './crypto/sha256';

export { normalizeStudy, formatDicomDate, formatDicomTime } from './normalize/study';
export { createFactCollector } from './normalize/collector';
export {
  normalizeText,
  findScriptMix,
  hasScriptMix,
  repairWindows1251String,
} from './normalize/text';
export { parsePersonName, formatPersonName } from './normalize/pn';
export { normalizeCodeSequence } from './normalize/codes';
export {
  deriveSeriesFacts,
  guessBodyPart,
  guessViewPosition,
  matchBodyPart,
  normalizeBodyPart,
  normalizeViewPosition,
  toLaterality,
} from './normalize/xray';
export {
  anonymizeInstances,
  assertNoPhi,
  burnedInStatus,
  pseudonymizePatientId,
} from './normalize/anonymize';
export type { AnonymizeOptions, AnonymizeResult } from './normalize/anonymize';

export { renderGrayscale } from './render/voi';
export type { VoiOptions, VoiResult } from './render/voi';
export { downscaleAreaAverage, targetSize } from './render/resample';
export { encodePngGray8 } from './render/png';
export { renderStudyImages } from './render/renderStudy';
export type { RenderedImage, RenderStudyResult } from './render/renderStudy';
export { orientationFromImageOrientationPatient, detectBurnedInLabels } from './render/orientation';

export { buildBundle, buildRawDump, defaultScope } from './bundle/buildBundle';
export { createZip } from './bundle/zip';
export type { ZipEntry } from './bundle/zip';
export { selectFrames } from './bundle/frameSelection';
export type { SelectionKind, SelectionRequest, SelectionResult } from './bundle/frameSelection';
export type { BuildBundleInput } from './bundle/buildBundle';

export { compilePrompt, renderPromptText, estimateTokens } from './prompt/compilePrompt';
export type {
  CompiledPrompt,
  PromptInput,
  PromptLanguage,
  PromptTask,
} from './prompt/compilePrompt';

export { readDicom, readDicomAsync } from './io/dicom';

export { buildStructuredReport } from './report/toSr';
export type { SrOptions, SrResult } from './report/toSr';
export type { ReadDicomAsyncOptions, ReadDicomResult } from './io/dicom';

export {
  decodePixelData,
  decodeRle,
  isCompressedSyntax,
  TRANSFER_SYNTAX,
  UNCOMPRESSED_SYNTAXES,
  unwrapFragments,
} from './io/codecs';
export type { DecodeResult, DecodedFrame } from './io/codecs';

export { detectCollimation, cropToCollimation } from './render/collimation';
export type { CollimationRect, CollimationResult } from './render/collimation';

export {
  dicomPixelToRender,
  isInsideRender,
  isUsablePlane,
  planeFromTags,
  worldToDicomPixel,
  worldToRender,
} from './annotations/geometry';
export type { ImagePlane, PixelPoint, RenderTransform, Vec3 } from './annotations/geometry';

export { buildAnnotationSet, fromViewerMeasurement } from './annotations/fromMeasurements';
export type {
  AnnotationBuildResult,
  InstancePlaneInput,
  MeasurementInput,
  ViewerMeasurementLike,
} from './annotations/fromMeasurements';

export type { FindingBasis, FindingConfidence, ModelFinding, ModelReport } from './eval/report';
export { mergeReportParts, parseModelReport, reportText, validateModelReport } from './eval/report';
export type { ReportValidation } from './eval/report';

export { probeForKey, projectionProbe, lateralityProbe, bodyPartProbe } from './eval/probes';
export type { Probe, ProbeMatch } from './eval/probes';

export {
  DEFAULT_THRESHOLDS,
  formatScore,
  renderScoreMarkdown,
  scoreReports,
  toScoreJson,
} from './eval/scoreReport';
export type {
  BaselineSnapshot,
  ExpectedTruth,
  ManifestIntegrity,
  ScoreInput,
  ScoreResult,
  ScoreThresholds,
  ScoreViolation,
} from './eval/scoreReport';
