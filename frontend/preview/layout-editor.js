// Preview-only layout editor: drag blocks to reorder them, move the sliders to resize the layout,
// then save. The result goes to frontend/preview/layout-draft.json, which is the handover to code.
// Nothing here ships: the preview server injects this file, public/ never loads it.
(function () {
  const STORE = "uni-ielts:preview-layout:v1";
  const CONTAINERS = ["#app", ".grid", ".toolbar", ".exercise-actions", ".exercise-fields", "#siteNav"];
  const DEFAULTS = {
    width: 1200, columns: "auto", gap: 18, cardPadding: 22, radius: 20, fontSize: 16,
    accent: "#2d4a63", bg: "#f6f2e8", surface: "#ffffff"
  };
  const SLIDERS = [
    { key: "width", label: "Bề rộng trang", min: 640, max: 1440, step: 20, unit: "px" },
    { key: "gap", label: "Khoảng cách ô", min: 0, max: 48, step: 2, unit: "px" },
    { key: "cardPadding", label: "Đệm trong thẻ", min: 8, max: 48, step: 2, unit: "px" },
    { key: "radius", label: "Bo góc", min: 0, max: 32, step: 1, unit: "px" },
    { key: "fontSize", label: "Cỡ chữ", min: 13, max: 22, step: 1, unit: "px" }
  ];
  const COLORS = [
    { key: "accent", label: "Màu chủ đạo", variable: "--accent" },
    { key: "bg", label: "Màu nền", variable: "--bg" },
    { key: "surface", label: "Màu thẻ", variable: "--surface" }
  ];

  const state = load();
  let dragged = null;
  let draggedFrom = null;
  let draggedAt = 0;
  let applying = false;

  const sheet = document.createElement("style");
  document.head.append(sheet);
  injectPanelStyle();
  const panel = buildPanel();
  document.body.append(panel);
  apply();

  const observer = new MutationObserver(() => {
    if (applying) return;
    clearTimeout(observer.timer);
    observer.timer = setTimeout(() => { markDraggable(); restoreOrder(); restoreFree(); }, 60);
  });
  observer.observe(document.getElementById("app"), { childList: true, subtree: true });

  function load() {
    const empty = { tokens: { ...DEFAULTS }, order: {}, moved: {}, free: {}, mode: "off" };
    try {
      const saved = JSON.parse(localStorage.getItem(STORE));
      return saved ? { ...empty, ...saved, tokens: { ...DEFAULTS, ...saved.tokens } } : empty;
    } catch { return empty; }
  }

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* preview only */ }
  }

  /* ---------- layout values ---------- */

  function columnRule() {
    return state.tokens.columns === "auto"
      ? "repeat(auto-fill, minmax(min(260px, 100%), 1fr))"
      : `repeat(${state.tokens.columns}, minmax(0, 1fr))`;
  }

  function css() {
    const { width, gap, cardPadding, radius, fontSize, accent, bg, surface } = state.tokens;
    return `:root{ --radius:${radius}px; --accent:${accent}; --bg:${bg}; --surface:${surface}; }
html{ font-size:${fontSize}px; }
main{ max-width:${width}px; }
.grid{ gap:${gap}px; grid-template-columns:${columnRule()}; }
.card{ padding:${cardPadding}px; }`;
  }

  function apply() {
    const { radius } = state.tokens;
    const root = document.documentElement.style;
    // Inline beats the dark-mode rules in style.css, which a plain :root rule would lose to.
    // Unchanged colours stay off, so the dark theme still works in the preview.
    root.setProperty("--radius", radius + "px");
    for (const [key, variable] of [["accent", "--accent"], ["bg", "--bg"], ["surface", "--surface"]]) {
      if (state.tokens[key] === DEFAULTS[key]) root.removeProperty(variable);
      else root.setProperty(variable, state.tokens[key]);
    }
    sheet.textContent = css();
    markDraggable();
    restoreOrder();
    restoreFree();
  }

  /* ---------- drag to reorder ---------- */

  function labelOf(element) {
    return (element.textContent || element.tagName).trim().replace(/\s+/g, " ").slice(0, 60);
  }

  function movable(element) {
    return element.nodeType === 1 && !element.id?.startsWith("pv-") && element.tagName !== "DIALOG" &&
      !element.classList.contains("pv-hole");
  }

  function cssPath(element) {
    if (element.id) return "#" + element.id;
    const parts = [];
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      if (node.id) { parts.unshift("#" + node.id); break; }
      const classes = [...node.classList].filter(name => !name.startsWith("pv-"));
      let part = node.tagName.toLowerCase() + classes.map(name => "." + name).join("");
      // Holes come and go as blocks are lifted; counting them would rename the neighbours.
      const twins = [...(node.parentElement?.children ?? [])]
        .filter(item => item.tagName === node.tagName && !item.classList.contains("pv-hole"));
      if (twins.length > 1) part += `:nth-of-type(${twins.indexOf(node) + 1})`;
      parts.unshift(part);
    }
    return parts.join(" > ");
  }

  function markDraggable() {
    for (const element of document.querySelectorAll("[data-pv-drag]")) {
      element.removeAttribute("data-pv-drag");
      element.removeAttribute("draggable");
    }
    if (state.mode === "off") return;
    for (const container of document.querySelectorAll(CONTAINERS.join(","))) {
      for (const child of container.children) {
        if (!movable(child)) continue;
        child.setAttribute("data-pv-drag", "");
        // Free mode follows the pointer itself; a native drag would take the pointer away.
        if (state.mode === "sort") child.setAttribute("draggable", "true");
      }
    }
  }

  /* ---------- free placement ---------- */

  function freeKey(element) {
    return cssPath(element.parentElement) + " :: " + labelOf(element);
  }

  /** An empty box left where the block was, so its neighbours keep their places. */
  function leaveHole(element) {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const hole = document.createElement("div");
    hole.className = "pv-hole";
    hole.style.height = box.height + "px";
    hole.style.margin = style.margin;
    // A grid cell sizes the hole by itself; in a flex row it needs the block's width.
    if (getComputedStyle(element.parentElement).display.includes("flex")) {
      hole.style.width = box.width + "px";
      hole.style.flex = "none";
    }
    element.before(hole);
    element.pvHole = hole;
  }

  function place(element, spot) {
    if (!element.pvHole) leaveHole(element);
    Object.assign(element.style, { position: "absolute", left: spot.left + "px", top: spot.top + "px",
      width: spot.width + "px", zIndex: "20", margin: "0" });
    element.classList.add("pv-placed");
  }

  function release(element) {
    for (const property of ["position", "left", "top", "width", "zIndex", "margin"]) element.style[property] = "";
    element.classList.remove("pv-placed");
    element.pvHole?.remove();
    element.pvHole = null;
  }

  function restoreFree() {
    if (!Object.keys(state.free).length) return;
    for (const container of document.querySelectorAll(CONTAINERS.join(","))) {
      for (const child of container.children) {
        if (!movable(child)) continue;
        const key = freeKey(child);
        const spot = state.free[key];
        if (!spot || child.classList.contains("pv-placed")) continue;
        place(child, spot);
        // A spot above or left of the page can never be reached again, so give the block back.
        const box = child.getBoundingClientRect();
        if (box.bottom + scrollY <= 0 || box.right + scrollX <= 0) {
          release(child);
          delete state.free[key];
          save();
        }
      }
    }
  }

  let free = null;

  /** Where left/top are measured from: the nearest positioned ancestor (the sticky header for the nav). */
  function origin(element) {
    let node = element.parentElement;
    while (node && node !== document.body && getComputedStyle(node).position === "static") node = node.parentElement;
    if (!node || node === document.body) node = document.documentElement;
    const box = node.getBoundingClientRect();
    return { node, x: box.left + node.clientLeft, y: box.top + node.clientTop };
  }

  document.addEventListener("pointerdown", event => {
    if (state.mode !== "free" || event.button !== 0 || event.target.closest("#pv-panel")) return;
    const element = event.target.closest?.("[data-pv-drag]");
    if (!element) return;
    event.preventDefault();
    const box = element.getBoundingClientRect();
    free = { element, key: freeKey(element), startX: event.clientX, startY: event.clientY, moving: false,
      grabX: event.clientX - box.left, grabY: event.clientY - box.top };
  });

  document.addEventListener("pointermove", event => {
    if (!free) return;
    if (!free.moving) {
      // A plain click must not lift the block out of the layout, or its neighbour slides under it.
      if (Math.hypot(event.clientX - free.startX, event.clientY - free.startY) < 5) return;
      const box = free.element.getBoundingClientRect();
      const from = origin(free.element);
      free.stage = from.node;
      free.moving = true;
      applying = true;
      place(free.element, { left: box.left - from.x, top: box.top - from.y, width: box.width });
      free.element.classList.add("pv-dragging");
      applying = false;
    }
    const box = free.stage.getBoundingClientRect();
    const x = box.left + free.stage.clientLeft;
    const y = box.top + free.stage.clientTop;
    free.element.style.left = Math.round(event.clientX - free.grabX - x) + "px";
    free.element.style.top = Math.round(event.clientY - free.grabY - y) + "px";
  });

  document.addEventListener("pointerup", () => {
    if (!free) return;
    if (!free.moving) {
      free = null;
      return;
    }
    const { element, key } = free;
    element.classList.remove("pv-dragging");
    state.free[key] = { left: parseInt(element.style.left), top: parseInt(element.style.top),
      width: parseInt(element.style.width) };
    save();
    status("Đã đặt khối vào vị trí mới. Nháy đúp để trả nó về chỗ cũ.");
    free = null;
    draggedAt = Date.now();
  });

  document.addEventListener("dblclick", event => {
    if (state.mode !== "free") return;
    const element = event.target.closest?.(".pv-placed");
    if (!element) return;
    delete state.free[freeKey(element)];
    release(element);
    save();
    status("Đã trả khối về chỗ cũ.");
  });

  function insertionPoint(container, x, y) {
    let best = null;
    let shortest = Infinity;
    let after = false;
    for (const child of container.children) {
      if (child === dragged || !movable(child)) continue;
      const box = child.getBoundingClientRect();
      if (!box.width && !box.height) continue;
      const midX = box.left + box.width / 2;
      const midY = box.top + box.height / 2;
      const distance = Math.hypot(x - midX, y - midY);
      if (distance >= shortest) continue;
      shortest = distance;
      best = child;
      after = Math.abs(y - midY) < box.height / 2 ? x > midX : y > midY;
    }
    if (!best) return null;
    return after ? best.nextSibling : best;
  }

  function dropZone(target) {
    const container = target.closest?.(CONTAINERS.join(","));
    if (!container || container === dragged || dragged.contains(container)) return null;
    return container;
  }

  function highlight(container) {
    for (const zone of document.querySelectorAll(".pv-drop")) zone.classList.remove("pv-drop");
    container?.classList.add("pv-drop");
  }

  function record(container) {
    const children = [...container.children].filter(movable);
    state.order[cssPath(container)] = children.map(labelOf);
    return children.length;
  }

  document.addEventListener("dragstart", event => {
    const element = state.mode === "sort" && event.target.closest?.("[data-pv-drag]");
    if (!element) return;
    dragged = element;
    draggedFrom = element.parentElement;
    element.classList.add("pv-dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", "");
  });

  document.addEventListener("dragover", event => {
    if (!dragged) return;
    const container = dropZone(event.target);
    if (!container) return;
    event.preventDefault();
    highlight(container);
    const before = insertionPoint(container, event.clientX, event.clientY);
    if (before === dragged) return;
    applying = true;
    container.insertBefore(dragged, before);
    applying = false;
  });

  document.addEventListener("drop", event => { if (dragged) event.preventDefault(); });

  document.addEventListener("dragend", () => {
    if (!dragged) return;
    dragged.classList.remove("pv-dragging");
    highlight(null);
    const landed = dragged.parentElement;
    const count = record(landed);
    if (landed !== draggedFrom) {
      // Restoring has to pull this block out of its old home, so remember where it belongs now.
      state.moved[labelOf(dragged)] = cssPath(landed);
      if (draggedFrom?.isConnected) record(draggedFrom);
      status(`Đã chuyển khối sang vùng khác (${count} khối ở vùng mới).`);
    } else {
      status(`Đã ghi thứ tự mới (${count} khối).`);
    }
    save();
    dragged = null;
    draggedFrom = null;
    draggedAt = Date.now();
  });

  // A finished drag must not also open the card it landed on.
  document.addEventListener("click", event => {
    if (Date.now() - draggedAt > 200) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  /** A block moved to another container is searched for across the page, but only that one. */
  function findElsewhere(label, selector, taken) {
    if (state.moved[label] !== selector) return null;
    for (const container of document.querySelectorAll(CONTAINERS.join(","))) {
      for (const child of container.children) {
        if (movable(child) && !taken.includes(child) && labelOf(child) === label) return child;
      }
    }
    return null;
  }

  function restoreOrder() {
    applying = true;
    for (const [selector, wanted] of Object.entries(state.order)) {
      const container = document.querySelector(selector);
      if (!container) continue;
      const pool = new Map();
      for (const child of container.children) {
        if (!movable(child)) continue;
        const key = labelOf(child);
        if (!pool.has(key)) pool.set(key, []);
        pool.get(key).push(child);
      }
      const ordered = [];
      for (const key of wanted) {
        const match = pool.get(key)?.shift() ?? findElsewhere(key, selector, ordered);
        if (match) ordered.push(match);
      }
      for (const child of container.children) {
        if (movable(child) && !ordered.includes(child)) ordered.push(child);
      }
      for (const child of ordered) {
        if (child.pvHole) container.append(child.pvHole);
        container.append(child);
      }
    }
    applying = false;
  }

  /* ---------- panel ---------- */

  function buildPanel() {
    const box = document.createElement("div");
    box.id = "pv-panel";
    box.innerHTML = `
      <div id="pv-head"><strong>Preview</strong><button type="button" id="pv-fold" title="Thu gọn">–</button></div>
      <div id="pv-body">
        <p class="pv-note">Tài khoản demo — mật khẩu nhập gì cũng được<br>
          Học sinh (đăng nhập ở trang Home):<br><code>hocsinh@demo.vn</code><br><code>hocsinhmoi@demo.vn</code><br>
          Giáo viên (đăng nhập ở mục <a href="#teacher" style="color:#9cc3e0">Teacher</a>):<br><code>giaovien@demo.vn</code></p>
        <div class="pv-row"><span>Kéo thả</span>
          <select id="pv-mode">
            <option value="off">Tắt</option>
            <option value="sort">Sắp xếp</option>
            <option value="free">Tự do</option></select></div>
        <p class="pv-note" data-hint="sort" hidden>Kéo khối viền xanh sang chỗ khác — trong cùng một vùng
          hoặc sang vùng khác đang sáng lên. Các khối khác tự dồn chỗ.</p>
        <p class="pv-note" data-hint="free" hidden>Kéo khối viền xanh tới bất kỳ đâu, thả là nó nằm yên ở
          đó. Các khối khác đứng nguyên; chỗ cũ để trống (khung nét đứt mờ). Nháy đúp một khối để trả về chỗ cũ.</p>
        <p class="pv-note" data-hint="off" hidden></p>
        ${SLIDERS.map(item => `
          <div class="pv-row"><span>${item.label}</span>
            <output id="pv-out-${item.key}"></output>
            <input type="range" id="pv-in-${item.key}" min="${item.min}" max="${item.max}" step="${item.step}"></div>`).join("")}
        <div class="pv-row"><span>Số cột lưới</span>
          <select id="pv-in-columns">
            <option value="auto">Tự động</option><option value="1">1</option><option value="2">2</option>
            <option value="3">3</option><option value="4">4</option></select></div>
        ${COLORS.map(item => `
          <div class="pv-row"><span>${item.label}</span>
            <input type="color" id="pv-in-${item.key}"></div>`).join("")}
        <div class="pv-actions">
          <button type="button" id="pv-save">Lưu bố cục</button>
          <button type="button" id="pv-reset">Đặt lại</button>
        </div>
        <p class="pv-note" id="pv-status" role="status"></p>
      </div>`;

    box.querySelector("#pv-fold").addEventListener("click", () => {
      const body = box.querySelector("#pv-body");
      body.hidden = !body.hidden;
      box.querySelector("#pv-fold").textContent = body.hidden ? "+" : "–";
    });

    const mode = box.querySelector("#pv-mode");
    const showMode = () => {
      for (const hint of box.querySelectorAll("[data-hint]")) hint.hidden = hint.dataset.hint !== state.mode;
      document.body.classList.toggle("pv-arranging", state.mode !== "off");
      document.body.classList.toggle("pv-free", state.mode === "free");
    };
    mode.value = state.mode;
    mode.addEventListener("change", () => {
      state.mode = mode.value;
      save();
      showMode();
      markDraggable();
    });
    showMode();

    for (const item of SLIDERS) {
      const input = box.querySelector("#pv-in-" + item.key);
      const output = box.querySelector("#pv-out-" + item.key);
      input.value = state.tokens[item.key];
      output.textContent = state.tokens[item.key] + item.unit;
      input.addEventListener("input", () => {
        state.tokens[item.key] = Number(input.value);
        output.textContent = input.value + item.unit;
        save();
        apply();
      });
    }

    const columns = box.querySelector("#pv-in-columns");
    columns.value = state.tokens.columns;
    columns.addEventListener("change", () => {
      state.tokens.columns = columns.value;
      save();
      apply();
    });

    for (const item of COLORS) {
      const input = box.querySelector("#pv-in-" + item.key);
      input.value = state.tokens[item.key];
      input.addEventListener("input", () => {
        state.tokens[item.key] = input.value;
        save();
        apply();
      });
    }

    box.querySelector("#pv-save").addEventListener("click", sendToDisk);
    box.querySelector("#pv-reset").addEventListener("click", () => {
      adopt({ tokens: {}, order: {}, moved: {}, free: {} });
      status("Đã đặt lại. Tải lại trang để bỏ thứ tự đang hiển thị.");
    });

    return box;
  }

  /** Replaces the whole layout, e.g. after a reset or when the saved file is newer than this browser. */
  function adopt(next) {
    Object.assign(state, { tokens: { ...DEFAULTS, ...next.tokens }, order: next.order ?? {},
      moved: next.moved ?? {}, free: next.free ?? {}, savedAt: next.savedAt });
    for (const element of document.querySelectorAll(".pv-placed")) release(element);
    save();
    for (const item of SLIDERS) {
      panel.querySelector("#pv-in-" + item.key).value = state.tokens[item.key];
      panel.querySelector("#pv-out-" + item.key).textContent = state.tokens[item.key] + item.unit;
    }
    panel.querySelector("#pv-in-columns").value = state.tokens.columns;
    for (const item of COLORS) panel.querySelector("#pv-in-" + item.key).value = state.tokens[item.key];
    apply();
  }

  // The file wins when it is newer, so a layout tidied up on disk reaches the browser on the next reload.
  fetch("/preview/layout-draft.json", { cache: "no-store" })
    .then(response => response.ok ? response.json() : null)
    .then(draft => {
      if (!draft?.savedAt || draft.savedAt <= (state.savedAt ?? "")) return;
      adopt(draft);
      status("Đã nạp bố cục từ file đã lưu.");
    })
    .catch(() => { /* no saved file yet */ });

  function status(text) {
    const line = document.getElementById("pv-status");
    if (line) line.textContent = text;
  }

  async function sendToDisk() {
    status("Đang lưu…");
    const savedAt = new Date().toISOString();
    try {
      const response = await fetch("/preview/save", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ savedAt, route: location.hash || "#home",
          tokens: state.tokens, css: css(), order: state.order, moved: state.moved,
          // Free positions are pixels inside #app, so they only hold at the width they were made at.
          free: state.free, viewportWidth: innerWidth })
      });
      if (!response.ok) throw new Error("save failed");
      state.savedAt = savedAt;
      save();
      status("Đã lưu vào frontend/preview/layout-draft.json");
    } catch {
      status("Không lưu được. Kiểm tra server xem trước còn chạy không.");
    }
  }

  function injectPanelStyle() {
    const style = document.createElement("style");
    style.textContent = `
      #pv-panel{ position:fixed; right:14px; bottom:14px; z-index:99999; width:270px; max-height:90vh; overflow:auto;
        background:#15171c; color:#fff; border-radius:12px; box-shadow:0 10px 32px rgba(0,0,0,.4);
        font:13px/1.5 system-ui,-apple-system,sans-serif; }
      #pv-head{ display:flex; align-items:center; justify-content:space-between; padding:10px 12px; border-bottom:1px solid #2b2f38; }
      #pv-head button{ background:#2d3139; color:#fff; border:0; width:24px; height:24px; border-radius:6px; cursor:pointer; font-size:15px; line-height:1; }
      #pv-body{ padding:12px; }
      #pv-panel .pv-note{ margin:0 0 10px; opacity:.72; font-size:12px; }
      #pv-panel code{ font-size:11.5px; opacity:.9; }
      #pv-panel .pv-switch{ display:flex; align-items:center; gap:8px; margin-bottom:10px; font-weight:600; cursor:pointer; }
      #pv-panel .pv-row{ display:grid; grid-template-columns:1fr auto; align-items:center; gap:4px 8px; margin-bottom:9px; }
      #pv-panel .pv-row input[type=range]{ grid-column:1/-1; width:100%; margin:0; accent-color:#7fa6c4; }
      #pv-panel .pv-row output{ font-variant-numeric:tabular-nums; opacity:.75; }
      #pv-panel select, #pv-panel input[type=color]{ background:#2d3139; color:#fff; border:1px solid #3a3f49;
        border-radius:6px; padding:3px 6px; font:inherit; }
      #pv-panel input[type=color]{ width:44px; height:26px; padding:2px; cursor:pointer; }
      #pv-panel .pv-actions{ display:flex; gap:8px; margin:12px 0 8px; }
      #pv-panel .pv-actions button{ flex:1; background:#3b6ea5; color:#fff; border:0; padding:7px 0; border-radius:7px;
        cursor:pointer; font:inherit; font-weight:600; }
      #pv-panel .pv-actions button#pv-reset{ background:#2d3139; }
      body.pv-arranging [data-pv-drag]{ outline:1.5px dashed #3b8ea5; outline-offset:2px; cursor:grab; }
      body.pv-arranging [data-pv-drag]:hover{ outline-style:solid; }
      body.pv-arranging .pv-drop{ background:rgba(59,142,165,.12); outline:2px solid #3b8ea5; outline-offset:4px; border-radius:8px; }
      #app{ position:relative; }
      body.pv-free [data-pv-drag]{ cursor:move; touch-action:none; user-select:none; }
      .pv-placed{ box-shadow:0 6px 18px rgba(0,0,0,.12); }
      body.pv-free .pv-hole{ outline:1px dashed rgba(59,142,165,.45); outline-offset:-1px; border-radius:8px; }
      .pv-dragging{ opacity:.45; }`;
    document.head.append(style);
  }
})();
