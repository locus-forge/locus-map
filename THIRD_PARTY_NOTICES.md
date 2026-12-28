# Third-party notices

## `@locus-forge/locus-draw`

Used as a production dependency for presentation, shared automatic geometry,
cards, routes and the source route in Node and the browser. Map imports its
`scene`, `geometry`, `source`, `layout` and `graph-layout` subpaths; engine
loading is opt-in through `graph-layout/engines`. Both the source manifest and
the published npm archive declare a patch-compatible Draw range (`~X.Y.Z`) for
stable releases, while `package-lock.json` locks the tested exact version.
Map also installs the public 0.9.12 release as `@locus-forge/locus-draw-legacy`
for PlantUML conversion, diagnostics and reference files. Both releases use
the MIT License. Its complete
license text is retained at `licenses/locus-draw-MIT.txt` and copied to
`dist/licenses/locus-draw-MIT.txt`. The compiled viewer includes the Draw SVG icon catalog
through the `assets/browser` entry point.

## `@hpcc-js/wasm-graphviz` 1.29.2

Used only during fresh semantic/decision scene generation for Graphviz `dot`
placement. The package is distributed under the Apache License 2.0. Its complete
license text is retained at `licenses/wasm-graphviz-Apache-2.0.txt` and copied
to `dist/licenses/wasm-graphviz-Apache-2.0.txt` by the production build.

## `libavoid-js` 0.5.0-beta.5

Used only during fresh semantic/decision scene generation for orthogonal edge
routing. The package is distributed under the GNU Lesser General Public License
2.1 or later. The exact wrapper source is the upstream
[`v0.5.0-beta.5`](https://github.com/Aksem/libavoid-js/tree/v0.5.0-beta.5)
revision. That build uses Adaptagrams `v1.0.5`, whose C++ implementation is
[`cola/libavoid`](https://github.com/mjwybrow/adaptagrams/tree/v1.0.5/cola/libavoid).
The complete licence text is retained at `licenses/libavoid-js-LGPL-2.1.txt`
and copied to `dist/licenses/libavoid-js-LGPL-2.1.txt` by the production build.

The production build keeps the `libavoid-js` WebAssembly module separate from
the application entry chunk. Locus Draw owns peer discovery, asset preparation,
lazy loading and routing; Map supplies measured graph intent to `layoutGraph`
through `src/adapter/autoLayout/shared.js`. The former Map routing implementation
has been removed. The library's Node preparation helper copies the installed
WASM and complete upstream license texts to the generated deployment directory.

The browser requests `dist/layout-runtime/libavoid.wasm` from its own origin,
validates the bytes and uses a temporary Blob snapshot for initialization.
Vite also emits an unused `dist/assets/libavoid-*.wasm` copy (492,029 bytes with
the pinned build). That second output is not fetched at runtime. Both upstream
notices are also retained under `dist/layout-runtime/`, in addition to the
historical `dist/licenses/` copies. The Locus Draw MIT notice is also shipped under
`dist/licenses/locus-draw-MIT.txt`.

To rebuild that replaceable module, check out the wrapper revision above with
its upstream prerequisites installed (Git, Docker and Python 3), run
`python3 ./tools/generate.py`, then `npm run build`. Replace the project's
`libavoid-js` package with that resulting package while keeping the declared
`0.5.0-beta.5` API/version contract, regenerate the lockfile through the normal
dependency-review process, and run `npm run build`. The library resolves the
replacement's installed peer entry, prepares its `dist/libavoid.wasm` into the
deployment directory and validates the supported ABI before engine startup.
The Map build verifies the prepared binary, browser import boundary and shipped
licence texts. Runtime verification must additionally exercise actual routing
and local asset loading; it does not rely on a content-digest pin.

The source build uses parse5 (MIT) to read static HTML. Its license is included at `licenses/parse5-MIT.txt`.

Packaged Markdown uses markdown-it for CommonMark and pipe tables and js-yaml to recognize the leading metadata mapping. The bundled dependency notices are included in `licenses/markdown-reading-notices.txt`.

Markdown math uses @mdit/plugin-tex (MIT) to recognize LaTeX delimiters and KaTeX (MIT) to render equations with bundled styles and fonts. Their license texts are included in `licenses/markdown-reading-notices.txt`.
