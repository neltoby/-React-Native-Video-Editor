Pod::Spec.new do |s|
  s.name = 'PlaceVybesVideoEngine'
  s.version = '0.1.0'
  s.summary = 'Native export for the PlaceVybes fork of React Native Video Editor'
  s.homepage = 'https://github.com/neltoby/-React-Native-Video-Editor'
  s.license = { :type => 'MIT', :file => '../../LICENSE' }
  s.author = 'PlaceVybes'
  s.platform = :ios, '15.1'
  s.swift_version = '5.9'
  s.source = { :path => '.' }
  s.source_files = '*.swift'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'CoreMedia', 'ImageIO', 'CoreVideo', 'CoreGraphics'
end
