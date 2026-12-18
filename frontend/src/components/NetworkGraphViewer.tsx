"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import cytoscape, { Core } from "cytoscape";
import {
  Crosshair,
  Expand,
  Maximize2,
  RotateCcw,
  Route,
  Search,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Badge, Button, Card, CardHeader } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

export interface GraphNode {
  id: string;
  numeric_id: number;
  label: string;
  entity_code: string;
  entity_type: string;
  verification_status: string;
  confidence_score: number;
  extraction_method: string;
  degree: number;
  degree_centrality: number;
  betweenness_centrality: number;
  closeness_centrality: number;
  community_id: number | null;
  explanation: string;
  source_record_ids: number[];
}

export interface GraphEdge {
  id: string;
  numeric_id: number;
  source: string;
  target: string;
  label: string;
  relationship_type: string;
  evidence_reference: string;
  source_record_id: number | null;
  confidence_score: number;
  verification_status: string;
}

export interface NetworkPayload {
  investigation: { id: number; case_number: string; title: string; status: string };
  summary: { node_count: number; edge_count: number; community_count: number; pattern_count: number };
  nodes: GraphNode[];
  edges: GraphEdge[];
}

const TYPE_STYLE: Record<string, { color: string; shape: string; label: string }> = {
  PERSON: { color: "#2563EB", shape: "ellipse", label: "Person" },
  PHONE_NUMBER: { color: "#0D9488", shape: "round-rectangle", label: "Phone" },
  LOCATION: { color: "#D97706", shape: "diamond", label: "Location" },
  ORGANIZATION: { color: "#7C3AED", shape: "hexagon", label: "Organization" },
  BANK_ACCOUNT: { color: "#DC2626", shape: "rectangle", label: "Bank Account" },
  SOCIAL_MEDIA_ACCOUNT: { color: "#DB2777", shape: "tag", label: "Social Handle" },
  EMAIL: { color: "#0284C7", shape: "round-tag", label: "Email" },
  CASE_ID: { color: "#475569", shape: "octagon", label: "Case ID" },
};

