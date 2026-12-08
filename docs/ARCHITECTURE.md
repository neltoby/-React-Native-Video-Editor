# Editor architecture

The package is an Expo module with TypeScript session and timeline logic under `src/embedded/`. Android's Media3 engine lives in `android/`; iOS's AVFoundation engine and Swift tests live in `ios/`. Expo autolinks both from the root `expo-module.config.json`. Public entry points are separate so consumers do not have to load the camera UI to use the core timeline API.

The root `App.tsx` is a development preview of the embedded components. Its Expo project lives under `example/`, where Expo prebuild creates disposable app projects. Neither the root preview nor the example workspace is included in the distributed package.

A consuming app owns destination rules, navigation, theme and export handoff. The editor accepts media and returns a local export; it has no app publishing dependencies.
