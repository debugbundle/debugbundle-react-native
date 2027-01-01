# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

## [3.3.4] - 2027-01-01

- Safely read native `DOMException` name/message getters, tolerate built-in `ErrorPrepareStackTrace` and prototype `stack` getters, and parse anonymous Hermes `address at` frames cleanly.
- Guard global `unhandledrejection` listener and Android `getStatus()` bridge method so instrumentation degrades safely without escaping into host code.
- Adopt Swift `v3.3.3` (immutable Git-tag pod for bare apps and Expo) and Android `3.3.1` (Maven Central).

## [3.3.3] - 2026-12-26

- Defer iOS Simulator boot until after `xcodebuild`, bound `xcrun` timeouts, retry `simctl install` after a clean simulator reboot, and shut down simulators/connections in `finally` to eliminate `xcode-27` release hangs. Retains Swift `v3.3.1` and Android `3.3.0`.

## [3.3.2] - 2026-12-26

- Reclaim iOS Simulator memory and derived data between published Swift release checks on `xcode-27` so the release workflow completes reliably. Retains Swift `v3.3.1` and Android `3.3.0`.

## [3.3.1] - 2026-12-25

- Adopt Swift `v3.3.1` (immutable Git-tag pod for bare apps and Expo) with the iOS Simulator available-memory fallback fix, while retaining Android `3.3.0` on Maven Central.

## [3.3.0] - 2026-12-25

- Preserve `Request.headers` when intercepting `fetch` requests and avoid double-capturing `fetch`/`XMLHttpRequest` calls.
- Guard synchronous `isProbeActive()` checks and default `breadcrumbsOnErrorOnly` to `true`.
- Align privacy conformance across JavaScript and native bridges, and adopt Android `3.3.0` (Maven Central) and Swift `v3.3.0` (immutable Git-tag pod for bare apps and Expo).

## [3.2.1] - 2026-12-13

- Redact security source secrets and reference keys in telemetry. Use Android and Swift 3.2.1, with the immutable Swift Git pod for bare apps and Expo.

## [3.2.0] - 2026-11-25

- Add exact-key redaction across JavaScript and both native bridges.
- Use Android SDK 3.2.0 and Swift SDK 3.2.0. Bare React Native uses the immutable Swift Git pod, and the Expo config plugin adds that source during prebuild.

## [3.1.4] - 2026-11-15

- Preserve invalid-return fallback when optional evidence is both malformed and oversized; cover mixed evidence fields with the shared hook-budget corpus.

- Preserve application `beforeSend` redaction when optional exception evidence exceeds the combined 32 KiB UTF-8 JSON limit. Reduce optional evidence before invalid-return fallback, retain the replacement primary and ordinary custom context, and remove a related typed reference. Exact-boundary and malformed-return regressions cover the unchanged receiving contract.


## [3.1.3] - 2026-11-15

- Select the qualified Android 3.1.3 and Swift Git 3.1.4 native documentation patches; retain the existing supported native floor.

- Align installation, initialization, integrations, first-event verification and configuration documentation with the shared SDK pattern. Keep credentials, delivery modes and runtime lifecycle requirements explicit.
- Runtime APIs and capture behavior are unchanged; this patch updates distributed documentation and package version metadata.


## [3.1.2] - 2026-11-09

- Redact standalone organisation invitation and ownership-transfer credentials from free text before retention or transport, using the shared 27-case privacy corpus. Preserve capture APIs, event schemas and supported platform floors.
- Existing installations adopt this protection when explicitly upgraded.

## [3.1.1] - 2026-11-06

- Support Swift 3.1.2 through an immutable Git CocoaPods source while retaining the compatible Swift >=3.1.1 minimum. Expo prebuild configures it idempotently, preserving explicit consumer declarations; bare consumers add the documented Podfile declaration. Require Android 3.1.1 and retain published native consumer gates.

- Preserve native JS errors and causes in console.error records. Avoid a second capture when the previous ErrorUtils handler synchronously echoes the exact Error to console; preserve host output.
- Existing event schemas remain compatible; complete exception inputs may create new future fingerprints. Consumer installations require an explicit upgrade.

### 3.1.0 — 2026-11-01

- Reuse bounded custom privacy patterns and sensitive-key lookups within each
  protection operation, preserving literal matching and caller-policy isolation.
- Add complete-path evidence capabilities, bounded structured JS errors,
  synchronous operation scopes, and opt-in explicit recovery observations.
- Forward evidence options and native proof through the existing Android and iOS
  bridges, with Android 3.1.0 and Swift 3.1.1 or later in the compatible 3.x line.
