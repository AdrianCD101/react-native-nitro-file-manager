require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "NitroFileManager"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]

  s.platforms    = { :ios => min_ios_version_supported, :visionos => 1.0 }
  s.source       = { :git => "https://github.com/AdrianCD101/react-native-nitro-file-manager.git", :tag => "#{s.version}" }

  s.source_files = [
    # Implementation (Swift)
    "ios/**/*.{swift}",
    # The app-delegate hook for background downloads (Objective-C, so it needs no C++ interop)
    "ios/**/*.{h,m}",
    # Implementation (C++ objects)
    "cpp/**/*.{hpp,cpp}",
  ]

  # The test hooks and the file that registers them compile only into the example app, whose
  # Podfile sets this. A consumer's app never registers them (ADR-0037).
  if ENV["NITRO_FILE_MANAGER_TEST_HOOKS"] == "1"
    s.source_files = s.attributes_hash["source_files"] + ["test-hooks/ios/**/*.{swift,mm}"]
  end

  # Swift in this module sees the app-delegate hook through the umbrella header.
  s.public_header_files = ["ios/**/*.h"]

  s.frameworks = ['Photos', 'PhotosUI']

  # Required-reason API declarations (file timestamps, disk space); see ios/PrivacyInfo.xcprivacy.
  s.resource_bundles = { 'NitroFileManager_privacy' => ['ios/PrivacyInfo.xcprivacy'] }

  load 'nitrogen/generated/ios/NitroFileManager+autolinking.rb'
  add_nitrogen_files(s)

  s.dependency 'React-jsi'
  s.dependency 'React-callinvoker'
  install_modules_dependencies(s)
end
