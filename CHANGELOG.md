## [1.0.1](https://github.com/[secure]/react-native-nitro-file-manager/compare/v1.0.0...v1.0.1) (2026-12-07)

### 🐛 Bug Fixes

* **ios:** rename the watcher's native subscription struct to avoid a header clash ([1333f51](https://github.com/[secure]/react-native-nitro-file-manager/commit/1333f51ed59cbf164a7671c6ca8398a5842f1cb1)), closes [margelo/nitro#1293](https://github.com/margelo/nitro/issues/1293)

### 📚 Documentation

* **adr:** audit the ADRs against the code and their proof ([26f12a9](https://github.com/[secure]/react-native-nitro-file-manager/commit/26f12a9540ed0f76334d118ca548e3688ada7ee8))
* **adr:** record the reasons the archive kept and how to rerun the API 28 check ([2ec5f47](https://github.com/[secure]/react-native-nitro-file-manager/commit/2ec5f476d162d6d384693227e6abd59a5b463e1e))
* **adr:** retire ADR-0019 and its one-test platform file rule ([eae2128](https://github.com/[secure]/react-native-nitro-file-manager/commit/eae2128e4c9c27b3320b97b353f5aba1a1cadb66))
* **android:** match the missing-folder comment to ADR-0035 ([e8f721b](https://github.com/[secure]/react-native-nitro-file-manager/commit/e8f721bcce52e58ced76cf36dc36a5b48069d12d))
* flag Harness suites that rely on unreset test hooks ([42a528f](https://github.com/[secure]/react-native-nitro-file-manager/commit/42a528fd457b15fae916634bd938e857742daadd))
* name rename() as the async exception to bounded-is-sync ([9ddd658](https://github.com/[secure]/react-native-nitro-file-manager/commit/9ddd658b39b27fa41cd1f519bff03f904b02e8b1))
* set a worth-fixing bar and record how releases run ([3c94825](https://github.com/[secure]/react-native-nitro-file-manager/commit/3c94825758f52808255070eb54ca5bec0b1f3fe2))

### 🛠️ Other changes

* **deps:** bump actions/checkout from 4 to 7 ([d96feb4](https://github.com/[secure]/react-native-nitro-file-manager/commit/d96feb4914b8ca8d4288c07fc7ebb4fcd750bfc8))
* **deps:** bump actions/setup-node from 4 to 6 ([cb73470](https://github.com/[secure]/react-native-nitro-file-manager/commit/cb734703a44edfe4f9cc57cef6570ffdc049efd4))
* **example:** update Podfile.lock for NitroFileManager 1.0.0 ([cd337b0](https://github.com/[secure]/react-native-nitro-file-manager/commit/cd337b0e0ff530448df8328b41e0321c26128db7))
* run format:check in bun run check ([867440b](https://github.com/[secure]/react-native-nitro-file-manager/commit/867440bcdd3380f06c7601ab00fc492c107ee641))

## 1.0.0 (2026-12-02)

### ✨ Features

* build objects with FileSystem.file and FileSystem.directory ([36cfcde](https://github.com/[secure]/react-native-nitro-file-manager/commit/36cfcde34a3d39cef08a2e42d2ca9a6d42afd202))
* initial public release ([7e24a66](https://github.com/[secure]/react-native-nitro-file-manager/commit/7e24a660bb2ad6b70a63b34eadcd5a87e28bc6dd))
* let ShareProgress extend ByteProgress and add EntryCreateOptions ([560212e](https://github.com/[secure]/react-native-nitro-file-manager/commit/560212ebf55e28082d95a1876051794041d6e7f8))
* name the read-and-write FileOpenMode 'readwrite' ([3247c2c](https://github.com/[secure]/react-native-nitro-file-manager/commit/3247c2ca77f21547d6fc58551346da9948999245))
* reject busy and notForeground for retryable refusals ([ad3ef49](https://github.com/[secure]/react-native-nitro-file-manager/commit/ad3ef4914220e56439baa6a35eec8b1009779c9a))
* reject content URIs in Paths and add EntryInfo.basename ([9dc52f4](https://github.com/[secure]/react-native-nitro-file-manager/commit/9dc52f4ea5ea09728ddce4fde40c7aedc1e961c1))
* remove creationTime, which Android cannot report ([fbdafa5](https://github.com/[secure]/react-native-nitro-file-manager/commit/fbdafa5df29e73bd39393afe58a82e3b977c10ef))
* rename read-write mode, share progress fields and Sharing.openWith ([e159296](https://github.com/[secure]/react-native-nitro-file-manager/commit/e1592969b4a98b0029b9881ba77521ae3e5e694e))
* split creation options by entry kind ([2de6d9f](https://github.com/[secure]/react-native-nitro-file-manager/commit/2de6d9f312cb5de847672f490f4b81bb19e76abe))
* take FileSystemError's cause, status and resume data as options ([0788750](https://github.com/[secure]/react-native-nitro-file-manager/commit/0788750a894eaca3d4013164c54d9be53924da24))

### 🐛 Bug Fixes

* clear leftovers of the pre-1.0 renames ([4b40930](https://github.com/[secure]/react-native-nitro-file-manager/commit/4b40930382f9d2511d40daa25669b7fc52ba3666))
* end share progress with bytesDone as a known totalBytes ([b3e36a5](https://github.com/[secure]/react-native-nitro-file-manager/commit/b3e36a5a6df81aa6c1fc044f6745ef6f036ab988))
* finish the busy, notForeground and openWith changes ([040c7c9](https://github.com/[secure]/react-native-nitro-file-manager/commit/040c7c9c9203beec1c0c98e8b42ddd6be168f299))
* **ios:** clear the Swift isolation and queue lifetime warnings ([2df05dd](https://github.com/[secure]/react-native-nitro-file-manager/commit/2df05ddf2761a70119b83412316071d1013a2fbb))
* **ios:** require Xcode 27 and say so when the build uses an older one ([74d04fc](https://github.com/[secure]/react-native-nitro-file-manager/commit/74d04fced5cb5f832e7f3f32dd22e4cd2bebbdfc))
* reject a pick or export with notForeground while the app is in the background ([e2aa665](https://github.com/[secure]/react-native-nitro-file-manager/commit/e2aa6658a55b1dfea80155d4370256ced98b8416))
* reject permissionDenied when Android denies the app user-initiated jobs ([b073c17](https://github.com/[secure]/react-native-nitro-file-manager/commit/b073c17690b9a490524c2fb6333ebc92fbd33cfa))

### 📚 Documentation

* **adr:** cite the new tests and declare what stays untested ([2f77a06](https://github.com/[secure]/react-native-nitro-file-manager/commit/2f77a062d75062fddf76db0438886f368d8389be))
* **adr:** correct overstated proofs and stale lines ([f46011b](https://github.com/[secure]/react-native-nitro-file-manager/commit/f46011be3644ec33d123f92f14b4a597d12008cd)), references [#50](https://github.com/[secure]/react-native-nitro-file-manager/issues/50)
* **adr:** match the ADRs that promised more than the code does ([88759da](https://github.com/[secure]/react-native-nitro-file-manager/commit/88759dadce2efdfaa36a430a65de9b18ab1adcc4))
* **adr:** record the pre-1.0 API decisions and the Xcode 27 requirement ([56fa342](https://github.com/[secure]/react-native-nitro-file-manager/commit/56fa34295c6a3dc7fc961fd3a2b8a2a0cf7fc74a))
* align copy and pick cancellation docs with ADR-0018 and ADR-0021, fix README examples ([d7fdfcd](https://github.com/[secure]/react-native-nitro-file-manager/commit/d7fdfcd5d3e406b2783150443eb7960f6c13df25))
* say which calls give a dropped Android background job a new one ([ecd165b](https://github.com/[secure]/react-native-nitro-file-manager/commit/ecd165ba4dab57c17d24749ed0c1bc62ab4c096e))
* state the error-code policy and when directoryNotEmpty is thrown ([d8ee124](https://github.com/[secure]/react-native-nitro-file-manager/commit/d8ee12407339b7e86a438e7442ad16bb4476fb20))

### 🛠️ Other changes

* drop the react peer dependency ([806bce2](https://github.com/[secure]/react-native-nitro-file-manager/commit/806bce29a790b61f63c33847d7e4132e6a8b77e1))
* give package.json repository the object form npm expects ([d9b40c9](https://github.com/[secure]/react-native-nitro-file-manager/commit/d9b40c929eedfdf3aeea7fa819f7cd99a0e8a53c))
* leave the release changelog to semantic-release ([0e79f43](https://github.com/[secure]/react-native-nitro-file-manager/commit/0e79f430093e08bac4973a6d92a036cc8ecbdd7a))
* **release:** 1.0.0-next.1 [skip ci] ([97d2d48](https://github.com/[secure]/react-native-nitro-file-manager/commit/97d2d48536a005be42d079ad9793c9a68347bdd3))
* **release:** 1.0.0-next.2 [skip ci] ([f1603ed](https://github.com/[secure]/react-native-nitro-file-manager/commit/f1603ed599dc21b90e8bca2ad6ad24ea61139acf))
* **release:** 1.0.0-next.3 [skip ci] ([cf8c8ea](https://github.com/[secure]/react-native-nitro-file-manager/commit/cf8c8ea56f8b1d8dc367bc901c2628f6c751cb94))
* **release:** 1.0.0-next.4 [skip ci] ([8f9896a](https://github.com/[secure]/react-native-nitro-file-manager/commit/8f9896a096a4a64d44ca334c635f48b8ce8d1bb6))

## [1.0.0-next.4](https://github.com/[secure]/react-native-nitro-file-manager/compare/v1.0.0-next.3...v1.0.0-next.4) (2026-12-02)

### ✨ Features

* let ShareProgress extend ByteProgress and add EntryCreateOptions ([560212e](https://github.com/[secure]/react-native-nitro-file-manager/commit/560212ebf55e28082d95a1876051794041d6e7f8))
* name the read-and-write FileOpenMode 'readwrite' ([3247c2c](https://github.com/[secure]/react-native-nitro-file-manager/commit/3247c2ca77f21547d6fc58551346da9948999245))

### 🐛 Bug Fixes

* clear leftovers of the pre-1.0 renames ([4b40930](https://github.com/[secure]/react-native-nitro-file-manager/commit/4b40930382f9d2511d40daa25669b7fc52ba3666))
* end share progress with bytesDone as a known totalBytes ([b3e36a5](https://github.com/[secure]/react-native-nitro-file-manager/commit/b3e36a5a6df81aa6c1fc044f6745ef6f036ab988))
* reject a pick or export with notForeground while the app is in the background ([e2aa665](https://github.com/[secure]/react-native-nitro-file-manager/commit/e2aa6658a55b1dfea80155d4370256ced98b8416))
* reject permissionDenied when Android denies the app user-initiated jobs ([b073c17](https://github.com/[secure]/react-native-nitro-file-manager/commit/b073c17690b9a490524c2fb6333ebc92fbd33cfa))

### 📚 Documentation

* **adr:** cite the new tests and declare what stays untested ([2f77a06](https://github.com/[secure]/react-native-nitro-file-manager/commit/2f77a062d75062fddf76db0438886f368d8389be))
* **adr:** correct overstated proofs and stale lines ([f46011b](https://github.com/[secure]/react-native-nitro-file-manager/commit/f46011be3644ec33d123f92f14b4a597d12008cd)), references [#50](https://github.com/[secure]/react-native-nitro-file-manager/issues/50)
* **adr:** match the ADRs that promised more than the code does ([88759da](https://github.com/[secure]/react-native-nitro-file-manager/commit/88759dadce2efdfaa36a430a65de9b18ab1adcc4))
* **adr:** record the pre-1.0 API decisions and the Xcode 27 requirement ([56fa342](https://github.com/[secure]/react-native-nitro-file-manager/commit/56fa34295c6a3dc7fc961fd3a2b8a2a0cf7fc74a))
* say which calls give a dropped Android background job a new one ([ecd165b](https://github.com/[secure]/react-native-nitro-file-manager/commit/ecd165ba4dab57c17d24749ed0c1bc62ab4c096e))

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
