// swift-tools-version: 5.9
import PackageDescription

let package = Package(
  name: "PlaceVybesVideoEngine",
  platforms: [.iOS(.v15), .macOS(.v13)],
  products: [.library(name: "PlaceVybesVideoEngine", targets: ["PlaceVybesVideoEngine"])],
  targets: [
    .target(name: "PlaceVybesVideoEngine", path: "ios", exclude: ["PlaceVybesVideoEngineModule.swift", "PlaceVybesVideoEngine.podspec", "Tests"]),
    .testTarget(name: "PlaceVybesVideoEngineTests", dependencies: ["PlaceVybesVideoEngine"], path: "ios/Tests"),
  ]
)
