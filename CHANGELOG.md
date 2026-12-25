## [1.6.0](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.5.0...v1.6.0) (2026-12-25)

### ✨ Features

* **picker:** request a picked photo's location on Android ([07f2db7](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/07f2db7deb3e2e838ac88f615e701a970b3dfc28)), closes [#61](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/61)

### 🔄 Code Refactors

* **picker:** address the requestLocation review ([e40e721](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/e40e72133459e2fa11afd6a0786738483796ce42)), references [#61](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/61)

## [1.5.0](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.4.0...v1.5.0) (2026-12-25)

### ✨ Features

* **file:** read where a photo was taken with File.captureLocation ([4e83de7](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/4e83de7cb95f87fa2e074b6fca4b6417d1faa813)), references [#55](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/55)

### 🔄 Code Refactors

* **file:** address the captureLocation review ([cca8b6c](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/cca8b6cae5b94a798d55d31fdc530d4df6bc2bf1)), references [#55](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/55)

### 🛠️ Other changes

* **example:** refresh Podfile.lock for NitroFileManager 1.4.0 ([560c233](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/560c23300d8bc407190fa51f9178db51e43315a9))
* **format:** move the oxfmt config to oxfmt.config.ts ([aa61a4b](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/aa61a4b5f7ab535048c0092618e0d792c3135639))
* **lint:** update @cloudflare/oxlint-config to 0.4 ([3483d20](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/3483d2071550cc37d6b53ac2a3b1033819fa9cef))
* **lint:** update oxlint to 1.98 and oxfmt to 0.83 ([ac23859](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/ac238599e8b7ac960480c86aa11e06018e71af09))
* **lint:** update oxlint to 1.99, oxfmt to 0.84 and tsrs to 7.1.0 ([59bce56](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/59bce56e03241a20aad79e9a216ecf0caff19532))

## [1.4.0](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.3.0...v1.4.0) (2026-12-14)

### ✨ Features

* **file:** read a photo's capture date with File.captureDate ([e73b3df](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/e73b3df65ade88b5c4e7a22178cb5c83b0282c82)), closes [#45](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/45)
* **gallery:** save into a Photos album on iOS with ios.album ([9e1ead1](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/9e1ead1b455f6894228969cfa803233e7adaf15a))

### 🔄 Code Refactors

* **file:** address the captureDate review ([a8b3de8](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/a8b3de8ff36291dadf943948678609a1486f8c42))

### 🛠️ Other changes

* **example:** refresh Podfile.lock for NitroFileManager 1.3.0 ([72f0452](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/72f0452b10880d379b4be55a28bab02cd6467a3f))
* **lint:** replace the vendored anti-slop plugin with @cloudflare/oxlint-config 0.3 ([385024e](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/385024efde8dba1d96ed03c8869b23e8f381c26c))

## [1.3.0](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.2.2...v1.3.0) (2026-12-10)

### ✨ Features

* **gallery:** save into an Android album with android.album ([93763ec](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/93763ecf3f26ad7c8d7a314cb91d50432663834d)), references [#37](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/37)
* **network:** set the Android notification's words for background transfers ([92b9ce9](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/92b9ce91b1eba590927ede5b601ba41bb02c56a9)), references [#35](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/35)
* **sharing:** hide iOS share sheet activities with ios.excludedActivityTypes ([1562f4b](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/1562f4bbedd96e098bdea6f65581c129bec80890)), references [#36](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/36)

### 🔄 Code Refactors

* cut comments to the new comment rules ([f6bb1c4](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/f6bb1c4e7ed3cc6bca74ece42d1bd72301396ca2))
* **example:** name the AS-23 driver for hidden activities and split its screen ([0b87263](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/0b87263cd66ea66ba05766718b694b58d01e8334)), references [#36](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/36)
* **gallery:** share the folder-name checks and tighten the album tests ([066843b](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/066843bdfc4a51bd6f4d91058fc020ee54578b36)), references [#37](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/37)

### 📚 Documentation

* **adr:** tighten ADRs, remove historical notes, and align GLOSSARY ([b2a0531](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/b2a05314d5cd7c0582058f53a1f9389561295f4c))
* **agents:** add the ADR writing rules ([17c02aa](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/17c02aac9bc7fda9aacae379e56af3263de02d6a))
* **agents:** add the comment rules ([ebf63c8](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/ebf63c80c33da3ae1996b04841d42c1848982eb8))
* condense the site pages and README ([84a58c1](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/84a58c1e46318787c54cda04508cd7b49cc385c4))

### 🛠️ Other changes

* **example:** refresh Podfile.lock for NitroFileManager 1.2.2 ([726a562](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/726a562caf21c8ae3007f83ded36a7771249a979))
* refine Worth-fixing rules and ignore example/ios in Android Harness CI ([a7abfdb](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/a7abfdb055ff64e1a033044055db8cf11ee97f58))

## [1.2.2](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.2.1...v1.2.2) (2026-12-09)

### 🐛 Bug Fixes

* set peer floors to react-native 0.87 and nitro-modules 0.37.2 ([aa3351d](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/aa3351d25d27e3432da85f9bb3cff76cf85707ef)), references [#21](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/21)

## [1.2.1](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.2.0...v1.2.1) (2026-12-08)

### 🐛 Bug Fixes

* **android:** answer a shared attachment that is gone as not found ([5622108](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/56221083cfa9b62c26b00e99a5855caae1f605a2)), references [#17](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/17)
* **android:** forget a finished background job ([3ee306d](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/3ee306dec86c6388d5eb23ad92afcfbd7a763ea4)), references [#15](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/15)
* **ios:** accept every MIME spelling Apple maps to a file type ([634e1a8](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/634e1a85efdab733143db5e6c809c8349db97ad0)), references [#19](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/19)
* keep no shared payloads or open-in callbacks outside the test hooks ([37b808b](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/37b808bb63a8179d038787c0c3a529725fb6abf0)), references [#16](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/16)

### 📚 Documentation

* **site:** add the site's lib files the first commit missed ([7ea9521](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/7ea95211cc6972894bb28f4a529f448612802f62))
* **site:** keep the Next.js agent notes that next dev writes ([892260b](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/892260b78f1c581c53fa4e665c25afc460ea5263))
* **site:** realign the storage locations table ([1ac6d04](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/1ac6d0483d0a55d69914a3484e609fd212b27045))

## [1.2.0](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.1.0...v1.2.0) (2026-12-08)

### ✨ Features

* **picker:** pick photos and videos from the media library ([2d60e1f](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/2d60e1fabe6a4674b754790728b7f97f4c0a4a9c))

### 🐛 Bug Fixes

* **android:** reject a picked-folder move onto a folder as isADirectory ([3bf2302](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/3bf2302c35001f840896d32ecbe841d1fb7134f3)), references [#18](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/18)
* **android:** stream provider documents that cannot seek ([b0eacb7](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/b0eacb7e492707a2ae8045628f47aa4c14167093)), references [#18](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/18)

## [1.1.0](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.0.1...v1.1.0) (2026-12-08)

### ✨ Features

* **mock:** mock entries pass instanceof, and picker and share mocks honour aborted signals ([3895548](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/38955480c89654537b7440f2645254e757214aa3))
* **picker:** add onImportStart to pickFile and pickFiles ([0897270](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/089727043ddf1576d818b5fa049041223dd48cf3)), closes [#12](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/12)

### 🐛 Bug Fixes

* **android:** keep a finished or late export result when cancelled ([e1ab527](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/e1ab52726a3c622e7c0bdebad4571a8c51d5d68c)), references [#19](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/19)
* **android:** reject an aborted export only after its destination is removed ([61a6f87](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/61a6f878ad94bc44fe6ad931d46c06ed75535913)), references [#19](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/19)
* **android:** require background download destinations inside app storage ([6f744dd](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/6f744dd2eee20a7f3909ac7c05e92d604ba4ba96))
* deliver final request progress before settling ([58bfe41](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/58bfe41111ebb08f65b487e11399ef9fe3a0b1e5))
* **ios:** build with Xcode 26 ([03f8ea0](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/03f8ea08fa67cd32317a91f5b9a28f1296e3f194)), references [#error](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/error)
* **ios:** exclude picker registry from backups and redact share error logs ([745fb76](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/745fb7611b58649bc0cee95b3520ddab4be853f9))
* **ios:** handle background session events on a launch that runs no JS ([d9157c3](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/d9157c3130191045e5e1aa30081f584fee6fcedf))
* **network:** stop cross-origin redirects and cap upload reply bodies at 16 MiB ([f833208](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/f833208ad5c3ef00d5cc6ea802683eabba86ef4a))
* reject a touch() time that is not finite, before 1970 or past the latest Date ([ceab778](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/ceab7787321d39cb28cf9450c110c989860200c0)), references [#18](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/18)

### 🔄 Code Refactors

* **paths:** check path input without valibot ([cffae7c](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/cffae7c8e1120687cc21fb670bd85abe53f9f9c0))

### 📚 Documentation

* **adr:** record picking photos and videos from the media library ([516d139](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/516d139d1729cc8a637361662bb346e29208798b))
* **agents:** route semver bumps to the release guide and flag only new complexity ([ec80f46](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/ec80f46ae6d7d1e4a2c8435db390598dba7ffc39))
* document redirect, upload body, and filesystem security boundaries ([3246288](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/32462884905fc4604c899679121a001616f97cbe))
* record the touch() time range in ADR-0029 and the spec ([0b70d05](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/0b70d0505a3d1c695ba229113a89338b0356d64d)), references [#18](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/18)

### 🛠️ Other changes

* **deps:** update dependencies and lockfiles ([362a811](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/362a8119a327a94220879bdca3f51c0c7d5cac73))
* drop debug logging from codegen and refresh the example Podfile.lock ([f9bae83](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/f9bae83f53f3a470b2de417ed251097aef9d4cf4))

## [1.0.1](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.0.0...v1.0.1) (2026-12-07)

### 🐛 Bug Fixes

* **ios:** rename the watcher's native subscription struct to avoid a header clash ([1333f51](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/1333f51ed59cbf164a7671c6ca8398a5842f1cb1)), closes [margelo/nitro#1293](https://github.com/margelo/nitro/issues/1293)

### 📚 Documentation

* **adr:** audit the ADRs against the code and their proof ([26f12a9](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/26f12a9540ed0f76334d118ca548e3688ada7ee8))
* **adr:** record the reasons the archive kept and how to rerun the API 28 check ([2ec5f47](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/2ec5f476d162d6d384693227e6abd59a5b463e1e))
* **adr:** retire ADR-0019 and its one-test platform file rule ([eae2128](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/eae2128e4c9c27b3320b97b353f5aba1a1cadb66))
* **android:** match the missing-folder comment to ADR-0035 ([e8f721b](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/e8f721bcce52e58ced76cf36dc36a5b48069d12d))
* flag Harness suites that rely on unreset test hooks ([42a528f](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/42a528fd457b15fae916634bd938e857742daadd))
* name rename() as the async exception to bounded-is-sync ([9ddd658](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/9ddd658b39b27fa41cd1f519bff03f904b02e8b1))
* set a worth-fixing bar and record how releases run ([3c94825](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/3c94825758f52808255070eb54ca5bec0b1f3fe2))

### 🛠️ Other changes

* **deps:** bump actions/checkout from 4 to 7 ([d96feb4](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/d96feb4914b8ca8d4288c07fc7ebb4fcd750bfc8))
* **deps:** bump actions/setup-node from 4 to 6 ([cb73470](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/cb734703a44edfe4f9cc57cef6570ffdc049efd4))
* **example:** update Podfile.lock for NitroFileManager 1.0.0 ([cd337b0](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/cd337b0e0ff530448df8328b41e0321c26128db7))
* run format:check in bun run check ([867440b](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/867440bcdd3380f06c7601ab00fc492c107ee641))

## 1.0.0 (2026-12-02)

### ✨ Features

* build objects with FileSystem.file and FileSystem.directory ([36cfcde](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/36cfcde34a3d39cef08a2e42d2ca9a6d42afd202))
* initial public release ([7e24a66](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/7e24a660bb2ad6b70a63b34eadcd5a87e28bc6dd))
* let ShareProgress extend ByteProgress and add EntryCreateOptions ([560212e](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/560212ebf55e28082d95a1876051794041d6e7f8))
* name the read-and-write FileOpenMode 'readwrite' ([3247c2c](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/3247c2ca77f21547d6fc58551346da9948999245))
* reject busy and notForeground for retryable refusals ([ad3ef49](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/ad3ef4914220e56439baa6a35eec8b1009779c9a))
* reject content URIs in Paths and add EntryInfo.basename ([9dc52f4](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/9dc52f4ea5ea09728ddce4fde40c7aedc1e961c1))
* remove creationTime, which Android cannot report ([fbdafa5](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/fbdafa5df29e73bd39393afe58a82e3b977c10ef))
* rename read-write mode, share progress fields and Sharing.openWith ([e159296](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/e1592969b4a98b0029b9881ba77521ae3e5e694e))
* split creation options by entry kind ([2de6d9f](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/2de6d9f312cb5de847672f490f4b81bb19e76abe))
* take FileSystemError's cause, status and resume data as options ([0788750](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/0788750a894eaca3d4013164c54d9be53924da24))

### 🐛 Bug Fixes

* clear leftovers of the pre-1.0 renames ([4b40930](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/4b40930382f9d2511d40daa25669b7fc52ba3666))
* end share progress with bytesDone as a known totalBytes ([b3e36a5](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/b3e36a5a6df81aa6c1fc044f6745ef6f036ab988))
* finish the busy, notForeground and openWith changes ([040c7c9](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/040c7c9c9203beec1c0c98e8b42ddd6be168f299))
* **ios:** clear the Swift isolation and queue lifetime warnings ([2df05dd](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/2df05ddf2761a70119b83412316071d1013a2fbb))
* **ios:** require Xcode 27 and say so when the build uses an older one ([74d04fc](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/74d04fced5cb5f832e7f3f32dd22e4cd2bebbdfc))
* reject a pick or export with notForeground while the app is in the background ([e2aa665](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/e2aa6658a55b1dfea80155d4370256ced98b8416))
* reject permissionDenied when Android denies the app user-initiated jobs ([b073c17](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/b073c17690b9a490524c2fb6333ebc92fbd33cfa))

### 📚 Documentation

* **adr:** cite the new tests and declare what stays untested ([2f77a06](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/2f77a062d75062fddf76db0438886f368d8389be))
* **adr:** correct overstated proofs and stale lines ([f46011b](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/f46011be3644ec33d123f92f14b4a597d12008cd)), references [#50](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/50)
* **adr:** match the ADRs that promised more than the code does ([88759da](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/88759dadce2efdfaa36a430a65de9b18ab1adcc4))
* **adr:** record the pre-1.0 API decisions and the Xcode 27 requirement ([56fa342](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/56fa34295c6a3dc7fc961fd3a2b8a2a0cf7fc74a))
* align copy and pick cancellation docs with ADR-0018 and ADR-0021, fix README examples ([d7fdfcd](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/d7fdfcd5d3e406b2783150443eb7960f6c13df25))
* say which calls give a dropped Android background job a new one ([ecd165b](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/ecd165ba4dab57c17d24749ed0c1bc62ab4c096e))
* state the error-code policy and when directoryNotEmpty is thrown ([d8ee124](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/d8ee12407339b7e86a438e7442ad16bb4476fb20))

### 🛠️ Other changes

* drop the react peer dependency ([806bce2](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/806bce29a790b61f63c33847d7e4132e6a8b77e1))
* give package.json repository the object form npm expects ([d9b40c9](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/d9b40c929eedfdf3aeea7fa819f7cd99a0e8a53c))
* leave the release changelog to semantic-release ([0e79f43](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/0e79f430093e08bac4973a6d92a036cc8ecbdd7a))
* **release:** 1.0.0-next.1 [skip ci] ([97d2d48](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/97d2d48536a005be42d079ad9793c9a68347bdd3))
* **release:** 1.0.0-next.2 [skip ci] ([f1603ed](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/f1603ed599dc21b90e8bca2ad6ad24ea61139acf))
* **release:** 1.0.0-next.3 [skip ci] ([cf8c8ea](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/cf8c8ea56f8b1d8dc367bc901c2628f6c751cb94))
* **release:** 1.0.0-next.4 [skip ci] ([8f9896a](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/8f9896a096a4a64d44ca334c635f48b8ce8d1bb6))

## [1.0.0-next.4](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.0.0-next.3...v1.0.0-next.4) (2026-12-02)

### ✨ Features

* let ShareProgress extend ByteProgress and add EntryCreateOptions ([560212e](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/560212ebf55e28082d95a1876051794041d6e7f8))
* name the read-and-write FileOpenMode 'readwrite' ([3247c2c](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/3247c2ca77f21547d6fc58551346da9948999245))

### 🐛 Bug Fixes

* clear leftovers of the pre-1.0 renames ([4b40930](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/4b40930382f9d2511d40daa25669b7fc52ba3666))
* end share progress with bytesDone as a known totalBytes ([b3e36a5](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/b3e36a5a6df81aa6c1fc044f6745ef6f036ab988))
* reject a pick or export with notForeground while the app is in the background ([e2aa665](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/e2aa6658a55b1dfea80155d4370256ced98b8416))
* reject permissionDenied when Android denies the app user-initiated jobs ([b073c17](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/b073c17690b9a490524c2fb6333ebc92fbd33cfa))

### 📚 Documentation

* **adr:** cite the new tests and declare what stays untested ([2f77a06](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/2f77a062d75062fddf76db0438886f368d8389be))
* **adr:** correct overstated proofs and stale lines ([f46011b](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/f46011be3644ec33d123f92f14b4a597d12008cd)), references [#50](https://github.com/AdrianCD101/react-native-nitro-file-manager/issues/50)
* **adr:** match the ADRs that promised more than the code does ([88759da](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/88759dadce2efdfaa36a430a65de9b18ab1adcc4))
* **adr:** record the pre-1.0 API decisions and the Xcode 27 requirement ([56fa342](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/56fa34295c6a3dc7fc961fd3a2b8a2a0cf7fc74a))
* say which calls give a dropped Android background job a new one ([ecd165b](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/ecd165ba4dab57c17d24749ed0c1bc62ab4c096e))

## [1.0.0-next.3](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.0.0-next.2...v1.0.0-next.3) (2026-12-02)

### 🐛 Bug Fixes

* **ios:** clear the Swift isolation and queue lifetime warnings ([2df05dd](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/2df05ddf2761a70119b83412316071d1013a2fbb))
* **ios:** require Xcode 27 and say so when the build uses an older one ([74d04fc](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/74d04fced5cb5f832e7f3f32dd22e4cd2bebbdfc))

## [1.0.0-next.2](https://github.com/AdrianCD101/react-native-nitro-file-manager/compare/v1.0.0-next.1...v1.0.0-next.2) (2026-12-01)

### ✨ Features

* build objects with FileSystem.file and FileSystem.directory ([36cfcde](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/36cfcde34a3d39cef08a2e42d2ca9a6d42afd202))
* reject busy and notForeground for retryable refusals ([ad3ef49](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/ad3ef4914220e56439baa6a35eec8b1009779c9a))
* reject content URIs in Paths and add EntryInfo.basename ([9dc52f4](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/9dc52f4ea5ea09728ddce4fde40c7aedc1e961c1))
* remove creationTime, which Android cannot report ([fbdafa5](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/fbdafa5df29e73bd39393afe58a82e3b977c10ef))
* rename read-write mode, share progress fields and Sharing.openWith ([e159296](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/e1592969b4a98b0029b9881ba77521ae3e5e694e))
* split creation options by entry kind ([2de6d9f](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/2de6d9f312cb5de847672f490f4b81bb19e76abe))
* take FileSystemError's cause, status and resume data as options ([0788750](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/0788750a894eaca3d4013164c54d9be53924da24))

### 🐛 Bug Fixes

* finish the busy, notForeground and openWith changes ([040c7c9](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/040c7c9c9203beec1c0c98e8b42ddd6be168f299))

### 📚 Documentation

* align copy and pick cancellation docs with ADR-0018 and ADR-0021, fix README examples ([d7fdfcd](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/d7fdfcd5d3e406b2783150443eb7960f6c13df25))
* state the error-code policy and when directoryNotEmpty is thrown ([d8ee124](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/d8ee12407339b7e86a438e7442ad16bb4476fb20))

### 🛠️ Other changes

* drop the react peer dependency ([806bce2](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/806bce29a790b61f63c33847d7e4132e6a8b77e1))
* give package.json repository the object form npm expects ([d9b40c9](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/d9b40c929eedfdf3aeea7fa819f7cd99a0e8a53c))
* leave the release changelog to semantic-release ([0e79f43](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/0e79f430093e08bac4973a6d92a036cc8ecbdd7a))

## 1.0.0-next.1 (2026-12-01)

### ✨ Features

* initial public release ([7e24a66](https://github.com/AdrianCD101/react-native-nitro-file-manager/commit/7e24a660bb2ad6b70a63b34eadcd5a87e28bc6dd))
