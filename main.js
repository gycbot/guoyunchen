(function () {
  "use strict";

  var docEl = document.documentElement;
  docEl.classList.add("js-ready");

  var hasGsap = typeof window.gsap !== "undefined";
  var hasST = hasGsap && typeof window.ScrollTrigger !== "undefined";
  if (hasST) {
    window.gsap.registerPlugin(window.ScrollTrigger);
  }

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

  // Global print hooks registry so every Canvas/timeline settles cleanly for PDF
  var printSettlers = [];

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
   * 1. HERO: 923-NODE ABILITY GRAPH CANVAS (GROWTH, WIRING, POINTER & TOUCH)
   * ========================================================================== */
  function initHeroGraph() {
    var canvas = document.getElementById("hero-graph-canvas");
    if (!canvas) return;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var statusEl = document.getElementById("hero-hud-status");
    var pulseBtn = document.getElementById("hero-pulse-btn");
    var pauseBtn = document.getElementById("hero-pause-btn");

    var TOTAL_REAL_NODES = 923;
    var width = 800;
    var height = 430;
    var isCompact = false;
    var nodes = [];
    var edges = [];
    var signals = [];
    var userPaused = false;
    var inView = true;
    var rafId = null;
    var growth = isReducedMotion() ? 1 : 0;
    var time = 0;

    // Smooth pointer state via gsap.quickTo()
    var pointer = { x: -999, y: -999, active: 0 };
    var quickX = hasGsap ? window.gsap.quickTo(pointer, "x", { duration: 0.22, ease: "power3.out" }) : null;
    var quickY = hasGsap ? window.gsap.quickTo(pointer, "y", { duration: 0.22, ease: "power3.out" }) : null;
    var quickA = hasGsap ? window.gsap.quickTo(pointer, "active", { duration: 0.25, ease: "power2.out" }) : null;

    var wave = { active: false, x: 0, y: 0, r: 0, maxR: 600 };

    function buildTopology() {
      var dims = setCanvasDPR(canvas, ctx);
      width = dims.w;
      height = dims.h;
      isCompact = window.innerWidth <= 768;

      var count = isCompact ? 260 : TOTAL_REAL_NODES;
      var rng = mulberry32(9232026);
      nodes = [];
      edges = [];
      signals = [];

      // Anchor clusters primarily on right/open area on desktop, full-bleed on mobile
      var isDesktopSplit = window.innerWidth > 960;
      var minX = isDesktopSplit ? width * 0.44 : width * 0.05;
      var maxX = width * 0.96;
      var minY = height * 0.07;
      var maxY = height * 0.90;

      // 7 Ability IR structural cluster centers
      var hubs = [
        { rx: 0.26, ry: 0.26, weight: 0.16 },
        { rx: 0.56, ry: 0.20, weight: 0.15 },
        { rx: 0.84, ry: 0.28, weight: 0.14 },
        { rx: 0.44, ry: 0.52, weight: 0.19 },
        { rx: 0.74, ry: 0.56, weight: 0.14 },
        { rx: 0.24, ry: 0.78, weight: 0.11 },
        { rx: 0.62, ry: 0.82, weight: 0.11 }
      ];

      var spanX = maxX - minX;
      var spanY = maxY - minY;
      var originX = minX + spanX * 0.44;
      var originY = minY + spanY * 0.52;

      for (var i = 0; i < count; i++) {
        var isAmbient = isDesktopSplit && i % 11 === 0;
        var bx, by, clusterIdx;
        if (isAmbient) {
          // Sparse drafting nodes gently extending into left paper margin
          bx = width * (0.04 + rng() * 0.42);
          by = height * (0.08 + rng() * 0.84);
          clusterIdx = 0;
        } else {
          clusterIdx = i % hubs.length;
          var h = hubs[clusterIdx];
          var angle = rng() * Math.PI * 2;
          // Gaussian-like spread around cluster center
          var spread = (rng() + rng()) * 0.5;
          var radX = spanX * (0.09 + spread * 0.22);
          var radY = spanY * (0.12 + spread * 0.26);
          bx = minX + h.rx * spanX + Math.cos(angle) * radX;
          by = minY + h.ry * spanY + Math.sin(angle) * radY;
          bx = Math.max(minX - 18, Math.min(maxX, bx));
          by = Math.max(minY, Math.min(maxY, by));
        }

        var distFromOrigin = Math.hypot(bx - originX, by - originY);
        var maxDist = Math.hypot(spanX, spanY) * 0.8 + 1;
        var birth = Math.min(0.88, (distFromOrigin / maxDist) * 0.78 + rng() * 0.12);
        var isHub = i < hubs.length * 3;
        var isGateNode = i % 29 === 0;

        nodes.push({
          id: i,
          bx: bx,
          by: by,
          x: bx,
          y: by,
          r: isHub ? 2.8 : isGateNode ? 2.1 : 1.15 + rng() * 0.85,
          phase: rng() * Math.PI * 2,
          speed: 0.35 + rng() * 0.55,
          birth: birth,
          hub: isHub,
          gate: isGateNode,
          ambient: isAmbient,
          cluster: clusterIdx
        });
      }

      // Build clean local cluster edges + inter-hub trunk conduits (using spatial grid for O(N))
      var cellSize = isCompact ? 56 : 44;
      var grid = Object.create(null);
      for (var n = 0; n < nodes.length; n++) {
        var gx = Math.floor(nodes[n].bx / cellSize);
        var gy = Math.floor(nodes[n].by / cellSize);
        var key = gx + "," + gy;
        if (!grid[key]) grid[key] = [];
        grid[key].push(n);
      }

      var maxEdgeDist = isCompact ? 54 : 40;
      for (var a = 0; a < nodes.length; a++) {
        var na = nodes[a];
        if (na.ambient && a % 2 === 1) continue;
        var cgx = Math.floor(na.bx / cellSize);
        var cgy = Math.floor(na.by / cellSize);
        var linked = 0;
        for (var dx = -1; dx <= 1 && linked < 2; dx++) {
          for (var dy = -1; dy <= 1 && linked < 2; dy++) {
            var bucket = grid[cgx + dx + "," + (cgy + dy)];
            if (!bucket) continue;
            for (var bi = 0; bi < bucket.length && linked < 2; bi++) {
              var b = bucket[bi];
              if (b <= a) continue;
              var nb = nodes[b];
              var d = Math.hypot(na.bx - nb.bx, na.by - nb.by);
              if (d > 7 && d < maxEdgeDist) {
                edges.push({
                  a: a,
                  b: b,
                  birth: Math.max(na.birth, nb.birth),
                  trunk: na.hub || nb.hub
                });
                linked++;
              }
            }
          }
        }
      }

      // Add explicit backbone highways between hub nodes
      for (var hi = 0; hi < Math.min(20, nodes.length - 1); hi++) {
        var target = (hi + 3) % Math.min(21, nodes.length);
        edges.push({
          a: hi,
          b: target,
          birth: Math.max(nodes[hi].birth, nodes[target].birth),
          trunk: true
        });
      }

      // Travelling compilation signals along trunk edges
      var trunkEdges = edges.filter(function (e) {
        return e.trunk;
      });
      var sigCount = Math.min(isCompact ? 10 : 22, trunkEdges.length);
      for (var si = 0; si < sigCount; si++) {
        signals.push({
          edge: trunkEdges[Math.floor((si / sigCount) * trunkEdges.length)],
          t: rng(),
          speed: 0.25 + rng() * 0.45
        });
      }
    }

    function updateHud(activeNearby) {
      if (!statusEl) return;
      var suffix = isCompact ? " · 移动端轻量渲染" : "";
      if (userPaused) {
        statusEl.classList.add("is-paused");
        statusEl.innerHTML =
          '<span class="hud-dot" aria-hidden="true"></span>' +
          "<span>ABILITY 图谱 · <strong>" + TOTAL_REAL_NODES + "</strong> 节点定义（已暂停）</span>";
        return;
      }
      statusEl.classList.remove("is-paused");
      if (activeNearby > 0) {
        statusEl.innerHTML =
          '<span class="hud-dot" aria-hidden="true"></span>' +
          "<span>ABILITY 图谱 · <strong>" +
          TOTAL_REAL_NODES +
          "</strong> 节点 · 邻域激活 <strong>" +
          activeNearby +
          "</strong></span>";
      } else {
        statusEl.innerHTML =
          '<span class="hud-dot" aria-hidden="true"></span>' +
          "<span>ABILITY 图谱 · <strong>" + TOTAL_REAL_NODES + "</strong> 节点定义" + suffix + "</span>";
      }
    }

    function triggerWave(cx, cy) {
      wave.active = true;
      wave.x = cx;
      wave.y = cy;
      wave.r = 4;
      wave.maxR = Math.hypot(width, height) * 0.9;
      if (isReducedMotion()) {
        wave.active = false;
        drawFrame(0);
      } else if (!rafId && !userPaused && inView) {
        startLoop();
      }
    }

    var lastActiveReported = -1;
    function drawFrame(dt) {
      ctx.clearRect(0, 0, width, height);

      if (!isReducedMotion() && growth < 1) {
        growth = Math.min(1, growth + dt * 0.48);
      }

      if (wave.active) {
        wave.r += dt * 440;
        if (wave.r > wave.maxR) {
          wave.active = false;
        }
      }

      var px = pointer.x;
      var py = pointer.y;
      var pAct = pointer.active;
      var interactRadius = isCompact ? 92 : 128;
      var nearbyCount = 0;

      // Update node positions with gentle breathing & pointer magnetic reaction
      for (var i = 0; i < nodes.length; i++) {
        var nd = nodes[i];
        var driftX = isReducedMotion() ? 0 : Math.sin(time * nd.speed + nd.phase) * 2.2;
        var driftY = isReducedMotion() ? 0 : Math.cos(time * nd.speed * 0.85 + nd.phase) * 2.2;
        var nx = nd.bx + driftX;
        var ny = nd.by + driftY;

        if (pAct > 0.02) {
          var dx = nx - px;
          var dy = ny - py;
          var dist = Math.hypot(dx, dy);
          if (dist < interactRadius && dist > 0.5) {
            nearbyCount++;
            var push = (1 - dist / interactRadius) * 10 * pAct;
            nx += (dx / dist) * push;
            ny += (dy / dist) * push;
          }
        }
        nd.x = nx;
        nd.y = ny;
      }

      // Draw edges (grown radially)
      ctx.lineWidth = 0.85;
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

        if (nearMouse) {
          ctx.strokeStyle = "rgba(30, 77, 107, " + (0.42 * pAct + 0.14).toFixed(3) + ")";
          ctx.lineWidth = 1.25;
        } else if (ed.trunk) {
          ctx.strokeStyle = "rgba(30, 77, 107, 0.24)";
          ctx.lineWidth = 1.05;
        } else {
          ctx.strokeStyle = "rgba(30, 77, 107, 0.115)";
          ctx.lineWidth = 0.75;
        }

        ctx.beginPath();
        ctx.moveTo(na.x, na.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }

      // Draw interactive reticle connections from pointer to closest nodes
      if (pAct > 0.08 && !isReducedMotion()) {
        ctx.strokeStyle = "rgba(27, 98, 70, " + (0.35 * pAct).toFixed(3) + ")";
        ctx.lineWidth = 1;
        var drawnLinks = 0;
        for (var k = 0; k < nodes.length && drawnLinks < 14; k++) {
          var kn = nodes[k];
          if (growth < kn.birth) continue;
          var kd = Math.hypot(kn.x - px, kn.y - py);
          if (kd < interactRadius * 0.88) {
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(kn.x, kn.y);
            ctx.stroke();
            drawnLinks++;
          }
        }
        // Subtle technical crosshair
        ctx.strokeStyle = "rgba(30, 77, 107, " + (0.45 * pAct).toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(px, py, 16, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Draw compilation wave ring
      if (wave.active) {
        var waveAlpha = Math.max(0, 1 - wave.r / wave.maxR) * 0.45;
        ctx.strokeStyle = "rgba(30, 77, 107, " + waveAlpha.toFixed(3) + ")";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(wave.x, wave.y, wave.r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Draw all nodes
      for (var ni = 0; ni < nodes.length; ni++) {
        var node = nodes[ni];
        if (growth < node.birth) continue;
        var nScale = Math.min(1, (growth - node.birth) / 0.1);
        var waveBoost = 0;
        if (wave.active) {
          var wd = Math.abs(Math.hypot(node.x - wave.x, node.y - wave.y) - wave.r);
          if (wd < 32) {
            waveBoost = 1 - wd / 32;
          }
        }
        var mouseBoost = 0;
        if (pAct > 0.05) {
          var mdist = Math.hypot(node.x - px, node.y - py);
          if (mdist < interactRadius) {
            mouseBoost = (1 - mdist / interactRadius) * pAct;
          }
        }

        var radius = (node.r + waveBoost * 1.8 + mouseBoost * 1.3) * nScale;
        if (waveBoost > 0.25 || mouseBoost > 0.35) {
          ctx.fillStyle = node.gate ? "#1b6246" : "#13354a";
        } else if (node.hub) {
          ctx.fillStyle = "#1e4d6b";
        } else if (node.gate) {
          ctx.fillStyle = "rgba(27, 98, 70, 0.78)";
        } else if (node.ambient) {
          ctx.fillStyle = "rgba(30, 77, 107, 0.24)";
        } else {
          ctx.fillStyle = "rgba(30, 77, 107, 0.56)";
        }

        ctx.beginPath();
        ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw travelling compilation signal pulses along trunk highways
      if (!isReducedMotion() && growth > 0.55) {
        for (var si = 0; si < signals.length; si++) {
          var sig = signals[si];
          sig.t = (sig.t + dt * sig.speed) % 1;
          var sa = nodes[sig.edge.a];
          var sb = nodes[sig.edge.b];
          var sx = sa.x + (sb.x - sa.x) * sig.t;
          var sy = sa.y + (sb.y - sa.y) * sig.t;
          ctx.fillStyle = "#1b6246";
          ctx.beginPath();
          ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (nearbyCount !== lastActiveReported) {
        lastActiveReported = nearbyCount;
        updateHud(nearbyCount);
      }
    }

    var lastTs = 0;
    function tick(ts) {
      if (!inView || userPaused || document.hidden || isReducedMotion()) {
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
      if (rafId || userPaused || !inView || document.hidden || isReducedMotion()) return;
      lastTs = 0;
      rafId = window.requestAnimationFrame(tick);
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    // Pointer & touch listeners on canvas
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
      if (isReducedMotion()) drawFrame(0);
    });

    canvas.addEventListener("pointerleave", function () {
      if (quickA) quickA(0);
      else pointer.active = 0;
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
        var isDesktopSplit = window.innerWidth > 960;
        triggerWave(isDesktopSplit ? width * 0.72 : width * 0.5, height * 0.5);
      });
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
        updateHud(0);
      });
    }

    buildTopology();
    updateHud(0);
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
   * 2. SECTION 01 MINI CHARTS (125+ 知识库 & 50+ 内部零代码 Skill)
   * ========================================================================== */
  function initMiniCharts() {
    if (!hasGsap || !hasST || isReducedMotion()) return;

    var kbPanel = document.getElementById("mini-kb");
    if (kbPanel) {
      var kbBars = kbPanel.querySelectorAll(".kb-stack span");
      var kbNum = kbPanel.querySelector("[data-count-to]");
      var kbObj = { v: 0 };
      var kbTl = window.gsap.timeline({
        scrollTrigger: { trigger: kbPanel, start: "top 86%", once: true }
      });
      kbTl.from(kbBars, {
        scaleY: 0,
        opacity: 0.2,
        duration: 0.55,
        stagger: 0.04,
        ease: "power2.out"
      });
      if (kbNum) {
        kbTl.to(
          kbObj,
          {
            v: 125,
            duration: 0.8,
            ease: "power2.out",
            onUpdate: function () {
              kbNum.textContent = Math.round(kbObj.v) + "+";
            }
          },
          0
        );
      }
    }

    var skPanel = document.getElementById("mini-skills");
    if (skPanel) {
      var tiles = skPanel.querySelectorAll(".skill-tiles i");
      var skNum = skPanel.querySelector("[data-count-to]");
      var skObj = { v: 0 };
      var skTl = window.gsap.timeline({
        scrollTrigger: { trigger: skPanel, start: "top 86%", once: true }
      });
      skTl.from(tiles, {
        scale: 0.25,
        opacity: 0,
        duration: 0.36,
        stagger: { amount: 0.55, from: "start" },
        ease: "power2.out"
      });
      if (skNum) {
        skTl.to(
          skObj,
          {
            v: 50,
            duration: 0.75,
            ease: "power2.out",
            onUpdate: function () {
              skNum.textContent = Math.round(skObj.v) + "+";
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
    var statusEl = document.getElementById("eval-status-text");
    var defectEl = document.getElementById("eval-defect-count");
    var rebuiltLines = card.querySelectorAll(".code-line.is-rebuilt");
    var chips = card.querySelectorAll(".diff-chip");

    var messages = [
      "第 1 步（示意）：锁定目标逻辑基线，准备隐藏待评测代码段。",
      "第 2 步（示意）：删除关键实现行并留空，避免模型照抄原实现。",
      "第 3 步（示意）：独立重建被删除逻辑，生成待比对实现。",
      "第 4 步（示意）：逐行比对定位边界差异，沉淀至知识库并纳入仓库自动巡检。"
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
      if (statusEl) statusEl.textContent = messages[idx] || messages[3];
    }

    function playSequence() {
      if (activeTl) activeTl.kill();
      if (!hasGsap || isReducedMotion()) {
        setStep(3);
        if (defectEl) defectEl.textContent = "158";
        return;
      }

      var counter = { v: 132 };
      var wrapHeight = (card.querySelector(".diff-wrap") || { offsetHeight: 190 }).offsetHeight;

      activeTl = window.gsap.timeline();
      activeTl
        .call(function () {
          setStep(0);
          window.gsap.set(beam, { opacity: 0, y: -28 });
        })
        .to({}, { duration: 0.45 })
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
          { x: 0, opacity: 1, duration: 0.34, stagger: 0.14, ease: "power2.out" }
        )
        .call(function () {
          setStep(3);
        })
        .fromTo(
          beam,
          { opacity: 0.95, y: -20 },
          { opacity: 0.95, y: wrapHeight + 10, duration: 0.85, ease: "power1.inOut" }
        )
        .to(beam, { opacity: 0, duration: 0.18 })
        .fromTo(
          chips,
          { scale: 0.85, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.24, stagger: 0.06, ease: "power2.out" },
          "-=0.82"
        )
        .to(
          counter,
          {
            v: 158,
            duration: 0.75,
            ease: "power2.out",
            onUpdate: function () {
              if (defectEl) defectEl.textContent = String(Math.round(counter.v));
            }
          },
          "-=0.75"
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
    var inspectEl = document.getElementById("matrix-inspect-readout");
    var replayBtn = document.getElementById("matrix-replay-btn");

    var layout = { w: 800, h: 224, cols: 37, rows: 18, cell: 12, gap: 4, ox: 0, oy: 0 };
    var scanProgress = 1; // 0..1 (1 = all 653 checked)
    var hoveredIdx = -1;
    var scanning = false;
    var inView = true;
    var rafId = null;
    var gateTl = null;

    function computeGrid() {
      var dims = setCanvasDPR(canvas, ctx);
      var w = dims.w;
      var h = dims.h;
      // Solve exact cols x rows >= 653 that fills the horizontal drafting frame crisply
      var aspect = w / Math.max(120, h);
      var cols = Math.max(18, Math.min(54, Math.round(Math.sqrt(TOTAL_GRAPHS * aspect))));
      var rows = Math.ceil(TOTAL_GRAPHS / cols);
      var padX = 10;
      var padY = 10;
      var availW = Math.max(100, w - padX * 2);
      var availH = Math.max(80, h - padY * 2);
      var pitch = Math.min(availW / cols, availH / rows);
      var gap = Math.max(2, Math.floor(pitch * 0.24));
      var cell = Math.max(4, Math.floor(pitch - gap));
      var totalW = cols * (cell + gap) - gap;
      var totalH = rows * (cell + gap) - gap;
      layout = {
        w: w,
        h: h,
        cols: cols,
        rows: rows,
        cell: cell,
        gap: gap,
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

        // Sweep column-by-column so the vertical laser beam visually touches every column
        var colPos = c + r / layout.rows * 0.35;
        var passed = scanProgress >= 1 ? true : colPos <= scanColFloat;
        var atLaser = scanning && Math.abs(c - scanColFloat) < 1.35;

        if (i === hoveredIdx) {
          ctx.fillStyle = "#13354a";
        } else if (atLaser) {
          ctx.fillStyle = "#1e4d6b";
        } else if (passed) {
          // Subtle checkerboard variation for tactile drafting-print crispness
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

      // Draw crisp blueprint laser scanline while scanning
      if (scanning && scanProgress > 0 && scanProgress < 1) {
        var lx = layout.ox + scanProgress * (layout.cols * pitch);
        var grad = ctx.createLinearGradient(lx - 34, 0, lx + 2, 0);
        grad.addColorStop(0, "rgba(30, 77, 107, 0)");
        grad.addColorStop(1, "rgba(30, 77, 107, 0.24)");
        ctx.fillStyle = grad;
        ctx.fillRect(Math.max(layout.ox, lx - 34), layout.oy - 4, 34, layout.rows * pitch + 8);

        ctx.strokeStyle = "#1e4d6b";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(lx, layout.oy - 6);
        ctx.lineTo(lx, layout.oy + layout.rows * pitch + 4);
        ctx.stroke();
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

      // Reset gates & matrix
      gateNodes.forEach(function (g) {
        g.classList.remove("is-active", "is-passed");
      });
      if (gatesReadout) gatesReadout.textContent = "0 / 9 通过";
      scanning = false;
      scanProgress = 0;
      drawMatrix();

      gateTl = window.gsap.timeline();
      if (busFill) {
        gateTl.fromTo(busFill, { scaleX: 0 }, { scaleX: 1, duration: 0.95, ease: "power1.inOut" }, 0);
      }
      gateNodes.forEach(function (node, idx) {
        var at = idx * 0.1;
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
          at + 0.08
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
   * 5. SHOWCASE 2: GROKKO AGENT BOARD & BOARD KEEPER CASCADE
   * ========================================================================== */
  function initGrokkoBoard() {
    var card = document.getElementById("grokko-board");
    var svg = document.getElementById("grokko-svg");
    if (!card || !svg) return;

    var packet = document.getElementById("gk-packet");
    var packetCore = packet ? packet.querySelector(".gk-packet-core") : null;
    var packetHalo = packet ? packet.querySelector(".gk-packet-halo") : null;
    var statusEl = document.getElementById("grokko-status-text");
    var countEl = document.getElementById("grokko-task-count");
    var modeBtns = Array.prototype.slice.call(card.querySelectorAll("[data-grokko-mode]"));

    var nodes = {};
    svg.querySelectorAll("[data-gk-node]").forEach(function (el) {
      nodes[el.getAttribute("data-gk-node")] = el;
    });

    var tl = null;

    function clearNodeStates() {
      Object.keys(nodes).forEach(function (k) {
        nodes[k].classList.remove("is-lit", "is-fault", "is-recovered");
      });
    }

    function markNode(name, cls) {
      clearNodeStates();
      if (nodes[name]) nodes[name].classList.add(cls);
    }

    function setPacketColor(hex, halo) {
      if (packetCore) packetCore.setAttribute("fill", hex);
      if (packetHalo) packetHalo.setAttribute("fill", halo);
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

      if (!hasGsap || isReducedMotion() || !packet) {
        clearNodeStates();
        if (mode === "l1") {
          markNode("l1", "is-recovered");
          if (statusEl) statusEl.textContent = "L1 原会话续推：轻量中断由 Board Keeper 直接在原会话续跑。";
        } else if (mode === "l2") {
          markNode("l2", "is-recovered");
          if (statusEl) statusEl.textContent = "L2 结构化交接换会话：从 Agent Board 拉取持久化状态，换新会话无缝续跑。";
        } else if (mode === "l3") {
          markNode("l3", "is-recovered");
          if (statusEl) statusEl.textContent = "L3 模型动态升级：连续受阻时触发最后一级模型升级，恢复后进入交付流水线。";
        } else {
          markNode("p4", "is-recovered");
          if (statusEl) {
            statusEl.textContent =
              "话题状态持久化在 Agent Board，中断后按 L1 原会话续推 → L2 结构化交接换会话 → L3 模型动态升级恢复并完成交付。";
          }
        }
        return;
      }

      tl = window.gsap.timeline();

      function moveTo(x, y, dur, note, nodeKey, cls, colorHex, haloRgba) {
        tl.call(function () {
          if (note && statusEl) statusEl.textContent = note;
          if (nodeKey) markNode(nodeKey, cls || "is-lit");
          if (colorHex) setPacketColor(colorHex, haloRgba);
        });
        tl.to(packet, {
          attr: { transform: "translate(" + x + ", " + y + ")" },
          duration: dur,
          ease: "power2.inOut"
        });
      }

      // Start at chat entry -> stateless session -> Agent Board
      tl.set(packet, { attr: { transform: "translate(114, 70)" } });
      moveTo(114, 70, 0.25, "日常聊天入口下发任务，进入无状态会话。", "chat", "is-lit", "#1e4d6b", "rgba(30,77,107,0.2)");
      moveTo(336, 70, 0.45, "无状态会话承接执行，话题状态同步写入 Agent Board。", "session", "is-lit");
      moveTo(720, 70, 0.55, "Agent Board 持久化话题状态，黑板路由隔离并发任务。", "board", "is-lit");
      // Return to session & trigger interrupt
      moveTo(336, 70, 0.42, "检测到会话中断：Board Keeper 接管确定性自愈。", "session", "is-fault", "#9e321f", "rgba(158,50,31,0.22)");

      if (mode === "l1") {
        moveTo(186, 198, 0.45, "L1 原会话续推：确定性中断在原会话内直接续跑恢复。", "l1", "is-recovered", "#1b6246", "rgba(27,98,70,0.22)");
      } else if (mode === "l2") {
        moveTo(186, 198, 0.35, "L1 续推未完全恢复，进入第二级。", "l1", "is-fault", "#9e321f", "rgba(158,50,31,0.22)");
        moveTo(508, 198, 0.52, "L2 结构化交接换会话：依托 Agent Board 持久化状态换新会话接管。", "l2", "is-recovered", "#1b6246", "rgba(27,98,70,0.22)");
      } else {
        // auto or l3: full 3-tier cascade
        moveTo(186, 198, 0.42, "第 1 级 · 原会话续推：尝试在原会话内直接恢复。", "l1", "is-lit", "#1e4d6b", "rgba(30,77,107,0.2)");
        moveTo(508, 198, 0.48, "第 2 级 · 结构化交接换会话：从 Agent Board 读取状态切换新会话。", "l2", "is-lit");
        moveTo(825, 198, 0.48, "第 3 级 · 模型动态升级：级联升级模型接力，突破复杂阻塞。", "l3", "is-recovered", "#1b6246", "rgba(27,98,70,0.22)");
      }

      // Delivery pipeline
      moveTo(138, 316, 0.48, "恢复后进入交付流水线：1 问题定位（同步检索三层记忆与 Reflexion 易错点）。", "p1", "is-lit", "#1e4d6b", "rgba(30,77,107,0.2)");
      moveTo(391, 316, 0.38, "交付流水线：2 代码实现。", "p2", "is-lit");
      moveTo(643, 316, 0.38, "交付流水线：3 实机验证。", "p3", "is-lit");
      moveTo(879, 316, 0.42, "交付流水线：4 代码审查通过，闭环自动交付（累计 230+ 任务）。", "p4", "is-recovered", "#1b6246", "rgba(27,98,70,0.22)");

      if (countEl) {
        var cObj = { v: 214 };
        tl.to(
          cObj,
          {
            v: 230,
            duration: 0.55,
            ease: "power2.out",
            onUpdate: function () {
              countEl.textContent = Math.round(cObj.v) + "+";
            }
          },
          "-=0.5"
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
      clearNodeStates();
      if (packet) packet.setAttribute("transform", "translate(882, 304)");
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

    // Parse authoritative data from DOM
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

    function animateBars() {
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
      window.gsap.timeline().fromTo(
        els,
        { scaleX: 0 },
        {
          scaleX: function (idx) {
            return ratios[idx];
          },
          duration: 0.52,
          stagger: 0.032,
          ease: "power3.out"
        }
      );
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

      // Ensure selected tool is within filtered set
      var activeTool = filtered.find(function (t) {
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

      // Compute mathematically proportional radii (area proportional to downloads, with legible floor for low-download items)
      var maxR = filtered.length <= 3 ? 96 : 74;
      var minR = 16;

      var packed = filtered.map(function (t, i) {
        var propR = Math.sqrt(t.downloads / maxDl) * maxR;
        var r = Math.max(minR, propR);
        var isMinor = currentFilter === "all" && t.tier === "minor";
        // Seed major bubbles in central/left zone, minor 6 quietly in right satellite zone
        var cx = isMinor ? W * 0.80 + (i % 2) * 44 : W * 0.36 + Math.cos(i * 1.15) * 140;
        var cy = isMinor ? H * 0.24 + (i % 6) * 52 : H * 0.50 + Math.sin(i * 1.15) * 95;
        if (filtered.length <= 2) {
          cx = W * (0.36 + i * 0.28);
          cy = H * 0.5;
        }
        return { tool: t, r: r, x: cx, y: cy, minor: isMinor };
      });

      // Deterministic iterative relaxation to guarantee zero overlaps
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

          // Keep strictly inside canvas margins
          a.x = Math.max(a.r + 14, Math.min(W - a.r - 14, a.x));
          a.y = Math.max(a.r + 14, Math.min(H - a.r - 14, a.y));
        }
      }

      var svgNS = "http://www.w3.org/2000/svg";
      bubbleSvg.innerHTML = "";

      // Subtle drafting guide lines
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

        // Numeric count label inside bubble
        var numTxt = document.createElementNS(svgNS, "text");
        numTxt.setAttribute("x", p.x.toFixed(1));
        numTxt.setAttribute("y", (p.r >= 44 ? p.y - 8 : p.r >= 34 ? p.y - 4 : p.y + 4).toFixed(1));
        numTxt.setAttribute("text-anchor", "middle");
        numTxt.setAttribute("fill", "#17181a");
        numTxt.setAttribute("font-size", p.r >= 52 ? "16" : p.r >= 32 ? "13" : "10.5");
        numTxt.setAttribute("font-weight", "700");
        numTxt.textContent = t.label;
        g.appendChild(numTxt);

        // Clean 1- or 2-line name label inside large bubbles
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
          { opacity: 1, scale: 1, duration: 0.45, stagger: 0.03, ease: "power2.out" }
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

      var primaryVisible = 0;
      var restVisible = 0;
      toolsData.forEach(function (t) {
        var match = filter === "all" || t.type === filter;
        t.el.hidden = !match;
        if (match) {
          if (t.tier === "major") primaryVisible++;
          else restVisible++;
        }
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
          '</strong></span><span class="tools-total-chip">15 个作品合计 <strong>7,318</strong> 下载</span>';
      }

      if (currentView === "bars") {
        animateBars();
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
        animateBars();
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
      replayBtn.addEventListener("click", animateBars);
    }

    if (hasST && !isReducedMotion()) {
      window.ScrollTrigger.create({
        trigger: root,
        start: "top 80%",
        once: true,
        onEnter: animateBars
      });
    }

    printSettlers.push(function () {
      applyFilter("all");
      setView("bars");
      if (restDisclosure) restDisclosure.open = true;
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
    var valBefore = document.getElementById("wx-val-before");
    var valAfter = document.getElementById("wx-val-after");
    var stateBefore = document.getElementById("wx-state-before");
    var stateAfter = document.getElementById("wx-state-after");
    var noteBefore = document.getElementById("wx-note-before");
    var noteAfter = document.getElementById("wx-note-after");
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

      // Real proportional slow-motion race: 8.63ms maps to 1.95s, so 0.43ms finishes at 0.097s!
      var totalDur = 1.95;
      var afterDur = totalDur * (AFTER_MS / BEFORE_MS);
      var clockObj = { ms: 0 };

      if (stateBefore) stateBefore.textContent = "路径与避障求解中…";
      if (stateAfter) stateAfter.textContent = "样条采样中…";

      tl = window.gsap.timeline();
      tl.set(barBefore, { scaleX: 0 })
        .set(barAfter, { scaleX: 0 })
        .set(playhead, { opacity: 1, x: 0 })
        .to(
          barAfter,
          {
            scaleX: rAfter,
            duration: afterDur,
            ease: "none",
            onComplete: function () {
              if (valAfter) valAfter.textContent = "0.43 ms";
              if (stateAfter) stateAfter.textContent = "0.43 ms 已完成 ✓（等待优化前收尾…）";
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
          var maxMs = maxScaleMs();
          window.gsap.to(barBefore, { scaleX: BEFORE_MS / maxMs, duration: 0.45, ease: "power2.out" });
          window.gsap.to(barAfter, { scaleX: AFTER_MS / maxMs, duration: 0.45, ease: "power2.out" });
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
    if (!hasGsap || !hasST || isReducedMotion()) return;

    var interactCard = document.getElementById("client-interact");
    if (interactCard) {
      var cutBlocks = interactCard.querySelectorAll(".quota-blocks i.is-cut");
      var accentBar = interactCard.querySelector(".micro-track i.is-accent");
      var tl1 = window.gsap.timeline({
        scrollTrigger: { trigger: interactCard, start: "top 84%", once: true }
      });
      tl1.from(cutBlocks, {
        backgroundColor: "#1e4d6b",
        scale: 1.05,
        duration: 0.45,
        stagger: 0.06,
        ease: "power2.out"
      });
      if (accentBar) {
        tl1.fromTo(accentBar, { scaleX: 1 }, { scaleX: 0.4, duration: 0.75, ease: "power2.out" }, 0);
      }
    }

    var queryCard = document.getElementById("client-aiquery");
    if (queryCard) {
      var qBar = queryCard.querySelector(".micro-track i.is-accent");
      var gcDot = queryCard.querySelector(".zero-gc-dot");
      var tl2 = window.gsap.timeline({
        scrollTrigger: { trigger: queryCard, start: "top 84%", once: true }
      });
      if (qBar) {
        tl2.fromTo(qBar, { scaleX: 1 }, { scaleX: 0.3, duration: 0.75, ease: "power2.out" }, 0);
      }
      if (gcDot) {
        tl2.fromTo(gcDot, { attr: { cx: 6 } }, { attr: { cx: 250 }, duration: 1.0, ease: "power2.inOut" }, 0.1);
      }
    }
  }

  /* ==========================================================================
   * 9. SHOWCASE 7: 混音器 PCM 音频回归示波器（119 → 0 跳变）
   * ========================================================================== */
  function initAudioScope() {
    var lab = document.getElementById("audio-lab");
    var canvas = document.getElementById("audio-scope-canvas");
    if (!lab || !canvas) return;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var modeBtns = Array.prototype.slice.call(lab.querySelectorAll("[data-audio-mode]"));
    var pauseBtn = document.getElementById("audio-pause-btn");
    var glitchValEl = document.getElementById("audio-glitch-val");

    var width = 800;
    var height = 196;
    var mode = "sweep"; // "before" | "sweep" | "after"
    var userPaused = false;
    var inView = true;
    var rafId = null;
    var phase = 0;
    var sweepX = 0.56; // 0..1 divider: left = fixed (0), right = before (119)
    var autoSweepDir = 1;

    // Deterministic spike anchors simulating A-G glitch sites along waveform phase
    var spikePositions = [0.09, 0.21, 0.34, 0.46, 0.58, 0.71, 0.83, 0.93];
    var spikeLabels = ["A", "B", "C", "D", "E", "F", "G", "B"];

    function resizeScope() {
      var dims = setCanvasDPR(canvas, ctx);
      width = dims.w;
      height = dims.h;
    }

    function setModeUI(nextMode) {
      mode = nextMode;
      modeBtns.forEach(function (btn) {
        var on = btn.getAttribute("data-audio-mode") === nextMode;
        btn.classList.toggle("is-active", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
      });
      if (glitchValEl) {
        if (nextMode === "before") glitchValEl.textContent = "119 处跳变";
        else if (nextMode === "after") glitchValEl.textContent = "0 处跳变";
        else glitchValEl.textContent = "119 → 0";
      }
      drawScope(0);
    }

    function sampleWave(nx, chOffset, isFixed) {
      var t = nx * Math.PI * 10 + phase + chOffset;
      var base = Math.sin(t) * 0.52 + Math.sin(t * 2.02 + 0.6) * 0.26 + Math.cos(t * 0.5) * 0.16;
      if (isFixed) return base * 0.86;

      // Add sharp step/discontinuity glitches near spike anchors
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
      // Zero reference hairline
      ctx.strokeStyle = "#d4d0c5";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, centerY);
      ctx.lineTo(width, centerY);
      ctx.stroke();

      // Channel label
      ctx.fillStyle = "#52504a";
      ctx.font = "600 10.5px ui-monospace, SFMono-Regular, monospace";
      ctx.fillText(chLabel, 8, centerY - amp + 10);

      var step = 2;

      // Draw FIXED portion (left of divider)
      if (dividerPx > 1) {
        ctx.strokeStyle = "#1b6246";
        ctx.lineWidth = 1.65;
        ctx.beginPath();
        for (var x = 0; x <= dividerPx; x += step) {
          var y = centerY - sampleWave(x / width, chOffset, true) * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Draw BEFORE portion (right of divider)
      if (dividerPx < width - 1) {
        ctx.strokeStyle = "#9e321f";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        var startX = Math.max(0, Math.floor(dividerPx));
        for (var bx = startX; bx <= width; bx += step) {
          var by = centerY - sampleWave(bx / width, chOffset, false) * amp;
          if (bx === startX) ctx.moveTo(bx, by);
          else ctx.lineTo(bx, by);
        }
        ctx.stroke();

        // Highlight glitch spike markers on top channel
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

      // Subtle vertical time ticks
      ctx.strokeStyle = "rgba(23, 24, 26, 0.06)";
      ctx.lineWidth = 1;
      for (var gx = 60; gx < width; gx += 60) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
      }

      if (!isReducedMotion() && !userPaused) {
        phase += dt * 3.1;
        if (mode === "sweep") {
          sweepX += dt * 0.16 * autoSweepDir;
          if (sweepX >= 0.92) {
            sweepX = 0.92;
            autoSweepDir = -1;
          } else if (sweepX <= 0.12) {
            sweepX = 0.12;
            autoSweepDir = 1;
          }
        }
      }

      var dividerPx =
        mode === "after" ? width : mode === "before" ? 0 : Math.round(sweepX * width);

      var amp = Math.max(24, height * 0.19);
      drawChannel(height * 0.30, amp, "CH-L", 0, dividerPx);
      drawChannel(height * 0.72, amp, "CH-R", 1.15, dividerPx);

      // Divider handle in sweep mode
      if (mode === "sweep") {
        ctx.strokeStyle = "#1e4d6b";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(dividerPx, 0);
        ctx.lineTo(dividerPx, height);
        ctx.stroke();

        // Compact zone labels
        ctx.font = "600 11px sans-serif";
        if (dividerPx > 120) {
          ctx.fillStyle = "#1b6246";
          ctx.fillText("修复后 · 0 跳变", 10, height - 8);
        }
        if (width - dividerPx > 140) {
          ctx.fillStyle = "#9e321f";
          ctx.fillText("修复前 · 119 处 A–G 跳变", dividerPx + 10, height - 8);
        }
      } else {
        ctx.font = "600 11.5px sans-serif";
        ctx.fillStyle = mode === "after" ? "#1b6246" : "#9e321f";
        ctx.fillText(
          mode === "after"
            ? "修复后：采样级锁定 transport + 平滑斜坡 + 交叉淡化 · 0 跳变（232.38 s）"
            : "修复前：切换 / 变速 / 切片衔接处出现 119 处 A–G 类跳变（226.82 s）",
          10,
          height - 8
        );
      }
    }

    var lastTs = 0;
    function tick(ts) {
      if (!inView || userPaused || document.hidden || isReducedMotion()) {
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
      if (rafId || userPaused || !inView || document.hidden || isReducedMotion()) return;
      lastTs = 0;
      rafId = window.requestAnimationFrame(tick);
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    // Allow clicking/dragging canvas to scrub comparison divider
    var dragging = false;
    function scrubAt(clientX) {
      var rect = canvas.getBoundingClientRect();
      sweepX = Math.max(0.04, Math.min(0.96, (clientX - rect.left) / Math.max(1, rect.width)));
      if (mode !== "sweep") setModeUI("sweep");
      drawScope(0);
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
        setModeUI(btn.getAttribute("data-audio-mode"));
      });
    });

    if (pauseBtn) {
      pauseBtn.addEventListener("click", function () {
        userPaused = !userPaused;
        pauseBtn.setAttribute("aria-pressed", userPaused ? "true" : "false");
        pauseBtn.textContent = userPaused ? "继续波形" : "暂停波形";
        if (userPaused) stopLoop();
        else startLoop();
      });
    }

    resizeScope();
    drawScope(0);
    if (!isReducedMotion()) startLoop();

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
      sweepX = 0.54;
      resizeScope();
      drawScope(0);
    });
  }

  /* ==========================================================================
   * 10. GSAP MATCHMEDIA + PRINT SETTLEMENT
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
            printSettlers.forEach(function (fn) {
              try {
                fn();
              } catch (e) {}
            });
            return;
          }

          // Top-level ScrollTrigger scrub for reading progress hairline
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

          // Crisp subtle card reveal for sections (only transform + opacity, fast, never hides hero)
          var revealCards = document.querySelectorAll(".section .lab-card, .section .client-card");
          if (hasST && revealCards.length) {
            var yShift = cond.isMobile ? 12 : 20;
            revealCards.forEach(function (cardEl) {
              window.gsap
                .timeline({
                  scrollTrigger: {
                    trigger: cardEl,
                    start: "top 92%",
                    once: true
                  }
                })
                .from(cardEl, {
                  y: yShift,
                  opacity: 0.35,
                  duration: 0.42,
                  ease: "power2.out",
                  clearProps: "transform,opacity"
                });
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

    window.addEventListener("beforeprint", function () {
      document.querySelectorAll("details").forEach(function (d) {
        d.open = true;
      });
      printSettlers.forEach(function (fn) {
        try {
          fn();
        } catch (e) {}
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    initAll();
  }
})();
