// Purpose: Explain how Locus Map discovers a project's maps and opens a saved view.
// Output format: One interactive semantic Locus Map and its PNG preview.
// Composition: Project settings, an annotated folder tree and the matching workspace.
// Authored with: Locus Draw 0.9.3, Locus Map 0.6.6+local.1789b31
import { readFileSync } from 'node:fs'
import { Scene, inspectSceneQuality } from '@locus-forge/locus-draw'
import { drawWorkspace } from './source/layout.mjs'

const evidence = JSON.parse(readFileSync(new URL('./source/inspector.json', import.meta.url), 'utf8'))
const title = 'How Locus Map finds your project’s maps'
const question = 'How does a file become a page in the workspace? Follow the arrows from the project settings to the open view. Teal marks the same map on disk and in Contents.'

export default function workspace() {
  const scene = new Scene({ style: 'handwritten', seed: 505 })
  const { nodes, relations } = drawWorkspace(scene, title, evidence)
  const quality = inspectSceneQuality(scene, { targetDisplayWidth: 1440, annotatedCards: true })
  if (!quality.ok || quality.findings?.length) console.warn('Draw scene review', JSON.stringify(quality.findings))
  return {
    id: 'workspace-and-surfaces', title, question,
    profile: 'draw-scene-v1',
    scene, nodes, relations,
  }
}
