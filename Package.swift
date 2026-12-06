// swift-tools-version: 5.9
import PackageDescription

let package = Package(
  name: "PlaceVybesVideoEngine",
  platforms: [.iOS(.v15), .macOS(.v13)],
  products: [.library(name: "PlaceVybesVideoEngine", targets: ["PlaceVybesVideoEngine"])],
  targets: [
    .target(name: "PlaceVybesVideoEngine", path: "native/apple", exclude: ["PlaceVybesVideoEngineModule.swift", "PlaceVybesVideoEngine.podspec"]),
    .testTarget(name: "PlaceVybesVideoEngineTests", dependencies: ["PlaceVybesVideoEngine"], path: "native/apple-tests"),
  ]
)
