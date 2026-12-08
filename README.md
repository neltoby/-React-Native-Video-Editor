# React Native Ultra Video Editor

## PlaceVybes fork: embeddable foundation

This fork ships a small TypeScript entry point for a React Native host.
Install a pinned Git commit as `@neltoby/react-native-video-editor`. No
standalone app setup, FFmpeg binary, or runtime peer installation is required.

The `editor` entry exposes the fork's embedded trim screen. It pairs the
fork's timeline solver with its own Expo native module: AVFoundation on iOS,
Media3 Transformer on Android. The host supplies preview playback and owns the
draft; it does not supply a third-party video editor or exporter.
`adjustTrim` reuses this project's timeline solver, and `finishTrim`
rejects unmodified or missing output when a trim was requested. The demo
app below is separate and is not the dependency entry point.

The multi-track demo, animated overlays, voiceover, saved projects, and 4K
claims in the upstream README are not supported by the embedded trim screen.
Missing native support must never fall back to a simulated export.

![Build Status](https://img.shields.io/github/actions/workflow/status/JahanzaibJameel/-React-Native-Video-Editor/ci.yml?branch=main)
![Coverage](https://img.shields.io/codecov/c/github/JahanzaibJameel/-React-Native-Video-Editor)
![License](https://img.shields.io/github/license/JahanzaibJameel/-React-Native-Video-Editor)
![React Native](https://img.shields.io/badge/React%20Native-0.85+-blue)
![Platform](https://img.shields.io/badge/platform-iOS%20%7C%20Android-lightgrey)

A production-grade, TikTok/CapCut-level video story editor built entirely in React Native with cutting-edge performance and professional features.

## Table of Contents

- [🎥 Features](#-features)
- [📱 Screenshots](#-screenshots)
- [🏗️ Architecture](#️-architecture)
- [🚀 Quick Start](#-quick-start)
- [📖 Documentation](#-documentation)
- [🧪 Testing](#-testing)
- [🛠️ Built With](#️-built-with)
- [📦 Project Structure](#-project-structure)
- [🤝 Contributing](#-contributing)
- [📄 License](#-license)
- [🙏 Acknowledgements](#-acknowledgements)

## 🎥 Features

### Core Video Editing
- **Multi-track timeline** with video, audio, and text tracks
- **Gesture-driven editing** - trim, split, cut, reorder with fluid gestures
- **Real-time preview** at 60fps with GPU-accelerated compositing
- **Frame-accurate editing** using integer frame units internally
- **Ripple editing modes** with automatic gap management

### Advanced Overlays & Effects
- **Keyframe animations** for position, scale, rotation, and opacity
- **Multiple overlay types** - text, stickers, drawings
- **Real-time effects** using Skia runtime shaders
- **Easing functions** - linear, ease-in/out, cubic-bezier curves

### Audio System
- **Waveform visualization** with zoom and pan
- **Volume automation** with keyframe control
- **Audio scrubbing** with crackle prevention
- **Multi-track audio mixing**

### Professional Export
- **FFmpeg-powered export** up to 4K resolution
- **Deterministic rendering** pipeline
- **Automatic fallback** for complex effects
- **Progress tracking** and error recovery

### Performance & UX
- **Virtualized timeline** for large projects
- **Memory management** with pressure handling
- **Undo/redo system** with command pattern
- **Haptic feedback** for all interactions
- **Accessibility support** with screen reader compatibility

## 🛠 Tech Stack

- **React Native 0.85+** with New Architecture (Fabric, Turbo Modules)
- **react-native-reanimated 3.x** for 60fps animations and gestures
- **react-native-gesture-handler 2.x** for advanced gesture handling
- **@shopify/react-native-skia** for GPU-accelerated graphics
- **zustand + immer** for state management
- **react-native-mmkv** for crash-safe persistence
- **expo-haptics** for tactile feedback

## 📱 Installation

```bash
# Clone the repository
git clone https://github.com/your-repo/video-editor.git
cd video-editor

# Install dependencies
npm install

# iOS setup
cd ios && pod install && cd ..

# Run Metro
npm start

# Run on Android
npm run android

# Run on iOS
npm run ios
```

## 📱 Screenshots

*[Add screenshots/GIFs here showing the video editor in action]*

## 🏗️ Architecture

### Timeline Engine
The heart of the editor - deterministic, frame-based timeline operations:
- **Integer frame storage** prevents floating point drift
- **Constraint solver** for overlap resolution
- **Interval tree** for efficient queries
- **Pure functions** for predictable behavior

### State Management
- **Command pattern** for undo/redo with checkpoints
- **Immutable state** with Zustand + Immer
- **Shared values** for UI thread performance
- **Crash-safe persistence** with MMKV

### Real-time Preview
- **Hybrid GPU compositor** - native video + Skia overlays
- **Master clock synchronization** prevents drift
- **60fps overlay rendering** independent of video decoder
- **Thermal management** with dynamic quality scaling

### Export Pipeline
- **Filter graph compiler** generates FFmpeg commands
- **Keyframe expression generation** for complex animations
- **Fallback rendering** for unsupported effects
- **Background processing** with resume capability

## 🎯 Usage

```typescript
import { VideoEditor } from './src';

export default function App() {
  return (
    <VideoEditor 
      width={400} 
      height={700}
      initialProject={yourProject}
    />
  );
}
```

### Basic Operations

```typescript
import { useVideoEditorStore } from './src/store';

const { 
  addClip, 
  moveClip, 
  trimClip, 
  splitClip,
  addOverlay,
  undo,
  redo 
} = useVideoEditorStore();

// Add a video clip
addClip('video-track-1', {
  id: 'clip-1',
  sourceUri: 'file://path/to/video.mp4',
  sourceStartFrame: 0,
  sourceEndFrame: 900,
  timelineStartFrame: 0,
  durationFrames: 900,
  volume: 1.0,
  disabled: false
});

// Add animated overlay
addOverlay({
  id: 'text-overlay-1',
  type: 'text',
  keyframeSegments: [
    {
      start: { frame: 0, transform: { x: 100, y: 100, scale: 1, rotation: 0, opacity: 0 } },
      end: { frame: 30, transform: { x: 100, y: 100, scale: 1, rotation: 0, opacity: 1 } },
      easing: 'ease-in-out'
    }
  ],
  easing: { type: 'ease-in-out' }
});
```

## 🔧 Development

### Project Structure
```
src/
├── components/          # UI components
│   ├── VideoEditor.tsx
│   ├── VideoPreview.tsx
│   ├── Timeline.tsx
│   └── PlaybackControls.tsx
├── engine/             # Core logic
│   ├── TimelineSolver.ts
│   ├── KeyframeInterpolation.ts
│   ├── AudioSystem.ts
│   └── ExportPipeline.ts
├── store/              # State management
│   └── VideoEditorStore.ts
├── types/              # TypeScript definitions
│   └── timeline.ts
└── native/             # Native modules
    └── VideoExporterModule.ts
```

### Testing
```bash
# Run unit tests
npm test

# Run with coverage
npm run test:coverage
```

### Native Module Development
For production deployment, implement the native FFmpeg module:

**Android (Java/Kotlin):**
```kotlin
class VideoExporterModule : ReactContextBaseJavaModule() {
  @ReactMethod
  fun exportAsync(projectJSON: String, outputPath: String, options: ReadableMap, promise: Promise) {
    // FFmpeg implementation
  }
}
```

**iOS (Objective-C/Swift):**
```objc
RCT_EXPORT_METHOD(exportAsync:(NSString *)projectJSON 
                  outputPath:(NSString *)outputPath 
                  options:(NSDictionary *)options 
                  resolver:(RCTPromiseResolveBlock)resolve 
                  rejecter:(RCTPromiseRejectBlock)reject) {
  // FFmpeg implementation
}
```

## 📊 Performance

- **60fps preview** on mid-range devices
- **Sub-100ms gesture response** time
- **Memory efficient** with < 200MB usage for 1-hour projects
- **Export speeds** comparable to desktop editors
- **Thermal aware** with automatic quality scaling

## 🎨 Customization

### Plugin System
```typescript
interface FilterPlugin {
  id: string;
  previewShader: Skia.RuntimeShaderBuilder;
  exportFilterDescription: (params: any) => string;
}

// Custom blur filter
const blurPlugin: FilterPlugin = {
  id: 'custom-blur',
  previewShader: blurShaderBuilder,
  exportFilterDescription: (params) => `boxblur=${params.radius}`
};
```

### Theme Customization
```typescript
const customTheme = {
  background: '#1a1a1a',
  timeline: '#2d2d2d',
  accent: '#007AFF',
  text: '#ffffff'
};
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Implement your changes with tests
4. Submit a pull request

## 📄 License

MIT License - see LICENSE file for details

## 🙏 Acknowledgments

- React Native team for the amazing framework
- Shopify for react-native-skia
- Software Mansion for react-native-reanimated
- FFmpeg project for video processing capabilities

---

Built with ❤️ for the mobile video editing community

## Native export for embedding

`PlaceVybesVideoEngine` is the start of an independent Apple export engine.
It trims a local clip to a new MP4, rejects invalid input, validates the
rendered file, and does not call Zluck or a desktop FFmpeg executable.
Run `swift test` on macOS: the integration test encodes a synthetic source,
trims it, decodes a resulting frame and checks that the source was unchanged.
Android's Gradle module includes range unit tests and an on-device test that
decodes the trimmed MP4 and checks that the original bytes are unchanged.
The test uses a synthetic three-second color-bar clip. In the Expo host's
Android project, run `./gradlew projects` to find the autolinked scoped project,
then its `testDebugUnitTest` and `connectedDebugAndroidTest` tasks.

### Mixed-media renderer (not yet exposed in the editor screen)

`buildMediaRenderPlan` builds a bounded timeline of vertical video clips and
photo holds, with separately positioned audio from local songs, videos or an
already recorded voiceover. Bridge `exportTimelineAsync(JSON.stringify(plan))`
to render it on-device. The existing trim button still uses the single-clip
export path. A composer UI, microphone recording, and matching preview are
separate from the render API. The Apple integration test decodes the result;
run the matching Android instrumentation test before enabling this path there.
# Embedded recording and timeline studio

Expo React Native hosts can use the embedded studio independently of the demo app:

- `@neltoby/react-native-video-editor/studio`: register a presenter, open a capture or editor session, and access the Expo native engine.
- `@neltoby/react-native-video-editor/studio-ui`: mount the capture, trim, and timeline components for the current session. The host controls navigation and presentation.
- `@neltoby/react-native-video-editor/studio-media`: pick ordered photo/video assets from the gallery. Import it only when opening the picker.

Install the Expo peer packages with the versions supported by your Expo SDK and rebuild the native app. The existing root and `/editor` entry points are unchanged. Hosts can supply a title, theme, tools, and optional callbacks for shared audio-mode ownership, local posters, and Stitch. Hosts also own what happens to the exported MP4 after the session resolves; the editor does not know about posts, publishing, or application routes.

Run `swift test --jobs 2` for the Apple rendering suite. In an Expo host environment with the runtime peers, Jest and ts-jest installed, run `tsc --noEmit -p tsconfig.studio.json` and `jest --config jest.studio.config.cjs --runInBand` from this checkout for the embedded Studio checks.
