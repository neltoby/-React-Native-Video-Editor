# Developer guide

Install with `pnpm install --frozen-lockfile`. Then use `pnpm ios` or `pnpm android` to build the Expo development preview, and `pnpm start` to start Metro. Do not prebuild from the repository root: those native directories are library code, not generated app projects. If necessary, run Expo prebuild with `pnpm --dir example exec expo prebuild`.

Before publishing library changes, run the lint, type, unit, integration and package checks in the README. On macOS run `swift test --jobs 2`. With a configured Android SDK and emulator, run:

```sh
pnpm --dir example exec expo prebuild --platform android --no-install
cd example/android
./gradlew :neltoby-react-native-video-editor:testDebugUnitTest
./gradlew :neltoby-react-native-video-editor:connectedDebugAndroidTest
```

The sample app isn't a second editor. Keep new editing behavior and its tests in the library and use the preview to exercise the same public entry points.

The layout change was checked with Expo prebuild and native autolinking on both platforms. Running the Android codec tests requires an SDK and emulator; the Android CI job runs them separately from the Metro bundle check.
