import { buildStudioRenderPlan, type StudioMediaTimeline } from './studioMediaTimeline';

export function directStudioPreviewPlan(project: StudioMediaTimeline, supported: boolean, max: number, photoAudio = false) {
  if (!project.visuals.length) return undefined;
  const videos = project.visuals.every(clip => clip.kind === 'video');
  const photosWithAudio = photoAudio && project.sounds.length > 0 && project.visuals.every(clip => clip.kind === 'image');
  if (!(videos && supported) && !photosWithAudio) return undefined;
  try {
    const plan = buildStudioRenderPlan(project, max);
    return photosWithAudio && !plan.sounds.length ? undefined : JSON.stringify(plan);
  } catch {
    // The normal render path reports invalid edits using the existing error UI.
    return undefined;
  }
}
