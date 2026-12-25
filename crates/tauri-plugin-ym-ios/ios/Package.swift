// swift-tools-version:5.5
import PackageDescription

let package = Package(
  name: "tauri-plugin-ym-ios",
  platforms: [
    .iOS(.v14),
  ],
  products: [
    .library(
      name: "tauri-plugin-ym-ios",
      type: .static,
      targets: ["tauri-plugin-ym-ios"])
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(
      name: "tauri-plugin-ym-ios",
      dependencies: [
        .byName(name: "Tauri")
      ],
      path: "Sources")
  ]
)
