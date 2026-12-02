## [1.0.0-next.3](https://github.com/[secure]/react-native-nitro-file-manager/compare/v1.0.0-next.2...v1.0.0-next.3) (2026-12-02)

### 🐛 Bug Fixes

* **ios:** clear the Swift isolation and queue lifetime warnings ([2df05dd](https://github.com/[secure]/react-native-nitro-file-manager/commit/2df05ddf2761a70119b83412316071d1013a2fbb))
* **ios:** require Xcode 27 and say so when the build uses an older one ([74d04fc](https://github.com/[secure]/react-native-nitro-file-manager/commit/74d04fced5cb5f832e7f3f32dd22e4cd2bebbdfc))

## [1.0.0-next.2](https://github.com/[secure]/react-native-nitro-file-manager/compare/v1.0.0-next.1...v1.0.0-next.2) (2026-12-01)

### ✨ Features

* build objects with FileSystem.file and FileSystem.directory ([36cfcde](https://github.com/[secure]/react-native-nitro-file-manager/commit/36cfcde34a3d39cef08a2e42d2ca9a6d42afd202))
* reject busy and notForeground for retryable refusals ([ad3ef49](https://github.com/[secure]/react-native-nitro-file-manager/commit/ad3ef4914220e56439baa6a35eec8b1009779c9a))
* reject content URIs in Paths and add EntryInfo.basename ([9dc52f4](https://github.com/[secure]/react-native-nitro-file-manager/commit/9dc52f4ea5ea09728ddce4fde40c7aedc1e961c1))
* remove creationTime, which Android cannot report ([fbdafa5](https://github.com/[secure]/react-native-nitro-file-manager/commit/fbdafa5df29e73bd39393afe58a82e3b977c10ef))
* rename read-write mode, share progress fields and Sharing.openWith ([e159296](https://github.com/[secure]/react-native-nitro-file-manager/commit/e1592969b4a98b0029b9881ba77521ae3e5e694e))
* split creation options by entry kind ([2de6d9f](https://github.com/[secure]/react-native-nitro-file-manager/commit/2de6d9f312cb5de847672f490f4b81bb19e76abe))
* take FileSystemError's cause, status and resume data as options ([0788750](https://github.com/[secure]/react-native-nitro-file-manager/commit/0788750a894eaca3d4013164c54d9be53924da24))

### 🐛 Bug Fixes

* finish the busy, notForeground and openWith changes ([040c7c9](https://github.com/[secure]/react-native-nitro-file-manager/commit/040c7c9c9203beec1c0c98e8b42ddd6be168f299))

### 📚 Documentation

* align copy and pick cancellation docs with ADR-0018 and ADR-0021, fix README examples ([d7fdfcd](https://github.com/[secure]/react-native-nitro-file-manager/commit/d7fdfcd5d3e406b2783150443eb7960f6c13df25))
* state the error-code policy and when directoryNotEmpty is thrown ([d8ee124](https://github.com/[secure]/react-native-nitro-file-manager/commit/d8ee12407339b7e86a438e7442ad16bb4476fb20))

### 🛠️ Other changes

* drop the react peer dependency ([806bce2](https://github.com/[secure]/react-native-nitro-file-manager/commit/806bce29a790b61f63c33847d7e4132e6a8b77e1))
* give package.json repository the object form npm expects ([d9b40c9](https://github.com/[secure]/react-native-nitro-file-manager/commit/d9b40c929eedfdf3aeea7fa819f7cd99a0e8a53c))
* leave the release changelog to semantic-release ([0e79f43](https://github.com/[secure]/react-native-nitro-file-manager/commit/0e79f430093e08bac4973a6d92a036cc8ecbdd7a))

## 1.0.0-next.1 (2026-12-01)

### ✨ Features

* initial public release ([7e24a66](https://github.com/[secure]/react-native-nitro-file-manager/commit/7e24a660bb2ad6b70a63b34eadcd5a87e28bc6dd))
