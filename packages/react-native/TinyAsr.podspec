require 'json'
package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name         = 'TinyAsr'
  s.version      = package['version']
  s.summary      = package['description']
  s.license      = package['license']
  s.authors      = 'Mosin Balsing'
  s.homepage     = 'https://github.com/Mosinbalsing/tinyasr-mosin'
  s.platforms    = { :ios => '15.1' }
  s.source       = { :git => 'https://github.com/Mosinbalsing/tinyasr-mosin.git', :tag => s.version.to_s }
  s.source_files = 'ios/**/*.{h,m,mm,swift}'
  # Built by scripts/build-ios.sh: TinyASR's static library for device and simulator
  s.vendored_frameworks = 'ios/TinyASR.xcframework'
  s.frameworks = 'AVFoundation'
  install_modules_dependencies(s)
end
