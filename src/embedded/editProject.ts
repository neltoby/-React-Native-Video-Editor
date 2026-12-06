import { initialTrimRange, isLocalClipUri, type TrimRange } from './trimSession';

/** Portable persisted state. Paths are resolved separately by the app's private media store. */
export type EditProject = {
  version: 1;
  id: string;
  updatedAtMs: number;
  clips: Array<{ assetId: string; sourceDurationMs: number; trim: TrimRange }>;
};

export interface EditProjectStore {
  read(id: string): Promise<string | null>;
  write(id: string, encoded: string): Promise<void>;
}

const maxSavedProjectBytes = 64 * 1024;
const token = /^[a-zA-Z0-9_-]{1,80}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && token.test(value);
}

function isTime(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && Number.isSafeInteger(value);
}

function validate(value: unknown): EditProject {
  if (!isRecord(value) || value.version !== 1 || !isId(value.id) || !isTime(value.updatedAtMs) ||
      !Array.isArray(value.clips) || value.clips.length < 1 || value.clips.length > 32) {
    throw new Error('This editor project is invalid or uses an unsupported version.');
  }
  const clips = value.clips.map((clip: unknown) => {
    if (!isRecord(clip) || !isId(clip.assetId) || !isTime(clip.sourceDurationMs) || !isRecord(clip.trim) ||
        !isTime(clip.trim.startMs) || !isTime(clip.trim.endMs) || clip.trim.startMs >= clip.trim.endMs ||
        clip.trim.endMs > clip.sourceDurationMs) throw new Error('This project has an invalid clip.');
    return { assetId: clip.assetId, sourceDurationMs: clip.sourceDurationMs, trim: { startMs: clip.trim.startMs, endMs: clip.trim.endMs } };
  });
  return { version: 1, id: value.id, updatedAtMs: value.updatedAtMs, clips };
}

export function createTrimProject(input: { id: string; assetId: string; sourceDurationMs: number; updatedAtMs: number; maxDurationMs?: number }): EditProject {
  return validate({ version: 1, id: input.id, updatedAtMs: input.updatedAtMs, clips: [{
    assetId: input.assetId, sourceDurationMs: input.sourceDurationMs,
    trim: initialTrimRange(input.sourceDurationMs, input.maxDurationMs),
  }] });
}

export async function saveEditProject(store: EditProjectStore, project: EditProject) {
  const normalized = validate(project);
  await store.write(normalized.id, JSON.stringify(normalized));
}

export async function loadEditProject(store: EditProjectStore, id: string): Promise<EditProject | null> {
  if (!isId(id)) throw new Error('Invalid editor project ID.');
  const encoded = await store.read(id);
  if (encoded === null) return null;
  if (encoded.length > maxSavedProjectBytes) throw new Error('This editor project is too large.');
  let value: unknown;
  try { value = JSON.parse(encoded); } catch { throw new Error('Could not read this editor project.'); }
  const project = validate(value);
  if (project.id !== id) throw new Error('The saved editor project does not match its ID.');
  return project;
}

/** Multi-clip projects are persistable, but the current renderer can only render one clip. */
export async function resolveSavedTrim(project: EditProject, getAssetUri: (assetId: string) => Promise<string | null>) {
  const validated = validate(project);
  if (validated.clips.length !== 1) throw new Error('This build does not support multi-clip editing.');
  const clip = validated.clips[0];
  const sourceUri = await getAssetUri(clip.assetId);
  if (!sourceUri || !isLocalClipUri(sourceUri)) throw new Error('The original video is no longer available.');
  return { sourceUri, durationMs: clip.sourceDurationMs, initialRange: clip.trim };
}
