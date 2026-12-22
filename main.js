(function () {
  "use strict";

  var docEl = document.documentElement;
  docEl.classList.add("js-ready");

  var hasGsap = typeof window.gsap !== "undefined";
  var hasST = hasGsap && typeof window.ScrollTrigger !== "undefined";
  if (hasST) {
    window.gsap.registerPlugin(window.ScrollTrigger);
  }

  // Unified motion rhythm constants
  var EASE_OUT = "power3.out";
  var EASE_SCAN = "power1.inOut";

  var reducedQuery = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : { matches: false };
  function isReducedMotion() {
    return !!reducedQuery.matches;
  }

  // Deterministic PRNG for reproducible drafting topologies
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function setCanvasDPR(canvas, ctx) {
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(rect.width));
    var h = Math.max(1, Math.round(rect.height));
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w: w, h: h, dpr: dpr };
  }

  function observeVisibility(el, onChange) {
    if (!("IntersectionObserver" in window)) {
      onChange(true);
      return;
    }
    var obs = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          onChange(entry.isIntersecting);
        });
      },
      { rootMargin: "80px 0px" }
    );
    obs.observe(el);
  }

  function pulseKpi(el) {
    if (!el || !hasGsap || isReducedMotion()) return;
    window.gsap.fromTo(
      el,
      { scale: 1 },
      {
        scale: 1.045,
        duration: 0.16,
        yoyo: true,
        repeat: 1,
        ease: "power2.out",
        clearProps: "transform"
      }
    );
  }

  // Global print/reduced-motion hooks registry so every Canvas, timeline & reveal settles cleanly
  var printSettlers = [];
  var managedTimelines = [];
  // While printing, canvas rAF loops stay stopped so the settled print frame is not overwritten
  var isPrinting = false;

  function registerTimeline(tl) {
    if (tl) managedTimelines.push(tl);
    return tl;
  }

  function settleAllForPrint() {
    isPrinting = true;
    document.querySelectorAll("details").forEach(function (d) {
      d.open = true;
    });

    // Complete & kill all scroll-bound reveal / chart timelines so unscrolled cards are 100% visible
    managedTimelines.forEach(function (tl) {
      try {
        if (tl.scrollTrigger) tl.scrollTrigger.kill();
        tl.progress(1).kill();
      } catch (e) {}
    });

    if (hasGsap) {
      var cards = document.querySelectorAll(
        ".section .lab-card, .section .client-card, .mini-panel, .kb-matrix i, .skill-tiles i, .quota-blocks i"
      );
      if (cards.length) {
        window.gsap.set(cards, { clearProps: "opacity,transform,backgroundColor" });
      }
    }

    printSettlers.forEach(function (fn) {
      try {
        fn();
      } catch (e) {}
    });
  }

  /* ==========================================================================
   * 0. HEADER SCROLL SPY & PROGRESS BAR
   * ========================================================================== */
  function initNavigation() {
    var header = document.querySelector(".site-header");
    var tocLinks = Array.prototype.slice.call(document.querySelectorAll(".toc a"));
    var sections = tocLinks
      .map(function (link) {
        return document.querySelector(link.getAttribute("href"));
      })
      .filter(Boolean);
    var progressBar = document.querySelector(".scroll-progress-bar");

    function headerOffset() {
      return (header ? header.getBoundingClientRect().height : 0) + 12;
    }

    var lockedId = null;
    var lockTimer = null;

    function setActive(id) {
      tocLinks.forEach(function (link) {
        var active = link.getAttribute("href") === "#" + id;
        link.classList.toggle("is-active", active);
        if (active) {
          link.setAttribute("aria-current", "true");
          var toc = link.parentElement;
          if (toc && toc.scrollWidth > toc.clientWidth) {
            var left = link.offsetLeft - 20;
            toc.scrollTo({ left: Math.max(0, left), behavior: isReducedMotion() ? "auto" : "smooth" });
          }
        } else {
          link.removeAttribute("aria-current");
        }
      });
    }

    tocLinks.forEach(function (link) {
      link.addEventListener("click", function (event) {
        var target = document.querySelector(link.getAttribute("href"));
        if (!target) return;
        event.preventDefault();
        lockedId = target.id;
        setActive(target.id);
        var top = target.getBoundingClientRect().top + window.pageYOffset - headerOffset();
        window.scrollTo({ top: top, behavior: isReducedMotion() ? "auto" : "smooth" });
        if (window.history && window.history.replaceState) {
          window.history.replaceState(null, "", link.getAttribute("href"));
        }
        window.clearTimeout(lockTimer);
        lockTimer = window.setTimeout(function () {
          lockedId = null;
          updateScrollState();
        }, 900);
      });
    });

    function updateScrollState() {
      var scrollTop = window.pageYOffset || docEl.scrollTop || 0;
      if (!hasST && progressBar) {
        var maxScroll = Math.max(1, docEl.scrollHeight - window.innerHeight);
        var ratio = Math.max(0, Math.min(1, scrollTop / maxScroll));
        progressBar.style.transform = "scaleX(" + ratio.toFixed(4) + ")";
      }

      if (!sections.length) return;
      if (lockedId) {
        setActive(lockedId);
        return;
      }
      var offset = headerOffset() + 40;
      var current = sections[0];
      sections.forEach(function (sec) {
        if (sec.getBoundingClientRect().top - offset <= 0) {
          current = sec;
        }
      });
      if (window.innerHeight + scrollTop >= docEl.scrollHeight - 10) {
        current = sections[sections.length - 1];
      }
      setActive(current.id);
    }

    window.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener("resize", updateScrollState);
    updateScrollState();
  }

  /* ==========================================================================
   * 1. HERO: 923-NODE ABILITY COMPILER GRAPH (LAYERED GROWTH, PULSES & MAGNETIC FOCUS)
   * ========================================================================== */
  function initHeroGraph() {
    var canvas = document.getElementById("hero-graph-canvas");
    if (!canvas) return;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var statusEl = document.getElementById("hero-hud-status");
    var pulseBtn = document.getElementById("hero-pulse-btn");
    var regrowBtn = document.getElementById("hero-regrow-btn");
    var pauseBtn = document.getElementById("hero-pause-btn");

    var TOTAL_REAL_NODES = 923;
    var width = 1000;
    var height = 486;
    var isCompact = false;
    var isDesktopSplit = true;
    var coreX = 680;
    var coreY = 235;
    var nodes = [];
    var edges = [];
    var signals = [];
    var userPaused = false;
    var inView = true;
    var rafId = null;
    // Start at 0.14 so even the very first frame (150ms) displays the glowing compiler core & initial hubs fanning out
    var growth = isReducedMotion() ? 1 : 0.14;
    var lockWaveFired = isReducedMotion();
    var time = 0;

    // Smooth pointer state via gsap.quickTo()
    var pointer = { x: -999, y: -999, active: 0 };
    var quickX = hasGsap ? window.gsap.quickTo(pointer, "x", { duration: 0.2, ease: "power3.out" }) : null;
    var quickY = hasGsap ? window.gsap.quickTo(pointer, "y", { duration: 0.2, ease: "power3.out" }) : null;
    var quickA = hasGsap ? window.gsap.quickTo(pointer, "active", { duration: 0.24, ease: "power2.out" }) : null;

    var wave = { active: false, x: 0, y: 0, r: 0, maxR: 650 };

    function buildTopology() {
      var dims = setCanvasDPR(canvas, ctx);
      width = dims.w;
      height = dims.h;
      isCompact = window.innerWidth <= 960;
      isDesktopSplit = window.innerWidth > 960;

      // Exact 923 real nodes on desktop; 300 crisp hierarchical nodes on mobile (annotated as 923)
      var count = isCompact ? 300 : TOTAL_REAL_NODES;
      var rng = mulberry32(92320262);
      nodes = [];
      edges = [];
      signals = [];

      var minX = isDesktopSplit ? width * 0.39 : width * 0.05;
      var maxX = width * 0.965;
      var minY = height * 0.075;
      var maxY = isDesktopSplit ? height * 0.87 : height * 0.92;
      var spanX = maxX - minX;
      var spanY = maxY - minY;

      coreX = minX + spanX * (isDesktopSplit ? 0.49 : 0.50);
      coreY = minY + spanY * 0.49;

      // 9 structural Ability IR subsystem hubs: 1 central core + 8 orbital clusters
      var hubSpecs = [
        { x: coreX, y: coreY, birth: 0.0, core: true },
        { x: minX + spanX * 0.20, y: minY + spanY * 0.22, birth: 0.09 },
        { x: minX + spanX * 0.50, y: minY + spanY * 0.14, birth: 0.11 },
        { x: minX + spanX * 0.82, y: minY + spanY * 0.21, birth: 0.13 },
        { x: minX + spanX * 0.88, y: minY + spanY * 0.54, birth: 0.15 },
        { x: minX + spanX * 0.76, y: minY + spanY * 0.84, birth: 0.17 },
        { x: minX + spanX * 0.44, y: minY + spanY * 0.87, birth: 0.18 },
        { x: minX + spanX * 0.16, y: minY + spanY * 0.77, birth: 0.19 },
        { x: minX + spanX * 0.11, y: minY + spanY * 0.47, birth: 0.14 }
      ];

      // 0..8: Core & 8 Subsystem Hubs
      for (var h = 0; h < hubSpecs.length; h++) {
        nodes.push({
          id: h,
          bx: hubSpecs[h].x,
          by: hubSpecs[h].y,
          x: hubSpecs[h].x,
          y: hubSpecs[h].y,
          r: hubSpecs[h].core ? 6.2 : 4.2,
          phase: rng() * Math.PI * 2,
          speed: 0.28 + rng() * 0.28,
          birth: hubSpecs[h].birth,
          tier: hubSpecs[h].core ? 0 : 1,
          gate: false,
          ambient: false,
          cluster: h
        });
      }

      // Connect core (0) to all 8 orbital hubs + outer ring conduits + cross chords
      for (var hi = 1; hi < hubSpecs.length; hi++) {
        edges.push({ a: 0, b: hi, birth: hubSpecs[hi].birth, kind: "backbone" });
        var nextHub = hi === hubSpecs.length - 1 ? 1 : hi + 1;
        edges.push({
          a: hi,
          b: nextHub,
          birth: Math.max(hubSpecs[hi].birth, hubSpecs[nextHub].birth) + 0.04,
          kind: "backbone"
        });
      }
      // 3 crisp architectural chords across the hub constellation
      edges.push({ a: 1, b: 3, birth: 0.22, kind: "backbone" });
      edges.push({ a: 2, b: 5, birth: 0.24, kind: "backbone" });
      edges.push({ a: 4, b: 7, birth: 0.25, kind: "backbone" });

      // 9..midEnd: Mid-tier branch nodes (directly wired to their cluster hub)
      var midCount = isCompact ? 56 : 112;
      var midEnd = hubSpecs.length + midCount;

      for (var i = hubSpecs.length; i < count; i++) {
        var isMid = i < midEnd;
        var isAmbient = isDesktopSplit && !isMid && i % 16 === 0;
        var clusterIdx = i % hubSpecs.length;
        var hub = nodes[clusterIdx];
        var bx, by;

        if (isAmbient) {
          // Subtle drafting periphery extending softly behind editorial edge
          bx = width * (0.04 + rng() * 0.36);
          by = height * (0.08 + rng() * 0.84);
        } else {
          var angle = rng() * Math.PI * 2;
          var spread = isMid ? 0.24 + rng() * 0.44 : 0.14 + (rng() + rng()) * 0.56;
          var rx = spanX * (isMid ? 0.14 : 0.20) * spread;
          var ry = spanY * (isMid ? 0.18 : 0.25) * spread;
          bx = hub.bx + Math.cos(angle) * rx;
          by = hub.by + Math.sin(angle) * ry;
          bx = Math.max(minX - (isDesktopSplit ? 34 : 0), Math.min(maxX, bx));
          by = Math.max(minY, Math.min(maxY, by));
        }

        var distFromHub = Math.hypot(bx - hub.bx, by - hub.by);
        var maxLocal = Math.hypot(spanX * 0.22, spanY * 0.26) + 1;
        var birth = isMid
          ? Math.min(0.54, hub.birth + 0.10 + (distFromHub / maxLocal) * 0.24)
          : Math.min(0.88, hub.birth + 0.26 + (distFromHub / maxLocal) * 0.46 + rng() * 0.08);

        var isGate = !isAmbient && i % 17 === 0;

        nodes.push({
          id: i,
          bx: bx,
          by: by,
          x: bx,
          y: by,
          r: isMid ? 2.85 : isGate ? 2.3 : 1.45 + rng() * 0.85,
          phase: rng() * Math.PI * 2,
          speed: 0.34 + rng() * 0.52,
          birth: birth,
          tier: isMid ? 2 : 3,
          gate: isGate,
          ambient: isAmbient,
          cluster: clusterIdx
        });

        // Wire every mid-tier node cleanly from its parent hub so branch growth visibly fans out
        if (isMid) {
          edges.push({
            a: clusterIdx,
            b: i,
            birth: birth - 0.05,
            kind: "branch"
          });
        }
      }

      // Spatial hash grid for crisp local cluster meshing (O(N))
      var cellSize = isCompact ? 54 : 44;
      var grid = Object.create(null);
      for (var n = 0; n < nodes.length; n++) {
        var gx = Math.floor(nodes[n].bx / cellSize);
        var gy = Math.floor(nodes[n].by / cellSize);
        var key = gx + "," + gy;
        if (!grid[key]) grid[key] = [];
        grid[key].push(n);
      }

      var maxEdgeDist = isCompact ? 52 : 42;
      for (var a = hubSpecs.length; a < nodes.length; a++) {
        var na = nodes[a];
        if (na.ambient && a % 2 === 1) continue;
        var cgx = Math.floor(na.bx / cellSize);
        var cgy = Math.floor(na.by / cellSize);
        var maxLinks = na.tier === 2 ? 3 : 2;
        var linked = 0;
        for (var dx = -1; dx <= 1 && linked < maxLinks; dx++) {
          for (var dy = -1; dy <= 1 && linked < maxLinks; dy++) {
            var bucket = grid[cgx + dx + "," + (cgy + dy)];
            if (!bucket) continue;
            for (var bi = 0; bi < bucket.length && linked < maxLinks; bi++) {
              var b = bucket[bi];
              if (b >= a) continue;
              var nb = nodes[b];
              var d = Math.hypot(na.bx - nb.bx, na.by - nb.by);
              if (d > 8 && d < maxEdgeDist) {
                edges.push({
                  a: b,
                  b: a,
                  birth: Math.max(na.birth, nb.birth) - 0.02,
                  kind: na.tier === 2 || nb.tier === 2 ? "branch" : "leaf"
                });
                linked++;
              }
            }
          }
        }
      }

      // Travelling luminous compilation signals along backbone & branch highways
      var highwayEdges = edges.filter(function (e) {
        return e.kind === "backbone" || e.kind === "branch";
      });
      var sigCount = Math.min(isCompact ? 16 : 30, highwayEdges.length);
      for (var si = 0; si < sigCount; si++) {
        signals.push({
          edge: highwayEdges[Math.floor((si / sigCount) * highwayEdges.length)],
          t: rng(),
          speed: 0.26 + rng() * 0.42,
          green: si % 3 === 0
        });
      }
    }

    var lastHudSig = "";
    function updateHud(activeNearby, grownRealCount) {
      if (!statusEl) return;
      var suffix = isCompact ? " · 移动端轻量渲染" : "";
      var sig = userPaused
        ? "paused"
        : growth < 0.99
        ? "grow:" + grownRealCount
        : activeNearby > 0
        ? "near:" + activeNearby
        : "ready:" + suffix;
      if (sig === lastHudSig) return;
      lastHudSig = sig;

      if (userPaused) {
        statusEl.classList.add("is-paused");
        statusEl.innerHTML =
          '<span class="hud-dot" aria-hidden="true"></span>' +
          "<span>Ability 节点图谱 · <strong>" +
          TOTAL_REAL_NODES +
          "</strong> 节点定义（已暂停）</span>";
        return;
      }
      statusEl.classList.remove("is-paused");
      if (growth < 0.99 && !isReducedMotion()) {
        statusEl.innerHTML =
          '<span class="hud-dot" aria-hidden="true"></span>' +
          "<span>Ability 图谱生长中 · <strong>" +
          grownRealCount +
          "</strong> / " +
          TOTAL_REAL_NODES +
          " 节点定义</span>";
      } else if (activeNearby > 0) {
        statusEl.innerHTML =
          '<span class="hud-dot" aria-hidden="true"></span>' +
          "<span>Ability 节点图谱 · <strong>" +
          TOTAL_REAL_NODES +
          "</strong> 节点 · 邻域点亮 <strong>" +
          activeNearby +
          "</strong></span>";
      } else {
        statusEl.innerHTML =
          '<span class="hud-dot" aria-hidden="true"></span>' +
          "<span>Ability 节点图谱 · <strong>" +
          TOTAL_REAL_NODES +
          "</strong> 节点定义（示意）" +
          suffix +
          "</span>";
      }
    }

    function triggerWave(cx, cy) {
      wave.active = true;
      wave.x = cx;
      wave.y = cy;
      wave.r = 8;
      wave.maxR = Math.hypot(width, height) * 0.88;
      if (isReducedMotion()) {
        wave.active = false;
        drawFrame(0);
      } else if (!rafId && !userPaused && inView) {
        startLoop();
      }
    }

    function regrowTopology() {
      if (isReducedMotion()) {
        growth = 1;
        drawFrame(0);
        return;
      }
      if (userPaused && pauseBtn) {
        userPaused = false;
        pauseBtn.setAttribute("aria-pressed", "false");
        pauseBtn.textContent = "暂停动效";
      }
      growth = 0.04;
      lockWaveFired = false;
      triggerWave(coreX, coreY);
      startLoop();
    }

    function drawFrame(dt) {
      ctx.clearRect(0, 0, width, height);

      if (!isReducedMotion() && growth < 1) {
        growth = Math.min(1, growth + dt * 0.44);
        if (growth >= 0.99 && !lockWaveFired) {
          lockWaveFired = true;
          triggerWave(coreX, coreY);
        }
      }

      if (wave.active) {
        wave.r += dt * 480;
        if (wave.r > wave.maxR) {
          wave.active = false;
        }
      }

      // Layer 0: Subtle architectural concentric compiler rings & 923 drafting watermark
      var ringBase = Math.min(width, height) * (isDesktopSplit ? 0.22 : 0.28);
      ctx.save();
      ctx.strokeStyle = "rgba(30, 77, 107, 0.13)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 6]);
      [1, 1.85, 2.65].forEach(function (mult, idx) {
        var rr = ringBase * mult * Math.min(1, growth * 2.2 - idx * 0.25);
        if (rr > 10) {
          ctx.beginPath();
          ctx.arc(coreX, coreY, rr, 0, Math.PI * 2);
          ctx.stroke();
        }
      });
      ctx.setLineDash([]);

      // Subtle blueprint numeral registration mark in upper-right corner (clean, no overlapping small text)
      ctx.fillStyle = "rgba(30, 77, 107, 0.11)";
      ctx.font = isCompact
        ? "700 42px ui-monospace, SFMono-Regular, monospace"
        : "700 66px ui-monospace, SFMono-Regular, monospace";
      ctx.textAlign = "right";
      ctx.fillText("923", width - 16, isCompact ? 42 : 64);
      ctx.textAlign = "left";
      ctx.restore();

      var px = pointer.x;
      var py = pointer.y;
      var pAct = pointer.active;
      var interactRadius = isCompact ? 105 : 148;
      var nearbyCount = 0;
      var visibleNodesCount = 0;

      // Update node positions: subtle breathing + magnetic pull toward focus orbit
      for (var i = 0; i < nodes.length; i++) {
        var nd = nodes[i];
        if (growth >= nd.birth) visibleNodesCount++;

        var amp = nd.tier <= 1 ? 1.2 : 2.1;
        var driftX = isReducedMotion() ? 0 : Math.sin(time * nd.speed + nd.phase) * amp;
        var driftY = isReducedMotion() ? 0 : Math.cos(time * nd.speed * 0.85 + nd.phase) * amp;
        var nx = nd.bx + driftX;
        var ny = nd.by + driftY;

        if (pAct > 0.02 && growth >= nd.birth) {
          var dx = px - nx;
          var dy = py - ny;
          var dist = Math.hypot(dx, dy);
          if (dist < interactRadius && dist > 1) {
            nearbyCount++;
            // Gentle magnetic attraction toward a crisp 26px inspection halo around pointer
            var idealDist = 26;
            var factor = (1 - dist / interactRadius) * pAct;
            var pull = dist > idealDist ? factor * 11 : -factor * 6;
            nx += (dx / dist) * pull;
            ny += (dy / dist) * pull;
          }
        }
        nd.x = nx;
        nd.y = ny;
      }

      // Layer 1: Draw edges with crisp radial line-drawing animation & growing tip sparks
      for (var e = 0; e < edges.length; e++) {
        var ed = edges[e];
        if (growth < ed.birth) continue;
        var edgeProg = Math.min(1, (growth - ed.birth) / 0.14);
        var na = nodes[ed.a];
        var nb = nodes[ed.b];
        var ex = na.x + (nb.x - na.x) * edgeProg;
        var ey = na.y + (nb.y - na.y) * edgeProg;

        var nearMouse = false;
        if (pAct > 0.05) {
          var md = Math.hypot((na.x + nb.x) * 0.5 - px, (na.y + nb.y) * 0.5 - py);
          nearMouse = md < interactRadius;
        }

        var waveEdgeBoost = 0;
        if (wave.active) {
          var emd = Math.abs(Math.hypot((na.x + nb.x) * 0.5 - wave.x, (na.y + nb.y) * 0.5 - wave.y) - wave.r);
          if (emd < 36) waveEdgeBoost = 1 - emd / 36;
        }

        if (nearMouse) {
          ctx.strokeStyle = "rgba(19, 53, 74, " + (0.56 * pAct + 0.16).toFixed(3) + ")";
          ctx.lineWidth = ed.kind === "backbone" ? 2.1 : 1.45;
        } else if (waveEdgeBoost > 0.15) {
          ctx.strokeStyle = "rgba(27, 98, 70, " + (0.28 + waveEdgeBoost * 0.52).toFixed(3) + ")";
          ctx.lineWidth = ed.kind === "backbone" ? 2.1 : 1.3;
        } else if (ed.kind === "backbone") {
          ctx.strokeStyle = "rgba(30, 77, 107, 0.46)";
          ctx.lineWidth = 1.65;
        } else if (ed.kind === "branch") {
          ctx.strokeStyle = "rgba(30, 77, 107, 0.27)";
          ctx.lineWidth = 1.05;
        } else {
          ctx.strokeStyle = "rgba(30, 77, 107, 0.17)";
          ctx.lineWidth = 0.8;
        }

        ctx.beginPath();
        ctx.moveTo(na.x, na.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();

        // Bright leading spark on actively growing branch/backbone edges
        if (!isReducedMotion() && edgeProg > 0.06 && edgeProg < 0.96 && ed.kind !== "leaf") {
          ctx.fillStyle = "#1b6246";
          ctx.beginPath();
          ctx.arc(ex, ey, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Layer 2: Interactive magnetic reticle & dynamic vector tethers
      if (pAct > 0.08 && !isReducedMotion()) {
        ctx.strokeStyle = "rgba(27, 98, 70, " + (0.46 * pAct).toFixed(3) + ")";
        ctx.lineWidth = 1.1;
        var drawnLinks = 0;
        for (var k = 0; k < nodes.length && drawnLinks < 16; k++) {
          var kn = nodes[k];
          if (growth < kn.birth) continue;
          var kd = Math.hypot(kn.x - px, kn.y - py);
          if (kd < interactRadius * 0.86) {
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(kn.x, kn.y);
            ctx.stroke();
            drawnLinks++;
          }
        }
        // Crisp engineering reticle
        ctx.strokeStyle = "rgba(19, 53, 74, " + (0.58 * pAct).toFixed(3) + ")";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(px, py, 20, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(px - 26, py);
        ctx.lineTo(px - 14, py);
        ctx.moveTo(px + 14, py);
        ctx.lineTo(px + 26, py);
        ctx.moveTo(px, py - 26);
        ctx.lineTo(px, py - 14);
        ctx.moveTo(px, py + 14);
        ctx.lineTo(px, py + 26);
        ctx.stroke();
      }

      // Layer 3: Compilation wave ring + soft echo ring
      if (wave.active) {
        var waveAlpha = Math.max(0, 1 - wave.r / wave.maxR) * 0.58;
        ctx.strokeStyle = "rgba(27, 98, 70, " + waveAlpha.toFixed(3) + ")";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(wave.x, wave.y, wave.r, 0, Math.PI * 2);
        ctx.stroke();

        if (wave.r > 24) {
          ctx.strokeStyle = "rgba(30, 77, 107, " + (waveAlpha * 0.5).toFixed(3) + ")";
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(wave.x, wave.y, wave.r - 22, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Layer 4: Draw all nodes with clear visual hierarchy (Core -> Hubs -> Mid -> Leaves)
      for (var ni = 0; ni < nodes.length; ni++) {
        var node = nodes[ni];
        if (growth < node.birth) continue;
        var nScale = Math.min(1, (growth - node.birth) / 0.11);
        var waveBoost = 0;
        if (wave.active) {
          var wd = Math.abs(Math.hypot(node.x - wave.x, node.y - wave.y) - wave.r);
          if (wd < 38) waveBoost = 1 - wd / 38;
        }
        var mouseBoost = 0;
        if (pAct > 0.05) {
          var mdist = Math.hypot(node.x - px, node.y - py);
          if (mdist < interactRadius) mouseBoost = (1 - mdist / interactRadius) * pAct;
        }

        var radius = (node.r + waveBoost * 2.1 + mouseBoost * 1.6) * nScale;

        // Architectural halo ring for core & primary hubs
        if (node.tier <= 1) {
          ctx.fillStyle = node.tier === 0 ? "rgba(228, 237, 242, 0.92)" : "rgba(251, 250, 247, 0.94)";
          ctx.strokeStyle = waveBoost > 0.25 ? "#1b6246" : "#1e4d6b";
          ctx.lineWidth = node.tier === 0 ? 2.1 : 1.6;
          ctx.beginPath();
          ctx.arc(node.x, node.y, radius + (node.tier === 0 ? 6.5 : 4.2), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        if (waveBoost > 0.22 || mouseBoost > 0.3) {
          ctx.fillStyle = node.gate || waveBoost > 0.45 ? "#1b6246" : "#13354a";
        } else if (node.tier === 0) {
          ctx.fillStyle = "#13354a";
        } else if (node.tier === 1) {
          ctx.fillStyle = "#1e4d6b";
        } else if (node.gate) {
          ctx.fillStyle = "#1b6246";
        } else if (node.ambient) {
          ctx.fillStyle = "rgba(30, 77, 107, 0.34)";
        } else if (node.tier === 2) {
          ctx.fillStyle = "rgba(19, 53, 74, 0.86)";
        } else {
          ctx.fillStyle = "rgba(30, 77, 107, 0.72)";
        }

        ctx.beginPath();
        ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Layer 5: Luminous travelling compilation pulses with crisp tails along backbone highways
      if (!isReducedMotion() && growth > 0.28) {
        for (var si = 0; si < signals.length; si++) {
          var sig = signals[si];
          if (growth < sig.edge.birth + 0.08) continue;
          sig.t = (sig.t + dt * sig.speed) % 1;
          var sa = nodes[sig.edge.a];
          var sb = nodes[sig.edge.b];
          var sx = sa.x + (sb.x - sa.x) * sig.t;
          var sy = sa.y + (sb.y - sa.y) * sig.t;
          var tailT = Math.max(0, sig.t - 0.14);
          var tx = sa.x + (sb.x - sa.x) * tailT;
          var ty = sa.y + (sb.y - sa.y) * tailT;

          ctx.strokeStyle = sig.green ? "rgba(27, 98, 70, 0.55)" : "rgba(19, 53, 74, 0.48)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(sx, sy);
          ctx.stroke();

          ctx.fillStyle = sig.green ? "#1b6246" : "#13354a";
          ctx.beginPath();
          ctx.arc(sx, sy, 2.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      var grownRealCount =
        growth >= 0.99
          ? TOTAL_REAL_NODES
          : Math.min(TOTAL_REAL_NODES, Math.round((visibleNodesCount / Math.max(1, nodes.length)) * TOTAL_REAL_NODES));
      updateHud(nearbyCount, grownRealCount);
    }

    var lastTs = 0;
    function tick(ts) {
      if (isPrinting || !inView || userPaused || document.hidden || isReducedMotion()) {
        rafId = null;
        return;
      }
      if (!lastTs) lastTs = ts;
      var dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      time += dt;
      drawFrame(dt);
      rafId = window.requestAnimationFrame(tick);
    }

    function startLoop() {
      if (isPrinting || rafId || userPaused || !inView || document.hidden || isReducedMotion()) return;
      lastTs = 0;
      rafId = window.requestAnimationFrame(tick);
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function setPointerFromEvent(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      var x = clientX - rect.left;
      var y = clientY - rect.top;
      if (quickX && quickY && quickA) {
        quickX(x);
        quickY(y);
        quickA(1);
      } else {
        pointer.x = x;
        pointer.y = y;
        pointer.active = 1;
      }
    }

    canvas.addEventListener("pointermove", function (e) {
      setPointerFromEvent(e.clientX, e.clientY);
      if (isReducedMotion() || userPaused) drawFrame(0);
    });

    canvas.addEventListener("pointerleave", function () {
      if (quickA) quickA(0);
      else pointer.active = 0;
      if (isReducedMotion() || userPaused) drawFrame(0);
    });

    canvas.addEventListener("pointerdown", function (e) {
      var rect = canvas.getBoundingClientRect();
      var x = e.clientX - rect.left;
      var y = e.clientY - rect.top;
      setPointerFromEvent(e.clientX, e.clientY);
      triggerWave(x, y);
    });

    if (pulseBtn) {
      pulseBtn.addEventListener("click", function () {
        triggerWave(coreX, coreY);
      });
    }

    if (regrowBtn) {
      regrowBtn.addEventListener("click", regrowTopology);
    }

    if (pauseBtn) {
      pauseBtn.addEventListener("click", function () {
        userPaused = !userPaused;
        pauseBtn.setAttribute("aria-pressed", userPaused ? "true" : "false");
        pauseBtn.textContent = userPaused ? "继续动效" : "暂停动效";
        if (userPaused) {
          stopLoop();
        } else {
          startLoop();
        }
        updateHud(0, TOTAL_REAL_NODES);
      });
    }

    buildTopology();
    updateHud(0, growth >= 0.99 ? TOTAL_REAL_NODES : 48);
    drawFrame(0);
    if (!isReducedMotion()) {
      startLoop();
    }

    if ("ResizeObserver" in window) {
      var ro = new ResizeObserver(function () {
        buildTopology();
        drawFrame(0);
      });
      ro.observe(canvas.parentElement);
    } else {
      window.addEventListener("resize", function () {
        buildTopology();
        drawFrame(0);
      });
    }

    observeVisibility(canvas, function (visible) {
      inView = visible;
      if (visible) startLoop();
      else stopLoop();
    });

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stopLoop();
      else startLoop();
    });

    printSettlers.push(function () {
      growth = 1;
      wave.active = false;
      pointer.active = 0;
      buildTopology();
      drawFrame(0);
    });
  }

  /* ==========================================================================
   * 2. SECTION 01 MINI CHARTS (125+ UNIFORM CELL MATRIX & 50+ UNIFORM SKILL MATRIX)
   * ========================================================================== */
  function initMiniCharts() {
    var kbPanel = document.getElementById("mini-kb");
    var skPanel = document.getElementById("mini-skills");

    function settleMini() {
      if (kbPanel) {
        var kbNum = kbPanel.querySelector("[data-count-to]");
        if (kbNum) kbNum.textContent = "125+";
      }
      if (skPanel) {
        var skNum = skPanel.querySelector("[data-count-to]");
        if (skNum) skNum.textContent = "50+";
      }
    }
    printSettlers.push(settleMini);

    if (!hasGsap || !hasST || isReducedMotion()) {
      settleMini();
      return;
    }

    if (kbPanel) {
      var kbCells = kbPanel.querySelectorAll(".kb-matrix i");
      var kbNum = kbPanel.querySelector("[data-count-to]");
      var kbObj = { v: 0 };
      var kbTl = registerTimeline(
        window.gsap.timeline({
          scrollTrigger: { trigger: kbPanel, start: "top 88%", once: true }
        })
      );
      kbTl.from(kbCells, {
        scale: 0.35,
        opacity: 0.12,
        duration: 0.34,
        stagger: { amount: 0.56, from: "start" },
        ease: EASE_OUT,
        clearProps: "transform,opacity"
      });
      if (kbNum) {
        kbTl.to(
          kbObj,
          {
            v: 125,
            duration: 0.72,
            ease: EASE_OUT,
            onUpdate: function () {
              kbNum.textContent = Math.round(kbObj.v) + "+";
            },
            onComplete: function () {
              kbNum.textContent = "125+";
              pulseKpi(kbNum);
            }
          },
          0
        );
      }
    }

    if (skPanel) {
      var tiles = skPanel.querySelectorAll(".skill-tiles i");
      var skNum = skPanel.querySelector("[data-count-to]");
      var skObj = { v: 0 };
      var skTl = registerTimeline(
        window.gsap.timeline({
          scrollTrigger: { trigger: skPanel, start: "top 88%", once: true }
        })
      );
      skTl.from(tiles, {
        scale: 0.35,
        opacity: 0.12,
        duration: 0.34,
        stagger: { amount: 0.52, from: "start" },
        ease: EASE_OUT,
        clearProps: "transform,opacity"
      });
      if (skNum) {
        skTl.to(
          skObj,
          {
            v: 50,
            duration: 0.72,
            ease: EASE_OUT,
            onUpdate: function () {
              skNum.textContent = Math.round(skObj.v) + "+";
            },
            onComplete: function () {
              skNum.textContent = "50+";
              pulseKpi(skNum);
            }
          },
          0
        );
      }
    }
  }

  /* ==========================================================================
   * 3. SHOWCASE 1A: 删代码重建比对（EVAL · 158 项缺陷）
   * ========================================================================== */
  function initEvalDiff() {
    var card = document.getElementById("eval-diff");
    if (!card) return;
    var stage = card.querySelector(".eval-stage");
    var beam = card.querySelector(".diff-scan-beam");
    var stepBtns = Array.prototype.slice.call(card.querySelectorAll("[data-eval-step]"));
    var replayBtn = document.getElementById("eval-replay-btn");
    var bannerEl = document.getElementById("eval-phase-banner");
    var badgeEl = document.getElementById("eval-phase-badge");
    var statusEl = document.getElementById("eval-status-text");
    var defectEl = document.getElementById("eval-defect-count");
    var kpiBox = document.getElementById("eval-kpi-box");
    var rebuiltLines = card.querySelectorAll(".code-line.is-rebuilt");
    var chips = card.querySelectorAll(".diff-chip");

    var stepsMeta = [
      {
        badge: "阶段 1 / 4 · 锁定基线",
        desc: "锁定原逻辑基线，准备隐藏第 03–05 行核心实现（抽象伪代码示意）。",
        tone: ""
      },
      {
        badge: "阶段 2 / 4 · 删空留白",
        desc: "删空目标代码段，避免模型照抄原实现，要求根据上下文独立重建。",
        tone: ""
      },
      {
        badge: "阶段 3 / 4 · 独立重建",
        desc: "模型独立重建第 03–05 行代码，准备与左侧原逻辑基线逐行比对。",
        tone: ""
      },
      {
        badge: "阶段 4 / 4 · 逐行比对完成",
        desc: "第 04 行捕获「漏掉空值重置分支」差异，沉淀至 125+ 知识库并纳入仓库自动巡检。",
        tone: "is-alert"
      }
    ];

    var activeTl = null;

    function setStep(idx) {
      stage.classList.remove("is-step-0", "is-step-1", "is-step-2", "is-step-3");
      stage.classList.add("is-step-" + idx);
      stage.setAttribute("data-stage", String(idx));
      stepBtns.forEach(function (btn) {
        var on = Number(btn.getAttribute("data-eval-step")) === idx;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
      var meta = stepsMeta[idx] || stepsMeta[3];
      if (badgeEl) badgeEl.textContent = meta.badge;
      if (statusEl) statusEl.textContent = meta.desc;
      if (bannerEl) {
        bannerEl.classList.remove("is-alert", "is-pass");
        if (meta.tone) bannerEl.classList.add(meta.tone);
      }
      if (kpiBox) kpiBox.classList.toggle("is-settled", idx === 3);
    }

    function playSequence() {
      if (activeTl) activeTl.kill();
      if (!hasGsap || isReducedMotion()) {
        setStep(3);
        if (defectEl) defectEl.textContent = "158";
        return;
      }

      var counter = { v: 0 };
      var wrapHeight = (card.querySelector(".diff-wrap") || { offsetHeight: 190 }).offsetHeight;

      activeTl = window.gsap.timeline();
      activeTl
        .call(function () {
          setStep(0);
          window.gsap.set(beam, { opacity: 0, y: -28 });
        })
        .to({}, { duration: 0.48 })
        .call(function () {
          setStep(1);
        })
        .to({}, { duration: 0.72 })
        .call(function () {
          setStep(2);
        })
        .fromTo(
          rebuiltLines,
          { x: -10, opacity: 0 },
          { x: 0, opacity: 1, duration: 0.34, stagger: 0.14, ease: EASE_OUT }
        )
        .to({}, { duration: 0.25 })
        .call(function () {
          setStep(3);
        })
        .fromTo(
          beam,
          { opacity: 0.95, y: -20 },
          { opacity: 0.95, y: wrapHeight + 10, duration: 0.85, ease: EASE_SCAN }
        )
        .to(beam, { opacity: 0, duration: 0.18 })
        .fromTo(
          chips,
          { scale: 0.85, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.24, stagger: 0.06, ease: EASE_OUT },
          "-=0.82"
        )
        .to(
          counter,
          {
            v: 158,
            duration: 0.72,
            ease: EASE_OUT,
            onUpdate: function () {
              if (defectEl) defectEl.textContent = String(Math.round(counter.v));
            },
            onComplete: function () {
              if (defectEl) defectEl.textContent = "158";
              pulseKpi(kpiBox);
            }
          },
          "-=0.72"
        );
    }

    stepBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (activeTl) activeTl.kill();
        if (hasGsap) {
          window.gsap.set(beam, { opacity: 0 });
          window.gsap.set(rebuiltLines, { clearProps: "transform,opacity" });
          window.gsap.set(chips, { clearProps: "transform,opacity" });
        }
        setStep(Number(btn.getAttribute("data-eval-step")));
        if (defectEl) defectEl.textContent = "158";
      });
    });

    if (replayBtn) {
      replayBtn.addEventListener("click", playSequence);
    }

    if (hasST && !isReducedMotion()) {
      window.ScrollTrigger.create({
        trigger: card,
        start: "top 80%",
        once: true,
        onEnter: playSequence
      });
    } else {
      setStep(3);
    }

    printSettlers.push(function () {
      if (activeTl) activeTl.kill();
      if (hasGsap) {
        window.gsap.set(beam, { opacity: 0 });
        window.gsap.set(rebuiltLines, { clearProps: "transform,opacity" });
        window.gsap.set(chips, { clearProps: "transform,opacity" });
      }
      setStep(3);
      if (defectEl) defectEl.textContent = "158";
    });
  }

  /* ==========================================================================
   * 4. SHOWCASE 1B: 9 项静态语法闸门 + 653 张生产图点阵激光扫描
   * ========================================================================== */
  function initMatrix653() {
    var card = document.getElementById("eval-matrix");
    var canvas = document.getElementById("matrix-653-canvas");
    if (!card || !canvas) return;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var TOTAL_GRAPHS = 653;
    var gateNodes = Array.prototype.slice.call(card.querySelectorAll(".gate-node"));
    var busFill = card.querySelector(".gates-bus-fill");
    var gatesReadout = document.getElementById("gates-pass-readout");
    var checkedEl = document.getElementById("matrix-checked-val");
    var passedEl = document.getElementById("matrix-passed-val");
    var fpEl = document.getElementById("matrix-fp-val");
    var passKpi = document.getElementById("matrix-pass-kpi");
    var zeroKpi = document.getElementById("matrix-zero-kpi");
    var inspectEl = document.getElementById("matrix-inspect-readout");
    var replayBtn = document.getElementById("matrix-replay-btn");

    var layout = { w: 800, h: 224, cols: 44, rows: 15, cell: 12, gap: 4, ox: 0, oy: 0 };
    var scanProgress = 1;
    var hoveredIdx = -1;
    var scanning = false;
    var inView = true;
    var rafId = null;
    var gateTl = null;

    function computeGrid() {
      var dims = setCanvasDPR(canvas, ctx);
      var w = dims.w;
      var h = dims.h;
      var padX = 12;
      var padY = 12;
      var availW = Math.max(120, w - padX * 2);
      var availH = Math.max(80, h - padY * 2);

      // Search cols for maximum crisp cell size & clean horizontal fill
      var best = { score: -1, cols: 37, rows: 18, cell: 8, gap: 2 };
      var minCols = w < 440 ? 18 : 30;
      var maxCols = w < 440 ? 34 : 58;
      for (var c = minCols; c <= maxCols; c++) {
        var r = Math.ceil(TOTAL_GRAPHS / c);
        var pitch = Math.min(availW / c, availH / r);
        var gap = Math.max(2, Math.floor(pitch * 0.22));
        var cell = Math.floor(pitch - gap);
        if (cell < 4) continue;
        var fillW = (c * (cell + gap) - gap) / availW;
        var fillH = (r * (cell + gap) - gap) / availH;
        // Favor large readable cells that fill horizontal width cleanly
        var score = cell * 1.4 + fillW * 10 + fillH * 4;
        if (score > best.score) {
          best = { score: score, cols: c, rows: r, cell: cell, gap: gap };
        }
      }

      var totalW = best.cols * (best.cell + best.gap) - best.gap;
      var totalH = best.rows * (best.cell + best.gap) - best.gap;
      layout = {
        w: w,
        h: h,
        cols: best.cols,
        rows: best.rows,
        cell: best.cell,
        gap: best.gap,
        ox: Math.floor((w - totalW) * 0.5),
        oy: Math.floor((h - totalH) * 0.5)
      };
    }

    function drawMatrix() {
      ctx.clearRect(0, 0, layout.w, layout.h);

      var scannedCount = Math.round(scanProgress * TOTAL_GRAPHS);
      var pitch = layout.cell + layout.gap;
      var scanColFloat = scanProgress * layout.cols;

      for (var i = 0; i < TOTAL_GRAPHS; i++) {
        var r = Math.floor(i / layout.cols);
        var c = i % layout.cols;
        var x = layout.ox + c * pitch;
        var y = layout.oy + r * pitch;

        var colPos = c + (r / layout.rows) * 0.35;
        var passed = scanProgress >= 1 ? true : colPos <= scanColFloat;
        var atLaser = scanning && Math.abs(c - scanColFloat) < 1.35;

        if (i === hoveredIdx) {
          ctx.fillStyle = "#13354a";
        } else if (atLaser) {
          ctx.fillStyle = "#1e4d6b";
        } else if (passed) {
          ctx.fillStyle = (r + c) % 2 === 0 ? "#1b6246" : "#247454";
        } else {
          ctx.fillStyle = "#d4d0c5";
        }

        ctx.fillRect(x, y, layout.cell, layout.cell);

        if (i === hoveredIdx) {
          ctx.strokeStyle = "#17181a";
          ctx.lineWidth = 1.6;
          ctx.strokeRect(x - 1.5, y - 1.5, layout.cell + 3, layout.cell + 3);
        }
      }

      // Draw blueprint laser scanline + live inspection tag while scanning
      if (scanning && scanProgress > 0 && scanProgress < 1) {
        var lx = layout.ox + scanProgress * (layout.cols * pitch);
        var grad = ctx.createLinearGradient(lx - 38, 0, lx + 2, 0);
        grad.addColorStop(0, "rgba(30, 77, 107, 0)");
        grad.addColorStop(1, "rgba(30, 77, 107, 0.28)");
        ctx.fillStyle = grad;
        ctx.fillRect(Math.max(layout.ox, lx - 38), layout.oy - 4, 38, layout.rows * pitch + 8);

        ctx.strokeStyle = "#13354a";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(lx, layout.oy - 6);
        ctx.lineTo(lx, layout.oy + layout.rows * pitch + 4);
        ctx.stroke();

        // Live scanning tag right beside the laser beam
        var tagText = "静态检查 #" + scannedCount + " / 653";
        ctx.font = "700 11px ui-monospace, SFMono-Regular, monospace";
        var tw = ctx.measureText(tagText).width + 12;
        var tx = lx + 8 + tw < layout.w - 6 ? lx + 8 : Math.max(6, lx - tw - 8);
        ctx.fillStyle = "#13354a";
        ctx.fillRect(tx, layout.oy, tw, 20);
        ctx.fillStyle = "#fbfaf7";
        ctx.fillText(tagText, tx + 6, layout.oy + 13.5);
      }

      if (checkedEl) checkedEl.textContent = scannedCount + " / " + TOTAL_GRAPHS;
      if (passedEl) passedEl.textContent = String(scannedCount);
      if (fpEl) fpEl.textContent = "0";
    }

    var scanStartTs = 0;
    var SCAN_DURATION = 2100;
    function scanTick(ts) {
      if (!scanning || document.hidden || !inView) {
        rafId = null;
        return;
      }
      if (!scanStartTs) scanStartTs = ts;
      var elapsed = ts - scanStartTs;
      scanProgress = Math.min(1, elapsed / SCAN_DURATION);
      drawMatrix();
      if (scanProgress < 1) {
        rafId = window.requestAnimationFrame(scanTick);
      } else {
        scanning = false;
        rafId = null;
        drawMatrix();
        pulseKpi(passKpi);
        pulseKpi(zeroKpi);
      }
    }

    function runFullScan() {
      if (gateTl) gateTl.kill();
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }

      if (isReducedMotion() || !hasGsap) {
        gateNodes.forEach(function (g) {
          g.classList.remove("is-active");
          g.classList.add("is-passed");
        });
        if (busFill) busFill.style.transform = "scaleX(1)";
        if (gatesReadout) gatesReadout.textContent = "9 / 9 通过";
        scanning = false;
        scanProgress = 1;
        drawMatrix();
        return;
      }

      gateNodes.forEach(function (g) {
        g.classList.remove("is-active", "is-passed");
      });
      if (gatesReadout) gatesReadout.textContent = "0 / 9 通过";
      scanning = false;
      scanProgress = 0;
      drawMatrix();

      gateTl = window.gsap.timeline();
      if (busFill) {
        gateTl.fromTo(busFill, { scaleX: 0 }, { scaleX: 1, duration: 0.9, ease: EASE_SCAN }, 0);
      }
      gateNodes.forEach(function (node, idx) {
        var at = idx * 0.095;
        gateTl.call(
          function () {
            node.classList.add("is-active");
          },
          null,
          at
        );
        gateTl.call(
          function () {
            node.classList.remove("is-active");
            node.classList.add("is-passed");
            if (gatesReadout) gatesReadout.textContent = idx + 1 + " / 9 通过";
          },
          null,
          at + 0.075
        );
      });

      gateTl.call(function () {
        scanning = true;
        scanStartTs = 0;
        rafId = window.requestAnimationFrame(scanTick);
      });
    }

    function pickCell(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      var x = clientX - rect.left - layout.ox;
      var y = clientY - rect.top - layout.oy;
      var pitch = layout.cell + layout.gap;
      var c = Math.floor(x / pitch);
      var r = Math.floor(y / pitch);
      if (c < 0 || c >= layout.cols || r < 0 || r >= layout.rows) return -1;
      var idx = r * layout.cols + c;
      return idx >= 0 && idx < TOTAL_GRAPHS ? idx : -1;
    }

    canvas.addEventListener("pointermove", function (e) {
      var idx = pickCell(e.clientX, e.clientY);
      if (idx !== hoveredIdx) {
        hoveredIdx = idx;
        if (inspectEl) {
          if (idx >= 0) {
            inspectEl.textContent =
              "生产图 #" + String(idx + 1).padStart(3, "0") + " / 653 · 9 项静态语法闸门通过 · 0 误报";
          } else {
            inspectEl.textContent = "653 张生产图全部通过静态语法检查，0 误报（移动鼠标或点按点阵查看编号）";
          }
        }
        if (!scanning) drawMatrix();
      }
    });

    canvas.addEventListener("pointerleave", function () {
      if (hoveredIdx !== -1) {
        hoveredIdx = -1;
        if (inspectEl) {
          inspectEl.textContent = "653 张生产图全部通过静态语法检查，0 误报（移动鼠标或点按点阵查看编号）";
        }
        if (!scanning) drawMatrix();
      }
    });

    canvas.addEventListener("pointerdown", function (e) {
      var idx = pickCell(e.clientX, e.clientY);
      if (idx >= 0) {
        hoveredIdx = idx;
        if (inspectEl) {
          inspectEl.textContent =
            "生产图 #" + String(idx + 1).padStart(3, "0") + " / 653 · 9 项静态语法闸门通过 · 0 误报";
        }
        if (!scanning) drawMatrix();
      }
    });

    if (replayBtn) {
      replayBtn.addEventListener("click", runFullScan);
    }

    computeGrid();
    drawMatrix();

    if (hasST && !isReducedMotion()) {
      window.ScrollTrigger.create({
        trigger: card,
        start: "top 80%",
        once: true,
        onEnter: runFullScan
      });
    }

    if ("ResizeObserver" in window) {
      var ro = new ResizeObserver(function () {
        computeGrid();
        drawMatrix();
      });
      ro.observe(canvas.parentElement);
    } else {
      window.addEventListener("resize", function () {
        computeGrid();
        drawMatrix();
      });
    }

    observeVisibility(canvas, function (visible) {
      inView = visible;
      if (visible && scanning && !rafId) {
        rafId = window.requestAnimationFrame(scanTick);
      }
    });

    printSettlers.push(function () {
      if (gateTl) gateTl.kill();
      scanning = false;
      scanProgress = 1;
      hoveredIdx = -1;
      gateNodes.forEach(function (g) {
        g.classList.remove("is-active");
        g.classList.add("is-passed");
      });
      if (busFill) busFill.style.transform = "scaleX(1)";
      if (gatesReadout) gatesReadout.textContent = "9 / 9 通过";
      computeGrid();
      drawMatrix();
    });
  }

  /* ==========================================================================
   * 5. SHOWCASE 2: GROKKO AGENT BOARD & BOARD KEEPER (DESKTOP + VERTICAL MOBILE SVG)
   * ========================================================================== */
  function initGrokkoBoard() {
    var card = document.getElementById("grokko-board");
    var desktopSvg = document.getElementById("grokko-svg");
    var mobileSvg = document.getElementById("grokko-svg-mobile");
    if (!card || (!desktopSvg && !mobileSvg)) return;

    var packetD = document.getElementById("gk-packet");
    var packetM = document.getElementById("gk-packet-m");
    var bannerEl = document.getElementById("grokko-phase-banner");
    var badgeEl = document.getElementById("grokko-phase-badge");
    var statusEl = document.getElementById("grokko-status-text");
    var countEl = document.getElementById("grokko-task-count");
    var kpiBox = document.getElementById("grokko-kpi-box");
    var modeBtns = Array.prototype.slice.call(card.querySelectorAll("[data-grokko-mode]"));

    // Clean top-right port coordinates for every node (packet never covers Chinese text!)
    var desktopPorts = {
      chat: [186, 56],
      session: [412, 56],
      board: [956, 56],
      l1: [330, 180],
      l2: [628, 180],
      l3: [956, 180],
      p1: [234, 306],
      p2: [486, 306],
      p3: [738, 306],
      p4: [956, 306]
    };

    var mobilePorts = {
      chat: [142, 48],
      session: [316, 48],
      board: [314, 134],
      l1: [284, 238],
      l2: [284, 316],
      l3: [284, 394],
      p1: [144, 500],
      p2: [314, 500],
      p3: [144, 588],
      p4: [314, 588]
    };

    var allNodeGroups = Array.prototype.slice.call(card.querySelectorAll("[data-gk-node]"));
    var allPaths = Array.prototype.slice.call(card.querySelectorAll("[data-gk-path]"));
    var tl = null;

    function clearVisualStates() {
      allNodeGroups.forEach(function (el) {
        el.classList.remove("is-lit", "is-fault", "is-recovered");
      });
      allPaths.forEach(function (p) {
        p.classList.remove("is-active", "is-fault-path", "is-pass-path");
      });
    }

    function markNodeAndPath(nodeKey, nodeCls, pathKey, pathCls) {
      clearVisualStates();
      if (nodeKey) {
        allNodeGroups.forEach(function (el) {
          if (el.getAttribute("data-gk-node") === nodeKey) el.classList.add(nodeCls || "is-lit");
        });
      }
      if (pathKey) {
        allPaths.forEach(function (p) {
          if (p.getAttribute("data-gk-path") === pathKey) p.classList.add(pathCls || "is-active");
        });
      }
    }

    function setPacketAppearance(hex, halo) {
      [packetD, packetM].forEach(function (pkt) {
        if (!pkt) return;
        var core = pkt.querySelector(".gk-packet-core");
        var h = pkt.querySelector(".gk-packet-halo");
        if (core) core.setAttribute("fill", hex);
        if (h) h.setAttribute("fill", halo);
      });
    }

    function setPacketAt(key) {
      if (packetD && desktopPorts[key]) {
        packetD.setAttribute("transform", "translate(" + desktopPorts[key][0] + ", " + desktopPorts[key][1] + ")");
      }
      if (packetM && mobilePorts[key]) {
        packetM.setAttribute("transform", "translate(" + mobilePorts[key][0] + ", " + mobilePorts[key][1] + ")");
      }
    }

    function setBanner(badge, desc, tone) {
      if (badgeEl) badgeEl.textContent = badge;
      if (statusEl) statusEl.textContent = desc;
      if (bannerEl) {
        bannerEl.classList.remove("is-alert", "is-pass");
        if (tone) bannerEl.classList.add(tone);
      }
    }

    function setModeUI(mode) {
      modeBtns.forEach(function (btn) {
        var on = btn.getAttribute("data-grokko-mode") === mode;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }

    function playMode(mode) {
      setModeUI(mode);
      if (tl) tl.kill();
      if (kpiBox) kpiBox.classList.remove("is-settled");

      if (!hasGsap || isReducedMotion()) {
        clearVisualStates();
        if (mode === "l1") {
          markNodeAndPath("l1", "is-recovered", "fault", "is-pass-path");
          setPacketAt("l1");
          setBanner("L1 · 原会话续推", "轻量中断由 Board Keeper 直接在原会话续跑恢复。", "is-pass");
        } else if (mode === "l2") {
          markNodeAndPath("l2", "is-recovered", "handoff", "is-pass-path");
          setPacketAt("l2");
          setBanner("L2 · 结构化交接换会话", "从 Agent Board 拉取持久化状态，换新会话无缝续跑。", "is-pass");
        } else if (mode === "l3") {
          markNodeAndPath("l3", "is-recovered", "l2-l3", "is-pass-path");
          setPacketAt("l3");
          setBanner("L3 · 模型动态升级", "连续受阻时升级模型接力，突破阻塞后进入交付流水线。", "is-pass");
        } else {
          markNodeAndPath("p4", "is-recovered", "p3-p4", "is-pass-path");
          setPacketAt("p4");
          setBanner("交付闭环 · 230+ 任务", "话题状态持久化在 Agent Board，三级自愈后自动交付 230+ 任务。", "is-pass");
        }
        if (countEl) countEl.textContent = "230+";
        return;
      }

      tl = window.gsap.timeline();

      function stepTo(key, dur, badge, desc, nodeCls, pathKey, pathCls, tone, colorHex, haloRgba) {
        tl.call(function () {
          setBanner(badge, desc, tone);
          markNodeAndPath(key, nodeCls || "is-lit", pathKey, pathCls || "is-active");
          if (colorHex) setPacketAppearance(colorHex, haloRgba);
        });
        var dp = desktopPorts[key];
        var mp = mobilePorts[key];
        if (packetD && dp) {
          tl.to(
            packetD,
            {
              attr: { transform: "translate(" + dp[0] + ", " + dp[1] + ")" },
              duration: dur,
              ease: EASE_SCAN
            },
            "step_" + key + "_" + tl.duration().toFixed(2)
          );
        }
        if (packetM && mp) {
          tl.to(
            packetM,
            {
              attr: { transform: "translate(" + mp[0] + ", " + mp[1] + ")" },
              duration: dur,
              ease: EASE_SCAN
            },
            "<"
          );
        }
      }

      setPacketAt("chat");
      stepTo(
        "chat",
        0.24,
        "步骤 1 · 日常聊天入口",
        "任务从日常聊天低门槛进入，派发给无状态会话。",
        "is-lit",
        "entry",
        "is-active",
        "",
        "#1e4d6b",
        "rgba(30,77,107,0.22)"
      );
      stepTo(
        "session",
        0.42,
        "步骤 2 · 无状态会话",
        "无状态会话承接执行，话题状态同步外置到 Agent Board。",
        "is-lit",
        "entry",
        "is-active",
        ""
      );
      stepTo(
        "board",
        0.52,
        "步骤 3 · Agent Board 黑板",
        "持久化黑板路由隔离并发话题，避免多任务串味或失忆。",
        "is-lit",
        "board",
        "is-active",
        ""
      );
      stepTo(
        "session",
        0.4,
        "检测到中断 · Board Keeper 接管",
        "会话中断触发确定性自愈机制，进入三级级联恢复流程。",
        "is-fault",
        "fault",
        "is-fault-path",
        "is-alert",
        "#9e321f",
        "rgba(158,50,31,0.24)"
      );

      if (mode === "l1") {
        stepTo(
          "l1",
          0.46,
          "自愈 L1 · 原会话续推",
          "第一级恢复成功：轻量中断直接在原会话内续跑。",
          "is-recovered",
          "fault",
          "is-pass-path",
          "is-pass",
          "#1b6246",
          "rgba(27,98,70,0.24)"
        );
      } else if (mode === "l2") {
        stepTo(
          "l1",
          0.34,
          "自愈 L1 未完全恢复",
          "原会话续推受限，自动升级至第二级结构化交接。",
          "is-fault",
          "fault",
          "is-fault-path",
          "is-alert",
          "#9e321f",
          "rgba(158,50,31,0.24)"
        );
        stepTo(
          "l2",
          0.5,
          "自愈 L2 · 结构化交接换会话",
          "从 Agent Board 读取持久化状态，换新会话无缝接管。",
          "is-recovered",
          "handoff",
          "is-pass-path",
          "is-pass",
          "#1b6246",
          "rgba(27,98,70,0.24)"
        );
      } else {
        stepTo(
          "l1",
          0.42,
          "自愈 L1 · 原会话续推",
          "第一级：尝试在原会话内直接续推恢复。",
          "is-lit",
          "fault",
          "is-fault-path",
          "is-alert",
          "#1e4d6b",
          "rgba(30,77,107,0.22)"
        );
        stepTo(
          "l2",
          0.46,
          "自愈 L2 · 结构化交接换会话",
          "第二级：从 Agent Board 拉取话题状态切换新会话。",
          "is-lit",
          "handoff",
          "is-active",
          ""
        );
        stepTo(
          "l3",
          0.46,
          "自愈 L3 · 模型动态升级",
          "第三级：连续受阻时升级模型接力，恢复执行并转入交付流水线。",
          "is-recovered",
          "l2-l3",
          "is-pass-path",
          "is-pass",
          "#1b6246",
          "rgba(27,98,70,0.24)"
        );
      }

      stepTo(
        "p1",
        0.46,
        "交付流水线 1 / 4 · 问题定位",
        "同步检索三层隔离记忆与 Reflexion 易错点，定位根因。",
        "is-lit",
        "recover",
        "is-pass-path",
        "",
        "#1e4d6b",
        "rgba(30,77,107,0.22)"
      );
      stepTo("p2", 0.36, "交付流水线 2 / 4 · 代码实现", "按约束与历史经验完成代码改动。", "is-lit", "p1-p2", "is-active", "");
      stepTo("p3", 0.36, "交付流水线 3 / 4 · 实机验证", "自动接入实机回归验证运行行为。", "is-lit", "p2-p3", "is-active", "");
      stepTo(
        "p4",
        0.42,
        "交付完成 · 累计 230+ 任务",
        "代码审查通过，闭环自动交付（累计自动交付 230+ 任务）。",
        "is-recovered",
        "p3-p4",
        "is-pass-path",
        "is-pass",
        "#1b6246",
        "rgba(27,98,70,0.24)"
      );

      if (countEl) {
        var cObj = { v: 0 };
        tl.to(
          cObj,
          {
            v: 230,
            duration: 0.52,
            ease: EASE_OUT,
            onUpdate: function () {
              countEl.textContent = Math.round(cObj.v) + "+";
            },
            onComplete: function () {
              countEl.textContent = "230+";
              if (kpiBox) kpiBox.classList.add("is-settled");
              pulseKpi(kpiBox);
            }
          },
          "-=0.45"
        );
      }
    }

    modeBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        playMode(btn.getAttribute("data-grokko-mode"));
      });
    });

    if (hasST && !isReducedMotion()) {
      window.ScrollTrigger.create({
        trigger: card,
        start: "top 80%",
        once: true,
        onEnter: function () {
          playMode("auto");
        }
      });
    }

    printSettlers.push(function () {
      if (tl) tl.kill();
      clearVisualStates();
      setPacketAt("p4");
      setBanner(
        "三级自愈闭环 · 230+ 任务",
        "话题状态持久化在 Agent Board，中断后按 L1 原会话续推 → L2 结构化交接换会话 → L3 模型动态升级恢复并完成交付。",
        ""
      );
      if (countEl) countEl.textContent = "230+";
    });
  }

  /* ==========================================================================
   * 6. SHOWCASE 3: 15 AI TOOLS (BAR RACE + INTERACTIVE BUBBLE CHART · 7,318)
   * ========================================================================== */
  function initToolsExplorer() {
    var root = document.getElementById("tools-explorer");
    if (!root) return;

    var filterBtns = Array.prototype.slice.call(root.querySelectorAll("[data-tool-filter]"));
    var viewBtns = Array.prototype.slice.call(root.querySelectorAll("[data-tool-view]"));
    var replayBtn = document.getElementById("tools-replay-btn");
    var summaryBar = document.getElementById("tools-summary-bar");
    var barPanel = document.getElementById("tools-bar-panel");
    var bubblePanel = document.getElementById("tools-bubble-panel");
    var bubbleSvg = document.getElementById("tools-bubble-svg");
    var restDisclosure = document.getElementById("tools-rest-disclosure");
    var allItems = Array.prototype.slice.call(root.querySelectorAll(".tool-item"));

    var biName = document.getElementById("bi-name");
    var biType = document.getElementById("bi-type");
    var biDownloads = document.getElementById("bi-downloads");
    var biDesc = document.getElementById("bi-desc");

    var currentFilter = "all";
    var currentView = "bars";
    var selectedToolName = "eval-coding-capability-share";

    var toolsData = allItems.map(function (li) {
      var descEl = li.querySelector(".tool-desc p");
      return {
        el: li,
        name: li.getAttribute("data-name"),
        type: li.getAttribute("data-type"),
        downloads: Number(li.getAttribute("data-downloads")),
        label: li.getAttribute("data-label"),
        tier: li.getAttribute("data-tier"),
        ratio: parseFloat(li.style.getPropertyValue("--ratio")) || 0.01,
        desc: descEl ? descEl.textContent.trim() : ""
      };
    });

    // Progressive collapse of tool descriptions (only when JS is active)
    allItems.forEach(function (li) {
      var btn = li.querySelector(".tool-row-btn");
      var desc = li.querySelector(".tool-desc");
      if (!btn || !desc) return;
      var expanded = btn.getAttribute("aria-expanded") === "true";
      desc.hidden = !expanded;

      btn.addEventListener("click", function () {
        var next = btn.getAttribute("aria-expanded") !== "true";
        btn.setAttribute("aria-expanded", next ? "true" : "false");
        desc.hidden = !next;
        if (hasST) window.ScrollTrigger.refresh();
      });
    });

    if (restDisclosure) {
      restDisclosure.addEventListener("toggle", function () {
        if (hasST) window.ScrollTrigger.refresh();
      });
    }

    function animateBars(withTotalRoll) {
      var visibleBars = [];
      allItems.forEach(function (li) {
        if (li.hidden) return;
        var parentDetails = li.closest("details");
        if (parentDetails && !parentDetails.open) return;
        var fill = li.querySelector(".tool-bar-fill");
        if (fill) visibleBars.push({ el: fill, ratio: parseFloat(li.style.getPropertyValue("--ratio")) || 0.01 });
      });

      if (!hasGsap || isReducedMotion() || !visibleBars.length) {
        visibleBars.forEach(function (b) {
          b.el.style.transform = "scaleX(" + b.ratio + ")";
        });
        return;
      }

      var els = visibleBars.map(function (b) { return b.el; });
      var ratios = visibleBars.map(function (b) { return b.ratio; });
      window.gsap.killTweensOf(els);

      var tl = window.gsap.timeline();
      tl.fromTo(
        els,
        { scaleX: 0 },
        {
          scaleX: function (idx) {
            return ratios[idx];
          },
          duration: 0.54,
          stagger: 0.034,
          ease: EASE_OUT
        }
      );

      var totalNumEl = document.getElementById("tools-total-num");
      var totalChipEl = document.getElementById("tools-total-chip");
      if (withTotalRoll && totalNumEl) {
        var sumObj = { v: 0 };
        tl.to(
          sumObj,
          {
            v: 7318,
            duration: 0.72,
            ease: EASE_OUT,
            onUpdate: function () {
              totalNumEl.textContent = Math.round(sumObj.v).toLocaleString("en-US");
            },
            onComplete: function () {
              totalNumEl.textContent = "7,318";
              pulseKpi(totalChipEl);
            }
          },
          0
        );
      }
    }

    function updateInspector(tool) {
      if (!tool) return;
      selectedToolName = tool.name;
      if (biName) biName.textContent = tool.name;
      if (biType) {
        biType.textContent = tool.type;
        biType.className =
          "type-badge " +
          (tool.type === "Skill" ? "is-skill" : tool.type === "扩展应用" ? "is-ext" : "is-mcp");
      }
      if (biDownloads) biDownloads.textContent = tool.label + " 下载";
      if (biDesc) biDesc.textContent = tool.desc;

      if (bubbleSvg) {
        bubbleSvg.querySelectorAll(".bubble-node").forEach(function (g) {
          g.classList.toggle("is-selected", g.getAttribute("data-tool-name") === tool.name);
        });
      }
    }

    function renderBubbles() {
      if (!bubbleSvg) return;
      var filtered = toolsData.filter(function (t) {
        return currentFilter === "all" || t.type === currentFilter;
      });
      if (!filtered.length) return;

      var activeTool =
        filtered.find(function (t) {
          return t.name === selectedToolName;
        }) || filtered[0];

      var W = 920;
      var H = 440;
      var maxDl = Math.max.apply(
        null,
        filtered.map(function (t) {
          return t.downloads;
        })
      );

      var maxR = filtered.length <= 3 ? 96 : 74;
      var minR = 16;

      var packed = filtered.map(function (t, i) {
        var propR = Math.sqrt(t.downloads / maxDl) * maxR;
        var r = Math.max(minR, propR);
        var isMinor = currentFilter === "all" && t.tier === "minor";
        var cx = isMinor ? W * 0.80 + (i % 2) * 44 : W * 0.36 + Math.cos(i * 1.15) * 140;
        var cy = isMinor ? H * 0.24 + (i % 6) * 52 : H * 0.50 + Math.sin(i * 1.15) * 95;
        if (filtered.length <= 2) {
          cx = W * (0.36 + i * 0.28);
          cy = H * 0.5;
        }
        return { tool: t, r: r, x: cx, y: cy, minor: isMinor };
      });

      for (var iter = 0; iter < 140; iter++) {
        for (var i = 0; i < packed.length; i++) {
          var a = packed[i];
          var targetX = a.minor ? W * 0.82 : filtered.length <= 2 ? W * (0.36 + i * 0.28) : W * 0.38;
          var targetY = H * 0.5;
          a.x += (targetX - a.x) * 0.035;
          a.y += (targetY - a.y) * 0.045;

          for (var j = i + 1; j < packed.length; j++) {
            var b = packed[j];
            var dx = b.x - a.x;
            var dy = b.y - a.y;
            var dist = Math.hypot(dx, dy) || 0.01;
            var minDist = a.r + b.r + 9;
            if (dist < minDist) {
              var push = (minDist - dist) * 0.5;
              var ux = dx / dist;
              var uy = dy / dist;
              a.x -= ux * push;
              a.y -= uy * push;
              b.x += ux * push;
              b.y += uy * push;
            }
          }

          a.x = Math.max(a.r + 14, Math.min(W - a.r - 14, a.x));
          a.y = Math.max(a.r + 14, Math.min(H - a.r - 14, a.y));
        }
      }

      var svgNS = "http://www.w3.org/2000/svg";
      bubbleSvg.innerHTML = "";

      var bg = document.createElementNS(svgNS, "rect");
      bg.setAttribute("width", String(W));
      bg.setAttribute("height", String(H));
      bg.setAttribute("fill", "#f3f1eb");
      bubbleSvg.appendChild(bg);

      if (currentFilter === "all") {
        var divider = document.createElementNS(svgNS, "line");
        divider.setAttribute("x1", "670");
        divider.setAttribute("y1", "20");
        divider.setAttribute("x2", "670");
        divider.setAttribute("y2", String(H - 20));
        divider.setAttribute("stroke", "#d4d0c5");
        divider.setAttribute("stroke-dasharray", "4 4");
        bubbleSvg.appendChild(divider);

        var zoneLabel = document.createElementNS(svgNS, "text");
        zoneLabel.setAttribute("x", "684");
        zoneLabel.setAttribute("y", "34");
        zoneLabel.setAttribute("fill", "#52504a");
        zoneLabel.setAttribute("font-size", "11.5");
        zoneLabel.textContent = "低下载 6 项（点按查看）";
        bubbleSvg.appendChild(zoneLabel);
      }

      var groups = [];
      packed.forEach(function (p) {
        var t = p.tool;
        var g = document.createElementNS(svgNS, "g");
        g.setAttribute("class", "bubble-node" + (t.name === activeTool.name ? " is-selected" : ""));
        g.setAttribute("data-tool-name", t.name);
        g.setAttribute("tabindex", "0");
        g.setAttribute("role", "button");
        g.setAttribute("aria-label", t.name + "，" + t.type + "，下载量 " + t.label + "，点按查看用途");

        var fill =
          t.type === "Skill"
            ? p.minor ? "#d8e3ea" : "#e4edf2"
            : t.type === "扩展应用"
            ? "#f2eadc"
            : p.minor ? "#dcebe4" : "#e3f0ea";
        var stroke =
          t.type === "Skill"
            ? p.minor ? "#6c8a9e" : "#1e4d6b"
            : t.type === "扩展应用"
            ? "#6e4b1e"
            : "#1b6246";

        var circle = document.createElementNS(svgNS, "circle");
        circle.setAttribute("cx", p.x.toFixed(1));
        circle.setAttribute("cy", p.y.toFixed(1));
        circle.setAttribute("r", p.r.toFixed(1));
        circle.setAttribute("fill", fill);
        circle.setAttribute("stroke", stroke);
        circle.setAttribute("stroke-width", p.minor ? "1.2" : "1.7");
        if (p.minor) circle.setAttribute("opacity", "0.78");
        g.appendChild(circle);

        var numTxt = document.createElementNS(svgNS, "text");
        numTxt.setAttribute("x", p.x.toFixed(1));
        numTxt.setAttribute("y", (p.r >= 44 ? p.y - 8 : p.r >= 34 ? p.y - 4 : p.y + 4).toFixed(1));
        numTxt.setAttribute("text-anchor", "middle");
        numTxt.setAttribute("fill", "#17181a");
        numTxt.setAttribute("font-size", p.r >= 52 ? "16" : p.r >= 32 ? "13" : "10.5");
        numTxt.setAttribute("font-weight", "700");
        numTxt.textContent = t.label;
        g.appendChild(numTxt);

        if (p.r >= 42) {
          var parts = t.name.split("-");
          var line1 = t.name;
          var line2 = "";
          if (t.name.length > 14 && parts.length >= 2) {
            var mid = Math.ceil(parts.length / 2);
            line1 = parts.slice(0, mid).join("-");
            line2 = parts.slice(mid).join("-");
            if (line1.length > 15) line1 = line1.slice(0, 14) + "…";
            if (line2.length > 15) line2 = line2.slice(0, 14) + "…";
          }
          var nameTxt = document.createElementNS(svgNS, "text");
          nameTxt.setAttribute("x", p.x.toFixed(1));
          nameTxt.setAttribute("y", (p.y + 10).toFixed(1));
          nameTxt.setAttribute("text-anchor", "middle");
          nameTxt.setAttribute("fill", "#313235");
          nameTxt.setAttribute("font-size", p.r >= 60 ? "10.5" : "9.5");
          nameTxt.textContent = line1;
          g.appendChild(nameTxt);
          if (line2) {
            var nameTxt2 = document.createElementNS(svgNS, "text");
            nameTxt2.setAttribute("x", p.x.toFixed(1));
            nameTxt2.setAttribute("y", (p.y + 23).toFixed(1));
            nameTxt2.setAttribute("text-anchor", "middle");
            nameTxt2.setAttribute("fill", "#52504a");
            nameTxt2.setAttribute("font-size", p.r >= 60 ? "10" : "9");
            nameTxt2.textContent = line2;
            g.appendChild(nameTxt2);
          }
        }

        g.addEventListener("click", function () {
          updateInspector(t);
        });
        g.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            updateInspector(t);
          }
        });

        bubbleSvg.appendChild(g);
        groups.push(g);
      });

      updateInspector(activeTool);

      if (hasGsap && !isReducedMotion()) {
        window.gsap.fromTo(
          groups,
          { opacity: 0, scale: 0.72, transformOrigin: "center center" },
          { opacity: 1, scale: 1, duration: 0.45, stagger: 0.03, ease: EASE_OUT }
        );
      }
    }

    function applyFilter(filter) {
      currentFilter = filter;
      filterBtns.forEach(function (btn) {
        var on = btn.getAttribute("data-tool-filter") === filter;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });

      var restVisible = 0;
      toolsData.forEach(function (t) {
        var match = filter === "all" || t.type === filter;
        t.el.hidden = !match;
        if (match && t.tier !== "major") restVisible++;
      });

      if (restDisclosure) {
        restDisclosure.hidden = restVisible === 0;
        if (filter === "MCP") {
          restDisclosure.open = true;
        } else if (filter === "all") {
          restDisclosure.open = false;
        }
      }

      if (summaryBar) {
        var labelMap = {
          all: "全部 15 个工具（主列高下载 9 个，其余 6 个默认收起）",
          Skill: "Skill 类型 11 个（高下载 7 个，其余 4 个在下方折叠区）",
          扩展应用: "扩展应用 2 个（grokko 822 · inbox-digest 683）",
          MCP: "MCP 服务 2 个（agentmemory-public 66 · laya 14，已自动展开）"
        };
        summaryBar.innerHTML =
          "<span>当前视图：<strong>" +
          (labelMap[filter] || filter) +
          '</strong></span><span class="tools-total-chip" id="tools-total-chip">15 个作品合计 <strong id="tools-total-num">7,318</strong> 下载</span>';
      }

      if (currentView === "bars") {
        animateBars(false);
      } else {
        renderBubbles();
      }
      if (hasST) window.ScrollTrigger.refresh();
    }

    function setView(view) {
      currentView = view;
      viewBtns.forEach(function (btn) {
        var on = btn.getAttribute("data-tool-view") === view;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });

      if (barPanel) barPanel.hidden = view !== "bars";
      if (bubblePanel) bubblePanel.hidden = view !== "bubbles";
      if (replayBtn) replayBtn.hidden = view !== "bars";

      if (view === "bubbles") {
        renderBubbles();
      } else {
        animateBars(false);
      }
      if (hasST) window.ScrollTrigger.refresh();
    }

    filterBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        applyFilter(btn.getAttribute("data-tool-filter"));
      });
    });

    viewBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        setView(btn.getAttribute("data-tool-view"));
      });
    });

    if (replayBtn) {
      replayBtn.addEventListener("click", function () {
        animateBars(true);
      });
    }

    if (hasST && !isReducedMotion()) {
      window.ScrollTrigger.create({
        trigger: root,
        start: "top 80%",
        once: true,
        onEnter: function () {
          animateBars(true);
        }
      });
    }

    printSettlers.push(function () {
      applyFilter("all");
      setView("bars");
      if (restDisclosure) restDisclosure.open = true;
      var totalNumEl = document.getElementById("tools-total-num");
      if (totalNumEl) totalNumEl.textContent = "7,318";
      allItems.forEach(function (li) {
        var fill = li.querySelector(".tool-bar-fill");
        if (fill) fill.style.transform = "scaleX(" + (li.style.getPropertyValue("--ratio") || "1") + ")";
      });
    });
  }

  /* ==========================================================================
   * 7. SHOWCASE 4: 万象馆 8.63ms vs 0.43ms 同场竞速（16.67ms 参照线）
   * ========================================================================== */
  function initWanxiangRace() {
    var card = document.getElementById("wx-race-card");
    var arena = document.getElementById("wx-race-arena");
    if (!card || !arena) return;

    var BEFORE_MS = 8.63;
    var AFTER_MS = 0.43;
    var BUDGET_MS = 16.67;

    var barBefore = document.getElementById("wx-bar-before");
    var barAfter = document.getElementById("wx-bar-after");
    var afterPin = document.getElementById("wx-after-pin");
    var valBefore = document.getElementById("wx-val-before");
    var valAfter = document.getElementById("wx-val-after");
    var stateBefore = document.getElementById("wx-state-before");
    var stateAfter = document.getElementById("wx-state-after");
    var noteBefore = document.getElementById("wx-note-before");
    var noteAfter = document.getElementById("wx-note-after");
    var summaryStrong = document.querySelector("#wx-summary-strip strong");
    var playhead = document.getElementById("wx-playhead");
    var clockEl = document.getElementById("wx-clock");
    var raceBtn = document.getElementById("wx-race-btn");
    var scaleBtns = Array.prototype.slice.call(card.querySelectorAll("[data-wx-scale]"));

    var tick1 = document.getElementById("wx-tick-1");
    var tick2 = document.getElementById("wx-tick-2");
    var tick3 = document.getElementById("wx-tick-3");
    var tickMax = document.getElementById("wx-tick-max");

    var scaleMode = "budget";
    var tl = null;

    function maxScaleMs() {
      return scaleMode === "budget" ? BUDGET_MS : BEFORE_MS;
    }

    function updateRulerLabels() {
      arena.setAttribute("data-scale", scaleMode);
      scaleBtns.forEach(function (btn) {
        var on = btn.getAttribute("data-wx-scale") === scaleMode;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });

      if (scaleMode === "budget") {
        if (tick1) tick1.textContent = "4.17 ms";
        if (tick2) tick2.textContent = "8.33 ms";
        if (tick3) tick3.textContent = "12.50 ms";
        if (tickMax) tickMax.textContent = "16.67 ms 参照线";
        if (noteBefore) noteBefore.textContent = "占 16.67 ms 参照帧预算 51.8%";
        if (noteAfter) noteAfter.textContent = "仅占 16.67 ms 参照帧预算 2.6% · 释放 8.20 ms";
      } else {
        if (tick1) tick1.textContent = "2.16 ms";
        if (tick2) tick2.textContent = "4.32 ms";
        if (tick3) tick3.textContent = "6.47 ms";
        if (tickMax) tickMax.textContent = "8.63 ms（优化前）";
        if (noteBefore) noteBefore.textContent = "以优化前 8.63 ms 为 100% 基准";
        if (noteAfter) noteAfter.textContent = "仅占优化前耗时 5.0% · 下降 95%（Editor 实测）";
      }
    }

    function settleFinal() {
      var maxMs = maxScaleMs();
      var rBefore = BEFORE_MS / maxMs;
      var rAfter = AFTER_MS / maxMs;
      if (barBefore) barBefore.style.transform = "scaleX(" + rBefore.toFixed(4) + ")";
      if (barAfter) barAfter.style.transform = "scaleX(" + rAfter.toFixed(4) + ")";
      if (afterPin) afterPin.style.opacity = "1";
      if (valBefore) valBefore.textContent = "8.63 ms";
      if (valAfter) valAfter.textContent = "0.43 ms";
      if (stateBefore) stateBefore.textContent = "耗时 8.63 ms";
      if (stateAfter) stateAfter.textContent = "0.43 ms 完成（下降 95%）";
      if (playhead) playhead.style.opacity = "0";
    }

    function runRace() {
      if (tl) tl.kill();
      updateRulerLabels();

      if (!hasGsap || isReducedMotion()) {
        settleFinal();
        return;
      }

      var maxMs = maxScaleMs();
      var rBefore = BEFORE_MS / maxMs;
      var rAfter = AFTER_MS / maxMs;
      var tracksEl = arena.querySelector(".race-tracks");
      var tracksW = tracksEl ? tracksEl.clientWidth : 600;

      // Exact real-ratio slow motion: 8.63ms maps to 1.95s, so 0.43ms finishes at 0.097s (20.1x faster!)
      var totalDur = 1.95;
      var afterDur = totalDur * (AFTER_MS / BEFORE_MS);
      var clockObj = { ms: 0 };

      if (stateBefore) stateBefore.textContent = "路径与避障求解中…";
      if (stateAfter) stateAfter.textContent = "样条采样中…";

      tl = window.gsap.timeline();
      tl.set(barBefore, { scaleX: 0 })
        .set(barAfter, { scaleX: 0 })
        .set(afterPin, { opacity: 0 })
        .set(playhead, { opacity: 1, x: 0 })
        .to(
          barAfter,
          {
            scaleX: rAfter,
            duration: afterDur,
            ease: "none",
            onComplete: function () {
              if (valAfter) valAfter.textContent = "0.43 ms";
              if (stateAfter) stateAfter.textContent = "0.43 ms 已完成 ✓（优化前仍在求解…）";
              if (afterPin) {
                window.gsap.to(afterPin, { opacity: 1, duration: 0.18, ease: "power2.out" });
              }
            }
          },
          0
        )
        .to(
          barBefore,
          {
            scaleX: rBefore,
            duration: totalDur,
            ease: "none",
            onComplete: function () {
              if (valBefore) valBefore.textContent = "8.63 ms";
              if (stateBefore) stateBefore.textContent = "耗时 8.63 ms（慢 20.1×）";
              if (stateAfter) stateAfter.textContent = "0.43 ms 完成（下降 95%）";
              pulseKpi(summaryStrong);
            }
          },
          0
        )
        .to(
          playhead,
          {
            x: tracksW * rBefore,
            duration: totalDur,
            ease: "none"
          },
          0
        )
        .to(
          clockObj,
          {
            ms: BEFORE_MS,
            duration: totalDur,
            ease: "none",
            onUpdate: function () {
              var cur = clockObj.ms;
              if (clockEl) clockEl.textContent = cur.toFixed(2) + " ms";
              if (valBefore) valBefore.textContent = cur.toFixed(2) + " ms";
              if (cur <= AFTER_MS && valAfter) {
                valAfter.textContent = cur.toFixed(2) + " ms";
              }
            }
          },
          0
        )
        .to(playhead, { opacity: 0, duration: 0.35, delay: 0.35 });
    }

    scaleBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        scaleMode = btn.getAttribute("data-wx-scale");
        updateRulerLabels();
        if (hasGsap && !isReducedMotion()) {
          if (tl) tl.kill();
          if (playhead) window.gsap.set(playhead, { opacity: 0 });
          if (afterPin) window.gsap.set(afterPin, { opacity: 1 });
          var maxMs = maxScaleMs();
          window.gsap.to(barBefore, { scaleX: BEFORE_MS / maxMs, duration: 0.45, ease: EASE_OUT });
          window.gsap.to(barAfter, { scaleX: AFTER_MS / maxMs, duration: 0.45, ease: EASE_OUT });
          if (valBefore) valBefore.textContent = "8.63 ms";
          if (valAfter) valAfter.textContent = "0.43 ms";
          if (stateBefore) stateBefore.textContent = "耗时 8.63 ms";
          if (stateAfter) stateAfter.textContent = "0.43 ms 完成（下降 95%）";
        } else {
          settleFinal();
        }
      });
    });

    if (raceBtn) {
      raceBtn.addEventListener("click", runRace);
    }

    updateRulerLabels();
    if (hasST && !isReducedMotion()) {
      window.ScrollTrigger.create({
        trigger: card,
        start: "top 80%",
        once: true,
        onEnter: runRace
      });
    } else {
      settleFinal();
    }

    printSettlers.push(function () {
      if (tl) tl.kill();
      scaleMode = "budget";
      updateRulerLabels();
      settleFinal();
    });
  }

  /* ==========================================================================
   * 8. SECTION 05 CLIENT MINI CHARTS (-60% & 30% / 0 GC)
   * ========================================================================== */
  function initClientCharts() {
    var interactCard = document.getElementById("client-interact");
    var queryCard = document.getElementById("client-aiquery");

    function settleClient() {
      if (interactCard) {
        var accentBar = interactCard.querySelector(".micro-track i.is-accent");
        if (accentBar) accentBar.style.transform = "scaleX(0.4)";
      }
      if (queryCard) {
        var qBar = queryCard.querySelector(".micro-track i.is-accent");
        var gcDot = queryCard.querySelector(".zero-gc-dot");
        if (qBar) qBar.style.transform = "scaleX(0.3)";
        if (gcDot) gcDot.setAttribute("cx", "250");
      }
    }
    printSettlers.push(settleClient);

    if (!hasGsap || !hasST || isReducedMotion()) {
      settleClient();
      return;
    }

    if (interactCard) {
      var cutBlocks = interactCard.querySelectorAll(".quota-blocks i.is-cut");
      var accentBar = interactCard.querySelector(".micro-track i.is-accent");
      var quotaKpi = document.getElementById("client-quota-kpi");
      var tl1 = registerTimeline(
        window.gsap.timeline({
          scrollTrigger: { trigger: interactCard, start: "top 86%", once: true }
        })
      );
      tl1.from(cutBlocks, {
        backgroundColor: "#1e4d6b",
        scale: 1.04,
        duration: 0.45,
        stagger: 0.06,
        ease: EASE_OUT,
        clearProps: "backgroundColor,transform"
      });
      if (accentBar) {
        tl1.fromTo(
          accentBar,
          { scaleX: 1 },
          {
            scaleX: 0.4,
            duration: 0.72,
            ease: EASE_OUT,
            onComplete: function () {
              pulseKpi(quotaKpi);
            }
          },
          0
        );
      }
    }

    if (queryCard) {
      var qBar = queryCard.querySelector(".micro-track i.is-accent");
      var gcDot = queryCard.querySelector(".zero-gc-dot");
      var queryKpi = document.getElementById("client-aiquery-kpi");
      var tl2 = registerTimeline(
        window.gsap.timeline({
          scrollTrigger: { trigger: queryCard, start: "top 86%", once: true }
        })
      );
      if (qBar) {
        tl2.fromTo(
          qBar,
          { scaleX: 1 },
          {
            scaleX: 0.3,
            duration: 0.72,
            ease: EASE_OUT,
            onComplete: function () {
              pulseKpi(queryKpi);
            }
          },
          0
        );
      }
      if (gcDot) {
        tl2.fromTo(gcDot, { attr: { cx: 6 } }, { attr: { cx: 250 }, duration: 0.95, ease: EASE_SCAN }, 0.08);
      }
    }
  }

  /* ==========================================================================
   * 9. SHOWCASE 7: 混音器 PCM 音频回归示波器（100% 计数/状态/按钮/画面同步）
   * ========================================================================== */
  function initAudioScope() {
    var lab = document.getElementById("audio-lab");
    var canvas = document.getElementById("audio-scope-canvas");
    if (!lab || !canvas) return;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var modeBtns = Array.prototype.slice.call(lab.querySelectorAll("[data-audio-mode]"));
    var pauseBtn = document.getElementById("audio-pause-btn");
    var stateKpi = document.getElementById("audio-state-kpi");
    var glitchLabelEl = document.getElementById("audio-glitch-label");
    var glitchValEl = document.getElementById("audio-glitch-val");
    var progressFillEl = document.getElementById("audio-progress-fill");
    var statusTextEl = document.getElementById("audio-status-text");

    var width = 800;
    var height = 196;
    var mode = "sweep"; // "before" | "sweep" | "after"
    var userPaused = false;
    var inView = false;
    var rafId = null;
    var phase = 0;

    // Sweep progresses cleanly 0.04 -> 1.0 so counter/state ONLY hits 0 when all spikes clear!
    var sweepX = isReducedMotion() ? 0.52 : 0.04;
    var autoSweeping = !isReducedMotion();
    var sweepCompleted = false;
    var hasEntered = false;

    var spikePositions = [0.09, 0.21, 0.34, 0.46, 0.58, 0.71, 0.83, 0.93];
    var spikeLabels = ["A", "B", "C", "D", "E", "F", "G", "B"];

    function resizeScope() {
      var dims = setCanvasDPR(canvas, ctx);
      width = dims.w;
      height = dims.h;
    }

    var lastStateSig = "";
    function syncTelemetryUI(force) {
      var pct = Math.round(
        (mode === "before" ? 0 : mode === "after" ? 1 : Math.max(0, Math.min(1, sweepX))) * 100
      );
      var pausedSuffix = userPaused ? "（已暂停）" : "";
      var sig = mode + "|" + pct + "|" + (autoSweeping ? 1 : 0) + "|" + (userPaused ? 1 : 0);
      if (!force && sig === lastStateSig) return;
      lastStateSig = sig;

      if (stateKpi) {
        stateKpi.classList.remove("is-before", "is-scanning", "is-done");
      }

      if (progressFillEl) {
        progressFillEl.style.transform = "scaleX(" + (pct / 100).toFixed(3) + ")";
      }

      if (mode === "before" || (mode === "sweep" && !autoSweeping && pct <= 3)) {
        if (stateKpi) stateKpi.classList.add("is-before");
        if (glitchLabelEl) glitchLabelEl.textContent = "修复前检测" + pausedSuffix;
        if (glitchValEl) glitchValEl.textContent = "119 处 A–G 跳变";
        if (statusTextEl) {
          statusTextEl.textContent =
            "修复前状态：切换、变速与切片衔接处存在 119 处 A–G 类跳变（采集 226.82 s）" + pausedSuffix + "。";
        }
      } else if (mode === "after" || (mode === "sweep" && pct >= 99)) {
        if (stateKpi) stateKpi.classList.add("is-done");
        if (glitchLabelEl) {
          glitchLabelEl.textContent = (mode === "after" ? "修复后验证" : "对比完成 · 已清零") + pausedSuffix;
        }
        if (glitchValEl) {
          glitchValEl.textContent = mode === "after" ? "0 处跳变" : "119 → 0（已清零）";
        }
        if (statusTextEl) {
          statusTextEl.textContent =
            "修复后状态：全段波形连续平滑，A–G 七类跳变降至 0（采集 232.38 s，四组回归用例全部通过）" +
            pausedSuffix +
            "。";
        }
      } else {
        // Active sweep or manual split comparison — right side STILL shows glitches, so state explicitly reflects split!
        if (stateKpi) stateKpi.classList.add("is-scanning");
        if (glitchLabelEl) {
          glitchLabelEl.textContent = (autoSweeping ? "对比扫描中 " : "分屏对比 ") + pct + "%" + pausedSuffix;
        }
        if (glitchValEl) {
          glitchValEl.textContent = "左 0 / 右 119";
        }
        if (statusTextEl) {
          statusTextEl.textContent =
            "对比中（" +
            pct +
            "%）：左侧已平滑修复（0 跳变），右侧仍显示修复前 119 处 A–G 跳变；扫至终点后清零（可拖拽分割线）" +
            pausedSuffix +
            "。";
        }
      }
    }

    function setModeUI(nextMode, opts) {
      opts = opts || {};
      mode = nextMode;
      modeBtns.forEach(function (btn) {
        var on = btn.getAttribute("data-audio-mode") === nextMode;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });

      if (nextMode === "before") {
        sweepX = 0;
        autoSweeping = false;
        sweepCompleted = false;
      } else if (nextMode === "after") {
        sweepX = 1;
        autoSweeping = false;
        sweepCompleted = true;
      } else if (nextMode === "sweep") {
        if (opts.manualScrub) {
          autoSweeping = false;
          sweepCompleted = sweepX >= 0.99;
        } else if (userPaused || isReducedMotion()) {
          // If paused or reduced-motion, show clean 52% split comparison immediately
          sweepX = 0.52;
          autoSweeping = false;
          sweepCompleted = false;
        } else {
          // Start clean one-way left-to-right sweep from 0.04 -> 1.0
          sweepX = 0.04;
          autoSweeping = true;
          sweepCompleted = false;
        }
      }

      syncTelemetryUI(true);
      drawScope(0);
    }

    function sampleWave(nx, chOffset, isFixed) {
      var t = nx * Math.PI * 10 + phase + chOffset;
      var base = Math.sin(t) * 0.52 + Math.sin(t * 2.02 + 0.6) * 0.26 + Math.cos(t * 0.5) * 0.16;
      if (isFixed) return base * 0.86;

      var u = (nx + phase * 0.04) % 1;
      for (var s = 0; s < spikePositions.length; s++) {
        var d = Math.abs(u - spikePositions[s]);
        if (d < 0.012) {
          var spikeSign = s % 2 === 0 ? 1 : -1;
          return base * 0.45 + spikeSign * (1 - d / 0.012) * 1.05;
        }
      }
      return base * 0.86;
    }

    function drawChannel(centerY, amp, chLabel, chOffset, dividerPx) {
      ctx.strokeStyle = "#d4d0c5";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, centerY);
      ctx.lineTo(width, centerY);
      ctx.stroke();

      ctx.fillStyle = "#52504a";
      ctx.font = "600 10.5px sans-serif";
      ctx.fillText(chLabel, 8, centerY - amp + 10);

      var step = 2;

      if (dividerPx > 1) {
        ctx.strokeStyle = "#1b6246";
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        for (var x = 0; x <= dividerPx; x += step) {
          var y = centerY - sampleWave(x / width, chOffset, true) * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      if (dividerPx < width - 1) {
        ctx.strokeStyle = "#9e321f";
        ctx.lineWidth = 1.55;
        ctx.beginPath();
        var startX = Math.max(0, Math.floor(dividerPx));
        for (var bx = startX; bx <= width; bx += step) {
          var by = centerY - sampleWave(bx / width, chOffset, false) * amp;
          if (bx === startX) ctx.moveTo(bx, by);
          else ctx.lineTo(bx, by);
        }
        ctx.stroke();

        if (chOffset === 0) {
          for (var s = 0; s < spikePositions.length; s++) {
            var sxNorm = (spikePositions[s] - ((phase * 0.04) % 1) + 1) % 1;
            var sx = sxNorm * width;
            if (sx > dividerPx + 10 && sx < width - 12) {
              ctx.strokeStyle = "rgba(158, 50, 31, 0.36)";
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(sx, 14);
              ctx.lineTo(sx, height - 14);
              ctx.stroke();

              ctx.fillStyle = "#9e321f";
              ctx.font = "700 10px ui-monospace, SFMono-Regular, monospace";
              ctx.fillText(spikeLabels[s], sx + 3, 22);
            }
          }
        }
      }
    }

    function drawScope(dt) {
      ctx.clearRect(0, 0, width, height);

      ctx.strokeStyle = "rgba(23, 24, 26, 0.06)";
      ctx.lineWidth = 1;
      for (var gx = 60; gx < width; gx += 60) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
      }

      if (!isReducedMotion() && !userPaused) {
        phase += dt * 2.9;
        if (mode === "sweep" && autoSweeping && hasEntered) {
          sweepX = Math.min(1, sweepX + dt * 0.34);
          if (sweepX >= 1) {
            sweepX = 1;
            autoSweeping = false;
            if (!sweepCompleted) {
              sweepCompleted = true;
              syncTelemetryUI(true);
              pulseKpi(stateKpi);
            }
          }
        }
      }

      var dividerPx =
        mode === "after" ? width : mode === "before" ? 0 : Math.round(sweepX * width);

      var safeBottom = 22;
      var usableH = Math.max(56, height - safeBottom);
      var amp = Math.max(12, Math.min(28, usableH * 0.18));
      drawChannel(usableH * 0.30, amp, "左声道 L", 0, dividerPx);
      drawChannel(usableH * 0.74, amp, "右声道 R", 1.15, dividerPx);

      // Subtle clean bottom strip so labels never touch lower wave peaks even in compact print height
      ctx.fillStyle = "rgba(243, 241, 235, 0.9)";
      ctx.fillRect(0, height - 20, width, 20);

      // Divider line & honest zone labels matching exact canvas state
      if (mode === "sweep" && dividerPx > 2 && dividerPx < width - 2) {
        ctx.strokeStyle = "#1e4d6b";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(dividerPx, 0);
        ctx.lineTo(dividerPx, height);
        ctx.stroke();

        // Small grabber handle on divider
        ctx.fillStyle = "#1e4d6b";
        ctx.fillRect(dividerPx - 3, usableH * 0.5 - 10, 6, 20);

        ctx.font = "600 11px sans-serif";
        if (dividerPx > 118) {
          ctx.fillStyle = "#1b6246";
          ctx.fillText("修复后 · 0 跳变", 10, height - 6);
        }
        if (width - dividerPx > 144) {
          ctx.fillStyle = "#9e321f";
          ctx.fillText("修复前 · 119 处 A–G 跳变", dividerPx + 10, height - 6);
        }
      } else {
        var isClean = mode === "after" || (mode === "sweep" && dividerPx >= width - 2);
        ctx.font = "600 11.5px sans-serif";
        ctx.fillStyle = isClean ? "#1b6246" : "#9e321f";
        ctx.fillText(
          isClean
            ? "修复后：采样级锁定 transport + 平滑斜坡 + 交叉淡化 · 0 跳变（232.38 s）"
            : "修复前：切换 / 变速 / 切片衔接处出现 119 处 A–G 类跳变（226.82 s）",
          10,
          height - 6
        );
      }

      // Visual paused pill on canvas when paused
      if (userPaused) {
        var pLabel = "已暂停";
        ctx.font = "700 11px sans-serif";
        var pw = ctx.measureText(pLabel).width + 14;
        ctx.fillStyle = "rgba(23, 24, 26, 0.84)";
        ctx.fillRect(width - pw - 8, 8, pw, 20);
        ctx.fillStyle = "#fbfaf7";
        ctx.fillText(pLabel, width - pw - 1, 22);
      }

      syncTelemetryUI(false);
    }

    var lastTs = 0;
    function tick(ts) {
      if (isPrinting || !inView || userPaused || document.hidden || isReducedMotion()) {
        rafId = null;
        return;
      }
      if (!lastTs) lastTs = ts;
      var dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      drawScope(dt);
      rafId = window.requestAnimationFrame(tick);
    }

    function startLoop() {
      if (isPrinting || rafId || userPaused || !inView || document.hidden || isReducedMotion()) return;
      lastTs = 0;
      rafId = window.requestAnimationFrame(tick);
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    var dragging = false;
    function scrubAt(clientX) {
      var rect = canvas.getBoundingClientRect();
      sweepX = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      setModeUI("sweep", { manualScrub: true });
    }

    canvas.addEventListener("pointerdown", function (e) {
      dragging = true;
      scrubAt(e.clientX);
    });
    window.addEventListener("pointermove", function (e) {
      if (dragging) scrubAt(e.clientX);
    });
    window.addEventListener("pointerup", function () {
      dragging = false;
    });

    modeBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        hasEntered = true;
        setModeUI(btn.getAttribute("data-audio-mode"));
        if (!userPaused && !isReducedMotion()) startLoop();
      });
    });

    if (pauseBtn) {
      pauseBtn.addEventListener("click", function () {
        userPaused = !userPaused;
        pauseBtn.setAttribute("aria-pressed", userPaused ? "true" : "false");
        pauseBtn.textContent = userPaused ? "继续波形" : "暂停波形";
        if (userPaused) {
          stopLoop();
          drawScope(0);
        } else {
          startLoop();
        }
        syncTelemetryUI(true);
      });
    }

    resizeScope();
    syncTelemetryUI(true);
    drawScope(0);

    if (hasST && !isReducedMotion()) {
      window.ScrollTrigger.create({
        trigger: lab,
        start: "top 82%",
        once: true,
        onEnter: function () {
          hasEntered = true;
          if (mode === "sweep" && !userPaused) {
            sweepX = 0.04;
            autoSweeping = true;
            sweepCompleted = false;
            syncTelemetryUI(true);
            startLoop();
          }
        }
      });
    } else {
      hasEntered = true;
      sweepX = 0.52;
      autoSweeping = false;
      syncTelemetryUI(true);
      drawScope(0);
    }

    if ("ResizeObserver" in window) {
      var ro = new ResizeObserver(function () {
        resizeScope();
        drawScope(0);
      });
      ro.observe(canvas.parentElement);
    } else {
      window.addEventListener("resize", function () {
        resizeScope();
        drawScope(0);
      });
    }

    observeVisibility(canvas, function (visible) {
      inView = visible;
      if (visible) startLoop();
      else stopLoop();
    });

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stopLoop();
      else startLoop();
    });

    printSettlers.push(function () {
      mode = "sweep";
      autoSweeping = false;
      userPaused = false;
      sweepX = 0.52;
      if (glitchLabelEl) glitchLabelEl.textContent = "修复前后分屏对比";
      if (glitchValEl) glitchValEl.textContent = "左 0 / 右 119（119 → 0）";
      if (statusTextEl) {
        statusTextEl.textContent =
          "静态分屏对比：左侧显示修复后平滑波形（0 跳变），右侧显示修复前 119 处 A–G 跳变（可拖拽分割线或点选上方状态）。";
      }
      if (stateKpi) {
        stateKpi.classList.remove("is-before", "is-scanning");
        stateKpi.classList.add("is-done");
      }
      resizeScope();
      drawScope(0);
    });
  }

  /* ==========================================================================
   * 10. GSAP MATCHMEDIA + IRONCLAD PRINT SETTLEMENT
   * ========================================================================== */
  function initAll() {
    initNavigation();
    initHeroGraph();
    initEvalDiff();
    initMatrix653();
    initGrokkoBoard();
    initToolsExplorer();
    initWanxiangRace();
    initAudioScope();

    if (hasGsap && window.gsap.matchMedia) {
      var mm = window.gsap.matchMedia();
      mm.add(
        {
          isDesktop: "(min-width: 769px)",
          isMobile: "(max-width: 768px)",
          reduceMotion: "(prefers-reduced-motion: reduce)"
        },
        function (context) {
          var cond = context.conditions;
          if (cond.reduceMotion) {
            settleAllForPrint();
            // Keep tools rest collapsed in interactive reduced-motion browsing
            var rest = document.getElementById("tools-rest-disclosure");
            if (rest) rest.open = false;
            return;
          }

          var progressBar = document.querySelector(".scroll-progress-bar");
          if (hasST && progressBar) {
            window.gsap
              .timeline({
                scrollTrigger: {
                  trigger: document.body,
                  start: "top top",
                  end: "bottom bottom",
                  scrub: 0.15
                }
              })
              .fromTo(progressBar, { scaleX: 0 }, { scaleX: 1, ease: "none" });
          }

          // Unified subtle card reveal (registered so beforeprint ALWAYS settles every card to opacity: 1)
          var revealCards = document.querySelectorAll(".section .lab-card, .section .client-card");
          if (hasST && revealCards.length) {
            var yShift = cond.isMobile ? 10 : 16;
            revealCards.forEach(function (cardEl) {
              var tl = window.gsap
                .timeline({
                  scrollTrigger: {
                    trigger: cardEl,
                    start: "top 92%",
                    once: true
                  }
                })
                .from(cardEl, {
                  y: yShift,
                  opacity: 0.25,
                  duration: 0.46,
                  ease: EASE_OUT,
                  clearProps: "transform,opacity"
                });
              registerTimeline(tl);
            });
          }

          initMiniCharts();
          initClientCharts();
        }
      );
    } else {
      initMiniCharts();
      initClientCharts();
    }

    window.addEventListener("beforeprint", settleAllForPrint);
    window.addEventListener("afterprint", function () {
      isPrinting = false;
      // Nudge visibility observers so in-view canvases resume their loops
      window.dispatchEvent(new Event("scroll"));
      if (document.hidden) return;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    if (window.matchMedia) {
      var printMq = window.matchMedia("print");
      var onPrintChange = function (e) {
        if (e.matches) settleAllForPrint();
        else if (isPrinting) window.dispatchEvent(new Event("afterprint"));
      };
      if (printMq.addEventListener) printMq.addEventListener("change", onPrintChange);
      else if (printMq.addListener) printMq.addListener(onPrintChange);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }
})();
