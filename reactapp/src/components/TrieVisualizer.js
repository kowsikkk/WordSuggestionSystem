import React, { useEffect, useMemo, useRef, useState } from 'react';

const LEVEL_HEIGHT = 72;
const NODE_SPACING_X = 52;
const NODE_RADIUS = 17;
const PADDING_X = 36;
const PADDING_TOP = 32;
const PADDING_BOTTOM = 40;

function computeTreeLayout(root) {
  if (!root) {
    return { nodes: [], edges: [], width: 420, height: 220 };
  }

  let leafCounter = 0;
  const nodes = [];
  const edges = [];

  function assignPositions(node, depth) {
    const id = `${depth}-${node.fullWord || 'root'}-${nodes.length}`;
    const children = Array.isArray(node.children) ? node.children : [];

    let x;
    const childResults = [];

    if (children.length === 0) {
      x = leafCounter * NODE_SPACING_X;
      leafCounter += 1;
    } else {
      for (const child of children) {
        childResults.push(assignPositions(child, depth + 1));
      }
      x = (childResults[0].x + childResults[childResults.length - 1].x) / 2;
    }

    const y = PADDING_TOP + depth * LEVEL_HEIGHT;

    const layoutNode = {
      id,
      x,
      y,
      depth,
      label: node.label,
      fullWord: node.fullWord,
      isEndOfWord: Boolean(node.isEndOfWord),
      onPath: Boolean(node.onPath),
      childCount: node.childCount || 0,
      omittedChildren: node.omittedChildren || 0,
    };

    nodes.push(layoutNode);

    for (const childLayout of childResults) {
      edges.push({
        id: `${id}->${childLayout.id}`,
        x1: x,
        y1: y,
        x2: childLayout.x,
        y2: childLayout.y,
        onPath: layoutNode.onPath && childLayout.onPath,
      });
    }

    return layoutNode;
  }

  assignPositions(root, 0);

  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y > maxY) maxY = n.y;
  }

  const shiftX = PADDING_X - minX;
  for (const n of nodes) {
    n.x += shiftX;
  }
  for (const e of edges) {
    e.x1 += shiftX;
    e.x2 += shiftX;
  }

  const width = Math.max(360, maxX - minX + PADDING_X * 2);
  const height = Math.max(200, maxY + PADDING_BOTTOM);

  return { nodes, edges, width, height };
}

