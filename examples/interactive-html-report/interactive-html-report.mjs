export default {
  schemaVersion: 1,
  id: 'interactive-html-report',
  title: 'Interactive HTML Report Example',
  question: 'How does Locus Map preview a self-contained interactive HTML report beside a diagram?',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [
    {
      id: 'experiment-pipeline',
      label: 'Experiment Pipeline',
      kind: 'component',
      body: 'Generates training metrics and exports a single-file interactive HTML dashboard.',
      materials: ['materials/summary.md'],
    },
    {
      id: 'evaluation-dashboard',
      label: 'Evaluation Dashboard',
      kind: 'component',
      body: 'Attaches a self-contained HTML report with interactive tabs, charts, and filters.',
      details: 'Click Preview HTML to inspect the interactive dashboard in a sandboxed floating window, or choose Open in browser to view it in a new tab.',
      materials: [
        { original: 'materials/experiment-report.html' },
        'materials/summary.md',
      ],
    },
    {
      id: 'release-gate',
      label: 'Release Gate',
      kind: 'decision',
      body: 'Compares candidate latency and precision before promoting a model.',
      materials: ['materials/summary.md'],
    },
  ],
  relations: [
    {
      id: 'pipeline-to-dashboard',
      from: 'experiment-pipeline',
      to: 'evaluation-dashboard',
      label: 'emits single-file HTML report',
    },
    {
      id: 'dashboard-to-gate',
      from: 'evaluation-dashboard',
      to: 'release-gate',
      label: 'informs promotion check',
    },
  ],
};
