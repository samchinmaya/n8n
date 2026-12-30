import { runWorkFlow } from "./runWorkFlow";
import { describe, expect, test } from "bun:test";
import type { WorkflowNode } from "@n8n/types";

const node = (id: string, type: string, next: Record<string, string>,params = {}): WorkflowNode => ({
  id,type,name:`node${id}`,position:{x:0,y:0},next,params
})
describe("runWorkFlow", () => {
  test("runs trigger -> set and saves each node's output", async () => {
    const nodes = [
      node("1", "manualTrigger", { default: "2" }),
      node("2", "set", { field: "status", value: "done" })]
    const outputs = await runWorkFlow(nodes);
    expect(Object.keys(outputs)).toEqual(["1", "2"]);
    expect(outputs["2"]).toMatchObject({ status: "done" })

  });
  test("passes the webhook body to the next node", async () => {
    const nodes = [node("1", "manualTrigger",{default:"2"}), node("2","set",{}, { field: "seen", value: true })]
    const outputs = await runWorkFlow(nodes, { orderId: 42 });
    expect(outputs["1"]).toMatchObject({ orderId: 42 });
    expect(outputs["2"]).toMatchObject({ orderId: 42, seen: true });

  });
  test("stops at a node with no outgoing edge", async () => {
    const nodes = [node("1", "manualTrigger",{default:"2"}), node("2", "set",{}, { field: "a", value: "1" })]
    const outputs = await runWorkFlow(nodes, []);
    expect(Object.keys(outputs)).toEqual(["1"]);
  });
  test("throw when there is no trigger", async () => {
    await expect(runWorkFlow([node("1","set",{default:"2"})],[])).rejects.toThrow("No Trigger Node found")
  })
  test("throws on a loop instead of runnign forever", async () => {
    const nodes = [node("1", "manualTrigger",{default:"2"}), node("2", "set",{}, { field: "a", value: 1 })]
    await expect(runWorkFlow(nodes)).rejects.toThrow('Workflow has a loop:node"node1"')
  })
});