export default function TrieVisualizer({
  trieData,
  loading,
  error,
  depth,
  disabled = false,
  disabledMessage = 'Trie visualization will load once the server and word dataset are ready.',
  onDepthChange,
  onSelectPrefix,
}) {
  const [hoveredNode, setHoveredNode] = useState(null);
  const [canScrollTree, setCanScrollTree] = useState(false);
  const scrollAreaRef = useRef(null);
  const userScrolledRef = useRef(false);

  const layout = useMemo(() => {
    if (!trieData || !trieData.subtree) return null;
    return computeTreeLayout(trieData.subtree);
  }, [trieData]);

  const traversedPath = (trieData && trieData.traversedPath) || [];
  const prefixExists = trieData ? trieData.prefixExists : true;

  // Keep moderate trees fitted inside wide containers; scroll horizontally on narrow/wide trees so nodes stay readable
  const shouldScrollWide = Boolean(layout && layout.width > 560);

  // Center the horizontal scroll position on the subtree root node when a tree renders or container resizes (before manual scroll)
  useEffect(() => {
    const el = scrollAreaRef.current;
    if (!el || !layout) {
      setCanScrollTree(false);
      return undefined;
    }

    userScrolledRef.current = false;
    let isProgrammaticScroll = false;

    const updateScrollState = () => {
      const scrollable = el.scrollWidth > el.clientWidth + 2;
      setCanScrollTree(scrollable);
    };

    const centerOnRoot = () => {
      isProgrammaticScroll = true;
      if (el.scrollWidth > el.clientWidth + 2) {
        const rootNode = layout.nodes.find((n) => n.depth === 0);
        if (rootNode) {
          const target = Math.max(0, rootNode.x - el.clientWidth / 2);
          el.scrollLeft = Math.min(target, el.scrollWidth - el.clientWidth);
        }
      } else {
        el.scrollLeft = 0;
      }
      updateScrollState();
      isProgrammaticScroll = false;
    };

    const onScroll = () => {
      if (!isProgrammaticScroll) {
        userScrolledRef.current = true;
      }
    };

    const onResize = () => {
      if (!userScrolledRef.current) {
        centerOnRoot();
      } else {
        updateScrollState();
      }
    };

    centerOnRoot();
    el.addEventListener('scroll', onScroll, { passive: true });

    let observer = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(onResize);
      observer.observe(el);
    }
    window.addEventListener('resize', onResize);

    return () => {
      el.removeEventListener('scroll', onScroll);
      if (observer) observer.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [layout]);

  return (
    <section className="card trie-panel" aria-label="Trie Visualization">
      <div className="card-header">
        <h2 className="card-title">Trie Visualization</h2>

        <div className="depth-control">
          <label htmlFor="trie-depth-select" className="depth-label">
            Depth
          </label>
          <select
            id="trie-depth-select"
            className="depth-select"
            value={depth}
            onChange={(e) => onDepthChange(Number(e.target.value))}
            disabled={disabled}
          >
            {[1, 2, 3, 4, 5].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="path-strip" aria-label="Traversed path">
        <span className="path-strip-label">Path</span>
        <div className="path-nodes">
          {traversedPath.length === 0 ? (
            <span className="path-placeholder">root</span>
          ) : (
            traversedPath.map((step, idx) => (
              <React.Fragment key={`${idx}-${step.wordSoFar}`}>
                {idx > 0 && (
                  <span
                    className={`path-arrow ${step.exists ? 'arrow-active' : 'arrow-missing'}`}
                    aria-hidden="true"
                  >
                    /
                  </span>
                )}
                <button
                  type="button"
                  className={`path-node-btn ${step.exists ? 'node-hit' : 'node-miss'}`}
                  onClick={() => step.exists && onSelectPrefix(step.wordSoFar)}
                  disabled={!step.exists}
                  title={
                    step.exists
                      ? `${step.wordSoFar || 'root'} (${step.childCount} children)${
                          step.isEndOfWord ? ' - word' : ''
                        }`
                      : `No edge for '${step.label}'`
                  }
                >
                  {step.label}
                </button>
              </React.Fragment>
            ))
          )}
        </div>
      </div>

      <div className="tree-canvas-shell">
        {disabled ? (
          <div className="tree-empty" aria-live="polite">
            <p className="state-text">{disabledMessage}</p>
          </div>
        ) : error ? (
          <div className="tree-empty">
            <p className="state-text">{error}</p>
          </div>
        ) : loading && !trieData ? (
          <div className="tree-empty">
            <p className="state-text">Loading Trie…</p>
          </div>
        ) : trieData && !prefixExists ? (
          <div className="tree-empty">
            <p className="state-text">
              Prefix stopped at missing edge in the path above.
            </p>
          </div>
        ) : layout && layout.nodes.length > 0 ? (
          <div
            ref={scrollAreaRef}
            className={`tree-scroll-area ${shouldScrollWide || canScrollTree ? 'is-scrollable' : ''}`}
          >
            <svg
              className="trie-svg"
              style={
                shouldScrollWide
                  ? { width: `${layout.width}px`, height: `${layout.height}px`, minWidth: `${layout.width}px` }
                  : { width: '100%', maxWidth: `${Math.max(layout.width, 460)}px`, height: 'auto', maxHeight: '380px' }
              }
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              role="img"
              aria-label={`Trie subtree for ${trieData.normalizedPrefix || 'root'}`}
            >
              {layout.edges.map((edge) => {
                const midY = (edge.y1 + edge.y2) / 2;
                const d = `M ${edge.x1} ${edge.y1} C ${edge.x1} ${midY}, ${edge.x2} ${midY}, ${edge.x2} ${edge.y2}`;
                return (
                  <path
                    key={edge.id}
                    d={d}
                    className={`trie-edge ${edge.onPath ? 'edge-active' : ''}`}
                    fill="none"
                  />
                );
              })}

              {layout.nodes.map((node) => {
                const isRootLabel = node.label === 'root';
                const isHovered = hoveredNode && hoveredNode.id === node.id;
                const radius = isRootLabel ? 21 : NODE_RADIUS;
                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    className={`trie-node-group ${node.onPath ? 'group-active' : ''} ${
                      node.isEndOfWord ? 'group-end' : ''
                    } ${isHovered ? 'group-hover' : ''}`}
                    onMouseEnter={() => setHoveredNode(node)}
                    onMouseLeave={() => setHoveredNode(null)}
                    onClick={() => onSelectPrefix(node.fullWord)}
                    role="button"
                    tabIndex={0}
                    aria-label={
                      node.fullWord
                        ? `${node.fullWord}${node.isEndOfWord ? ', complete word' : ''}, ${
                            node.childCount
                          } children`
                        : `root, ${node.childCount} children`
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectPrefix(node.fullWord);
                      }
                    }}
                  >
                    {node.isEndOfWord && (
                      <circle r={radius + 4} className="trie-node-ring" fill="none" />
                    )}
                    <circle r={radius} className="trie-node-circle" />
                    <text
                      className={`trie-node-text ${isRootLabel ? 'text-root' : ''}`}
                      dominantBaseline="central"
                      textAnchor="middle"
                    >
                      {node.label}
                    </text>
                    {node.omittedChildren > 0 && (
                      <text
                        y={radius + 13}
                        className="trie-omitted-badge"
                        textAnchor="middle"
                        aria-hidden="true"
                      >
                        +{node.omittedChildren}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        ) : (
          <div className="tree-empty">
            <p className="state-text">No nodes to display.</p>
          </div>
        )}
      </div>

      <div className="trie-footer-bar">
        <div className="legend-row" aria-label="Legend">
          <span className="legend-item">
            <span className="legend-swatch swatch-active" /> Prefix
          </span>
          <span className="legend-item">
            <span className="legend-swatch swatch-end" /> Word
          </span>
          <span className="legend-item">
            <span className="legend-swatch swatch-node" /> Child
          </span>
        </div>

        <div className="trie-inspector" aria-live="polite">
          {hoveredNode ? (
            <span>
              <span className="mono-inline">{hoveredNode.fullWord || 'root'}</span>
              {' · '}
              {hoveredNode.childCount} {hoveredNode.childCount === 1 ? 'child' : 'children'}
              {hoveredNode.isEndOfWord ? ' · word' : ''}
            </span>
          ) : trieData ? (
            <span>
              {trieData.nodesReturned} nodes{trieData.truncated ? ' (trimmed)' : ''}
              {canScrollTree && (
                <span className="trie-scroll-hint"> · Scroll tree ↔</span>
              )}
            </span>
          ) : null}
        </div>
      </div>
    </section>
  );
}
