import type { Directory } from "react-native-nitro-file-manager";

import { setupCacheRoot } from "../harnessSupport";

/** Unicode file names, written as escapes so the source stays ASCII. */
export const NAMES = {
  /** "caf\u00e9 cr\u00e8me.txt" with precomposed accents. */
  latinNfc: "caf\u00e9 cr\u00e8me.txt",
  /** The same name with combining accents. */
  latinNfd: "cafe\u0301 cre\u0300me.txt",
  /** Chinese, Japanese, and Korean. */
  cjk: "\u4e2d\u6587\u6587\u4ef6 \u65e5\u672c\u8a9e \ud55c\uae00.txt",
  /** Surrogate pairs. */
  emoji: "trip \ud83c\udf0d\ud83d\ude80 photo\ud83d\udcf7.bin",
  /** Right-to-left script. */
  arabic: "\u0645\u0644\u0641 \u0639\u0631\u0628\u064a.txt",
  cyrillicGreek: "\u0444\u0430\u0439\u043b \u03b1\u03c1\u03c7\u03b5\u03af\u03bf.md",
  /** Combining marks that are not accents. */
  devanagari: "\u0939\u093f\u0928\u094d\u0926\u0940 \u092b\u093c\u0906\u0907\u0932.txt",
  thai: "\u0e44\u0e1f\u0e25\u0e4c\u0e20\u0e32\u0e29\u0e32\u0e44\u0e17\u0e22.txt",
} as const;

/** A cache directory for the calling suite, cleared first. Call it once inside a `describe`. */
export function setupUnicodeRoot() {
  const root = setupCacheRoot("harness-unicode");
  let sequence = 0;

  /** A fresh empty directory for one test. */
  function nextDirectory(): Directory {
    return root.createDirectory(`case-${++sequence}`);
  }

  return { nextDirectory };
}
