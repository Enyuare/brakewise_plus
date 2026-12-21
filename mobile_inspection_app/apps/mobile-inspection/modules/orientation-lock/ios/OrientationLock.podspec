Pod::Spec.new do |s|
  s.name           = 'OrientationLock'
  s.version        = '1.0.0'
  s.summary        = 'Holds the screen in its orientation during tire close-up scans'
  s.description    = 'Asks iOS 26 and later to lock the interface orientation, which iPad multitasking apps cannot do through supported orientations.'
  s.author         = 'Automated Tire, Inc.'
  s.homepage       = 'https://github.com/ATIinc/brakewise'
  s.license        = { type: 'UNLICENSED' }
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
