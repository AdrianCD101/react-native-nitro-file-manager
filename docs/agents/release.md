# Releasing

- The Release workflow runs only when started by hand. A push publishes nothing.
  - Prerelease, `1.0.0-next.N` on dist-tag `next`: `gh workflow run release.yml --ref next`.
  - Release, on dist-tag `latest`: `gh workflow run release.yml --ref main`.
- semantic-release picks the version from Conventional Commits since the last release on that
  branch. A `!` or a `BREAKING CHANGE` footer makes a major release.
- npm publishes through trusted publishing (OIDC) with provenance. No token is involved.
- The release commit, `chore(release): <version> [skip ci]`, skips CI. When it is a PR's head, the
  PR gets no checks: start `ci.yml`, `ios-build.yml` and `harness-android.yml` by hand on that
  branch. The iOS Harness (`harness-ios.yml`) runs only on demand, on the `xcode-27` runner.
- After a release from `main`, fast-forward `next` to `main` so it carries the release commit.
- The ruleset "Protect release branches" blocks force-pushes and deletion of `main` and `next`.
- semantic-release also pushes `refs/notes/semantic-release-<tag>`. If GitHub rejects that push,
  the tag exists but nothing was published, and a rerun publishes nothing until the tag is
  deleted. Ask the user before deleting a tag.