export function NetworkGraphViewer({
  investigationId,
  data,
}: {
  investigationId: number;
  data: NetworkPayload;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<Core | null>(null);

  const [layoutMode, setLayoutMode] = useState<"cose" | "circle" | "breadthfirst">("cose");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [selectedRelTypes, setSelectedRelTypes] = useState<string[]>([]);
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [pathStart, setPathStart] = useState<string>("");
  const [pathEnd, setPathEnd] = useState<string>("");
  const [pathInfo, setPathInfo] = useState<string>("");

  const availableTypes = useMemo(
    () => Array.from(new Set(data.nodes.map((n) => n.entity_type))),
    [data.nodes]
  );
  const availableRelTypes = useMemo(
    () => Array.from(new Set(data.edges.map((e) => e.relationship_type))),
    [data.edges]
  );

  const filteredNodes = useMemo(() => {
    return data.nodes.filter((n) => {
      if (selectedTypes.length > 0 && !selectedTypes.includes(n.entity_type)) return false;
      return true;
    });
  }, [data.nodes, selectedTypes]);

  const filteredNodeIds = useMemo(() => new Set(filteredNodes.map((n) => n.id)), [filteredNodes]);

  const filteredEdges = useMemo(() => {
    return data.edges.filter((e) => {
      if (!filteredNodeIds.has(e.source) || !filteredNodeIds.has(e.target)) return false;
      if (selectedRelTypes.length > 0 && !selectedRelTypes.includes(e.relationship_type)) return false;
      return true;
    });
  }, [data.edges, filteredNodeIds, selectedRelTypes]);

  useEffect(() => {
    if (!containerRef.current) return;

    const elements = [
      ...filteredNodes.map((n) => ({
        data: {
          ...n,
          color: TYPE_STYLE[n.entity_type]?.color || "#334155",
          shape: TYPE_STYLE[n.entity_type]?.shape || "ellipse",
          size: Math.min(62, 30 + n.degree * 5),
        },
      })),
      ...filteredEdges.map((e) => ({
        data: { ...e },
      })),
    ];

    const cy = cytoscape({
      container: containerRef.current,
      elements,
      style: [
        {
          selector: "node",
          style: {
            "background-color": "data(color)",
            shape: "data(shape)" as unknown as "ellipse",
            width: "data(size)",
            height: "data(size)",
            label: "data(label)",
            color: "#0F172A",
            "font-size": "11px",
            "font-weight": 600,
            "text-valign": "bottom",
            "text-margin-y": 5,
            "text-background-color": "#FFFFFF",
            "text-background-opacity": 0.85,
            "text-background-padding": "2px",
            "border-width": 2,
            "border-color": "#FFFFFF",
          },
        },
        {
          selector: "edge",
          style: {
            width: 2,
            "line-color": "#94A3B8",
            "target-arrow-color": "#94A3B8",
            "target-arrow-shape": "triangle",
            "curve-style": "bezier",
            label: "data(label)",
            "font-size": "9px",
            color: "#475569",
            "text-rotation": "autorotate",
            "text-background-color": "#F8FAFC",
            "text-background-opacity": 0.85,
            "text-background-padding": "2px",
          },
        },
        {
          selector: ".dimmed",
          style: { opacity: 0.18 },
        },
        {
          selector: ".highlighted",
          style: {
            "border-width": 4,
            "border-color": "#101B33",
            "line-color": "#2563EB",
            "target-arrow-color": "#2563EB",
            width: 3.5,
            opacity: 1,
          },
        },
      ],
      layout: {
        name: layoutMode,
        animate: false,
        padding: 36,
      } as cytoscape.LayoutOptions,
    });

    cy.on("tap", "node", (evt) => {
      const nodeData = evt.target.data() as GraphNode;
      setSelectedNode(nodeData);
      setSelectedEdge(null);
      cy.elements().removeClass("highlighted dimmed");
      const hood = evt.target.closedNeighborhood();
      cy.elements().not(hood).addClass("dimmed");
      hood.addClass("highlighted");
    });

    cy.on("tap", "edge", (evt) => {
      const edgeData = evt.target.data() as GraphEdge;
      setSelectedEdge(edgeData);
      setSelectedNode(null);
      cy.elements().removeClass("highlighted dimmed");
      cy.elements().not(evt.target.connectedNodes().union(evt.target)).addClass("dimmed");
      evt.target.addClass("highlighted");
      evt.target.connectedNodes().addClass("highlighted");
    });

    cy.on("tap", (evt) => {
      if (evt.target === cy) {
        cy.elements().removeClass("highlighted dimmed");
        setSelectedNode(null);
        setSelectedEdge(null);
      }
    });

    cyRef.current = cy;
    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [filteredNodes, filteredEdges, layoutMode]);

  const handleSearch = () => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().removeClass("highlighted dimmed");
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;
    const matched = cy.nodes().filter((n) => String(n.data("label")).toLowerCase().includes(q));
    if (matched.length > 0) {
      const hood = matched.closedNeighborhood();
      cy.elements().not(hood).addClass("dimmed");
      hood.addClass("highlighted");
      cy.fit(hood, 60);
      setSelectedNode(matched[0].data() as GraphNode);
    }
  };

  const handleExpandDirect = () => {
    const cy = cyRef.current;
    if (!cy || !selectedNode) return;
    const node = cy.getElementById(selectedNode.id);
    if (node.empty()) return;
    const hood = node.closedNeighborhood();
    cy.elements().removeClass("highlighted dimmed");
    cy.elements().not(hood).addClass("dimmed");
    hood.addClass("highlighted");
    cy.fit(hood, 50);
  };

  const handleShortestPath = async () => {
    if (!pathStart || !pathEnd) return;
    try {
      const res = await apiFetch<{
        found: boolean;
        hop_count?: number;
        reason?: string;
        path: Array<{ id: number; name: string }>;
      }>(`/investigations/${investigationId}/shortest-path?source_id=${pathStart}&target_id=${pathEnd}`);

      const cy = cyRef.current;
      if (!res.found) {
        setPathInfo(res.reason || "No connecting path found.");
        return;
      }
      setPathInfo(`Shortest path (${res.hop_count} hops): ${res.path.map((p) => p.name).join(" → ")}`);
      if (cy) {
        cy.elements().removeClass("highlighted dimmed");
        let pathCollection = cy.collection();
        for (let i = 0; i < res.path.length; i++) {
          const nid = String(res.path[i].id);
          const nEl = cy.getElementById(nid);
          pathCollection = pathCollection.union(nEl);
          if (i < res.path.length - 1) {
            const nextId = String(res.path[i + 1].id);
            const edgesBetween = nEl.edgesWith(cy.getElementById(nextId));
            pathCollection = pathCollection.union(edgesBetween);
          }
        }
        cy.elements().not(pathCollection).addClass("dimmed");
        pathCollection.addClass("highlighted");
        cy.fit(pathCollection, 60);
      }
    } catch (err) {
      setPathInfo(err instanceof Error ? err.message : "Failed to compute path.");
    }
  };

  const resetView = () => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().removeClass("highlighted dimmed");
    cy.layout({ name: layoutMode, animate: false, padding: 36 } as cytoscape.LayoutOptions).run();
    cy.fit(undefined, 30);
    setPathInfo("");
  };

  const toggleType = (t: string) => {
    setSelectedTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  };

  const toggleRelType = (t: string) => {
    setSelectedRelTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  };

  return (
    <div className="space-y-4">
      {/* Controls Bar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                placeholder="Search entity node..."
                className="w-52 rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 text-xs focus:border-[#2563EB] focus:outline-none"
              />
            </div>
            <Button size="sm" variant="outline" onClick={handleSearch}>
              Find
            </Button>

            <select
              value={layoutMode}
              onChange={(e) => setLayoutMode(e.target.value as "cose" | "circle" | "breadthfirst")}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="cose">Force-Directed Layout</option>
              <option value="circle">Circular Layout</option>
              <option value="breadthfirst">Hierarchical Layout</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={() => cyRef.current?.zoom((cyRef.current?.zoom() || 1) * 1.2)}>
              <ZoomIn className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="outline" onClick={() => cyRef.current?.zoom((cyRef.current?.zoom() || 1) * 0.8)}>
              <ZoomOut className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="outline" onClick={() => cyRef.current?.fit(undefined, 30)}>
              <Maximize2 className="h-3.5 w-3.5" /> Fit
            </Button>
            <Button size="sm" variant="outline" onClick={resetView}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </Button>
          </div>
        </div>

        {/* Entity & Relationship Filters */}
        <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-500">Entity Types:</span>
            {availableTypes.map((t) => {
              const active = selectedTypes.length === 0 || selectedTypes.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => toggleType(t)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active ? "border-slate-300 bg-white text-slate-800" : "border-slate-200 bg-slate-100 text-slate-400"
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: TYPE_STYLE[t]?.color || "#334155" }}
                  />
                  {TYPE_STYLE[t]?.label || t}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-500">Relationships:</span>
            {availableRelTypes.map((rt) => {
              const active = selectedRelTypes.length === 0 || selectedRelTypes.includes(rt);
              return (
                <button
                  key={rt}
                  type="button"
                  onClick={() => toggleRelType(rt)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium ${
                    active ? "border-blue-200 bg-blue-50 text-blue-700" : "border-slate-200 bg-slate-100 text-slate-400"
                  }`}
                >
                  {rt}
                </button>
              );
            })}
          </div>
        </div>

        {/* Shortest Path Explorer */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-[#101B33]">
            <Route className="h-3.5 w-3.5 text-[#2563EB]" /> Shortest Path:
          </span>
          <select
            value={pathStart}
            onChange={(e) => setPathStart(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">Select source entity...</option>
            {data.nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label} ({n.entity_type})
              </option>
            ))}
          </select>
          <span className="text-slate-400">to</span>
          <select
            value={pathEnd}
            onChange={(e) => setPathEnd(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">Select target entity...</option>
            {data.nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label} ({n.entity_type})
              </option>
            ))}
          </select>
          <Button size="sm" onClick={handleShortestPath} disabled={!pathStart || !pathEnd}>
            Trace Path
          </Button>
          {pathInfo && <span className="ml-2 font-medium text-[#2563EB]">{pathInfo}</span>}
        </div>
      </Card>

      {/* Graph Canvas + Side Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <Card className="lg:col-span-3 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 bg-slate-50/60 text-xs text-slate-600">
            <span>
              Displaying <strong>{filteredNodes.length}</strong> nodes &amp; <strong>{filteredEdges.length}</strong> evidence-backed edges
            </span>
            <span>Drag nodes · Scroll to zoom · Click node/edge for provenance</span>
          </div>
          <div ref={containerRef} className="h-[540px] w-full bg-[#F8FAFC]" />
        </Card>

        <Card className="flex flex-col">
          <CardHeader title="Inspector Panel" subtitle="Click any node or edge" />
          <div className="p-4 flex-1 text-xs space-y-4 overflow-y-auto max-h-[520px]">
            {selectedNode ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="info">{selectedNode.entity_type}</Badge>
                  <Badge variant={selectedNode.verification_status === "verified" ? "success" : "warning"}>
                    {selectedNode.verification_status}
                  </Badge>
                </div>
                <div>
                  <p className="text-base font-bold text-[#101B33]">{selectedNode.label}</p>
                  <p className="text-slate-500">Code: {selectedNode.entity_code}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 space-y-1.5 border border-slate-200">
                  <p><strong>Degree:</strong> {selectedNode.degree}</p>
                  <p><strong>Degree Centrality:</strong> {selectedNode.degree_centrality.toFixed(4)}</p>
                  <p><strong>Betweenness:</strong> {selectedNode.betweenness_centrality.toFixed(4)}</p>
                  <p><strong>Closeness:</strong> {selectedNode.closeness_centrality.toFixed(4)}</p>
                  <p><strong>Cluster:</strong> {selectedNode.community_id ? `Cluster ${selectedNode.community_id}` : "—"}</p>
                </div>
                <div>
                  <p className="font-semibold text-[#101B33]">Interpretation</p>
                  <p className="mt-1 text-slate-600 leading-relaxed">{selectedNode.explanation}</p>
                </div>
                <div>
                  <p className="font-semibold text-[#101B33]">Source Record IDs</p>
                  <p className="mt-1 text-slate-600">
                    {selectedNode.source_record_ids.length > 0
                      ? selectedNode.source_record_ids.map((id) => `#${id}`).join(", ")
                      : "Derived link"}
                  </p>
                </div>
                <Button size="sm" className="w-full" onClick={handleExpandDirect}>
                  <Expand className="h-3.5 w-3.5" /> Highlight Direct Connections
                </Button>
              </div>
            ) : selectedEdge ? (
              <div className="space-y-3">
                <Badge variant="info">{selectedEdge.relationship_type}</Badge>
                <div>
                  <p className="font-semibold text-[#101B33]">Evidence Reference</p>
                  <p className="mt-1 text-slate-700">{selectedEdge.evidence_reference}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 space-y-1 border border-slate-200">
                  <p><strong>Source Record ID:</strong> {selectedEdge.source_record_id ? `#${selectedEdge.source_record_id}` : "—"}</p>
                  <p><strong>Confidence:</strong> {(selectedEdge.confidence_score * 100).toFixed(0)}%</p>
                  <p><strong>Status:</strong> {selectedEdge.verification_status}</p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg bg-slate-50 p-3 text-slate-600 border border-slate-200">
                  <div className="flex items-center gap-2 font-semibold text-[#101B33]">
                    <Crosshair className="h-4 w-4 text-[#2563EB]" /> Graph Legend
                  </div>
                  <div className="mt-2.5 grid grid-cols-1 gap-1.5">
                    {Object.entries(TYPE_STYLE).map(([k, v]) => (
                      <div key={k} className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: v.color }} />
                        <span>{v.label} ({k})</span>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="text-slate-500">
                  Select any entity node or connecting edge on the graph canvas to inspect its centrality metrics and source record evidence.
                </p>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
