"use client";
import ForceGraph2D, { type ForceGraphMethods, type ForceGraphProps, type LinkObject, type NodeObject } from "react-force-graph-2d";

export interface GNodeData { id: string; kind: "machine" | "contract" | "zone" | "activity" | "invoice" | "vendor"; label: string; status: string; live?: boolean; pulseAt?: number }
export type GNode = NodeObject<GNodeData>;
export type GLink = LinkObject<GNode, { kind: string }>;
export type GraphApi = ForceGraphMethods<GNode, GLink>;

export default function GraphCanvas({ fgRef, ...props }: ForceGraphProps<GNode, GLink> & { fgRef: React.MutableRefObject<GraphApi | undefined> }) {
  return <ForceGraph2D<GNode, GLink> ref={fgRef} {...props} />;
}
