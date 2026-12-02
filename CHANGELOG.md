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