- Require the Swift native deadline fix so cancellation does not wait for a late URLSession callback.
- Validate owned before-send replacements against the complete canonical event
  contract, retain allowed event/SDK metadata changes, and repeat privacy and
  bounded association checks before native handoff.
- Preserve native device hydration, reject unsafe error getters and recursive
  causes, and document unavailable engine evidence without inventing locations.
- Keep fatal JS evidence smaller and bypass application hooks on that path.

## [3.0.1] - 2026-09-26

### Fixed

- Adopt Android 3.0.1 and require Swift 3.0.1 or later in the compatible 3.x line, bringing the native acknowledgement and bounded retry repairs into React Native installs. The TypeScript facade and native bridge APIs are unchanged.
- Align embedded SDK versions and published-consumer pins with the patch release, and refresh native release and persistence guidance.

## [3.0.0] - 2026-09-25

### Changed

- Bound pending native probe and context calls with the shared event bridge budgets, contain throwing capture context accessors, and sanitize context field names before retaining or handing off values. Context keeps at most 50 fields with 128-character keys; saturated probes and context updates are best-effort drops.

- Reject locally disabled or below-threshold logs and disabled request capture before JavaScript context redaction and `beforeSend`; filtered console records skip argument formatting when the SDK client exposes its eligibility check.
- Limit unresolved native bridge event calls to 256 and 4 MiB, with 32 calls and 1 MiB reserved for errors and exceptions. Individual retained events are capped at 64 KiB; calls above capacity are discarded so a stalled bridge cannot retain an unbounded promise backlog.

## [2.0.0] - 2026-09-21

### Security

- Enforce mandatory JavaScript capture protection before and after `beforeSend` and before native bridge calls, including the legacy bridge fallback.

### Changed

- Pin the protected Android 2.0.0 and Swift 2.0 release lines and fail the release when any wrapper, bridge, podspec, Android, or smoke-test version drifts.
- Require published-native Android 17/API 37.0 and Xcode 27/iOS 27 app-delivery gates before npm publication.

## [1.3.0] - 2026-09-12

### Changed

- License first-party SDK code under Apache-2.0 and ship consistent package licensing metadata and license text.
- Use Android1.3.1 with complete packaged Apache licenses and the Apache-2.0 Swift SDK1.3.0.
- Publish npm releases through GitHub Actions trusted publishing without an npm token.

## 1.2.0 - 2026-07-29

- Preserve React Native SDK identity, original JavaScript error fields, service, correlation, context, probes, and mobile metadata through additive Android and Swift external-event APIs.
- Compose JavaScript request observations with native capture policy, remote probes, trigger tokens, queue/transport/redaction settings, headers, sampling, and probe configuration.
- Normalize integer-valued JavaScript numbers recursively at the Android bridge so native request capture policy and integer envelope fields retain their canonical types.
- Added the universal `beforeSend` hook, a committed npm lockfile, frozen installs, npm/pnpm/Yarn clean-package smokes, Android/iOS runtime delivery lanes, and Expo development-build verification.
- Coordinate native Android artifacts explicitly during clean Android and Expo builds so source validation never resolves an unrelated published native version.
- Resolve native modules through Metro-visible React Native imports, provide the generated iOS TurboModule implementation for New Architecture apps, preserve scalar context through an object-safe additive bridge, and retain merged app context on canonical request envelopes.
- Added a real RN 0.85 New Architecture iOS simulator smoke that verifies exception and failed-request delivery through the packed npm package, native Swift queue, and HTTP ingestion acknowledgement.
- Prepare the coordinated `1.2.0` source line with Android/Swift `1.2` requirements, enforce per-file TypeScript coverage, and block npm publication until clean Android and iOS apps compile against the published native artifacts.
- Add bare React Native 0.85 Android and Expo SDK 57 / React Native 0.86 Android end-to-end build verification, including consumer-safe Kotlin metadata validation.
- Add repository-local Android Java, Swift, and Objective-C++ wrapper tests and
  enforce at least 80% line coverage for every handwritten native bridge
  source in Make and CI.
- Preserve React Native 0.76 New Architecture codegen discovery by exporting
  package metadata, accept both generated iOS header layouts, and give
  unaccelerated Android runtime smokes enough time and diagnostics to
  distinguish slow startup from bridge or ingestion failures.
- Preserve the legacy arbitrary-value Android `setContext` bridge through
  React Native's New Architecture-compatible `Dynamic` type so module parsing
  cannot crash the host process before initialization.

## 1.1.0

- Added path-scoped immediate client-error promotion while retaining context-only handling for unpromoted client errors.

## 1.0.0

- Declared the React Native Android/iOS package line stable.
