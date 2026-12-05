import { useState, useEffect, useRef, useCallback, memo } from "react"
import ForceGraph3D from "react-force-graph-3d"
import SpriteText from "three-spritetext"
import * as THREE from "three"
import axios from "axios"

const API = "https://ordertocash-backend.onrender.com"

const NODE_COLORS = {
  Orders: "#0ea5e9",     // Light Sky Blue
  Deliveries: "#10b981", // Soft Emerald
  Invoices: "#f43f5e",   // Rose Red
  Payments: "#8b5cf6",   // Muted Purple
  Customers: "#64748b",  // Slate Steel
  Journal: "#f59e0b"     // Burnished Amber
}

const BASE_SPHERE_GEO = new THREE.SphereGeometry(4, 24, 24)
const HIGHLIGHT_SPHERE_GEO = new THREE.SphereGeometry(6, 24, 24)
const SPECULAR_COLOR = new THREE.Color("#ffffff")

const getNodeColor = n => NODE_COLORS[n.type] || "#94a3b8"
const getLinkNodeId = endpoint => (typeof endpoint === "object" ? endpoint.id : endpoint)

const ChatSidebar = memo(function ChatSidebar({ messages, loading, onSend }) {
  const [input, setInput] = useState("")
  const bottomRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages])

  const handleSend = () => {
    const trimmed = input.trim()
    if (!trimmed || loading) return
    setInput("")
    onSend(trimmed)
  }

  return (
    <div className="chat-panel">
      <div className="chat-header">
        <div className="chat-title">Chat with Graph</div>
        <div className="chat-subtitle">Order to Cash</div>
      </div>

      <div className="chat-scroll">
        {messages.map((m, i) => {
          if (m.role === "ai") {
            return (
              <div key={i}>
                {(i === 0 || messages[i - 1].role === "user") && (
                  <div className="ai-profile">
                    <div className="ai-avatar">D</div>
                    <div>
                      <div className="ai-name">Dodge AI</div>
                      <div className="ai-role">Graph Agent</div>
                    </div>
                  </div>
                )}
                <div className="msg-bubble">{m.text}</div>
              </div>
            )
          }
          return (
            <div key={i} className="msg-bubble msg-user">{m.text}</div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      <div className="chat-input-wrapper">
        <div className="chat-input-box">
          <div className="input-status">
            <div className="status-dot"></div>
            {loading ? "Dodge AI is thinking..." : "Dodge AI is awaiting instructions"}
          </div>
          <textarea
            id="chat-question-input"
            name="question"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                handleSend()
              }
            }}
            placeholder="Analyze anything"
            className="chat-textarea"
          />
          <div className="chat-bottom-action">
            <button
              onClick={handleSend}
              className={`send-btn ${input.trim() ? "active" : ""}`}
            >
              Send
            </button>
          </div>
        </div>
      </div>
    </div>
  )
})

