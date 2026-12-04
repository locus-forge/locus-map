# Security

For a suspected vulnerability, use the repository's Security tab and private
reporting when it is available. If no private reporting option is shown, ask a
maintainer for a private channel without including vulnerability details, tokens
or source data in a public issue. Ordinary bugs belong in
[GitHub issues](https://github.com/locus-forge/locus-map/issues).

## Local trust boundary

The viewer and build server bind to loopback. Keep their addresses private:
the viewer's `#write=` fragment grants the ability to save the assigned document
or, in project mode, the documents registered in the supplied catalog.
Do not expose these servers as a multi-user service. A `.mjs` author is trusted
local Node code; the documented `.puml` route does not evaluate PlantUML includes.
Model, scene and asset validation still applies to imported documents.

## Dependency review

The December 2026 release uses official Excalidraw 0.18.1. Map parses
Markdown front matter with js-yaml 4.3.2 and its failsafe schema. This
version includes the fixes for excessive CPU use in the 4.x parser.
The source lock resolves Mermaid to DOMPurify 3.5.1. Verify the sanitizer
version in the compiled viewer as well as the consumer dependency tree
when rebuilding the archive.

The npm consumer audit continues to flag transitive dependencies from the
renderer and diagram parsers. Reviewed Excalidraw and Mermaid ID calls use a
default length or the fixed value 40. The Nano ID advisories concern caller
control over size. The lodash-es advisories concern template imports and
property-removal paths. KaTeX lists prototype pollution as a prerequisite
for its trust-bypass advisory. Recheck reachability when upgrading the
renderer or accepting new input paths. The consumer audit measures installed
packages and does not inspect prebundled code inside Draw.

See the upstream reports for [js-yaml](https://github.com/advisories/GHSA-2883-xcg3-v3hh),
[Nano ID sizes](https://github.com/advisories/GHSA-mwcw-c2x4-8c55),
[negative sizes](https://github.com/advisories/GHSA-28wg-ghj8-5hjv),
[integer overflow](https://github.com/advisories/GHSA-xwg4-73v4-xw9w),
[lodash template imports](https://github.com/advisories/GHSA-r5fr-rjxr-66jc),
[lodash property removal](https://github.com/advisories/GHSA-xxjr-mmjv-4gpg)
and [KaTeX](https://github.com/advisories/GHSA-238p-pmpm-9mq7).

CI secret scanning keeps the default Gitleaks rules. Its narrow exclusions cover
exact argument-redaction test lines, their path and rule together. New values
in the same test file remain detectable. Scan unpacked candidate archives too:
generated viewer code is not part of Git history.

The compiled official renderer also contains Excalidraw's public Firebase client
configuration. Its exact project identifier was compared with
[upstream Excalidraw 0.18.1](https://github.com/excalidraw/excalidraw/blob/v0.18.1/.env.production).
The scanner exception is limited to that exact value in compiled renderer paths,
with controls for another value and another path. Firebase client identifiers
are distinct from server/service-account credentials; appropriate API
restrictions and server rules remain necessary. This provenance classification
does not verify the upstream project's restrictions. See
[Firebase's API-key guidance](https://firebase.google.com/docs/projects/api-keys).
Other Google API keys remain detectable.
