import type { ReactNode } from 'react';

export type StudioTheme = {
  background: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  record: string;
  danger: string;
  actionGradient: readonly [string, string, ...string[]];
  cameraShade: readonly [string, string, ...string[]];
};

const defaultTheme: StudioTheme = {
  background: '#121318',
  surface: '#22212C',
  text: '#FFFFFF',
  muted: '#CFC9DB',
  accent: '#7055DE',
  record: '#EF4363',
  danger: '#FF929D',
  actionGradient: ['#6247D5', '#8063F0'],
  cameraShade: ['transparent', '#111217'],
};

export type StudioCaptureTool = 'flip' | 'torch' | 'timer' | 'speed' | 'microphone' | 'grid' | 'remix';
export type StudioCaptureSlotProps = {
  theme: StudioTheme;
  disabled: boolean;
  facing: 'back' | 'front';
};
export type StudioEditorSlotProps = {
  theme: StudioTheme;
  disabled: boolean;
  sourceUri: string;
};
export type StudioPresentation = {
  title?: string;
  theme?: Partial<StudioTheme>;
  captureTheme?: Partial<StudioTheme>;
  editorTheme?: Partial<StudioTheme>;
  captureTools?: readonly StudioCaptureTool[];
  captureSlots?: {
    tools?: (props: StudioCaptureSlotProps) => ReactNode;
    previewOverlay?: (props: StudioCaptureSlotProps) => ReactNode;
  };
  editorSlots?: {
    tools?: (props: StudioEditorSlotProps) => ReactNode;
  };
};

const defaultCaptureTools: readonly StudioCaptureTool[] = ['flip', 'torch', 'timer', 'speed', 'microphone', 'grid', 'remix'];
export type StudioCaptureMode = 'short' | 'long';

export function getStudioCaptureTools(presentation?: StudioPresentation): StudioCaptureTool[] {
  return [...new Set(presentation?.captureTools ?? defaultCaptureTools)];
}

export function resolveStudioTheme(
  presentation: StudioPresentation | undefined,
  stage: 'capture' | 'editor',
): StudioTheme {
  return {
    ...defaultTheme,
    ...presentation?.theme,
    ...(stage === 'capture' ? presentation?.captureTheme : presentation?.editorTheme),
  };
}

export function getStudioRecordingLimit(seconds?: number | null, mode: StudioCaptureMode = 'short'): number {
  const preset = mode === 'long' ? 600 : 180;
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, preset) : preset;
}

export function formatStudioTime(ms: number, precision = 1): string {
  const units = Math.max(0, Math.floor(ms / (1000 / 10 ** precision)));
  const perMinute = 60 * 10 ** precision;
  return `${Math.floor(units / perMinute)}:${((units % perMinute) / 10 ** precision).toFixed(precision).padStart(precision ? 3 + precision : 2, '0')}`;
}
