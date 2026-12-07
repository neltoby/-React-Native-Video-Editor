export { adjustTrim, finishTrim, initialTrimRange, isLocalClipUri, type EditedClip, type TrimExporter, type TrimRange, type TrimRequest } from './trimSession';
export { openEmbeddedEditor, type EditorDriver, type EditorRequest } from './editorSession';
export { applyTimelineEdit, compileClipTimeline, createTrimProject, saveEditProject, loadEditProject, resolveSavedTrim, type EditProject, type EditProjectStore, type TimelineEdit } from './editProject';
export { buildMediaRenderPlan, type MediaRenderPlan, type SoundAsset, type SoundClip, type VisualAsset } from './mediaTimeline';
