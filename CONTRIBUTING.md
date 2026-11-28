# Contributing

Thank you. Three rules keep the kit what it is:

1. **Node built-ins only.** No dependencies, no build step, no network calls. A user should be able to read the
   whole thing.
2. **Installers stay dry-run by default** and back up every file they change. If your change writes somewhere
   new, the dry run must list it.
3. **Every guard has a test that fails when the guard is removed.** Run both before you open a pull request:

   ```sh
   npm test          # 145 tests; uses a temporary home folder, never yours
   npm run mutate    # 224 mutations; every one must be KILLED
   ```

   The full mutation run is long: about an hour on a fast machine measuring eight copies at once, and far
   longer one at a time. `node mutate.mjs --jobs 4` measures four copies at once, and
   `--shard 1/2` on one machine with `--shard 2/2` on another splits the list between them, the way CI does.
   CI measures on Ubuntu only, so a mutation of a guard only Windows has is SKIPPED there: if you change one,
   measure it on Windows with `--only`, and mark a new one `'win32'` in `mutate.mjs`.

   If you add a guard, add a line to `mutate.mjs` that breaks it, and a test that notices.

   If you change `.github/fence/`, run `npm run fence` as well. That check refuses web pages, office documents and
   links to hosted Claude pages, because this repo holds code and guides and its whole history is public. It catches
   slips only: it cannot see words copied by hand, and it looks at a branch only once that branch becomes a pull
   request. So please keep pages off every branch, not just `main`.

The diagrams in `assets/diagrams/` are generated. To change one, edit its source in `assets/diagrams/src/`, run
`node assets/diagrams/src/build.mjs` and `node assets/diagrams/src/build.mjs --theme dark`, and commit the SVGs
with the source. Both builds must exit 0, and CI fails if the committed SVGs differ from a fresh build. The checks
are listed in `assets/diagrams/src/README.md`.

One change per pull request, with a sentence on what a user will see differently. British spelling in prose
(`licence`, `behaviour`); code identifiers as they are.

By contributing you agree that your contribution is licensed under the Apache License 2.0, like the rest of the
kit.
