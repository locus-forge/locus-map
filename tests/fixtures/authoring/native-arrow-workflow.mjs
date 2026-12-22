import { Scene, SCENE_EPOCH, layout, nodeCard } from '@locus-forge/locus-draw';

const scene = new Scene({ style: 'default', seed: 19, now: SCENE_EPOCH });
const node = (id, title, x, y) => ({
  id, label: title, block: nodeCard(scene, { id, x, y, title, width: 280 }).block,
});
const gateway = node('gateway', 'API Gateway', 40, 140);
const orders = node('service', 'Order Service', 470, 140);
const ledger = node('ledger', 'Order Ledger', 870, 350);
function relation(id, from, to, label, options) {
  const { arrow, label: caption } = layout.connectRouted(scene, from.block, to.block, { ...options, bindings: true, label });
  return { id, from: from.id, to: to.id, label, elements: [arrow, caption] };
}

export default {
  id: 'orders', title: 'Order processing', scene, nodes: [gateway, orders, ledger],
  relations: [
    relation('dispatch', gateway, orders, 'Dispatches', { from: 'right', to: 'left' }),
    relation('write', orders, ledger, 'Writes', { from: 'bottom', to: 'top', path: 'orthogonal' }),
  ],
};
