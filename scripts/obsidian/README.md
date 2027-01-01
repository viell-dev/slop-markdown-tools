# Obsidian verification dependencies

This Linux Docker harness runs the real Obsidian app in Live Preview and Reading
view. Follow the [testing procedures](../../internals/testing.md#obsidian-host)
for workloads, the verified baseline, explicit latest checks and retained
evidence. These dependencies are separate from the published mdrefine package.

## Download ownership

`wdio-obsidian-service` 3.5.0 uses `obsidian-launcher` 3.5.0 to download the
Obsidian installer and application, and Electron's matching ChromeDriver. It
supplies both executable paths before WebdriverIO starts:

- The Linux AppImage comes from the Obsidian publisher and is extracted with
  `7z-wasm`. The executable is cached under
  `obsidian-installer/linux-x64/Obsidian-VERSION/`.
- The separately selected app arrives as `.asar.gz`; Node's gzip decompressor
  writes `obsidian-app/obsidian-VERSION.asar`.
- `@electron/get` downloads the matching Electron release's ChromeDriver ZIP,
  verifies it against the release's SHA-256 checksums, and `7z-wasm` extracts it
  under `electron-chromedriver/linux-x64/ELECTRON-VERSION/`.

The launcher stages downloads and extraction before publishing a cache entry.
Existing entries are reused. Metadata refreshes after 30 minutes, with valid
cached metadata retained on network failure. The launcher does not revalidate
every existing extracted executable. A missing, non-file or non-executable
browser or driver fails before session startup; investigate that version's cache
entry and the service setup rather than enabling another downloader.

## Provided binaries boundary

The private, locally authored MIT package in `provided-binaries/` replaces
`@puppeteer/browsers` through the harness's direct file dependency and matching
npm override. This is a deliberately smaller contract, not a compatible
Puppeteer fork. It supplies the nine named runtime imports used by `@wdio/utils`
9.33.1: browser/channel constants, six functions and a `Cache` constructor. The
functions and constructor fail explicitly when automatic browser setup is
attempted. It downloads and extracts nothing.

The configured Obsidian service already owns all required downloads. Its cold
and warm startup paths were checked before removing the unused fallback. This
removes the installed `extract-zip` and proxy/PAC/get-uri/basic-ftp chains
rather than leaving vulnerable dependencies behind an unused helper. FTP and PAC
configuration retrieval are unsupported here; the active publisher downloads use
HTTPS. General WebdriverIO browser downloading is outside this harness's
contract.

`service.mjs` re-exports the upstream worker and wraps its launcher: after
awaiting the existing download/setup hook, it validates both executables and
throws WebdriverIO's fatal `SevereServiceError` on failure. Ordinary session
hooks log their errors and continue, so they cannot enforce this contract.

mdrefine maintainers own this small boundary and its executable checks. On a
WDIO or service update, inspect its actual imports and startup behavior before
changing the contract. Remove the replacement only when a supported dependency
path removes the affected FTP and ZIP chains, clean npm resolution/audit proves
that graph, and actual cold/warm Obsidian checks preserve both views, controls,
observed versions and baseline/latest selection. If another automatic download
becomes necessary, revisit [#639] and [#640] before enabling it. A source merge,
published release and verified local adoption are separate events.

`node verify-dependencies.mjs` runs during the image build after `npm ci`. It
checks actual resolution from WebdriverIO, the absent dependency modules, the
real provided-binary branches, fatal launcher errors and explicit missing-binary
fallback failures. `obsidian-dependencies.test.ts` checks the provided-binary
validator, disabled operations and pruned lockfile in ordinary CI. Native
Obsidian jobs exercise the service and actual host; these offline checks do not
replace them.

The `serialize-javascript` 7.1.7 override remains: `@wdio/mocha-framework`
9.33.1 uses Mocha 10.8.2, whose `^6.0.2` range cannot select a version without
[its published advisories]. Mocha uses it only to run test files in parallel
workers, which this harness does not do. Remove the override only when its
owning chain disappears, or a supported update resolves a safely patched version
without it and clean installation, audit, Mocha execution and actual Obsidian
evidence pass. This pin is separate from the removed downloader chains.

Two overrides select minimatch 11 for the paths that GHSA-g3hv-75wg-m249 affects
([#837]). `@wdio/config` 9.33.1 requests glob `^10.2.2`, whose minimatch 9 has
no fixed release, so its glob is pinned to 15.0.21; `@wdio/config` calls only
`sync(pattern, { cwd, matchBase })`, which glob 15 keeps. Archiver 8.0.0
requests readdir-glob `^3.0.0`, so readdir-glob is pinned to 4.0.0, whose code
is identical to 3.0.0 apart from requiring minimatch 11 and Node.js 20. The
minimatch 3 and 5 copies under Mocha, filelist and recursive-readdir lie outside
the advisory's range. Remove each override when its parent's own range selects a
fixed minimatch, after clean installation, audit and actual Obsidian evidence.

Another selects a fixed version for advisories whose defects the harness does
not reach. Mocha 10.8.2 requests glob `^8.1.0`, which [GHSA-c6wh-w8c3-cv3g]
affects without a fixed 8.x release, so its glob is also pinned to 15.0.21;
Mocha calls only `hasMagic()` and `sync()`. On 2027-01-01, 15.0.21 was the first
version outside all of [glob's published advisories], some of which have no
fixed 14.x release. Those fixed since 14.0.6 concern the `ignore` and
`includeChildMatches` options, which neither parent sets. Remove each override
when its parent's own range selects a fixed version, with the same evidence.

`deepmerge-ts` 9.0.0 replaces the `^8` line that the WebdriverIO packages
request, because [GHSA-p5px-fvmx-hxch] has no fixed 8.x release. They call only
`deepmerge()` and `deepmergeCustom({ mergeArrays })`, which version 9 keeps.
`modern-tar` 0.8.7 replaces geckodriver's `^0.7.3`, because
[GHSA-j623-49p3-cqv8] has no fixed 0.7.x release. geckodriver uses it only to
unpack a Firefox driver, which this harness never downloads. Remove each
override when its parents' own ranges select a fixed version, with the same
evidence.

The private package in `disabled-cheerio/` replaces cheerio in the same way as
the provided binaries. WebdriverIO 9.33.1 imports cheerio only inside
`getHTML()`, which this harness does not call: its tests read pages with
`browser.execute()`. cheerio 1.2.0, the newest release, requires domutils 3 and
parse5 7, which [GHSA-42h4-gpjh-8xhf], [GHSA-67qx-9g9r-35qr],
[GHSA-wp8c-jm64-5g84] and four moderate advisories affect without a fixed
release in those ranges, and it does not work with domutils 4. The replacement's
`load()` fails with an explanation, and `verify-dependencies.mjs` checks that
WebdriverIO resolves it. Remove it when WebdriverIO's range selects a cheerio
that requires fixed versions, after clean installation, audit and actual
Obsidian evidence, or sooner if a test needs `getHTML()`.

The `tar` 8.2.4 override is scoped to `wdio-obsidian-service` 3.5.0 for the
published archive advisories, the first of which [#1022] tracked. The service
uses `tar.create()` on its Android path, where it reads chunks by async
iteration. tar 8 still supports this use under Node.js 24. The Linux desktop
harness does not use this path. Remove the override when the service drops the
dependency or its own range resolves a fixed version, after a clean install,
audit and desktop Obsidian check.

## Evidence limits

The container runs as nonroot with a read-only checkout, synthetic documents and
no forwarded credentials. Network access remains enabled; output and the named
download cache are writable. Removing a container does not erase that cache on a
persistent host. Trusted downloads and cache reuse are not proof of safe
extraction of hostile archives, and the unchanged `7z-wasm` path is not a newly
audited archive implementation.

[#639]: https://github.com/viell-dev/slop-markdown-tools/issues/639
[#640]: https://github.com/viell-dev/slop-markdown-tools/issues/640
[#837]: https://github.com/viell-dev/slop-markdown-tools/issues/837
[#1022]: https://github.com/viell-dev/slop-markdown-tools/issues/1022
[GHSA-c6wh-w8c3-cv3g]: https://github.com/advisories/GHSA-c6wh-w8c3-cv3g
[glob's published advisories]: https://github.com/isaacs/node-glob/security/advisories
[its published advisories]: https://github.com/yahoo/serialize-javascript/security/advisories
[GHSA-p5px-fvmx-hxch]: https://github.com/RebeccaStevens/deepmerge-ts/security/advisories/GHSA-p5px-fvmx-hxch
[GHSA-j623-49p3-cqv8]: https://github.com/ayuhito/modern-tar/security/advisories/GHSA-j623-49p3-cqv8
[GHSA-42h4-gpjh-8xhf]: https://github.com/advisories/GHSA-42h4-gpjh-8xhf
[GHSA-67qx-9g9r-35qr]: https://github.com/advisories/GHSA-67qx-9g9r-35qr
[GHSA-wp8c-jm64-5g84]: https://github.com/advisories/GHSA-wp8c-jm64-5g84
