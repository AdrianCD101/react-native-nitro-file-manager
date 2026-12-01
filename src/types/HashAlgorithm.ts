/**
 * Digest algorithms accepted by `File.hash`, which returns lowercase hex.
 * MD5 and SHA-1 are for compatibility checks, not security-sensitive verification.
 */
export type HashAlgorithm = "md5" | "sha1" | "sha256" | "sha512";
