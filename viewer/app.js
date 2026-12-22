(() => {
  const CAT_META = {
    recon: { label: "Recon", color: "#94a3b8" },
    search: { label: "Search", color: "#38e8ff" },
    policy_mine: { label: "Policy Mine", color: "#a78bfa" },
    filter: { label: "Filter Noise", color: "#2dd4bf" },
    hit_bridge: { label: "★ Hit Bridge", color: "#f7c948" },
    hit_outcome: { label: "★ Hit Outcome", color: "#f7c948" },
    verify: { label: "Post-Hit Spiral", color: "#fb7185" },
    draft: { label: "Draft Answer", color: "#34d399" },
  };

  const CHANNEL_LAYOUT = [
    { id: "chat", label: "Chat", angle: -135, rx: 135, ry: 105 },
    { id: "email", label: "Email", angle: -45, rx: 135, ry: 105 },
    { id: "meeting note", label: "Meeting Notes", angle: 18, rx: 150, ry: 112 },
    { id: "ticket", label: "Tickets", angle: 95, rx: 140, ry: 112 },
    { id: "handover log", label: "Handover Logs", angle: 162, rx: 150, ry: 112 },
  ];

  // Evenly spaced outer orbit so zero labels ever collide or clip
  const CLUSTER_LAYOUT = {
    batteries: { ch: "handover log", angle: -164, rx: 300, ry: 205, short: "Batteries & Chargers" },
    fleet:     { ch: "chat",         angle: -120, rx: 285, ry: 195, short: "Bikes & E-MTB Fleet" },
    listings:  { ch: "email",        angle: -60,  rx: 285, ry: 195, short: "Web Listings & Booking" },
    policy:    { ch: "meeting note", angle: -12,  rx: 305, ry: 205, short: "Meeting Decisions" },
    noise:     { ch: "meeting note", angle: 34,   rx: 300, ry: 205, short: "Deposits & Ops Noise" },
    safety:    { ch: "ticket",       angle: 82,   rx: 275, ry: 200, short: "Safety & First Aid" },
    guides:    { ch: "ticket",       angle: 132,  rx: 285, ry: 200, short: "Tours & Guide Hiring" },
    boards:    { ch: "handover log", angle: 166,  rx: 300, ry: 205, short: "Snowboard & Wax Desk" },
  };

  const state = {
    data: null,
    taskIdx: 0,
    world: "a",
    arm: "full_dir",
    compare: false,
    xray: true,
    activeTab: "truth",
    stepIdx: 0,
    playing: false,
    speed: 2,
    timer: null,
    levelFilter: "ALL",
    searchFilter: "",
  };

  const $ = (id) => document.getElementById(id);

  function fmtTok(n) {
    if (n == null) return "0";
    if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "k";
    return String(n);
  }

  function fmtSec(s) {
    if (s == null) return "0s";
    if (s >= 60) {
      const m = Math.floor(s / 60);
      const r = Math.round(s % 60);
      return `${m}m ${String(r).padStart(2, "0")}s`;
    }
    return `${s.toFixed(1)}s`;
  }

  function escHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderInlineMd(raw) {
    // Escape HTML first for safety, then apply inline markdown tokens
    let s = escHtml(raw);
    // Inline code spans (protect contents from bold/italic replacement)
    const codeSpans = [];
    s = s.replace(/`([^`]+)`/g, (_, code) => {
      codeSpans.push(`<code>${code}</code>`);
      return `\u0000CODE${codeSpans.length - 1}\u0000`;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s.,;:!?)]|$)/g, "$1<em>$2</em>");
    s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeSpans[Number(i)]);
    return s;
  }

  function renderMarkdown(md) {
    const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Fenced code block
      if (trimmed.startsWith("```")) {
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(lines[i]);
          i++;
        }
        i++;
        out.push(`<pre><code>${escHtml(codeLines.join("\n"))}</code></pre>`);
        continue;
      }

      // Horizontal rule
      if (/^([-*_]){3,}$/.test(trimmed)) {
        out.push("<hr/>");
        i++;
        continue;
      }

      // Headings
      const hm = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hm) {
        const lvl = hm[1].length;
        out.push(`<h${lvl}>${renderInlineMd(hm[2])}</h${lvl}>`);
        i++;
        continue;
      }

      // Blockquote
      if (trimmed.startsWith(">")) {
        const bq = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          bq.push(renderInlineMd(lines[i].trim().replace(/^>\s?/, "")));
          i++;
        }
        out.push(`<blockquote>${bq.join("<br/>")}</blockquote>`);
        continue;
      }

      // Unordered list
      if (/^[-*•]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          items.push(`<li>${renderInlineMd(lines[i].trim().replace(/^[-*•]\s+/, ""))}</li>`);
          i++;
        }
        out.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(`<li>${renderInlineMd(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
          i++;
        }
        out.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      // Paragraph (join contiguous plain lines)
      const para = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4}\s+|[-*•]\s+|\d+\.\s+|```|>|([-*_]){3,}$)/.test(lines[i].trim())
      ) {
        para.push(renderInlineMd(lines[i].trim()));
        i++;
      }
      out.push(`<p>${para.join("<br/>")}</p>`);
    }

    return out.join("");
  }

  function getTask() {
    return state.data.tasks[state.taskIdx];
  }

  function getRun(arm = state.arm) {
    return getTask().runs[state.world][arm];
  }

  function stopPlayback() {
    state.playing = false;
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
    $("playIcon").classList.remove("hidden");
    $("pauseIcon").classList.add("hidden");
  }

  function togglePlayback() {
    if (state.playing) {
      stopPlayback();
      return;
    }
    const run = getRun(state.compare ? "full_dir" : state.arm);
    if (state.stepIdx >= run.steps.length - 1) {
      state.stepIdx = 0;
    }
    state.playing = true;
    $("playIcon").classList.add("hidden");
    $("pauseIcon").classList.remove("hidden");
    const delay = state.speed === 4 ? 260 : state.speed === 2 ? 520 : 1000;
    state.timer = setInterval(() => {
      const r = getRun(state.compare ? "full_dir" : state.arm);
      if (state.stepIdx < r.steps.length - 1) {
        state.stepIdx++;
        renderDynamic();
      } else {
        stopPlayback();
      }
    }, delay);
  }

  function buildAtlasSVG(task, run, activeStepIdx, compact = false) {
    const W = compact ? 560 : 860;
    const H = compact ? 420 : 510;
    const cx = W / 2;
    const cy = H / 2;
    const scale = compact ? 0.68 : 1;

    const stepsUpTo = run.steps.slice(0, activeStepIdx + 1);
    const curStep = run.steps[activeStepIdx] || run.steps[0];

    const visitedChannels = new Set();
    const activeChannels = new Set(curStep ? curStep.channels : []);
    const visitedClusters = new Set();
    const activeClusters = new Set(curStep ? curStep.clusters : []);
    let hitBridge = false;
    let hitOutcome = false;

    for (const s of stepsUpTo) {
      (s.channels || []).forEach((c) => visitedChannels.add(c));
      (s.clusters || []).forEach((c) => visitedClusters.add(c));
      if (s.hit_bridge) hitBridge = true;
      if (s.hit_outcome) hitOutcome = true;
    }

    const chPos = {};
    for (const c of CHANNEL_LAYOUT) {
      const rad = (c.angle * Math.PI) / 180;
      chPos[c.id] = {
        x: cx + Math.cos(rad) * c.rx * scale,
        y: cy + Math.sin(rad) * c.ry * scale,
        angle: rad,
        label: c.label,
        count: state.data.company.channels[c.id] || 0,
      };
    }

    const parts = [];
    parts.push(`<svg class="atlas-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`);
    parts.push(`
      <defs>
        <filter id="glowCyan" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="b"/>
          <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
        <filter id="glowGold" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="5.5" result="b"/>
          <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
      </defs>
    `);

    // Subtle concentric orbit rings
    for (const [rx, ry] of [[70, 56], [142, 110], [295, 202]]) {
      parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx * scale}" ry="${ry * scale}" fill="none" stroke="rgba(148,174,218,0.07)" stroke-dasharray="3 5"/>`);
    }

    // Post-hit stopping spiral outer warning ring
    if (curStep && curStep.post_hit_spiral) {
      parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${332 * scale}" ry="${222 * scale}" fill="none" stroke="rgba(251,113,133,0.42)" stroke-width="1.6" stroke-dasharray="7 5"/>`);
    }

    // Draw edges from center core to channels
    for (const c of CHANNEL_LAYOUT) {
      const p = chPos[c.id];
      const vis = visitedChannels.has(c.id);
      const act = activeChannels.has(c.id);
      const isPolicy = act && curStep && curStep.category === "policy_mine";
      const isSpiral = act && curStep && curStep.post_hit_spiral;
      const stroke = isSpiral
        ? "rgba(251,113,133,0.65)"
        : isPolicy
        ? "rgba(167,139,250,0.7)"
        : act
        ? "rgba(56,232,255,0.75)"
        : vis
        ? "rgba(56,232,255,0.28)"
        : "rgba(148,174,218,0.12)";
      const sw = act ? 2.2 : vis ? 1.3 : 1;
      parts.push(`<line x1="${cx}" y1="${cy}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" stroke="${stroke}" stroke-width="${sw}"/>`);
    }

    // Draw topic clusters + orbiting leaf dots on non-overlapping outer ring
    for (const cl of state.data.clusters) {
      const cfg = CLUSTER_LAYOUT[cl.id];
      if (!cfg) continue;
      const hp = chPos[cfg.ch];
      const rad = (cfg.angle * Math.PI) / 180;
      const x = cx + Math.cos(rad) * cfg.rx * scale;
      const y = cy + Math.sin(rad) * cfg.ry * scale;
      const vis = visitedClusters.has(cl.id);
      const act = activeClusters.has(cl.id);
      const isPolicy = cl.id === "policy" && (act || (curStep && curStep.category === "policy_mine"));
      const isSpiral = act && curStep && curStep.post_hit_spiral;
      const col = isSpiral ? "#fb7185" : isPolicy ? "#a78bfa" : vis ? "#38e8ff" : "#3a4b68";

      parts.push(`<line x1="${hp.x.toFixed(1)}" y1="${hp.y.toFixed(1)}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${vis ? col : "rgba(148,174,218,0.1)"}" stroke-opacity="${act ? 0.72 : vis ? 0.3 : 0.35}" stroke-width="${act ? 1.7 : 1}"/>`);

      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + cl.id.length * 0.4;
        const rLeaf = (15 + (k % 2) * 6) * scale;
        const lx = x + Math.cos(a) * rLeaf;
        const ly = y + Math.sin(a) * rLeaf;
        parts.push(`<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${lx.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="${col}" stroke-opacity="${vis ? 0.25 : 0.12}" stroke-width="0.8"/>`);
        parts.push(`<circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="${(act ? 2.4 : 1.8) * scale}" fill="${col}" fill-opacity="${act ? 0.95 : vis ? 0.55 : 0.28}"/>`);
      }

      parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(act ? 6.2 : 4.6) * scale}" fill="${col}" ${act ? 'filter="url(#glowCyan)"' : ""} fill-opacity="${vis ? 0.95 : 0.42}"/>`);

      if (!compact) {
        const lblY = y > cy ? y + 23 : y - 16;
        parts.push(`<text x="${x.toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="${act ? 700 : 550}" fill="${act ? "#f3f6fc" : vis ? "#a8bddc" : "#617291"}">${escHtml(cfg.short)}</text>`);
      }
    }

    // Draw Channel Hubs first (so gold star badges render cleanly on top!)
    for (const c of CHANNEL_LAYOUT) {
      const p = chPos[c.id];
      const vis = visitedChannels.has(c.id);
      const act = activeChannels.has(c.id);
      const fill = act ? "#38e8ff" : vis ? "#1e3a5f" : "#121c30";
      const stroke = act ? "#e0fbff" : vis ? "#38e8ff" : "#384863";
      parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${13 * scale}" fill="${fill}" stroke="${stroke}" stroke-width="${act ? 2 : 1.3}" ${act ? 'filter="url(#glowCyan)"' : ""}/>`);
      const pillW = (compact ? 94 : 104) * scale;
      const pillH = 20 * scale;
      const pillY = p.y + 16 * scale;
      parts.push(`<rect x="${(p.x - pillW / 2).toFixed(1)}" y="${pillY.toFixed(1)}" width="${pillW.toFixed(1)}" height="${pillH.toFixed(1)}" rx="6" fill="rgba(7,11,19,0.92)" stroke="rgba(148,174,218,0.22)" stroke-width="0.9"/>`);
      parts.push(`<text x="${p.x.toFixed(1)}" y="${(pillY + 13.5 * scale).toFixed(1)}" text-anchor="middle" font-size="${compact ? 8.6 : 10}" font-weight="650" fill="${vis ? "#f3f6fc" : "#8092b0"}">${c.label} · ${(p.count / 1000).toFixed(1)}k</text>`);
    }

    // Draw Target Story Golden Star Episodes (★) on dedicated non-overlapping rays ABOVE/OUTWARD from channel hubs
    const keyEps = task.episodes.filter((e) => e.is_key);
    const byChannelCount = {};
    keyEps.forEach((ep) => {
      const ch = ep.channel;
      const slot = byChannelCount[ch] || 0;
      byChannelCount[ch] = slot + 1;
      const hp = chPos[ch] || { x: cx, y: cy, angle: 0 };
      // Push stars cleanly away from the below-hub channel pill (always clear of pill at hp.y + 16..36)
      let baseAngle = hp.angle + (slot === 0 ? -0.35 : slot === 1 ? 0.35 : 0);
      if (ch === "handover log") baseAngle = (slot === 0 ? -2.72 : -2.18); // cleanly upper-left above Handover Logs pill
      if (ch === "ticket") baseAngle = (slot === 0 ? 1.12 : 2.02);         // cleanly below Tickets pill
      const dist = (compact ? 74 : 76) * scale;
      const sx = hp.x + Math.cos(baseAngle) * dist;
      const sy = hp.y + Math.sin(baseAngle) * dist;
      const discovered =
        run.arm_label.includes("Oracle") ||
        (ep.role === "bridge" && hitBridge) ||
        ((ep.role === "outcome" || ep.role === "change") && hitOutcome) ||
        (ep.role === "experience" && (hitBridge || hitOutcome));

      parts.push(`<line x1="${hp.x.toFixed(1)}" y1="${hp.y.toFixed(1)}" x2="${sx.toFixed(1)}" y2="${sy.toFixed(1)}" stroke="${discovered ? "rgba(247,201,72,0.82)" : "rgba(247,201,72,0.24)"}" stroke-width="${discovered ? 1.8 : 1}" stroke-dasharray="${discovered ? "none" : "3 3"}"/>`);

      if (discovered) {
        parts.push(`<circle class="star-pulse-ring" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${13 * scale}" fill="none" stroke="rgba(247,201,72,0.65)" stroke-width="1.4"/>`);
      }
      const R = (discovered ? 9.5 : 7.5) * scale;
      const r = R * 0.45;
      let d = "";
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const rad = i % 2 === 0 ? R : r;
        const px = sx + Math.cos(a) * rad;
        const py = sy + Math.sin(a) * rad;
        d += (i === 0 ? "M" : "L") + `${px.toFixed(1)} ${py.toFixed(1)}`;
      }
      d += "Z";
      parts.push(`<path d="${d}" fill="${discovered ? "#f7c948" : "rgba(247,201,72,0.16)"}" stroke="#f7c948" stroke-width="${discovered ? 1.2 : 1.1}" ${discovered ? 'filter="url(#glowGold)"' : ""}/>`);

      const tag = ep.role === "bridge" ? "Bridge" : ep.role === "outcome" ? "Outcome" : ep.role === "change" ? "Change" : "Incident";
      const starText = `★ ${tag} · D${ep.day}`;
      const bw = (compact ? 84 : 92) * scale;
      const bh = 17 * scale;
      const by = sy - 27 * scale;
      parts.push(`<rect x="${(sx - bw / 2).toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="5" fill="rgba(7,11,19,0.92)" stroke="${discovered ? "rgba(247,201,72,0.55)" : "rgba(247,201,72,0.22)"}" stroke-width="0.9"/>`);
      parts.push(`<text x="${sx.toFixed(1)}" y="${(by + 11.8 * scale).toFixed(1)}" text-anchor="middle" font-size="${compact ? 8.2 : 9.4}" font-weight="700" fill="${discovered ? "#fde68a" : "rgba(247,201,72,0.65)"}">${starText}</text>`);
    });

    // Center Archive Core
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${25 * scale}" fill="#0c1528" stroke="${run.arm_label.includes("No Files") ? "#fb7185" : "#38e8ff"}" stroke-width="1.6" stroke-opacity="0.7"/>`);
    parts.push(`<text x="${cx}" y="${(cy - 2 * scale).toFixed(1)}" text-anchor="middle" font-size="${compact ? 9.5 : 11}" font-weight="750" fill="#f3f6fc">93.9k</text>`);
    parts.push(`<text x="${cx}" y="${(cy + 10 * scale).toFixed(1)}" text-anchor="middle" font-size="${compact ? 7.5 : 8.8}" fill="#8191ae">ARCHIVE</text>`);

    parts.push("</svg>");
    return parts.join("");
  }

  function renderTaskPane() {
    const task = getTask();
    const run = getRun(state.compare ? "full_dir" : state.arm);
    const w = state.world;

    // Header pill & title
    const lp = $("activeLevelPill");
    lp.textContent = task.level;
    lp.className = `level-pill lvl-${task.level.toLowerCase()}`;
    $("activeTaskTitle").textContent = `${task.id} · ${task.title}`;
    $("taskFormatTag").textContent = task.format;

    // Work Request with optional X-Ray highlight
    let promptHtml = escHtml(task.prompt);
    if (state.xray && task.xray && task.xray.triggers) {
      for (const span of task.xray.triggers) {
        const escapedSpan = escHtml(span);
        promptHtml = promptHtml.replace(escapedSpan, `<mark class="xray-mark">${escapedSpan}</mark>`);
      }
    }
    $("requestText").innerHTML = promptHtml;

    const xd = $("xrayDrawer");
    if (state.xray && task.xray) {
      xd.classList.remove("hidden");
      xd.innerHTML = `
        <span class="xray-drawer-title">HIDDEN INSTITUTIONAL KNOWLEDGE (WHAT THE PROMPT DOES NOT SAY)</span>
        <div class="xray-chips">${task.xray.hidden.map((h) => `<span class="xray-chip">${escHtml(h)}</span>`).join("")}</div>
      `;
    } else {
      xd.classList.add("hidden");
    }

    // Ideal Knowledge & Perfect Answer Checklist
    $("idealWorldChip").textContent = `History ${w.toUpperCase()}`;
    $("defaultHabitText").textContent = task.default_habit;
    $("activeRuleLabel").textContent = `Firnhalde Rule · History ${w.toUpperCase()}`;
    $("activeJudgementText").textContent = task[`judgement_${w}`];

    const vp = $("idealVerdictPill");
    vp.textContent = run.passed ? "✓ PASS" : "✗ FAIL";
    vp.className = `verdict-pill ${run.passed ? "pass" : "fail"}`;

    const checks = task[`checks_${w}`];
    if (checks && checks.length) {
      $("rubricList").innerHTML = checks
        .map(
          (c) => `
          <div class="rubric-item">
            <span class="rubric-icon ${c.must ? "must" : "must-not"}">${c.must ? "✓" : "✕"}</span>
            <span><strong>${c.must ? "Must:" : "Must not:"}</strong> ${escHtml(c.text)}</span>
          </div>`
        )
        .join("");
    } else {
      $("rubricList").innerHTML = `
        <div class="rubric-item">
          <span class="rubric-icon must">✓</span>
          <span>${escHtml(task[`rubric_${w}`])}</span>
        </div>
      `;
    }

    // Output & Grade tab
    $("gradeSummaryCard").innerHTML = `
      <div class="card-header">
        <span class="eyebrow">EVALUATION VERDICT · ${escHtml(run.arm_label)} (HISTORY ${w.toUpperCase()})</span>
        <span class="verdict-pill ${run.passed ? "pass" : "fail"}">${run.passed ? "✓ PASS" : "✗ FAIL"}</span>
      </div>
      <div class="contrast-text md-content">${renderMarkdown(run.grade_reason)}</div>
      <div class="task-card-stats tabular">
        <span>${run.turns} turns · ${run.tool_calls} tools</span>
        <span>${fmtTok(run.total_in)} in / ${fmtTok(run.output_tokens)} out</span>
        <span>${fmtSec(run.sec)} · ~$${run.est_cost_usd.toFixed(2)}</span>
      </div>
    `;
    $("responseArmEyebrow").textContent = `FINAL RESPONSE · ${run.arm_label.toUpperCase()}`;
    $("citedRowsBadge").textContent = run.cited_rows && run.cited_rows.length ? `Cited ${run.cited_rows.length} rows` : "Free-text output";
    const respEl = $("modelResponseText");
    respEl.classList.add("md-content");
    respEl.innerHTML = renderMarkdown(run.response);

    // Turns count badge
    $("turnsTabCount").textContent = String(run.steps.length);
  }

  function renderDynamic() {
    const task = getTask();
    const activeArm = state.compare ? "full_dir" : state.arm;
    const run = getRun(activeArm);
    if (state.stepIdx >= run.steps.length) state.stepIdx = run.steps.length - 1;
    const step = run.steps[state.stepIdx] || run.steps[0];
    const w = state.world;

    // Update chronological story timeline discovery state
    const stepsUpTo = run.steps.slice(0, state.stepIdx + 1);
    const hitBridge = stepsUpTo.some((s) => s.hit_bridge) || activeArm === "oracle";
    const hitOutcome = stepsUpTo.some((s) => s.hit_outcome) || activeArm === "oracle";

    $("storyMetaLabel").textContent = `${task.episodes.length} episodes · ★ ${Number(hitBridge) + Number(hitOutcome)}/2 key phases hit`;
    $("storyTimeline").innerHTML = task.episodes
      .map((ep) => {
        const discovered =
          (ep.role === "bridge" && hitBridge) ||
          ((ep.role === "outcome" || ep.role === "change") && hitOutcome) ||
          (ep.role === "experience" && (hitBridge || hitOutcome));
        const rowId = ep[`row_${w}`];
        return `
          <div class="ep-node ${ep.is_key ? "is-key" : ""} ${discovered ? "discovered" : ""}">
            <div class="ep-meta">
              <div class="ep-meta-left">
                <span class="ep-day tabular">Day ${ep.day}</span>
                <span>${escHtml(ep.channel)}</span>
                <span class="ep-role role-${ep.role}">${ep.is_key ? "★ " : ""}${ep.role}</span>
                ${ep.differs ? `<span class="ep-flip-badge">Flips A↔B</span>` : ""}
              </div>
              <span class="ep-found-badge tabular">${discovered ? "★ Surfaced" : rowId ? `row ${rowId}` : ""}</span>
            </div>
            <p class="ep-text">${escHtml(ep[`text_${w}`])}</p>
          </div>
        `;
      })
      .join("");

    // Update Turns List tab
    $("turnsList").innerHTML = run.steps
      .map((s, idx) => {
        const cm = CAT_META[s.category] || CAT_META.search;
        return `
          <button class="turn-row ${idx === state.stepIdx ? "active" : ""}" data-step="${idx}" type="button">
            <div class="turn-row-top">
              <div>
                <span class="cat-badge cat-${s.category}">${cm.label}</span>
                <span class="step-turn-tag tabular">T${s.turn}</span>
              </div>
              <span class="step-turn-tag tabular">${fmtTok(s.cum_in)} in · +${fmtTok(s.delta_out)} out</span>
            </div>
            <div class="turn-row-summary">${escHtml(s.summary)}</div>
          </button>
        `;
      })
      .join("");

    // Single vs Compare Atlas Rendering
    if (!state.compare) {
      $("compareBanner").classList.add("hidden");
      $("singleAtlasStage").classList.remove("hidden");
      $("compareAtlasStage").classList.add("hidden");
      $("workspace").classList.remove("compare-mode");

      $("hudArmName").textContent = run.arm_label;
      const hs = $("hudStatusPill");
      hs.textContent = run.passed ? "✓ PASS" : "✗ FAIL";
      hs.className = `hud-status-pill verdict-pill ${run.passed ? "pass" : "fail"}`;

      const toolsSoFar = stepsUpTo.reduce((acc, s) => acc + (s.tool_count || 0), 0);
      $("hudTurnVal").textContent = `${step.turn} / ${run.steps.length}`;
      $("hudToolsVal").textContent = String(toolsSoFar);
      $("hudTokensVal").textContent = `${fmtTok(step.cum_in)} / ${fmtTok(run.total_in)}`;
      $("hudOutVal").textContent = fmtTok(step.cum_out);
      $("hudStarsVal").textContent = `★ ${Number(hitBridge) + Number(hitOutcome)}/2`;
      $("hudCostVal").textContent = `$${run.est_cost_usd.toFixed(2)}`;

      $("atlasSvgHost").innerHTML = buildAtlasSVG(task, run, state.stepIdx, false);

      const cm = CAT_META[step.category] || CAT_META.search;
      const cb = $("stepCatBadge");
      cb.textContent = cm.label;
      cb.className = `cat-badge cat-${step.category}`;
      $("stepTurnTag").textContent = `Turn ${step.turn} of ${run.steps.length} · +${fmtTok(step.delta_in)} in / +${fmtTok(step.delta_out)} out`;
      $("stepSpiralTag").classList.toggle("hidden", !step.post_hit_spiral);
      $("stepSummaryText").textContent = step.summary;
      $("stepThinkingText").textContent = step.thinking || (step.command ? step.command.slice(0, 140) : "Final synthesis step.");
    } else {
      const orRun = getRun("oracle");
      const fdRun = getRun("full_dir");
      const tokRatio = Math.round(fdRun.total_in / Math.max(1, orRun.total_in));
      const timeRatio = (fdRun.sec / Math.max(0.5, orRun.sec)).toFixed(1);

      $("compareBanner").classList.remove("hidden");
      $("compareBanner").innerHTML = `
        <span><strong>Memory Model Gap on ${escHtml(task.id)} (${task.level}, History ${w.toUpperCase()}):</strong> Brute-force directory search burns <strong>${tokRatio}× input tokens</strong> (${fmtTok(fdRun.total_in)} vs ${fmtTok(orRun.total_in)}) and runs <strong>${timeRatio}× slower</strong> (${fmtSec(fdRun.sec)} vs ${fmtSec(orRun.sec)})</span>
        <span class="tabular">Full-Dir Hit @ T${fdRun.first_hit_turn || "—"} → ${fdRun.turns} total turns</span>
      `;
      $("singleAtlasStage").classList.add("hidden");
      $("compareAtlasStage").classList.remove("hidden");
      $("workspace").classList.add("compare-mode");

      $("cmpLeftMeta").textContent = `1 turn · ${fmtTok(orRun.total_in)} in · ${fmtSec(orRun.sec)} · ~$${orRun.est_cost_usd.toFixed(3)}`;
      $("cmpLeftVerdict").textContent = orRun.passed ? "✓ PASS" : "✗ FAIL";
      $("cmpLeftVerdict").className = `verdict-pill ${orRun.passed ? "pass" : "fail"}`;
      $("compareSvgLeft").innerHTML = buildAtlasSVG(task, orRun, 0, true);
      $("cmpLeftFoot").textContent = "Turn 1/1: Exact bridge + outcome memories surfaced immediately (~400 tok). Zero blind searching.";

      const fdToolsSoFar = fdRun.steps.slice(0, state.stepIdx + 1).reduce((a, s) => a + (s.tool_count || 0), 0);
      $("cmpRightMeta").textContent = `Turn ${step.turn}/${fdRun.turns} · ${fdToolsSoFar}/${fdRun.tool_calls} tools · ${fmtTok(step.cum_in)} / ${fmtTok(fdRun.total_in)} in`;
      $("cmpRightVerdict").textContent = fdRun.passed ? "✓ PASS" : "✗ FAIL";
      $("cmpRightVerdict").className = `verdict-pill ${fdRun.passed ? "pass" : "fail"}`;
      $("compareSvgRight").innerHTML = buildAtlasSVG(task, fdRun, state.stepIdx, true);
      $("cmpRightFoot").textContent = `T${step.turn}: ${step.summary}${step.post_hit_spiral ? "  [Post-hit stopping spiral!]" : ""}`;
    }

    // Bottom Scrubber Bars (height = per-turn tokens)
    const maxDelta = Math.max(1, ...run.steps.map((s) => s.delta_in || 1));
    $("timelineReadout").textContent = `Turn ${step.turn} / ${run.steps.length} · ${fmtTok(step.cum_in)} cumulative in`;

    const jbtn = $("jumpHitBtn");
    if (run.first_hit_turn && run.steps.length > 1) {
      jbtn.classList.remove("hidden");
      jbtn.textContent = `★ Hit @ T${run.first_hit_turn}`;
    } else {
      jbtn.classList.add("hidden");
    }

    $("timelineBars").innerHTML = run.steps
      .map((s, idx) => {
        const hPct = Math.max(16, Math.round(((s.delta_in || 1) / maxDelta) * 100));
        const cm = CAT_META[s.category] || CAT_META.search;
        return `
          <button class="tbar-btn ${idx <= state.stepIdx ? "visited" : ""} ${idx === state.stepIdx ? "current" : ""}" data-step="${idx}" type="button" title="T${s.turn} (${cm.label}): ${escHtml(s.summary)} — +${fmtTok(s.delta_in)} in">
            <span class="tbar-fill" style="height:${hPct}%;background:${cm.color};color:${cm.color}"></span>
          </button>
        `;
      })
      .join("");
  }

  function renderTaskModal() {
    const q = state.searchFilter.trim().toLowerCase();
    const filtered = state.data.tasks.filter((t) => {
      if (state.levelFilter !== "ALL" && t.level !== state.levelFilter) return false;
      if (q && !`${t.id} ${t.title} ${t.situation} ${t.judgement_a}`.toLowerCase().includes(q)) return false;
      return true;
    });

    $("taskModalGrid").innerHTML = filtered
      .map((t) => {
        const realIdx = state.data.tasks.indexOf(t);
        const fdA = t.runs.a.full_dir;
        const orA = t.runs.a.oracle;
        const nfA = t.runs.a.no_files;
        const ratio = Math.round(fdA.total_in / Math.max(1, orA.total_in));
        return `
          <button class="task-option-card ${realIdx === state.taskIdx ? "selected" : ""}" data-idx="${realIdx}" type="button">
            <div class="task-card-top">
              <div>
                <span class="level-pill lvl-${t.level.toLowerCase()}">${t.level}</span>
                <span class="step-turn-tag">${escHtml(t.id)}</span>
              </div>
              <span class="verdict-pill ${fdA.passed ? "pass" : "fail"}">Dir ${fdA.passed ? "PASS" : "FAIL"}</span>
            </div>
            <div class="task-card-title">${escHtml(t.title)}</div>
            <div class="task-card-sub">${escHtml(t.situation)}</div>
            <div class="task-card-stats tabular">
              <span>NoFiles: ${nfA.passed ? "PASS" : "FAIL"} · Oracle: PASS</span>
              <span>${fmtTok(fdA.total_in)} (${ratio}×)</span>
            </div>
          </button>
        `;
      })
      .join("");
  }

  function openInspectModal() {
    const run = getRun(state.compare ? "full_dir" : state.arm);
    const step = run.steps[state.stepIdx] || run.steps[0];
    const cm = CAT_META[step.category] || CAT_META.search;
    $("inspectModalTitle").textContent = `Turn ${step.turn} of ${run.steps.length} · ${cm.label}`;
    $("inspectModalSub").textContent = `${run.arm_label} · +${fmtTok(step.delta_in)} in (${fmtTok(step.delta_uncached)} uncached + ${fmtTok(step.delta_cache)} cache) · +${fmtTok(step.delta_out)} out · Cumulative ${fmtTok(step.cum_in)} in`;

    const sections = [];
    if (step.thinking) {
      sections.push(`<div><span class="eyebrow">REASONING SUMMARY</span><div class="response-body md-content" style="margin-top:6px">${renderMarkdown(step.thinking)}</div></div>`);
    }
    if (step.command) {
      sections.push(`<div><span class="eyebrow">COMMAND / QUERY EXECUTED</span><pre class="code-block" style="margin-top:6px">${escHtml(step.command)}</pre></div>`);
    }
    if (step.output_preview) {
      sections.push(`<div><span class="eyebrow">ARCHIVE OUTPUT EXCERPT</span><pre class="code-block" style="margin-top:6px">${escHtml(step.output_preview)}</pre></div>`);
    }
    if (!step.command && !step.output_preview) {
      sections.push(`<div><span class="eyebrow">FINAL RESPONSE</span><div class="response-body md-content" style="margin-top:6px">${renderMarkdown(run.response)}</div></div>`);
    }
    $("inspectModalBody").innerHTML = sections.join("");
    $("inspectModal").classList.remove("hidden");
  }

  function renderAll(resetStep = false) {
    stopPlayback();
    if (resetStep) {
      const run = getRun(state.compare ? "full_dir" : state.arm);
      // Start at the first-hit turn if available on initial load, else turn 0
      state.stepIdx = run.first_hit_turn ? Math.min(run.first_hit_turn - 1, run.steps.length - 1) : 0;
    }
    renderTaskPane();
    renderDynamic();
  }

  function wireEvents() {
    // World A/B toggle
    document.querySelectorAll("[data-world]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.world = btn.dataset.world;
        $("worldABtn").classList.toggle("active", state.world === "a");
        $("worldBBtn").classList.toggle("active", state.world === "b");
        renderAll(true);
      });
    });

    // Arm selector
    $("armSelect").addEventListener("change", (e) => {
      state.arm = e.target.value;
      renderAll(true);
    });

    // Compare toggle
    $("compareToggleBtn").addEventListener("click", () => {
      state.compare = !state.compare;
      $("compareToggleBtn").classList.toggle("active", state.compare);
      $("compareToggleBtn").setAttribute("aria-pressed", String(state.compare));
      $("singleArmWrap").classList.toggle("hidden", state.compare);
      renderAll(true);
    });

    // X-Ray toggle
    $("xrayToggleBtn").addEventListener("click", () => {
      state.xray = !state.xray;
      $("xrayToggleBtn").classList.toggle("active", state.xray);
      $("xrayToggleBtn").setAttribute("aria-pressed", String(state.xray));
      renderTaskPane();
    });

    // Left Pane tabs
    document.querySelectorAll(".pane-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.dataset.tab;
        document.querySelectorAll(".pane-tab").forEach((b) => {
          b.classList.toggle("active", b === btn);
          b.setAttribute("aria-selected", String(b === btn));
        });
        $("tabTruth").classList.toggle("hidden", state.activeTab !== "truth");
        $("tabAnswer").classList.toggle("hidden", state.activeTab !== "answer");
        $("tabTurns").classList.toggle("hidden", state.activeTab !== "turns");
      });
    });

    // Scrubber & Turns delegation
    $("timelineBars").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-step]");
      if (!btn) return;
      stopPlayback();
      state.stepIdx = Number(btn.dataset.step);
      renderDynamic();
    });

    $("turnsList").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-step]");
      if (!btn) return;
      stopPlayback();
      state.stepIdx = Number(btn.dataset.step);
      renderDynamic();
    });

    $("playPauseBtn").addEventListener("click", togglePlayback);
    $("prevStepBtn").addEventListener("click", () => {
      stopPlayback();
      state.stepIdx = Math.max(0, state.stepIdx - 1);
      renderDynamic();
    });
    $("nextStepBtn").addEventListener("click", () => {
      stopPlayback();
      const run = getRun(state.compare ? "full_dir" : state.arm);
      state.stepIdx = Math.min(run.steps.length - 1, state.stepIdx + 1);
      renderDynamic();
    });
    $("speedBtn").addEventListener("click", () => {
      state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 4 : 1;
      $("speedBtn").textContent = `${state.speed}×`;
      if (state.playing) {
        stopPlayback();
        togglePlayback();
      }
    });
    $("jumpHitBtn").addEventListener("click", () => {
      const run = getRun(state.compare ? "full_dir" : state.arm);
      if (run.first_hit_turn) {
        stopPlayback();
        state.stepIdx = Math.max(0, run.first_hit_turn - 1);
        renderDynamic();
      }
    });

    // Task Modal
    $("openTaskModalBtn").addEventListener("click", () => {
      renderTaskModal();
      $("taskModal").classList.remove("hidden");
    });
    $("closeTaskModalBtn").addEventListener("click", () => $("taskModal").classList.add("hidden"));
    $("taskModal").addEventListener("click", (e) => {
      if (e.target === $("taskModal")) $("taskModal").classList.add("hidden");
    });
    $("levelFilterPills").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-level]");
      if (!btn) return;
      state.levelFilter = btn.dataset.level;
      $("levelFilterPills").querySelectorAll(".filter-pill").forEach((b) => b.classList.toggle("active", b === btn));
      renderTaskModal();
    });
    $("taskSearchInput").addEventListener("input", (e) => {
      state.searchFilter = e.target.value;
      renderTaskModal();
    });
    $("taskModalGrid").addEventListener("click", (e) => {
      const card = e.target.closest("[data-idx]");
      if (!card) return;
      state.taskIdx = Number(card.dataset.idx);
      $("taskModal").classList.add("hidden");
      renderAll(true);
    });

    // Inspect Modal
    $("inspectStepBtn").addEventListener("click", openInspectModal);
    $("closeInspectModalBtn").addEventListener("click", () => $("inspectModal").classList.add("hidden"));
    $("inspectModal").addEventListener("click", (e) => {
      if (e.target === $("inspectModal")) $("inspectModal").classList.add("hidden");
    });

    // Keyboard shortcuts
    window.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
      if (e.key === "Escape") {
        $("taskModal").classList.add("hidden");
        $("inspectModal").classList.add("hidden");
      } else if (e.key === "ArrowRight") {
        $("nextStepBtn").click();
      } else if (e.key === "ArrowLeft") {
        $("prevStepBtn").click();
      } else if (e.key === " ") {
        e.preventDefault();
        togglePlayback();
      }
    });
  }

  async function init() {
    const resp = await fetch("data/traces.json");
    state.data = await resp.json();
    const c = state.data.company;
    $("companyBadge").textContent = `${c.name} · ${c.total_records.toLocaleString()} records · ${c.total_stories.toLocaleString()} stories`;
    wireEvents();
    renderAll(true);
  }

  init().catch((err) => {
    $("activeTaskTitle").textContent = "Failed to load traces.json — serve via HTTP";
    console.error(err);
  });
})();
