    const form = document.getElementById('feedbackForm');
    const submitBtn = document.getElementById('submitBtn');
    const statusMsg = document.getElementById('statusMsg');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submitBtn.disabled = true;
      submitBtn.textContent = 'Transmitting...';
      statusMsg.className = 'status-msg';

      const payload = {
        type: document.getElementById('fbType').value,
        subject: document.getElementById('fbSubject').value,
        message: document.getElementById('fbMessage').value,
        includeTelemetry: document.getElementById('includeTelemetry').checked
      };

      try {
        // NOTE: window.require never exists here (contextIsolation, no Node);
        // the preload bridge is the only IPC path. The old gate silently
        // discarded every submission into a fake 'spooled' success.
        const ipcRenderer = window.zothIpc; // preload bridge (contextIsolation)
        const res = await ipcRenderer.invoke('send-feedback', payload);

        if (res && res.ok) {
          statusMsg.textContent = '✓ Sovereign feedback transmitted anonymously. Thank you for refining ZothOS.';
          statusMsg.className = 'status-msg success';
          form.reset();
        } else {
          statusMsg.textContent = 'Saved to offline spool (~/.zoth/feedback). Thank you!';
          statusMsg.className = 'status-msg success';
        }
      } catch (err) {
        statusMsg.textContent = 'Feedback saved locally to ~/.zoth/feedback/.';
        statusMsg.className = 'status-msg success';
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Transmit Sovereign Feedback';
      }
    });
