    const navItems = document.querySelectorAll('.nav-item');
    const sections = document.querySelectorAll('.doc-section');

    navItems.forEach(item => {
      item.addEventListener('click', () => {
        navItems.forEach(n => n.classList.remove('active'));
        sections.forEach(s => s.classList.remove('active'));
        item.classList.add('active');
        const target = item.dataset.target;
        const targetSection = document.getElementById(target);
        if (targetSection) targetSection.classList.add('active');
      });
    });

    const filterInput = document.getElementById('filterInput');
    filterInput.addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase().trim();
      navItems.forEach(item => {
        const text = item.textContent.toLowerCase();
        item.style.display = text.includes(q) ? 'flex' : 'none';
      });
    });

    // 60FPS Deterministic ASCII & Braille Sovereign Kernel Synth
    (function() {
      const stage = document.getElementById('zothCodexAsciiStage');
      if (!stage) return;
      const ramps = {
        braille: ' \u2801\u2803\u2807\u280f\u281f\u283f\u287f\u28ff',
        ascii: ' .,:;+*?%S#@'
      };
      let mode = 'braille';
      let t = 0;
      window.setZothAsciiMode = function(m) { mode = m; };
      window.copyZothAsciiFrame = function(btn) {
        navigator.clipboard.writeText(stage.textContent);
        const orig = btn.textContent;
        btn.textContent = 'Frame Copied!';
        setTimeout(() => { btn.textContent = orig; }, 1400);
      };
      function tick() {
        t += 0.04;
        const ramp = ramps[mode] || ramps.braille;
        const cols = 76, rows = 14;
        let out = 'ZOTHOS v3.2 // 60FPS SOVEREIGN KERNEL MATRIX // MODE=' + mode.toUpperCase() + ' // t=' + t.toFixed(2) + 's\n';
        for (let r = 0; r < rows; r++) {
          const ny = (r / (rows - 1)) * 2 - 1;
          for (let c = 0; c < cols; c++) {
            const nx = ((c / (cols - 1)) * 2 - 1) * 1.9;
            const d = Math.hypot(nx, ny);
            const ang = Math.atan2(ny, nx);
            const v = Math.max(0, Math.min(0.99, 0.5 + 0.35 * Math.cos(d * 8 - t * 2.6 + Math.sin(ang * 4)) + 0.15 * Math.sin(nx * 5 + t)));
            out += ramp[Math.floor(v * ramp.length)];
          }
          if (r < rows - 1) out += '\n';
        }
        stage.textContent = out;
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    })();

document.addEventListener('click', function (e) {
  var el = e.target.closest('[data-action]');
  if (!el) return;
  var a = el.dataset.action;
  if (a === 'ascii-mode') window.setZothAsciiMode(el.dataset.mode);
  else if (a === 'ascii-copy') window.copyZothAsciiFrame(el);
  else if (a === 'copy') copyText(el.dataset.text, el);
});
function copyText(text, btn) {
  if (!navigator.clipboard) return;
  navigator.clipboard.writeText(text).catch(function () {});
  if (btn) {
    var orig = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(function () { btn.textContent = orig; }, 1500);
  }
}
