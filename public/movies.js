/* Local movie editors. The canvas is also the source for the video encoder. */
(() => {
  'use strict';

  const MiB = 1024 * 1024;
  const tau = Math.PI * 2;
  const rad = Math.PI / 180;
  const clamp = n => Math.max(0, Math.min(1, n));
  const smooth = n => n * n * (3 - 2 * n);
  const two = n => String(n).padStart(2, '0');
  const seconds = n => Math.floor(n / 60) + ':' + two(Math.floor(n % 60));
  const ink = '#0b0e1c', paper = '#f7f3ea', pink = '#ef84b8', gold = '#e0b33a';
  const sampleRoute = [
    '-122.72, 47.54, Departure',
    '-122.56, 47.62, The inlet',
    '-122.41, 47.59, Lookout',
    '-122.31, 47.71, North point',
    '-122.19, 47.67, Arrival'
  ].join('\n');

  function rect(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function label(ctx, str, x, y, size, w, color = paper, align = 'left', weight = 600) {
    ctx.fillStyle = color;
    ctx.font = weight + ' ' + size + 'px system-ui, sans-serif';
    ctx.textAlign = align;
    ctx.fillText(str, x, y, w);
  }

  function disk(ctx, x, y, radius, fill) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, tau);
    ctx.fillStyle = fill;
    ctx.fill();
  }

  // The demo illustrations use deterministic layers of ridges, sun and water.
  function landscape(scene) {
    const canvas = rect(1280, 960);
    const ctx = canvas.getContext('2d');
    const hues = [
      ['#3a367b', '#f7999e', '#ffdfa4', '#4a4168', '#302955', '#1f1f42'],
      ['#276780', '#9cd9d8', '#fff6d9', '#38717d', '#225465', '#132d4c'],
      ['#261d49', '#865087', '#fac7cf', '#483771', '#252750', '#171d3b']
    ][scene];
    const sky = ctx.createLinearGradient(0, 0, 0, 900);
    sky.addColorStop(0, hues[0]);
    sky.addColorStop(.58, hues[1]);
    sky.addColorStop(1, hues[4]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 1280, 960);
    const x = [474, 760, 632][scene];
    const y = [362, 285, 315][scene];
    for (let i = 0; i < 125; ++i) {
      disk(ctx, ((i + 7) ** 3 * 0.29) % 1280, (i * i * 23) % 350, i % 4 ? 1 : 2, '#ffffff55');
    }
    disk(ctx, x, y, 168, hues[2] + '19');
    disk(ctx, x, y, 133, hues[2] + '25');
    disk(ctx, x, y, 97, hues[2]);
    for (let i = 0; i < 3; ++i) {
      ctx.beginPath();
      ctx.moveTo(0, 680);
      for (let p = 0; p <= 1280; p += 8) {
        const t = p / 110 + i * 1.8 + 3 * scene;
        ctx.lineTo(p, 411 + i * 83 + 72 * Math.sin(t) + 29 * Math.sin(2.7 * t) + 5 * Math.cos(t * 19));
      }
      ctx.lineTo(1280, 680);
      ctx.fillStyle = hues[3 + i];
      ctx.fill();
    }
    ctx.fillStyle = hues[4] + '70';
    ctx.fillRect(0, 680, 1280, 280);
    for (let i = 0; i < 105; ++i) {
      ctx.fillStyle = hues[2] + (i % 3 ? '60' : '23');
      ctx.fillRect(x + Math.sin(i * 7) * (12 + i * 1.2) - 30, 681 + i * 2.6, 32 + (i * 27 % 54), 2);
    }
    return canvas;
  }

  // Reject oversized raster dimensions before asking the browser to decode.
  function imageSize(buffer) {
    const b = new Uint8Array(buffer);
    const d = new DataView(buffer);
    const ascii = (p, n) => String.fromCharCode(...b.slice(p, p + n));
    if (b.length >= 24 && d.getUint32(0) === 0x89504e47 && ascii(12, 4) === 'IHDR') {
      return [d.getUint32(16), d.getUint32(20)];
    }
    if (b.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
      const tag = ascii(12, 4);
      if (tag === 'VP8X') return [1 + (d.getUint32(23, true) >>> 8), 1 + (d.getUint32(26, true) >>> 8)];
      if (tag === 'VP8L') {
        const wh = d.getUint32(21, true);
        return [(wh & 16383) + 1, ((wh >>> 14) & 16383) + 1];
      }
      if (tag === 'VP8 ') return [d.getUint16(26, true) & 16383, d.getUint16(28, true) & 16383];
    }
    if (b[0] === 255 && b[1] === 216) {
      let p = 2;
      while (p + 9 < b.length && b[p] === 255) {
        while (b[p] === 255) p++;
        const m = b[p++];
        if (p + 7 > b.length || m === 218 || m === 217) break;
        if (m >= 192 && m <= 207 && ![196, 200, 204].includes(m)) {
          return [d.getUint16(p + 5), d.getUint16(p + 3)];
        }
        const size = d.getUint16(p);
        if (size < 2) break;
        p += size;
      }
    }
    throw Error('Choose PNG, JPEG or WebP photos.');
  }

  async function photo(file) {
    if (!file.size || file.size > 12 * MiB) throw Error('Use photos up to 12 MiB each.');
    const [w, h] = imageSize(await file.arrayBuffer());
    if (!w || !h || w * h > 20000000 || Math.max(w, h) > 16000) {
      throw Error('Use photos up to 20 megapixels and 16,000 pixels on each side.');
    }
    if (!window.createImageBitmap) throw Error('This browser cannot open still images here.');
    let img;
    try {
      img = await createImageBitmap(file);
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const slide = rect(Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)));
      slide.getContext('2d').drawImage(img, 0, 0, slide.width, slide.height);
      return {slide, name: file.name};
    } catch {
      throw Error('A photo could not be decoded. Try exporting it again as JPEG or PNG.');
    } finally { if (img) img.close(); }
  }

  function pictureFrame(ctx, clip, t) {
    const {width: w, height: h} = ctx.canvas;
    const pos = t * clip.slides.length;
    const i = Math.min(clip.slides.length - 1, Math.floor(pos));
    function paint(layer, j, k) {
      const {slide} = clip.slides[j];
      const fit = clip.crop ? Math.max : Math.min;
      const scale = fit(w / slide.width, h / slide.height) * (clip.crop ? 1 + .06 * k : 1);
      const a = scale * slide.width, b = scale * slide.height;
      layer.fillStyle = ink;
      layer.fillRect(0, 0, w, h);
      layer.drawImage(slide, (w - a) * .5, (h - b) * .5, a, b);
    }
    const local = pos - i;
    paint(ctx, i, local);
    if (i + 1 < clip.slides.length && local > .76) {
      // Composite a full slide, including letterboxing or transparent areas.
      paint(clip.layer.getContext('2d'), i + 1, 0);
      ctx.globalAlpha = smooth((local - .76) / .24);
      ctx.drawImage(clip.layer, 0, 0);
      ctx.globalAlpha = 1;
    }
    if (clip.title || clip.credit) {
      const shade = ctx.createLinearGradient(0, h * .65, 0, h);
      shade.addColorStop(0, '#00000000');
      shade.addColorStop(1, '#050717db');
      ctx.fillStyle = shade;
      ctx.fillRect(0, h * .65, w, h * .35);
      const k = Math.min(w, h) / 720;
      label(ctx, clip.title, .055 * w, h - (clip.credit ? 84 : 50) * k, 48 * k, .89 * w);
      label(ctx, clip.credit, .055 * w, h - 40 * k, 25 * k, .89 * w, paper, 'left', 400);
    }
  }

  function cleanPoint(x, y, name, i) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) {
      throw Error('Point ' + (i + 1) + ' needs longitude from −180 to 180 and latitude from −90 to 90.');
    }
    if (typeof name !== 'string' || name.length > 60 || /[\r\n]/.test(name)) {
      throw Error('Use single-line waypoint names up to 60 characters.');
    }
    return {x, y, name};
  }

  function fromGeoJSON(obj) {
    const features = obj?.type === 'FeatureCollection' ? obj.features
      : [obj?.type === 'Feature' ? obj : {type: 'Feature', geometry: obj}];
    if (!Array.isArray(features) || !features.length || features.length > 400 ||
        features.some(f => f?.type !== 'Feature' || !f.geometry)) throw Error('Choose valid GeoJSON route features.');
    const line = features.length === 1 && features[0].geometry.type === 'LineString';
    if (!line && features.some(f => f.geometry.type !== 'Point')) {
      throw Error('Use one LineString or a collection of points in travel order.');
    }
    const coords = line ? features[0].geometry.coordinates : features.map(f => f.geometry.coordinates);
    if (!Array.isArray(coords) || coords.length < 2 || coords.length > 400) {
      throw Error('Include 2 to 400 route points.');
    }
    return coords.map((pair, i) => {
      if (!Array.isArray(pair)) throw Error('A coordinate pair is missing.');
      const props = line ? null : features[i].properties;
      const point = cleanPoint(pair[0], pair[1], props?.name ?? props?.label ?? '', i);
      return [point.x, point.y, point.name].join(', ');
    }).join('\n');
  }

  // Unwrap the antimeridian before projecting a route to a small local grid.
  function routeData(text) {
    const rows = text.trim().split(/\r?\n/).filter(s => s.trim());
    if (rows.length < 2 || rows.length > 400) throw Error('Enter 2 to 400 waypoints, one per line.');
    const number = /^[+\-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
    const pts = rows.map((row, i) => {
      const [x, y, ...name] = row.split(',').map(s => s.trim());
      if (!number.test(x) || !number.test(y)) throw Error('Line ' + (i + 1) + ' needs longitude, latitude and an optional name.');
      return cleanPoint(+x, +y, name.join(',').trim(), i);
    });
    let total = 0;
    for (let i = 0; i < pts.length; ++i) {
      const p = pts[i], a = pts[i - 1];
      if (i) {
        const dx = p.x - a.x;
        p.x = a.x + (((dx % 360) + 540) % 360 - 180);
        const half = Math.sin((p.y - a.y) * rad / 2) ** 2 +
          Math.cos(a.y * rad) * Math.cos(p.y * rad) * Math.sin((p.x - a.x) * rad / 2) ** 2;
        total += 12742 * Math.asin(Math.sqrt(clamp(half)));
      }
      p.dist = total;
    }
    if (total < .0001) throw Error('The route needs two distinct positions at least 10 cm apart.');
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const west = Math.min(...xs), east = Math.max(...xs), south = Math.min(...ys), north = Math.max(...ys);
    const ratio = Math.max(.09, Math.cos((north + south) * rad / 2));
    return {pts, total, ratio, west, east, north, south};
  }

  function km(n) {
    return n < 1 ? Math.round(n * 1000) + ' m' : n.toFixed(n < 100 ? 1 : 0) + ' km';
  }
  function coord(n, axis) {
    if (axis === 'x') n = ((n % 360 + 540) % 360) - 180;
    return Math.abs(n).toFixed(4) + '°' + (axis === 'x' ? (n < 0 ? 'W' : 'E') : n < 0 ? 'S' : 'N');
  }

  function flightPosition({pts,total}, time, stopIndex) {
    const d = stopIndex == null ? smooth(time) * total : pts[stopIndex].dist;
    let i = 1;
    while (i < pts.length - 1 && (pts[i].dist < d || pts[i].dist === pts[i - 1].dist)) i++;
    const a = pts[i - 1], b = pts[i];
    const f = b.dist === a.dist ? 1 : clamp((d - a.dist) / (b.dist - a.dist));
    const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
    const index = stopIndex ?? (f < .5 ? i - 1 : i);
    const here = pts[index];
    return {i, d, x, y, here, index, pointName:here.name || 'Point ' + (index + 1)};
  }

  // Invert the eased distance curve. Keep the original point index for ties.
  function stopTime(fraction) {
    if (fraction === 0 || fraction === 1) return fraction;
    return .5 - Math.sin(Math.asin(1 - 2 * fraction) / 3);
  }

  function routeCaptions(clip) {
    // Match film.js frame timestamps, including the endpoint on the final frame.
    const frames = clip.duration * 12, cues = [];
    for (let j = 0; j < frames; j++) {
      const {pointName} = flightPosition(clip.route, j / (frames - 1));
      const b = Math.round((j + 1) * 1000 / 12);
      const last = cues.at(-1);
      if (last?.text === pointName) last.b = b;
      else cues.push({a:last?.b || 0, b, text:wording(pointName)});
    }
    if (cues.length > 300) throw Error('Use fewer waypoint labels. Captions supports up to 300 cues.');
    return schedule(cues,clip.duration * 1000);
  }

  function flightFrame(ctx, clip, time, stopIndex) {
    const {width: w, height: h} = ctx.canvas;
    const {pts, total, west, east, north, south, ratio} = clip.route;
    const k = Math.min(w, h) / 720;
    const {i,d,x,y,here,pointName} = flightPosition(clip.route,time,stopIndex);
    const middleX = (west + east) / 2, middleY = (south + north) / 2;
    const track = clip.follow ? smooth(Math.min(1, time * 6, (1 - time) * 6)) : 0;
    const zoom = 1 + track * 1.4;
    const scale = Math.min(w * .79 / ((east - west) * ratio || 1e-10), h * .51 / (north - south || 1e-10)) * zoom;
    const cx = middleX + track * (x - middleX), cy = middleY + track * (y - middleY);
    const px = n => (n - cx) * ratio * scale + w / 2;
    const py = n => (cy - n) * scale + h * .48;
    const margin = w * .052;
    const sky = ctx.createRadialGradient(w * .46, h * .49, 0, w * .46, h * .49, h * .94);
    sky.addColorStop(0, '#22445b');
    sky.addColorStop(1, ink);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, h * .17, w, h * .64);
    ctx.clip();
    // Keep a fixed latitude/longitude grid underneath a moving camera.
    ctx.lineWidth = 1.5 * k;
    ctx.strokeStyle = '#d8ecd629';
    const base = 105 * k * 2 / (scale / zoom);
    const step = 10 ** Math.floor(Math.log10(base)) * (base / (10 ** Math.floor(Math.log10(base))) >= 4 ? 4 : 1);
    ctx.beginPath();
    for (let n = Math.floor((cx - w / (2 * ratio * scale)) / step) * step; px(n) <= w; n += step) {
      ctx.moveTo(px(n), 0);
      ctx.lineTo(px(n), h);
    }
    for (let n = Math.floor((cy - h / scale) / step) * step; py(n) >= 0; n += step) {
      ctx.moveTo(0, py(n));
      ctx.lineTo(w, py(n));
    }
    ctx.stroke();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const p of pts) ctx.lineTo(px(p.x), py(p.y));
    ctx.setLineDash([8 * k, 12 * k]);
    ctx.strokeStyle = '#f5eddbb3';
    ctx.lineWidth = 4 * k;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    for (let j = 0; j < i; j++) ctx.lineTo(px(pts[j].x), py(pts[j].y));
    ctx.lineTo(px(x), py(y));
    ctx.strokeStyle = gold;
    ctx.lineWidth = 7 * k;
    ctx.stroke();
    for (let j = 0; j < pts.length; j++) {
      if (j > 0 && j < pts.length - 1 && !pts[j].name && pts.length > 32) continue;
      const p = pts[j];
      disk(ctx, px(p.x), py(p.y), 8 * k, ink);
      disk(ctx, px(p.x), py(p.y), 5 * k, p.dist <= d ? gold : paper);
    }
    const tagWidth = Math.min(w * .53, Math.max(128 * k, pointName.length * 15 * k + 40 * k));
    const tagX = Math.max(margin, Math.min(w - margin - tagWidth, px(here.x) - tagWidth / 2));
    const tagY = Math.max(h * .17 + 3, Math.min(h * .81 - 54 * k, py(here.y) - 80 * k));
    if (px(here.x) > 0 && px(here.x) < w && py(here.y) >= h * .17 && py(here.y) < h * .81) {
      ctx.fillStyle = ink;
      ctx.fillRect(tagX, tagY, tagWidth, 45 * k);
      label(ctx, pointName, tagX + tagWidth / 2, tagY + 31 * k, 24 * k, tagWidth - 20 * k, paper, 'center');
    }
    disk(ctx, px(x), py(y), (23 + 6 * Math.sin(time * tau * 4)) * k, '#ff76bb4d');
    disk(ctx, px(x), py(y), 15 * k, ink);
    disk(ctx, px(x), py(y), 10 * k, pink);
    ctx.restore();

    label(ctx, clip.title || 'Route replay', margin, h * .103, 42 * k, w * .72);
    label(ctx, 'N', w - margin - 25 * k, h * .10, 27 * k, 45 * k, gold, 'right');
    ctx.beginPath();
    ctx.moveTo(w - margin - 8 * k, h * .10 - 25 * k);
    ctx.lineTo(w - margin, h * .10);
    ctx.lineTo(w - margin - 8 * k, h * .10 - 5 * k);
    ctx.lineTo(w - margin - 16 * k, h * .10);
    ctx.fill();
    label(ctx, coord(y, 'y') + '   ' + coord(x, 'x'), margin, h * .87, 25 * k, w * .50);
    label(ctx, km(d) + ' / ' + km(total), w - margin, h * .87, 26 * k, w * .36, gold, 'right');
    label(ctx, clip.credit || 'User waypoints • schematic route', margin, h * .94, 22 * k, w * .89, '#cccfdc', 'left', 400);
    ctx.fillStyle = gold;
    ctx.fillRect(0, h - 6 * k, w * time, 6 * k);
  }

  function encoder(sound) {
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      throw Error('Video export needs canvas recording support. Try a current desktop browser.');
    }
    const choices = ['video/webm;codecs=vp8' + (sound ? ',opus' : ''), 'video/webm', 'video/mp4'];
    const type = choices.find(s => MediaRecorder.isTypeSupported(s));
    if (!type) throw Error('This browser does not offer a supported video encoder.');
    return type;
  }

  // Each preview or render owns its own stream, audio element, context and timers.
  function run(canvas, clip, paint, recording, progress, complete) {
    const controller=new AbortController();
    let frame, timer, closing, stream, rec, audio, url, ac, target, ending = false, done = false;
    const parts = [];
    let size = 0;
    function finish(reason, output) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      controller.abort();
      clearTimeout(closing);
      cancelAnimationFrame(frame);
      if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* Already closed. */ } }
      for (const track of stream?.getTracks() || []) track.stop();
      for (const track of target?.stream.getTracks() || []) track.stop();
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
      if (url) URL.revokeObjectURL(url);
      if (ac) ac.close().catch(() => {});
      complete(reason, output);
    }
    async function start() {
      if(recording && window.DarbyFilm) {
        timer=setTimeout(()=>finish('The export timed out. Try Compact or a shorter movie.'),300000);
        const movie=await window.DarbyFilm.render(canvas,clip,paint,progress,controller.signal);
        if(done) return;
        clearTimeout(timer);
        if(movie) {finish('',movie);return;}
      }
      const mime = recording && encoder(clip.sound);
      if (recording) {
        // Paint the opening position before the encoder can see a previous seek.
        paint(0);
        stream = canvas.captureStream(15);
      }
      if (clip.sound) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) throw Error('This browser cannot mix audio. Remove the soundtrack to continue.');
        ac = new Audio();
        audio = document.createElement('audio');
        audio.src = url = URL.createObjectURL(clip.sound);
        const source = ac.createMediaElementSource(audio);
        source.connect(ac.destination);
        if (recording) {
          target = ac.createMediaStreamDestination();
          source.connect(target);
          stream.addTrack(target.stream.getAudioTracks()[0]);
        }
        audio.onerror = () => finish('Could not read this soundtrack. Try a WAV or MP3.');
        audio.onwaiting = () => {
          if (rec?.state === 'recording') finish('The soundtrack stalled. Try a smaller file.');
        };
        timer = setTimeout(() => finish('The soundtrack took too long to open.'), 12000);
        await Promise.all([ac.resume(), audio.play()]);
        if (done) return;
        clearTimeout(timer);
      }
      if (recording) {
        rec = new MediaRecorder(stream, {mimeType: mime, videoBitsPerSecond: canvas.width * canvas.height < 300000 ? 950000 : 3000000});
        rec.ondataavailable = e => {
          if (done || !e.data.size) return;
          size += e.data.size;
          if (size > 64 * MiB) return finish('This video exceeded 64 MiB. Try a shorter duration.');
          parts.push(e.data);
        };
        rec.onerror = () => finish('The browser stopped the recording. Try a shorter movie.');
        rec.onstop = () => {
          if (done) return;
          if (!ending || !size) return finish('No complete recording was available. Try Compact video size.');
          finish('', new Blob(parts, {type: rec.mimeType || mime}));
        };
        rec.start(500);
      }
      const startAt = performance.now();
      let last = startAt - 100, frames = 0;
      timer = setTimeout(() => finish('Playback timed out. Keep this tab visible while rendering.'), clip.duration * 1000 + 8000);
      function tick() {
        if (done) return;
        try {
          const now = performance.now();
          const t = clamp((now - startAt) / (clip.duration * 1000));
          // Avoid drawing duplicate full-resolution frames on fast displays.
          if (t < 1 && now - last < 62) {
            frame = requestAnimationFrame(tick);
            return;
          }
          if (rec && (now - last > 1100 || (t === 1 && frames < 5))) {
            finish('The browser missed too many frames. Close other busy tabs or use Compact video size.');
            return;
          }
          last = now;
          frames++;
          progress(t);
          paint(t);
          if (rec && t===1) stream.getVideoTracks()[0]?.requestFrame?.();
          if (t < 1) frame = requestAnimationFrame(tick);
          else if (!rec) finish('');
          else {
            ending = true;
            if (audio) audio.pause();
            // Leave one capture interval for the final canvas image.
            closing = setTimeout(() => {
              try { if (rec.state !== 'inactive') rec.stop(); }
              catch { finish('The browser could not finish the movie.'); }
            }, 80);
          }
        } catch (err) { finish(err.message); }
      }
      tick();
    }
    // Defer startup until the caller has the cancel handle.
    Promise.resolve().then(() => { if (!done) return start(); })
      .catch(err => finish(err.message || 'The movie could not be started.'));
    return reason => finish(reason || 'Stopped. No unfinished video was saved.');
  }

  function editor(ui, fly) {
    const {el, button, panel, field, actions, status, say, root, result} = ui;
    const hint = text => el('p', {class:'hint', text});
    const media = status(), report = status();
    const names = el('div', {class:'stack'});
    const select = field('source-file', fly ? 'Open GeoJSON' : 'Choose or drop photos', {
      type:'file', multiple: !fly,
      accept: fly ? '.json,.geojson' : 'image/jpeg,image/png,image/webp',
      hint: fly ? 'One LineString or a collection of points, in travel order. 1 MiB maximum. Altitude is ignored.'
        : 'Up to 18 JPEG, PNG or WebP images. 12 MiB and 20 megapixels per photo, 72 MiB total. A new batch replaces the old one.'
    });
    const locations = field('waypoints','Waypoints', {
      type:'textarea',rows:6,maxlength:60000,placeholder:'-122.72, 47.54, Start\n-122.56, 47.62, Inlet',
      hint:'Use longitude, latitude and an optional name. Enter 2 to 400 points, one per line.'
    });
    const title = field('movie-title', 'Movie title', {maxlength:60, placeholder: fly ? 'Morning flight' : 'Summer on film'});
    const credit = field('movie-credit',fly ? 'Route credit' : 'Credit', {
      maxlength:90,placeholder:fly ? 'Your source or attribution' : 'Photos and sound by…'
    });
    const length = field('movie-length',fly ? 'Movie seconds' : 'Seconds per picture', {
      type:'number', required:true, min:fly ? 2 : 1, max:fly ? 90 : 10, step:.5, value:fly ? 12 : 3
    });
    const shape = field('movie-shape','Frame',{type:'select',options:[
      ['wide','Landscape · 16:9'], ['tall','Portrait · 9:16'], ['square','Square · 1:1']
    ]});
    const resolution = field('movie-resolution','Video size',{type:'select',options:[
      ['standard','Standard'], ['small','Compact · half width and height']
    ],hint:'If playback skips or the export stalls, close busy tabs and try Compact.'});
    const style = field('movie-motion',fly ? 'Camera' : 'Picture fit', {type:'select',options:fly
      ? [['follow','Follow the route'], ['overview','Whole route']]
      : [['fit','Show the full photo'], ['fill','Fill and slowly zoom']]
    });
    const soundtrack = field('soundtrack','Optional soundtrack',{
      type:'file',accept:'audio/*',
      hint:'WAV, MP3 or browser-supported audio up to 32 MiB. Audio starts at zero and ends with the movie. Shorter tracks leave silence.'
    });
    const canvas = rect(1280,720), ctx = canvas.getContext('2d', {alpha:false,willReadFrequently:true});
    canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label',fly ? 'Schematic map of your route' : 'Slideshow preview');
    const seek = field('movie-position','Preview position', {
      type:'range',min:0,max:1000,value:0,'data-skip':true
    });
    const counter = el('span', {class:'hint'});
    const jump = field('route-stop','Jump to waypoint',{
      type:'select','data-skip':true,
      hint:'Inspect a stop without playing the movie. Preview and render always start at the beginning.'
    });
    const position = el('p',{class:'hint',id:'route-position'});
    const cueNote = el('p',{class:'hint',role:'status'});
    const saveLabels = button('Save waypoint WebVTT',() => {
      if (!clip || cancel || pending) return;
      try {
        const cues = routeCaptions(clip);
        ui.download('flyover-waypoints.vtt',subtitleText(cues,true),'text/vtt;charset=utf-8');
        say(cueNote,'Saved ' + cues.length + ' cues. Review short labels and timing in Captions.');
      } catch (err) { say(cueNote,err.message,true); }
    },true);
    jump.addEventListener('change',() => {
      if (!clip || cancel || pending || jump.value === '') return;
      const index = Number(jump.value);
      const t = stopTime(clip.route.pts[index].dist / clip.route.total);
      flightFrame(ctx,clip,t,index);
      scrub(t,index);
    });
    const preview = button('Preview', () => play(false), true);
    const render = button('Render video', () => play(true));
    const stop = button('Stop', () => cancel?.(), true);
    const sample = button('Try example', example, true);
    const removeSound = button('Remove audio', () => {
      soundtrack.value = '';
      changed();
    }, true);
    const list = el('div',{class:'stack'},select.group,fly ? locations.group : names);
    panel(fly ? 'Your route' : 'Your pictures', actions(sample, hint(fly ? 'Load five fictional stops.' : 'Load three illustrated landscapes.')), list, media);
    panel('Movie settings', el('div',{class:'tiles'},title.group,credit.group),
      el('div',{class:'tiles'},shape.group,length.group,style.group,resolution.group),
      soundtrack.group,removeSound,
      hint(fly ? 'The map is schematic. Distance estimates sum spherical segments. Use a route source you can share.'
        : 'Use media you have permission to share. A saved project keeps settings only. Reselect files in the desired order when reopening.'));
    panel('Preview and save',canvas,fly && jump.group,seek.group,actions(counter),fly && position,
      actions(render,preview,stop),report,
      fly && el('div',{class:'stack'},actions(saveLabels),
        hint('Save a separate subtitle file with the nearest waypoint names. Timing follows the 12 fps export. Fast stops may be skipped. Check real-time recordings separately.'),cueNote),
      hint('Keep this tab visible. Rendering may take longer than playback. Maximum 90 seconds or 64 MiB. Your browser chooses WebM or MP4.'));

    let slides = [], clip, pending = false, revision = 0, cancel = null, savedUrl;
    const paint = t => (fly ? flightFrame : pictureFrame)(ctx, clip, t);
    function scrub(t,stopIndex) {
      seek.value = Math.round(t * 1000);
      counter.textContent = seconds(t * clip.duration) + ' / ' + seconds(clip.duration) + ' · ' + canvas.width + ' × ' + canvas.height;
      if (fly) {
        const {pointName,x,y,d} = flightPosition(clip.route,t,stopIndex);
        jump.value = stopIndex == null ? '' : String(stopIndex);
        position.textContent = 'Nearest waypoint along route: ' + pointName + ' · ' +
          coord(y,'y') + ' ' + coord(x,'x') + ' · ' + km(d) + ' of ' + km(clip.route.total);
      }
      seek.setAttribute('aria-valuetext',counter.textContent + (fly ? ' · ' + position.textContent : ''));
    }
    function releaseVideo() {
      if (!savedUrl) return;
      const video = result.querySelector('video');
      if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
      URL.revokeObjectURL(savedUrl);
      savedUrl = null;
      result.replaceChildren();
      result.hidden = true;
    }
    function refresh() {
      for (const ctl of root.querySelectorAll('input,select,textarea,button')) ctl.disabled = Boolean(cancel || pending);
      stop.disabled = !cancel;
      seek.disabled = preview.disabled = render.disabled = Boolean(cancel || pending || !clip);
      jump.disabled = saveLabels.disabled = seek.disabled;
      removeSound.hidden = !soundtrack.files.length;
    }
    function placeholder(text) {
      ctx.fillStyle = ink;
      ctx.fillRect(0,0,canvas.width,canvas.height);
      label(ctx,text,canvas.width / 2,canvas.height / 2,30,canvas.width * .88,paper,'center');
      counter.textContent = '';
    }
    function changed() {
      if (cancel) cancel('Movie stopped because the settings changed.');
      releaseVideo();
      clip = null;
      say(report,'');
      seek.value = 0;
      seek.removeAttribute('aria-valuetext');
      if (fly) {
        position.textContent = '';
        say(cueNote,'');
        jump.replaceChildren(new Option('Choose a waypoint',''));
      }
      let [w,h] = shape.value === 'wide' ? [1280,720] : shape.value === 'tall' ? [720,1280] : [900,900];
      if (resolution.value === 'small') {w /= 2; h /= 2;}
      canvas.width = w;
      canvas.height = h;
      if (fly ? !locations.value.trim() : !slides.length) {
        placeholder(fly ? 'Add waypoints or try the example' : 'Choose photos or try the example');
        refresh();
        return;
      }
      try {
        if (!length.checkValidity()) throw Error(fly ? 'Choose 2 to 90 seconds in half-second steps.' : 'Choose 1 to 10 seconds per photo in half-second steps.');
        const duration = Number(length.value) * (fly ? 1 : slides.length);
        if (duration > 90) throw Error('The total exceeds 90 seconds. Shorten the time per picture.');
        const sound = soundtrack.files[0];
        if (sound && (!sound.size || sound.size > 32 * MiB)) throw Error('Choose a nonempty soundtrack up to 32 MiB.');
        const route = fly ? routeData(locations.value) : null;
        clip = {title:title.value.trim(),credit:credit.value.trim(),sound,duration,route,slides,
          layer:fly ? null : rect(w,h),follow:style.value==='follow',crop:style.value==='fill'};
        if (fly) jump.append(...route.pts.map((point,index) => {
          const ms = Math.round(duration * 1000 * stopTime(point.dist / route.total));
          return new Option((index + 1) + '. ' + (point.name || 'Unnamed') + ' · ' +
            stamp(ms).slice(3) + ' · ' + km(point.dist),String(index));
        }));
        paint(0);
        scrub(0);
        say(report,fly ? route.pts.length + ' points · approximately ' + km(route.total) : slides.length + (slides.length === 1 ? ' picture' : ' pictures') + ' · ' + duration + ' seconds');
      } catch (err) {
        clip = null;
        placeholder('Check your settings');
        say(report,err.message,true);
      }
      refresh();
    }
    function play(recording) {
      if (!clip || cancel || pending) return;
      result.querySelector('video')?.pause();
      if (recording) releaseVideo();
      say(report,recording ? 'Rendering in this tab…' : 'Playing from the start…');
      paint(0);
      cancel = run(canvas,clip,paint,recording,scrub,(reason,blob) => {
        cancel = null;
        if (!ui.alive()) return;
        refresh();
        if (reason) { say(report,reason,true); return; }
        if (!blob) { say(report,'Preview complete.'); return; }
        savedUrl = URL.createObjectURL(blob);
        const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
        const fn = (fly ? 'flyover-video.' : 'picture-show.') + ext;
        const save = button('Save video', () => ui.download(fn,blob));
        result.replaceChildren(el('section',{class:'panel result'},
          el('h2',{text:'Your movie'}),
          el('video',{src:savedUrl,controls:true,playsinline:true,preload:'metadata','aria-label':'Recorded movie'}),
          actions(save,hint(ext.toUpperCase() + ' · ' + (blob.size / MiB).toFixed(2) + ' MiB')),
          hint('Review and save this file before editing. Changes clear the rendered movie.')));
        say(report,'Your movie is ready to review.');
        ui.finish();
      });
      refresh();
    }
    function free(items) {
      for (const {slide} of items) slide.width = slide.height = 1;
    }
    function showList() {
      names.replaceChildren();
      slides.forEach((item,i) => {
        const move = (direction) => {
          const j = i + direction;
          if (j < 0 || j >= slides.length) return;
          [slides[i],slides[j]] = [slides[j],slides[i]];
          showList();
          changed();
        };
        const controls = [];
        if (i) controls.push(button('Earlier',() => move(-1),true));
        if (i < slides.length - 1) controls.push(button('Later',() => move(1),true));
        controls.push(button('Remove',() => {
          free(slides.splice(i,1));
          showList();
          changed();
        },true));
        const caption = el('span',{text:(i + 1) + '. ' + item.name});
        names.append(el('div',{class:'stack'},caption,actions(...controls)));
      });
      say(media,slides.length ? 'Check the order. Filenames stay out of the movie.' : '');
    }
    function example() {
      select.value = soundtrack.value = '';
      length.value = fly ? 6 : 2;
      title.value = fly ? 'Across the inlet' : 'A day by the lake';
      credit.value = fly ? 'Fictional waypoints • schematic route' : 'Original demo illustrations';
      shape.value = 'wide';
      style.value = fly ? 'follow' : 'fill';
      if (fly) {
        locations.value = sampleRoute;
        say(media,'Five example stops loaded.');
      } else {
        free(slides);
        slides = ['Sunrise','Afternoon','Twilight'].map((name,i) => ({name,slide:landscape(i)}));
        showList();
      }
      changed();
    }
    async function pick(files) {
      if (!files.length || cancel || pending) return;
      const ticket = ++revision, next = [];
      pending = true;
      refresh();
      say(media,'Checking your selection…');
      const active = () => ui.alive() && revision === ticket;
      try {
        if (fly) {
          if (files.length !== 1 || files[0].size > MiB) throw Error('Choose one GeoJSON file up to 1 MiB.');
          const text = new TextDecoder('utf-8',{fatal:true}).decode(await files[0].arrayBuffer());
          const route = fromGeoJSON(JSON.parse(text));
          if (!active()) return;
          routeData(route);
          locations.value = route;
          credit.value = '';
          if (title.value === 'Across the inlet') title.value = '';
          say(media,'Loaded the route. Check the order and add a credit.');
        } else {
          if (files.length > 18 || files.reduce((sum,file) => sum + file.size,0) > 72 * MiB) {
            throw Error('Choose up to 18 photos totaling at most 72 MiB.');
          }
          for (const file of files) {
            next.push(await photo(file));
            if (!active()) { free(next); return; }
          }
          free(slides);
          slides = next;
          if (credit.value === 'Original demo illustrations') credit.value = '';
          if (title.value === 'A day by the lake') title.value = '';
          showList();
        }
        changed();
      } catch (err) {
        if (next !== slides) free(next);
        if (active()) say(media,err instanceof SyntaxError ? 'Check the GeoJSON syntax.' : err.message,true);
      } finally {
        if (active()) { pending = false; refresh(); }
      }
    }
    select.addEventListener('change',() => {
      const files = [...select.files];
      select.value = '';
      pick(files);
    });
    const catchDrop = event => {
      if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
      // Leave the soundtrack picker and the project file picker to the browser.
      if (event.target === soundtrack || event.target.id === 'open-project') return;
      event.preventDefault();
      if (event.type === 'drop' && list.contains(event.target)) pick([...event.dataTransfer.files]);
    };
    document.addEventListener('dragover',catchDrop);
    document.addEventListener('drop',catchDrop);
    const hidden = () => { if (document.hidden) cancel?.('Stopped when the tab was hidden. Keep this tab visible for the full movie.'); };
    document.addEventListener('visibilitychange',hidden);
    for (const ctl of [title,credit,length,shape,resolution,style,locations]) ctl.addEventListener('input',changed);
    locations.addEventListener('input',() => {
      if (credit.value === 'Fictional waypoints • schematic route') {
        credit.value = '';
        changed();
      }
      say(media,'');
    });
    soundtrack.addEventListener('change',changed);
    seek.addEventListener('input',() => {
      if (!clip || cancel) return;
      const t = seek.value / 1000;
      paint(t);
      scrub(t);
    });
    ui.onRestore(() => {
      revision++;
      pending = false;
      free(slides);
      slides = [];
      select.value = soundtrack.value = '';
      if (!fly) showList();
      say(media,fly ? 'Route restored. Reselect a soundtrack if needed.' : 'Settings restored. Choose your photos and soundtrack again.');
      changed();
    });
    ui.cleanup(() => {
      revision++;
      document.removeEventListener('dragover',catchDrop);
      document.removeEventListener('drop',catchDrop);
      document.removeEventListener('visibilitychange',hidden);
      cancel?.();
      releaseVideo();
      free(slides);
    });
    changed();
  }

  // Caption times are integers in milliseconds throughout, including at export.
  function stamp(ms, sep = '.') {
    const s = Math.floor(ms / 1000);
    return two(Math.floor(s / 3600)) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60) +
      sep + String(ms % 1000).padStart(3, '0');
  }

  function wording(text) {
    const clean = text.trim();
    if (!clean || clean.length > 300 || /[\x00-\x1f<>]/.test(clean)) {
      throw Error('Each caption needs 1 to 300 plain characters without angle brackets or control characters.');
    }
    return clean;
  }

  function schedule(cues, limit) {
    if (!cues.length || cues.length > 300) throw Error('Enter 1 to 300 captions.');
    for (const [i,c] of cues.entries()) {
      if (!Number.isInteger(c.a) || !Number.isInteger(c.b) || c.a < 0 || c.b > limit || c.a >= c.b) {
        throw Error('Check caption ' + (i + 1) + '. Start before the end and stay within the clip.');
      }
      if (i && c.a < cues[i - 1].b) throw Error('Captions ' + i + ' and ' + (i + 1) + ' overlap.');
      wording(c.text);
    }
    return cues;
  }

  function subtitleText(cues, vtt = false) {
    const sep = vtt ? '.' : ',';
    return (vtt ? 'WEBVTT\n\n' : '') + cues.map((cue, i) => [
      String(i + 1), stamp(cue.a, sep) + ' --> ' + stamp(cue.b, sep),
      vtt ? cue.text.replaceAll('&','&amp;') : cue.text
    ].join('\n')).join('\n\n') + '\n';
  }

  function parseSheet(source) {
    const time = str => {
      const m = /^(?:(\d{2}):)?([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(str);
      if (!m) throw Error('Use timestamps such as 00:00:03,500 or 00:00:03.500.');
      return ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + +m[4];
    };
    const text = source.trim().replace(/\r\n?/g, '\n');
    const vtt = /^WEBVTT\s/.test(text);
    if (!text) throw Error('Make timings or open an SRT or WebVTT file first.');
    return text.replace(/^WEBVTT\n+/,'').split(/\n[ \t]*\n+/).map((block,i) => {
      const lines = block.split('\n');
      if (/^\d+$/.test(lines[0])) lines.shift();
      const marks = lines.shift().trim().split(/\s+-->\s+/);
      if (marks.length !== 2) throw Error('Check the timestamps on cue ' + (i + 1) + '. Use basic SRT or WebVTT without styles.');
      const caption = lines.join(' ');
      return {a:time(marks[0]),b:time(marks[1]),text:wording(vtt ? caption.replaceAll('&amp;','&') : caption)};
    });
  }

  function demoChimes() {
    const hz = 16000, len = 6 * hz;
    const wav = new ArrayBuffer(44 + len * 2), d = new DataView(wav);
    function tag(at,s) { for (const c of s) d.setUint8(at++,c.charCodeAt(0)); }
    tag(0,'RIFF'); d.setUint32(4,36 + len * 2,true); tag(8,'WAVEfmt ');
    d.setUint32(16,16,true); d.setUint16(20,1,true); d.setUint16(22,1,true);
    d.setUint32(24,hz,true); d.setUint32(28,hz * 2,true); d.setUint16(32,2,true); d.setUint16(34,16,true);
    tag(36,'data'); d.setUint32(40,len * 2,true);
    for (let i = 0; i < len; i++) {
      const t = i / hz, note = Math.floor(t / 2), local = t % 2;
      const amp = 3900 * Math.exp(-2.5 * local) * Math.min(1,local * 50);
      d.setInt16(44 + 2 * i,amp * Math.sin(tau * [330,440,660][note] * local),true);
    }
    return new Blob([wav],{type:'audio/wav'});
  }

  function captions(ui) {
    const {field, panel, button, actions, status, say, el} = ui;
    const hint = text => el('p',{class:'hint',text});
    const row = (...kids) => el('div',{class:'tiles'},kids);
    const media = field('caption-media','Audio or video file',{type:'file',accept:'audio/*,video/*',
      hint:'Optional. Use up to 256 MiB and two hours. Only the subtitles are exported.'});
    const duration = field('caption-seconds','Clip length in seconds',{
      type:'number',min:.001,max:7200,step:.001,value:15,required:true,
      hint:'Read from the clip, or type the length if you have only the words.'
    });
    const draft = field('caption-lines','Your words',{
      type:'textarea',rows:5,maxlength:95000,placeholder:'One caption per line',
      hint:'Leave a line break between captions. No speech recognition is used.'
    });
    const timing = field('caption-weight','Initial timing',{type:'select',options:[['even','Equal time per line'],['words','By word count']]});
    const sheet = field('cue-sheet','All timed captions',{
      type:'textarea',rows:10,maxlength:128000,hint:'Use plain SRT or WebVTT. Changes here replace individual edits.'
    });
    const load = field('subtitle-file','Open subtitles',{type:'file',accept:'.srt,.vtt',
      hint:'Plain SRT or WebVTT up to 128 KiB, 300 cues. Multiple lines in a cue are joined with spaces.'});
    const player = el('video',{controls:true,playsinline:true,hidden:true,'aria-label':'Your local clip'});
    const live = el('p',{class:'metric'});
    const mediaMsg = status(),draftMsg = status(),msg = status();
    const sample = button('Try example',() => {
      draft.value = '[A low chime]\n[A higher chime]\n[A high chime fades]';
      duration.value = '6';
      timing.value = 'even';
      attach(demoChimes(),'Three synthetic chimes');
      build();
    },true);
    const forget = button('Remove clip',() => { detach(); check(); },true);
    panel('Your clip',actions(sample,hint('Load a six-second sound example.')),media.group,player,live,actions(forget),mediaMsg);
    panel('Start from text',draft.group,row(duration.group,timing.group),actions(button('Make timings',build)),
      hint('Making timings replaces the cue list. Review and adjust each cue before sharing.'),draftMsg);
    const choose = field('cue-choice','Edit a caption',{type:'select','data-skip':true});
    const text = field('cue-text','Caption text',{maxlength:300,'data-skip':true});
    const edge = (id,caption) => field(id,caption,{type:'number',min:0,max:7200,step:.001,required:true,'data-skip':true});
    const start = edge('cue-in','Start in seconds'), end = edge('cue-out','End in seconds');
    const play = button('Play this cue',() => {
      if (!apply()) return;
      const cue = cues[+choose.value];
      player.currentTime = cue.a / 1000;
      endAt = cue.b;
      player.play().catch(() => say(msg,'This clip could not be played.',true));
    },true);
    const markStart = button('Start here',() => mark(true),true);
    const markEnd = button('End here',() => mark(false),true);
    const keep = button('Apply edit',() => {
      if (apply()) say(msg,'Saved this change in the cue list.');
    });
    const divide = field('cue-break','Start the second caption with',{
      type:'select','data-skip':true
    });
    const when = field('cue-time','Split time in seconds',{
      type:'number',min:0,max:7200,step:.001,'data-skip':true
    });
    const atPlayer = button('Use playhead',() => {
      player.pause();
      when.value = format(Math.round(player.currentTime * 1000));
      when.focus();
    },true);
    const split = button('Split caption',() => restructure(true));
    const join = button('Merge with next',() => restructure(false),true);
    const undo = button('Undo split or merge',() => {
      if (!previous || pending) return;
      player.pause();
      show(previous.rows,previous.index);
      choose.focus();
      say(msg,'Restored the previous captions and timings.');
    },true);
    let previous = null;
    const edit = el('div',{class:'stack',hidden:true},choose.group,text.group,row(start.group,end.group),
      actions(keep,play,markStart,markEnd),
      hint('Pause the clip and mark a boundary at the playhead. Applying a change also moves the adjoining boundary if the two times matched.'),
      el('details',{},el('summary',{text:'Split or merge captions'}),
        el('div',{class:'stack'},
          hint('Choose a word and a time inside this caption. Start with the midpoint or enter seconds to the nearest millisecond. Maximum 300 captions.'),
          row(divide.group,when.group),actions(atPlayer,split),
          hint('Only captions that touch can merge. Undo is available until your next edit.'),
          actions(join,undo))));
    const srt = button('Save SRT',() => save(false));
    const vtt = button('Save WebVTT',() => save(true),true);
    panel('Adjust and export',load.group,edit,el('details',{},el('summary',{text:'Edit the full cue list'}),sheet.group),
      msg,actions(srt,vtt),hint('Project files include the text and timings. Select the clip again when reopening.'));
    let url, cues = [], endAt = null, seq = 0, track, loading = false, pending = false, selectedCue = 0;
    const format = t => (t / 1000).toFixed(3);
    function limit() {
      if (!duration.checkValidity()) throw Error('Enter a clip length between 0.001 and 7,200 seconds.');
      return Math.round(+duration.value * 1000);
    }
    function updateLive() {
      if (!url) { live.textContent = ''; return; }
      const t = Math.round(player.currentTime * 1000);
      if (endAt != null && t >= endAt) { player.pause(); endAt = null; }
      const cue = cues.find(c => c.a <= t && t < c.b);
      live.textContent = stamp(t) + (cue ? '   ' + cue.text : '');
    }
    function syncTrack() {
      if (track) {
        while (track.cues?.length) track.removeCue(track.cues[0]);
        for (const c of cues) track.addCue(new VTTCue(c.a / 1000,c.b / 1000,c.text.replaceAll('&','&amp;')));
      }
      updateLive();
    }
    function controls() {
      forget.hidden = !url;
      play.disabled = markStart.disabled = markEnd.disabled = atPlayer.disabled = !url || loading;
      undo.disabled = !previous || loading;
      split.disabled = loading || !divide.value || cues.length >= 300;
      split.title = cues.length >= 300 ? 'The cue list is full. Merge captions before splitting.' : '';
      join.disabled = loading || selectedCue + 1 >= cues.length;
      edit.hidden = !cues.length;
      srt.disabled = vtt.disabled = !cues.length || loading;
    }
    function detach() {
      player.onloadedmetadata = player.onerror = null;
      player.pause();
      endAt = null;
      player.removeAttribute('src');
      player.load();
      if (url) URL.revokeObjectURL(url);
      url = null;
      media.value = '';
      duration.readOnly = loading = false;
      player.hidden = true;
      live.textContent = '';
      say(mediaMsg,'');
      controls();
    }
    function attach(file, name) {
      if (!file.size || file.size > 256 * MiB) return say(mediaMsg,'Use a nonempty audio or video file up to 256 MiB.',true);
      detach();
      loading = duration.readOnly = true;
      url = URL.createObjectURL(file);
      controls();
      say(mediaMsg,'Checking this clip…');
      player.onerror = () => {
        detach();
        say(mediaMsg,'This clip could not be opened. Choose another format or type its length.',true);
      };
      player.onloadedmetadata = () => {
        const ms = Math.round(player.duration * 1000);
        if (!Number.isFinite(ms) || ms < 1 || ms > 7200000) {
          detach();
          say(mediaMsg,'Use a clip with a known length of up to two hours, or enter the length manually.',true);
          return;
        }
        loading = false;
        duration.value = String(ms / 1000);
        player.hidden = false;
        say(mediaMsg,name + ' · ' + format(ms) + ' seconds');
        check();
      };
      player.src = url;
      player.load();
    }
    if (window.VTTCue && player.addTextTrack) {
      track = player.addTextTrack('captions','Your captions');
      track.mode = 'showing';
    }
    player.addEventListener('timeupdate',updateLive);
    player.addEventListener('pause',() => {endAt = null;});
    media.addEventListener('change',() => {
      const file = media.files[0];
      media.value = '';
      if (file) attach(file,file.name);
    });
    function pick(i) {
      pending = false;
      if (!cues.length) return;
      const c = cues[i];
      selectedCue = i;
      choose.value = String(i);
      start.value = format(c.a);
      end.value = format(c.b);
      text.value = c.text;
      splitChoices();
      when.value = format(Math.floor((c.a + c.b) / 2));
      controls();
    }
    function splitChoices() {
      const words = [...text.value.trim().matchAll(/\S+/gu)].slice(1);
      divide.replaceChildren(...words.map(({index}, i) =>
        new Option((i + 2) + ' · ' + text.value.trim().slice(index, index + 48),String(index))));
      if (words.length) divide.selectedIndex = Math.floor((words.length - 1) / 2);
      else divide.add(new Option('Enter at least two words',''));
      divide.disabled = !words.length;
    }
    function show(rows, selected = 0, rewrite = true) {
      previous = null;
      cues = rows;
      choose.replaceChildren(...rows.map((c,i) => el('option',{value:i,text:(i + 1) + '  ·  ' + stamp(c.a) + '  ·  ' + c.text.slice(0,40)})));
      if (rewrite) sheet.value = subtitleText(rows);
      pick(Math.min(rows.length - 1,selected));
      controls();
      syncTrack();
      say(msg,rows.length ? rows.length + (rows.length === 1 ? ' caption ready.' : ' captions ready.') : 'Make timings or open subtitles to start.');
    }
    function check() {
      try { show(sheet.value.trim() ? schedule(parseSheet(sheet.value),limit()) : [], +choose.value, false); }
      catch (err) { show([],0,false); say(msg,err.message,true); }
    }
    function build() {
      try {
        const ms = limit();
        const lines = draft.value.split('\n').filter(s => s.trim()).map(wording);
        const units = lines.map(s => timing.value === 'words' ? s.split(/\s+/).length : 1);
        const total = units.reduce((a,b) => a + b,0);
        let n = 0;
        const part = () => Math.round(ms * n / total);
        const list = lines.map((text,i) => {
          const a = part();
          n += units[i];
          return {a, b:part(), text};
        });
        show(schedule(list,ms));
        say(draftMsg,'Timings ready. Check the cue list below.');
      } catch (err) { say(draftMsg,err.message,true); }
    }
    function mark(first) {
      player.pause();
      (first ? start : end).value = format(Math.round(player.currentTime * 1000));
      previous = null;
      controls();
      pending = true;
      say(msg,'Boundary selected. Apply the edit to keep it.');
    }
    // Validate edits on a copy. Failed operations leave the sheet and draft intact.
    function editedRows() {
      if (!start.checkValidity() || !end.checkValidity()) throw Error('Enter start and end times to the nearest millisecond.');
      const i = selectedCue;
      const list = cues.map(c => ({...c}));
      const a = Math.round(+start.value * 1000), b = Math.round(+end.value * 1000);
      if (i && list[i - 1].b === list[i].a) list[i - 1].b = a;
      if (i + 1 < list.length && list[i + 1].a === list[i].b) list[i + 1].a = b;
      list[i] = {a,b,text:wording(text.value)};
      return schedule(list,limit());
    }
    function restructure(dividing) {
      try {
        const i = selectedCue, before = editedRows(), list = before.slice();
        const {a,b,text:line} = before[i];
        if (dividing) {
          const cut = +divide.value, ms = Math.round(+when.value * 1000);
          if (!cut || !when.value || !when.checkValidity() || ms <= a || ms >= b)
            throw Error('Choose a word and a split time strictly inside the caption.');
          list.splice(i,1,{a,b:ms,text:wording(line.slice(0,cut))},
            {a:ms,b,text:wording(line.slice(cut))});
        } else {
          const next = before[i + 1];
          if (!next || next.a !== b) throw Error('These captions have a gap. Adjust their times before merging.');
          list.splice(i,2,{a,b:next.b,text:wording(line + ' ' + next.text)});
        }
        schedule(list,limit());
        player.pause();
        show(list,dividing ? i + 1 : i);
        previous = {rows:before,index:i};
        controls();
        choose.focus();
        say(msg,(dividing ? 'Split caption. ' : 'Merged captions. ') + list.length + ' in the cue list.');
      } catch (err) { say(msg,err.message,true); }
    }
    function apply() {
      if (!pending) return cues.length > 0;
      try {
        show(editedRows(),selectedCue);
        return true;
      } catch (err) { say(msg,err.message,true); return false; }
    }
    function save(isVtt) {
      if (!apply()) return;
      ui.download(isVtt ? 'captions.vtt' : 'captions.srt', subtitleText(cues,isVtt),
        isVtt ? 'text/vtt;charset=utf-8' : 'application/x-subrip;charset=utf-8');
    }
    for (const input of [text,start,end]) input.addEventListener('input',() => {
      previous = null;
      if (input === text) splitChoices();
      controls();
      pending = true;
      say(msg,'Apply this edit or choose another cue to keep it.');
    });
    choose.addEventListener('change',() => {
      const next = +choose.value;
      choose.value = String(selectedCue);
      if (!apply()) return;
      pick(next);
      say(msg,'Editing caption ' + (next + 1) + '.');
    });
    const projectButton = document.getElementById('save-project');
    function beforeSave(e) {
      if (pending && !apply()) {
        e.stopImmediatePropagation();
        msg.scrollIntoView({block:'center'});
      }
    }
    projectButton.addEventListener('click',beforeSave,true);
    duration.addEventListener('input',check);
    sheet.addEventListener('input',check);
    load.addEventListener('change',async () => {
      const file = load.files[0];
      load.value = '';
      if (!file) return;
      const own = ++seq;
      try {
        if (file.size > 128 * 1024) throw Error('Choose subtitles up to 128 KiB.');
        const source = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
        if (!ui.alive() || own !== seq) return;
        const list = schedule(parseSheet(source),url ? limit() : 7200000);
        if (!url) duration.value = format(list.at(-1).b);
        draft.value = list.map(c => c.text).join('\n');
        show(list);
        say(draftMsg,'Loaded the words from your subtitles.');
      } catch (err) { if (ui.alive() && own === seq) say(msg,err.message,true); }
    });
    ui.onRestore(() => {seq++; detach(); check();});
    ui.cleanup(() => {
      seq++;
      projectButton.removeEventListener('click',beforeSave,true);
      detach();
    });
    controls();
  }

  Darby.add({
    id:'captions',name:'Captions',category:'Video',icon:'message',
    description:'Time your own words to a clip, adjust each caption and download SRT or WebVTT files.',
    keywords:'subtitle captions timecode audio transcript video text srt vtt',
    mount:captions
  });

  Darby.add({
    id:'picture-show',name:'Picture Show',category:'Video',icon:'picture',
    description:'Arrange photos, add an optional soundtrack and save a slideshow movie.',
    keywords:'pictures images album montage photo audio video slideshow music film',
    mount(ui) { editor(ui,false); }
  });
  Darby.add({
    id:'flyover-video',name:'Flyover Video',category:'Video',icon:'map',
    description:'Animate waypoints or a GeoJSON route on a schematic grid and save a video.',
    keywords:'flight movie map coordinates replay route animation line travel GeoJSON',
    mount(ui) { editor(ui,true); }
  });
})();
