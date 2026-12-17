/* Frame-by-frame VP8 + optional stereo Opus for the two local movie editors.
   The WebM writer only accepts encoded chunks from this page's own encoders.
   Container times are milliseconds. WebCodecs timestamps are microseconds. */
(() => {
  'use strict';
  const fps = 12, limit = 64 * 1024 * 1024;
  const bytes = (...values) => Uint8Array.from(values);
  const string = value => new TextEncoder().encode(value);
  function uint(value, width=1) {
    while (value >= 256 ** width) width++;
    const result = new Uint8Array(width);
    for (let i=width-1;i>=0;i--) {
      result[i]=value % 256;
      value=Math.floor(value/256);
    }
    return result;
  }
  function double(value) {
    const buffer = new ArrayBuffer(8);
    new DataView(buffer).setFloat64(0,value);
    return new Uint8Array(buffer);
  }
  function combine(parts) {
    const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));
    let offset=0;
    for (const p of parts) {out.set(p,offset);offset+=p.length;}
    return out;
  }
  function header(id,size) {
    let width=1;
    while (size>=128**width-1) width++;
    return combine([uint(id),uint(size+128**width,width)]);
  }
  function element(id,...values) {
    const payload=values.map(v=>typeof v==='number'?uint(v):typeof v==='string'?string(v):v);
    return combine([header(id,payload.reduce((n,v)=>n+v.length,0)),...payload]);
  }
  function wrap(width,height,duration,packets,opus) {
    const e=element;
    const ebml=e(0x1a45dfa3,e(0x4286,1),e(0x42f7,1),e(0x42f2,4),e(0x42f3,8),
      e(0x4282,'webm'),e(0x4287,4),e(0x4285,2));
    const info=e(0x1549a966,e(0x2ad7b1,1000000),e(0x4d80,'Darby Tools'),e(0x5741,'Darby Tools'),
      e(0x4489,double(duration*1000)));
    const video=e(0xae,e(0xd7,1),e(0x73c5,1),e(0x83,1),e(0x9c,0),e(0x86,'V_VP8'),
      e(0x23e383,Math.round(1e9/fps)),e(0xe0,e(0xb0,width),e(0xba,height)));
    const tracks=[video];
    if(opus) {
      const delay=Math.round((opus[10]+256*opus[11])*1e9/48000);
      tracks.push(e(0xae,e(0xd7,2),e(0x73c5,2),e(0x83,2),e(0x9c,0),e(0x86,'A_OPUS'),
        e(0x63a2,opus),e(0x56aa,delay),e(0x56bb,80000000),e(0xe1,e(0xb5,double(48000)),e(0x9f,2))));
    }
    const body=[info,e(0x1654ae6b,...tracks)];
    const cues=[];
    let offset=body[0].length+body[1].length;
    // One independently seekable cluster per second, always starting with a video keyframe.
    packets.sort((a,b)=>a.ms-b.ms||a.track-b.track);
    let at=0;
    for(let second=0;second<duration;second++) {
      const base=1000*second;
      const blocks=[e(0xe7,base)];
      while(at<packets.length && packets[at].ms<base+1000) {
        const p=packets[at++];
        blocks.push(e(0xa3,bytes(128+p.track),uint(p.ms-base,2),bytes(p.key?128:0),p.data));
      }
      const cluster=e(0x1f43b675,...blocks);
      cues.push(e(0xbb,e(0xb3,base),e(0xb7,e(0xf7,1),e(0xf1,offset))));
      body.push(cluster);
      offset+=cluster.length;
    }
    body.push(e(0x1c53bb6b,...cues));
    const size=body.reduce((n,v)=>n+v.length,0);
    const file=new Blob([ebml,header(0x18538067,size),...body],{type:'video/webm'});
    if(file.size>limit) throw Error('The video exceeds 64 MiB. Choose a shorter duration.');
    return file;
  }

  async function soundtrack(file,signal) {
    const probe=document.createElement('audio'), url=URL.createObjectURL(file);
    try {
      await new Promise((resolve,reject)=>{
        probe.onloadedmetadata=resolve;
        probe.onerror=()=>reject(Error('Choose a decodable audio file or remove the soundtrack.'));
        signal.addEventListener('abort',()=>reject(Error('Stopped.')),{once:true});
        probe.preload='metadata';probe.src=url;
      });
      // Keep long files on the streaming path.
      if(!Number.isFinite(probe.duration)||probe.duration>180) return null;
    } finally {
      probe.removeAttribute('src');probe.load();URL.revokeObjectURL(url);
    }
    const context=new OfflineAudioContext(2,1,48000);
    const input=await context.decodeAudioData(await file.arrayBuffer());
    if(input.numberOfChannels>2 || input.duration>180) return null;
    return input;
  }

  // Return false to select the browser's streaming recorder on unsupported devices.
  async function render(canvas,clip,paint,progress,signal) {
    const {width,height}=canvas;
    const video={codec:'vp8',width,height,bitrate:width*height<300000?850000:2400000,framerate:fps,latencyMode:'realtime'};
    const audio={codec:'opus',sampleRate:48000,numberOfChannels:2,bitrate:128000};
    if (!window.VideoEncoder || !window.VideoFrame || !await VideoEncoder.isConfigSupported(video).then(x=>x.supported).catch(()=>false)) return false;
    if (clip.sound && (!window.OfflineAudioContext || !window.AudioEncoder || !window.AudioData ||
        !await AudioEncoder.isConfigSupported(audio).then(x=>x.supported).catch(()=>false))) return false;
    const packets=[];
    let size=0,failure,opus,encoder,audioStart;
    const check=()=>{
      if(signal.aborted) throw Error('Stopped.');
      if(failure) throw failure;
    };
    function capture(track) {
      return {error:e=>{failure=e;},output:(chunk,metadata)=>{
        if(signal.aborted||failure) return;
        size+=chunk.byteLength;
        if(size>limit){failure=Error('Video exceeds 64 MiB. Try Compact or a shorter duration.');return;}
        const data=new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        if(track===2 && metadata?.decoderConfig?.description) opus=new Uint8Array(metadata.decoderConfig.description);
        // Opus encoders can report a negative first timestamp for codec delay.
        if(track===2 && audioStart===undefined) audioStart=chunk.timestamp;
        const ms=Math.round((chunk.timestamp-(track===2?audioStart:0))/1000);
        if(ms<clip.duration*1000) packets.push({track,ms,key:chunk.type==='key',data});
      }};
    }
    const release=()=>{if(encoder && encoder.state!=='closed') encoder.close();};
    signal.addEventListener('abort',release,{once:true});
    try {
      check();
      if(clip.sound) {
        const input=await soundtrack(clip.sound,signal);
        if(!input) return false;
        check();
        encoder=new AudioEncoder(capture(2));
        encoder.configure(audio);
        const l=input.getChannelData(0),r=input.numberOfChannels===1?l:input.getChannelData(1);
        const pcm=new Float32Array(1920);
        for(let n=0;n<clip.duration*48000;n+=960) {
          pcm.fill(0);
          pcm.set(l.subarray(n,n+960));
          pcm.set(r.subarray(n,n+960),960);
          const frame=new AudioData({format:'f32-planar',sampleRate:48000,numberOfFrames:960,
            numberOfChannels:2,timestamp:Math.round(n*1e6/48000),data:pcm});
          try {encoder.encode(frame);} finally {frame.close();}
          while(encoder.encodeQueueSize>=32) {await new Promise(res=>setTimeout(res,4));check();}
        }
        await encoder.flush();check();release();
        if(!opus || opus.length<19 || !packets.length) return false;
        if(packets.at(-1).ms<clip.duration*1000-60) throw Error('Could not encode the complete soundtrack.');
      }
      encoder=new VideoEncoder(capture(1));
      encoder.configure(video);
      const frames=Math.round(clip.duration*fps);
      for(let i=0;i<frames;i++) {
        check();
        const t=i/(frames-1);
        paint(t);
        const frame=new VideoFrame(canvas,{timestamp:Math.round(i*1e6/fps),duration:Math.round(1e6/fps)});
        try {encoder.encode(frame,{keyFrame:i%fps===0});} finally {frame.close();}
        progress(t);
        if((i+1)%4===0 || encoder.encodeQueueSize>=3) {
          await encoder.flush();
          await new Promise(res=>setTimeout(res,0));
        }
      }
      await encoder.flush();check();
      const output=packets.filter(p=>p.track===1);
      if(output.length!==frames || output.some((p,i)=>p.ms!==Math.round(1000*i/fps) || (i%fps===0&&!p.key)))
        throw Error('The encoder missed a frame. Try Compact video size.');
      return wrap(width,height,clip.duration,packets,opus);
    } finally {
      signal.removeEventListener('abort',release);
      release();
    }
  }
  window.DarbyFilm=Object.freeze({render});
})();
