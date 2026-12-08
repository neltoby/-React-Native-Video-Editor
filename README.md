# React Native Video Editor

An embeddable Expo / React Native recorder and timeline editor. The old standalone React Native application has been retired.

- `android/`: Android Expo module and its unit and device tests.
- `ios/`: iOS Expo module, podspec and Swift tests.
- `src/embedded/`: reusable studio UI, session and timeline APIs.
- `App.tsx`: preview for the same editor consumers install. `example/` is its Expo host workspace; generated app projects stay inside that workspace and are not shipped.

## Run locally

Use Node 22 and pnpm. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm ios       # or pnpm android
pnpm start     # start Metro for the installed development build
```

A native development build is required; Expo Go does not include the editor engine. These commands build the preview under `example/` and leave the editor’s native source directories alone.

## Embed in an Expo app

Install a pinned editor revision and the Expo-compatible peer packages, then rebuild the native app. The package includes no preview app.

- `@neltoby/react-native-video-editor` and `/editor`: core editing utilities and the embedded trim component.
- `/studio`: register a presenter, open capture or editor sessions and access the native engine.
- `/studio-ui`: render the current capture, trim or timeline screen.
- `/studio-media`: pick ordered photo and video assets from the gallery.

Hosts control navigation, branding, and what happens to the exported MP4. Keep application rules out of the editor.

## Verify

```sh
pnpm lint
pnpm type-check
pnpm test
pnpm test:core
pnpm test:package
swift test --jobs 2
```

The Android CI job generates an Expo host, then runs unit and emulator tests on the editor library Gradle project. See [developer guide](docs/DEVELOPER_GUIDE.md).