export default function App() {
  const [graph, setGraph] = useState({ nodes: [], links: [] })
  const [popupData, setPopupData] = useState(null)
  const [messages, setMessages] = useState([
    { role: "ai", text: "Hi! I can help you analyze the Order to Cash process." }
  ])
  const [loading, setLoading] = useState(false)
  const [highlightNodes, setHighlightNodes] = useState(new Set())
  const [chatCollapsed, setChatCollapsed] = useState(false)
  const [showGranular, setShowGranular] = useState(true)
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 })

  const fgRef = useRef(null)
  const graphBoundsRef = useRef(null)
  const hasFittedRef = useRef(false)

  useEffect(() => {
    axios.get(`${API}/graph`).then(r => {
      hasFittedRef.current = false
      setGraph(r.data)
    })
  }, [])

  // Keep WebGL canvas dimensions synced to the actual .graph-panel container
  useEffect(() => {
    const el = graphBoundsRef.current
    if (!el) return

    const updateSize = () => {
      const rect = el.getBoundingClientRect()
      const width = Math.floor(rect.width)
      const height = Math.floor(rect.height)
      if (width > 0 && height > 0) {
        setDimensions(prev =>
          prev.width === width && prev.height === height ? prev : { width, height }
        )
      }
    }

    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Keep disconnected O2C chains compact instead of drifting far apart
  const isCanvasReady = dimensions.width > 0 && dimensions.height > 0
  useEffect(() => {
    const fg = fgRef.current
    if (!fg || !isCanvasReady || graph.nodes.length === 0) return

    const charge = fg.d3Force("charge")
    if (charge) {
      charge.strength(-55)
      if (typeof charge.distanceMax === "function") {
        charge.distanceMax(180)
      }
    }

    const link = fg.d3Force("link")
    if (link) {
      link.distance(35)
    }

    let simNodes = []
    const gravityForce = alpha => {
      const k = 0.06 * alpha
      for (const node of simNodes) {
        node.vx = (node.vx || 0) - (node.x || 0) * k
        node.vy = (node.vy || 0) - (node.y || 0) * k
        node.vz = (node.vz || 0) - (node.z || 0) * k
      }
    }
    gravityForce.initialize = nodes => {
      simNodes = nodes
    }
    fg.d3Force("gravity", gravityForce)
    fg.d3ReheatSimulation()
  }, [graph, isCanvasReady])

  const fitGraph = useCallback((duration = 600, padding = 60) => {
    fgRef.current?.zoomToFit(duration, padding)
  }, [])

  const focusNodeIds = useCallback((nodeIds, allNodes) => {
    const fg = fgRef.current
    if (!fg || !nodeIds || nodeIds.length === 0) return

    const idSet = new Set(nodeIds)
    const matched = allNodes.filter(
      n => idSet.has(n.id) && Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z)
    )
    if (matched.length === 0) return

    if (matched.length === 1) {
      const target = matched[0]
      const camPos = fg.camera()?.position
      const dx = camPos ? camPos.x - target.x : 0
      const dy = camPos ? camPos.y - target.y : 40
      const dz = camPos ? camPos.z - target.z : 180
      const len = Math.hypot(dx, dy, dz) || 1
      const distance = 180

      fg.cameraPosition(
        {
          x: target.x + (dx / len) * distance,
          y: target.y + (dy / len) * distance,
          z: target.z + (dz / len) * distance
        },
        { x: target.x, y: target.y, z: target.z },
        700
      )
      return
    }

    fg.zoomToFit(700, 90, n => idSet.has(n.id))
  }, [])

  const send = useCallback(async q => {
    setLoading(true)
    setMessages(m => [...m, { role: "user", text: q }])
    try {
      const r = await axios.post(`${API}/query`, { question: q })
      setMessages(m => [...m, {
        role: "ai",
        text: r.data.answer,
        sql: r.data.sql,
        data: r.data.data
      }])

      const hNodes = r.data.highlight_nodes || []
      if (hNodes.length > 0) {
        setHighlightNodes(new Set(hNodes))
        focusNodeIds(hNodes, graph.nodes)
      } else {
        setHighlightNodes(new Set())
      }

      if (r.data.data && r.data.data.length > 0) {
        setPopupData({
          title: hNodes.length > 0 ? "Target Record Details" : "Query Results",
          rows: r.data.data
        })
      } else {
        setPopupData(null)
      }
    } catch {
      setMessages(m => [...m, { role: "ai", text: "Server error. Is backend running?" }])
    }
    setLoading(false)
  }, [focusNodeIds, graph.nodes])

  const nodeThreeObject = useCallback(node => {
    const color = getNodeColor(node)
    const isHighlighted = highlightNodes.has(node.id)
    const isFaded = highlightNodes.size > 0 && !isHighlighted

    const group = new THREE.Group()
    const material = new THREE.MeshPhongMaterial({
      color: isHighlighted ? "#1e293b" : color,
      shininess: 90,
      specular: SPECULAR_COLOR,
      transparent: true,
      opacity: isFaded ? 0.2 : 1
    })
    const sphere = new THREE.Mesh(
      isHighlighted ? HIGHLIGHT_SPHERE_GEO : BASE_SPHERE_GEO,
      material
    )
    group.add(sphere)

    if (!isFaded && showGranular) {
      const sprite = new SpriteText(node.type || "")
      sprite.color = isHighlighted ? "#0f172a" : "#334155"
      sprite.textHeight = isHighlighted ? 5 : 4.5
      sprite.position.set(0, 10, 0)
      sprite.fontFace = "Outfit, sans-serif"
      sprite.fontWeight = isHighlighted ? "700" : "600"
      group.add(sprite)
    }

    return group
  }, [highlightNodes, showGranular])

  const linkDirectionalParticles = useCallback(link => {
    const isFaded =
      highlightNodes.size > 0 &&
      !highlightNodes.has(getLinkNodeId(link.source)) &&
      !highlightNodes.has(getLinkNodeId(link.target))
    return isFaded || !showGranular ? 0 : 2
  }, [highlightNodes, showGranular])

  const linkDirectionalParticleWidth = useCallback(link => {
    if (
      highlightNodes.size > 0 &&
      (highlightNodes.has(getLinkNodeId(link.source)) || highlightNodes.has(getLinkNodeId(link.target)))
    ) {
      return 2
    }
    return 1.2
  }, [highlightNodes])

  const linkDirectionalParticleColor = useCallback(() => "#0284c7", [])

  const linkWidth = useCallback(link => {
    if (highlightNodes.size > 0) {
      return highlightNodes.has(getLinkNodeId(link.source)) ||
        highlightNodes.has(getLinkNodeId(link.target))
        ? 1.5
        : 0.2
    }
    return 0.5
  }, [highlightNodes])

  const linkColor = useCallback(link => {
    if (highlightNodes.size > 0) {
      return highlightNodes.has(getLinkNodeId(link.source)) ||
        highlightNodes.has(getLinkNodeId(link.target))
        ? "rgba(15, 23, 42, 0.4)"
        : "rgba(15, 23, 42, 0.05)"
    }
    return "rgba(100, 116, 139, 0.25)"
  }, [highlightNodes])

  const handleNodeClick = useCallback(n => {
    setHighlightNodes(new Set([n.id]))
    setPopupData({ title: `${n.type} Details`, rows: [n.data] })
    focusNodeIds([n.id], graph.nodes)
  }, [focusNodeIds, graph.nodes])

  const handleEngineStop = useCallback(() => {
    if (!hasFittedRef.current && graph.nodes.length > 0) {
      hasFittedRef.current = true
      fitGraph(700, 60)
    }
  }, [fitGraph, graph.nodes.length])

  const handleClosePreview = () => {
    setPopupData(null)
    setHighlightNodes(new Set())
    fitGraph(600, 60)
  }

  return (
    <div className="dashboard-layout">
      {/* Top Navigation */}
      <div className="top-nav">
        <div style={{ display: "flex", alignItems: "center" }}>
          <div className="nav-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="9" y1="3" x2="9" y2="21"></line></svg>
          </div>
          <span className="nav-divider">|</span>
          <span>Mapping</span>
          <span className="nav-divider">/</span>
          <span className="nav-current">Order to Cash</span>
        </div>

        <div style={{ marginLeft: "auto", display: "flex", gap: "12px", alignItems: "center" }}>
          <button className="cmd-btn cmd-light" onClick={() => fitGraph(600, 60)}>
            <svg className="cmd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            Fit View
          </button>
          <button className="cmd-btn cmd-light" onClick={() => setChatCollapsed(!chatCollapsed)}>
            <svg className="cmd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {chatCollapsed ? (
                <>
                  <polyline points="15 3 21 3 21 9"></polyline>
                  <polyline points="9 21 3 21 3 15"></polyline>
                  <line x1="21" y1="3" x2="14" y2="10"></line>
                  <line x1="3" y1="21" x2="10" y2="14"></line>
                </>
              ) : (
                <>
                  <polyline points="4 14 10 14 10 20"></polyline>
                  <polyline points="20 10 14 10 14 4"></polyline>
                  <line x1="14" y1="10" x2="21" y2="3"></line>
                  <line x1="3" y1="21" x2="10" y2="14"></line>
                </>
              )}
            </svg>
            {chatCollapsed ? "Maximize" : "Minimize"}
          </button>
          <button className="cmd-btn cmd-dark" onClick={() => setShowGranular(!showGranular)}>
            <svg className="cmd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
              <polyline points="2 12 12 17 22 12"></polyline>
              <polyline points="2 17 12 22 22 17"></polyline>
              {!showGranular && <line x1="2" y1="2" x2="22" y2="22" stroke="rgba(255,255,255,0.8)" strokeWidth="1.5"></line>}
            </svg>
            {showGranular ? "Hide Overlay" : "Show Overlay"}
          </button>
        </div>
      </div>

      {/* Main App Workspace */}
      <div className="workspace-wrapper">

        {/* Graph Section */}
        <div className="graph-panel">
          <div className="graph-canvas-bounds" ref={graphBoundsRef}>
            {dimensions.width > 0 && dimensions.height > 0 && (
              <ForceGraph3D
                ref={fgRef}
                width={dimensions.width}
                height={dimensions.height}
                graphData={graph}
                nodeLabel={null}
                nodeThreeObject={nodeThreeObject}
                linkDirectionalParticles={linkDirectionalParticles}
                linkDirectionalParticleWidth={linkDirectionalParticleWidth}
                linkDirectionalParticleSpeed={0.008}
                linkDirectionalParticleColor={linkDirectionalParticleColor}
                linkWidth={linkWidth}
                linkColor={linkColor}
                backgroundColor="rgba(0,0,0,0)"
                onNodeClick={handleNodeClick}
                d3AlphaDecay={0.02}
                d3VelocityDecay={0.3}
                cooldownTicks={150}
                warmupTicks={100}
                onEngineStop={handleEngineStop}
              />
            )}
          </div>

          {/* Dynamic Data Popup - Frosted Slate Glass */}
          {popupData && (
            <div style={{
              position: "absolute", top: 20, left: 20, background: "rgba(255, 255, 255, 0.75)",
              backdropFilter: "blur(24px)", border: "1px solid rgba(255,255,255,0.9)",
              borderRadius: 14, padding: 18,
              maxWidth: "50%", maxHeight: "80%", overflow: "auto", zIndex: 20,
              boxShadow: "0 15px 40px rgba(0,0,0,0.08)"
            }}>
              <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 12, color: "#0f172a", letterSpacing: "0.5px" }}>
                {popupData.title}
              </div>

              {popupData.rows.map((row, idx) => (
                <div key={idx} style={{
                  marginBottom: 12, paddingBottom: 12,
                  borderBottom: idx < popupData.rows.length - 1 ? "1px solid rgba(15, 23, 42, 0.05)" : "none"
                }}>
                  {Object.entries(row).slice(0, 15).map(([k, v]) => (
                    <div key={k} style={{
                      fontSize: 12.5, display: "flex", gap: 10, marginBottom: 6
                    }}>
                      <span style={{ color: "#64748b", minWidth: 120, flexShrink: 0, fontWeight: 500 }}>{k}:</span>
                      <span style={{ color: "#0f172a", fontWeight: 600 }}>{String(v).slice(0, 80)}</span>
                    </div>
                  ))}
                </div>
              ))}

              <button
                onClick={handleClosePreview}
                style={{
                  marginTop: 8, fontSize: 13, padding: "8px 20px", display: "block", width: "100%",
                  border: "1px solid #e2e8f0", borderRadius: 8,
                  cursor: "pointer", background: "#f8fafc", color: "#475569", fontWeight: 600,
                  transition: "all 0.3s"
                }}
                onMouseOver={e => {
                  e.target.style.background = "#f1f5f9"
                  e.target.style.boxShadow = "0 4px 12px rgba(0,0,0,0.02)"
                }}
                onMouseOut={e => {
                  e.target.style.background = "#f8fafc"
                  e.target.style.boxShadow = "none"
                }}>
                Close Preview
              </button>
            </div>
          )}
        </div>

        {/* Chat Sidebar Section */}
        {!chatCollapsed && (
          <ChatSidebar messages={messages} loading={loading} onSend={send} />
        )}

      </div>
    </div>
  )
}
