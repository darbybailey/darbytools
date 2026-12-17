/* Uses the original Darby Tools shell and the shared local media engine. */
DarbyKit.tool({
  did: "Made a video from your own audio",
  minutes: 0,
  by: 'you',
  notes: [["What runs", "Local audio, a still or solid background, title and waveform. Browser export produces actual WebM or MP4 bytes."], ["Your files", "Source audio and images stay in this browser. Review your saved video before sharing it."]],
  mount: function (root, k) {
    const loading = k.el('p', { role: 'status', text: 'Opening your local studio…' });
    root.appendChild(loading);
    function script(path, ready) {
      if (ready()) return Promise.resolve();
      return new Promise(function (resolve, reject) {
        const node = document.createElement('script');
        node.src = path;
        node.onload = function () { if (ready()) resolve(); else reject(Error('The local studio did not initialize. Reload this page.')); };
        node.onerror = function () { reject(Error('The local studio files could not load. Reload this page.')); };
        document.head.appendChild(node);
      });
    }
    script('./shared/audio-video-core.js', function () { return !!window.DarbyAVCore; })
      .then(function () { return script('./shared/audio-video.js', function () { return !!window.DarbyAudioVideo; }); })
      .then(function () { loading.remove(); window.DarbyAudioVideo.mount(root, k); })
      .catch(function (error) { if (!loading.isConnected) root.appendChild(loading); k.say(loading, error.message, true); });
  }
});
