// Translate the admitted private launch scope to the existing authoring binding contract.
export function sourceBindings(input) {
  const repositories = {},
    documents = {};
  for (const source of input.sources) {
    if (source.type === 'repository') repositories[source.identity] = { root: source.root };
    else
      documents[source.identity] = {
        root: source.root,
        path: source.path,
        revision: source.revision,
        origin: { root: source.originRoot, path: source.originPath },
      };
  }
  return { repositories, documents };
}
