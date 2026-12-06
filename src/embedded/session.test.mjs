import assert from 'node:assert/strict';
import { test } from 'node:test';
const { adjustTrim, finishTrim, initialTrimRange, openEmbeddedEditor, applyTimelineEdit, compileClipTimeline, createTrimProject, saveEditProject, loadEditProject, resolveSavedTrim } = await import(process.env.EDITOR_TEST_ENTRY);

test('split, append, and reorder preserve the source and compile to an ordered timeline', () => {
  const original = createTrimProject({ id: 'draft001', assetId: 'a', sourceDurationMs: 4000, maxDurationMs: 3500, updatedAtMs: 0 });
  const split = applyTimelineEdit(original, { kind: 'split', clipIndex: 0, sourceTimeMs: 1000 }, 1);
  const appended = applyTimelineEdit(split, { kind: 'append', assetId: 'b', sourceDurationMs: 500 }, 2);
  const reordered = applyTimelineEdit(appended, { kind: 'move', clipIndex: 2, toClipIndex: 1 }, 3);
  const timeline = compileClipTimeline(reordered);
  assert.deepEqual(timeline.clips.map(({ assetId, trim, timelineStartMs, timelineEndMs }) => [assetId, trim.startMs, trim.endMs, timelineStartMs, timelineEndMs]), [
    ['a', 0, 1000, 0, 1000], ['b', 0, 500, 1000, 1500], ['a', 1000, 3500, 1500, 4000],
  ]);
  assert.equal(timeline.durationMs, 4000);
  assert.equal(original.clips.length, 1);
  assert.equal(compileClipTimeline(applyTimelineEdit(reordered, { kind: 'remove', clipIndex: 1 }, 4)).durationMs, 3500);
});

test('does not create empty clips, sparse orders, or empty projects', () => {
  const project = createTrimProject({ id: 'draft001', assetId: 'a', sourceDurationMs: 4000, updatedAtMs: 0 });
  assert.throws(() => applyTimelineEdit(project, { kind: 'split', clipIndex: 0, sourceTimeMs: 4000 }, 1), /inside/);
  assert.throws(() => applyTimelineEdit(project, { kind: 'move', clipIndex: 0, toClipIndex: 2 }, 1), /position/);
  assert.throws(() => applyTimelineEdit(project, { kind: 'remove', clipIndex: 0 }, 1), /at least one/);
});

test('saves projects by private asset ID and resumes precisely at the saved range', async () => {
  const values = new Map();
  const store = { read: async (id) => values.get(id) ?? null, write: async (id, value) => { values.set(id, value); } };
  const project = createTrimProject({ id: 'draft001', assetId: 'source001', sourceDurationMs: 4000, updatedAtMs: 50 });
  project.clips[0].trim = { startMs: 250, endMs: 3500 };
  await saveEditProject(store, project);
  assert.equal(values.get('draft001').includes('file://'), false);
  const resumed = await loadEditProject(store, 'draft001');
  assert.deepEqual(await resolveSavedTrim(resumed, async id => { assert.equal(id, 'source001'); return 'file:///private.mp4'; }), {
    sourceUri: 'file:///private.mp4', durationMs: 4000, initialRange: { startMs: 250, endMs: 3500 },
  });
  await assert.rejects(resolveSavedTrim(resumed, async () => null), /no longer available/);
});

test('rejects unsupported drafts, invalid source IDs and off-clip ranges instead of guessing', async () => {
  const read = (value) => ({ read: async () => JSON.stringify(value), write: async () => assert.fail() });
  const project = createTrimProject({ id: 'draft001', assetId: 'source001', sourceDurationMs: 4000, updatedAtMs: 0 });
  await assert.rejects(loadEditProject(read({ ...project, version: 2 }), project.id), /unsupported/);
  await assert.rejects(loadEditProject(read(project), '../draft001'), /Invalid editor project ID/);
  await assert.rejects(loadEditProject(read(project), 'another-draft'), /does not match/);
  await assert.rejects(loadEditProject(read({ ...project, clips: [{ ...project.clips[0], assetId: 'https://example.invalid/token' }] }), project.id), /invalid clip/);
  await assert.rejects(loadEditProject(read({ ...project, clips: [{ ...project.clips[0], trim: { startMs: 20, endMs: 4001 } }] }), project.id), /invalid clip/);
  await assert.rejects(resolveSavedTrim({ ...project, clips: [...project.clips, ...project.clips] }, async () => assert.fail()), /multi-clip/);
});

test('starts with a valid range inside the source and any Studio limit', () => {
  assert.deepEqual(initialTrimRange(5000), { startMs: 0, endMs: 5000 });
  assert.deepEqual(initialTrimRange(5000, 2500), { startMs: 0, endMs: 2500 });
  assert.throws(() => initialTrimRange(0), /duration/);
  assert.throws(() => initialTrimRange(5000, Number.NaN), /duration/);
});

test('uses the timeline engine and bounds a trim to the available clip', () => {
  assert.deepEqual(adjustTrim(9000, { startMs: 2000, endMs: 6000 }, 'start', 99999), { startMs: 5750, endMs: 6000 });
  assert.deepEqual(adjustTrim(9000, { startMs: 2000, endMs: 6000 }, 'end', 99999), { startMs: 2000, endMs: 9000 });
});

test('never accepts an unchanged source or empty output when a trim was requested', async () => {
  const source = 'file:///input.mp4';
  const selection = { startMs: 1000, endMs: 3000 };
  await assert.rejects(finishTrim(source, selection, 5000, async () => ({ uri: source, size: 10 })), /did not apply/);
  await assert.rejects(finishTrim(source, selection, 5000, async () => ({ uri: 'file:///output.mp4', size: 0 })), /did not produce/);
  await assert.rejects(finishTrim(source, selection, 5000, async () => assert.fail(), 1000), /seconds or less/);
});

test('the embedded contract normalizes a nonempty local export and preserves cancellation', async () => {
  const request = { sourceUri: 'file:///input.mp4', trimOnly: true, allowMusic: false };
  const inspect = async (uri) => { assert.equal(uri, 'file:///output.mov'); return { size: 27, isDirectory: false }; };
  assert.deepEqual(await openEmbeddedEditor(request, {
    open: async (input) => { assert.deepEqual(input, request); return { status: 'exported', uri: '/output.mov' }; }, inspect,
  }), { status: 'exported', uri: 'file:///output.mov', size: 27, mimeType: 'video/quicktime' });
  assert.deepEqual(await openEmbeddedEditor(request, { open: async () => ({ status: 'cancelled' }), inspect: () => assert.fail() }), { status: 'cancelled' });
  await assert.rejects(openEmbeddedEditor(request, {
    open: async () => ({ status: 'exported', uri: '/output.mov' }), inspect: async () => null,
  }), /did not produce/);
});
