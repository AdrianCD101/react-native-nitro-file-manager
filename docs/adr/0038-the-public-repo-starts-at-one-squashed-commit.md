# The public repo starts at one squashed commit

The public `AdrianCD101/react-native-nitro-file-manager` begins with one commit holding the tree as
it stood before the first release (decided 2026-12-01). The development history, 357 commits with
their issues and pull requests, stays in a private archive repo. That history holds local absolute
paths, simulator and emulator identifiers and the name of an unrelated app on the development
simulator, though no credentials. Rewriting it in place would not hide them: GitHub keeps
pull-request refs read-only and old commits reachable by SHA, and GitHub Support removes only
credentials.

## Considered options

- **A new repo with filtered history** (`git filter-repo`). Blame would survive, but every commit
  would need re-auditing for what the filter missed, and each `#NN` in a commit message would link
  to an unrelated issue in the new repo.
- **Rewriting this repo in place.** Pull-request refs would keep the old commits reachable.

## Consequences

- Issue numbers from before this point belong to the archive, so docs, tests and scripts carry no
  `#NN` references. Each was rewritten to stand on its own.
- The public repo is pushed from an orphan branch. A clone that holds the old history pushes only to
  the archive.
- ADR dates and "decided before ADRs" notes refer to history that is not public.
