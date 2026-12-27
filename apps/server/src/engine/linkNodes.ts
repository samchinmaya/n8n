import type { WorkflowNode } from "@n8n/types";


export type LinkedNode = WorkflowNode & { prev: string[] };

export function linkNodes(nodes: WorkflowNode[]): LinkedNode[] {

  const copies: LinkedNode[] = nodes.map((node) => ({ ...node, prev: [] }));


  const byId = new Map(copies.map((copy) => [copy.id, copy]));


  for (const node of copies) {
    for (const targetId of Object.values(node.next)) {
      const target = byId.get(targetId);
      if (!target) continue;
      if (!target.prev.includes(node.id)) {
        target.prev.push(node.id);
      }
    }
  }

  return copies;
}
