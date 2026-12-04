let activePort = null;
let activeReader = null;
let generation = 0;
let lineBuffer = '';
let lastMotion = { speed: 0, heading: null };
let lastGgaFixAt = 0;
let lastDataNoticeAt = 0;
let lastDataAt = 0;
let lastNmeaNoticeAt=0;
let pendingNmeaCount=0;
let commandQueue=Promise.resolve();

function coordinate(value, hemisphere, degreeDigits) {
  const raw = String(value || '').trim();
  if (!raw || raw.length <= degreeDigits) return null;
  const degrees = Number(raw.slice(0, degreeDigits));
  const minutes = Number(raw.slice(degreeDigits));
  if (!Number.isFinite(degrees) || !Number.isFinite(minutes)) return null;
  let result = degrees + minutes / 60;
  const hemi = String(hemisphere || '').toUpperCase();
  if (hemi === 'S' || hemi === 'W') result *= -1;
  return Number.isFinite(result) ? result : null;
}

function checksumValid(sentence) {
  const line = String(sentence || '').trim();
  if (!line.startsWith('$') || !line.includes('*')) return true;
  const star = line.lastIndexOf('*');
  const expected = Number.parseInt(line.slice(star + 1, star + 3), 16);
  if (!/^[0-9a-f]{2}$/i.test(line.slice(star + 1)) || !Number.isFinite(expected)) return false;
  let checksum = 0;
  for (let index = 1; index < star; index += 1) checksum ^= line.charCodeAt(index);
  return checksum === expected;
}

function estimatedAccuracy(hdop, fixQuality) {
  const dilution = Number(hdop);
  const quality = Number(fixQuality);
  if (!Number.isFinite(dilution) || dilution <= 0) return quality >= 4 ? 3 : 15;
  const multiplier = quality >= 4 ? 1.5 : quality === 2 ? 3 : 5;
  return Math.max(2, Math.min(1000, dilution * multiplier));
}

function handleSentence(sentence) {
  const line = String(sentence || '').trim();
  if (!/^\$[A-Z]{2}(GGA|RMC|GSA|GSV|GLL|VTG|ZDA|GNS),/.test(line) || !/^[\x20-\x7e]+$/.test(line) || line.split(',').length<5 || !checksumValid(line)) return;
  pendingNmeaCount++;
  if(!lastNmeaNoticeAt||pendingNmeaCount>=2||Date.now()-lastNmeaNoticeAt>3000){lastNmeaNoticeAt=Date.now();self.postMessage({type:'nmea',at:lastNmeaNoticeAt,count:pendingNmeaCount});pendingNmeaCount=0;}
  const fields = line.replace(/\*[0-9A-F]{2}$/i, '').split(',');
  const type = String(fields[0] || '').slice(-3).toUpperCase();

  if (type === 'RMC') {
    if (String(fields[2] || '').toUpperCase() !== 'A') return;
    const speedKnots = Number(fields[7]);
    const course = Number(fields[8]);
    const speedMph = Number.isFinite(speedKnots) ? speedKnots * 1.150779 : 0;
    lastMotion = {
      speed: speedMph >= 5 ? speedMph : 0,
      heading: Number.isFinite(course) ? course : null,
    };
    // Some USB antennas expose valid RMC coordinates without GGA sentences.
    // Use those only when a full-quality GGA fix is not arriving.
    if (Date.now() - lastGgaFixAt > 5000) {
      const latitude = coordinate(fields[3], fields[4], 2);
      const longitude = coordinate(fields[5], fields[6], 3);
      if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
        self.postMessage({ type: 'fix', fix: { latitude, longitude, accuracy: 100,
          speed: lastMotion.speed, heading: lastMotion.heading,
          timestamp: Date.now(), source: 'external_serial' }, satellites: null, hdop: null });
      }
    }
    return;
  }

  if (type !== 'GGA') return;
  const fixQuality = Number(fields[6]);
  if (!Number.isFinite(fixQuality) || fixQuality <= 0) return;
  const latitude = coordinate(fields[2], fields[3], 2);
  const longitude = coordinate(fields[4], fields[5], 3);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
  const satellites = Number(fields[7]);
  const hdop = Number(fields[8]);
  const accuracy = estimatedAccuracy(hdop, fixQuality);
  const now = Date.now();
  lastGgaFixAt = now;

  self.postMessage({
    type: 'fix',
    fix: {
      latitude,
      longitude,
      accuracy,
      heading: lastMotion.heading,
      speed: lastMotion.speed,
      timestamp: now,
      source: 'external_serial',
    },
    satellites: Number.isFinite(satellites) ? satellites : null,
    hdop: Number.isFinite(hdop) ? hdop : null,
  });
}

async function stopPort() {
  generation += 1;
  const reader = activeReader;
  activeReader = null;
  if (reader) {
    try { await reader.cancel(); } catch (_) {}
    try { reader.releaseLock(); } catch (_) {}
  }
  const port = activePort;
  activePort = null;
  if (port?.readable || port?.writable) {
    try { await port.close(); } catch (_) {}
  }
  lineBuffer = '';
  lastGgaFixAt=0;lastMotion={speed:0,heading:null};
}

function portMatches(port, selector = {}) {
  if (!port) return false;
  const info = port.getInfo?.() || {};
  const hasVendor = selector.usbVendorId !== null && selector.usbVendorId !== undefined && Number.isFinite(Number(selector.usbVendorId));
  const hasProduct = selector.usbProductId !== null && selector.usbProductId !== undefined && Number.isFinite(Number(selector.usbProductId));
  if (!hasVendor && !hasProduct) return false;
  if (hasVendor && Number(info.usbVendorId) !== Number(selector.usbVendorId)) return false;
  if (hasProduct && Number(info.usbProductId) !== Number(selector.usbProductId)) return false;
  return true;
}

async function selectGrantedPort(selector = {}) {
  if (!self.navigator?.serial?.getPorts) return null;
  const ports = await self.navigator.serial.getPorts();
  if (!ports?.length) return null;
  const hasIdentity = (selector.usbVendorId !== null && selector.usbVendorId !== undefined)
    || (selector.usbProductId !== null && selector.usbProductId !== undefined);
  if (!hasIdentity) return ports.length === 1 ? ports[0] : null;
  const matches = ports.filter(port => portMatches(port, selector));
  return matches.length === 1 ? matches[0] : null;
}

const recoverableSerialError = error => /framing|parity|buffer.?overrun|break.?error/i.test(String(error?.name || '')+' '+String(error?.message || ''));
async function readLoop(port, localGeneration) {
  const decoder = new TextDecoder();
  let recentErrors=0;
  let windowStart=Date.now();
  try {
    // Chromium replaces port.readable after nonfatal framing/parity errors.
    // Re-acquire a reader on the new stream instead of dropping the COM port.
    while (activePort === port && localGeneration === generation && port.readable) {
      const reader = port.readable.getReader();
      activeReader = reader;
      let recoverable=false;
      try {
        while (activePort === port && localGeneration === generation) {
          const { value, done } = await reader.read();
          if (done) break;
          if(value?.byteLength)lastDataAt=Date.now();
          if (value?.byteLength && Date.now() - lastDataNoticeAt > 5000) {
            lastDataNoticeAt = Date.now();
            self.postMessage({ type: 'data', at:lastDataAt });
          }
          // Garbage bytes must not reset the framing-error counter.
          lineBuffer += decoder.decode(value, { stream: true });
          const lines = lineBuffer.split(/\r\n|\n|\r/);
          lineBuffer = (lines.pop() || '').slice(-4096);
          lines.forEach(handleSentence);
        }
      } catch(error) {
        if (!(activePort === port && localGeneration === generation) || !port.readable || !recoverableSerialError(error)) throw error;
        recoverable=true;
        lineBuffer='';
        const now=Date.now();
        if(now-windowStart>30000){recentErrors=0;windowStart=now;}
        recentErrors++;
        if(recentErrors===3 || recentErrors===8){
          self.postMessage({ type:'read_warning', code:'SERIAL_FRAMING',
            message:'GPS serial framing errors detected; checking the saved receiver.' });
        }
        // Avoid hammering a damaged or mismatched serial stream.
        await new Promise(resolve=>setTimeout(resolve,Math.min(2000,150*recentErrors)));
      } finally {
        try { reader.releaseLock(); } catch (_) {}
        if (activeReader === reader) activeReader = null;
      }
      if (!recoverable) break;
    }
  } catch (error) {
    if (activePort === port && localGeneration === generation) {
      self.postMessage({ type:'status', connected:false,
        error: error?.message || 'External GPS receiver disconnected.' });
    }
  }
  if(activePort===port && localGeneration===generation){
    self.postMessage({type:'status',connected:false,error:'GPS serial stream disconnected. Automatic reconnect will retry the approved antenna.'});
  }
}

async function startPort({ baudRate = 9600, selector = {} } = {}) {
  await stopPort();
  // Windows can keep a COM handle busy after cancel/close, especially for
  // USB-to-serial GNSS receivers. Give the driver a real release window.
  await new Promise(resolve => setTimeout(resolve, 350));
  if (!self.navigator?.serial) {
    self.postMessage({ type: 'status', connected: false, error: 'Web Serial is not available in this background worker.' });
    return;
  }
  const port = await selectGrantedPort(selector);
  if (!port) {
    self.postMessage({ type: 'status', connected: false, portGranted: false, error: 'No approved GPS/COM port is available.' });
    return;
  }
  const baud = [4800, 9600, 38400, 115200].includes(Number(baudRate)) ? Number(baudRate) : 9600;
  let lastError = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      await port.open({ baudRate: baud, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' });
      activePort = port;
      lastDataAt=0;lastDataNoticeAt=0;lastNmeaNoticeAt=0;pendingNmeaCount=0;
      const localGeneration = ++generation;
      self.postMessage({ type: 'status', connected: true, portGranted: true, baudRate: baud, error: '', backgroundReader: true });
      void readLoop(port, localGeneration);
      return;
    } catch (error) {
      lastError = error;
      const message = String(error?.message || error || '');
      if (!/failed to open serial port|invalidstate|networkerror|busy|in use|already open/i.test(message) || attempt === 5) break;
      try { if (port?.readable || port?.writable) await port.close(); } catch (_) {}
      const waits = [300, 500, 800, 1200, 1800, 2200];
      await new Promise(resolve => setTimeout(resolve, waits[attempt] || 1200));
    }
  }
  self.postMessage({ type: 'status', connected: false, portGranted: true, error: lastError?.message || 'Unable to open the approved GPS/COM port.' });
}

self.onmessage = event => {
  const data = event.data || {};
  if(data.type==='health'){
    self.postMessage({type:'health',probeId:data.probeId,connected:!!activePort&&!!activePort.readable,lastDataAt});
    return;
  }
  // Commands must not overlap an in-progress port.open()/driver retry.
  if(data.type==='start'||data.type==='stop'){
    commandQueue=commandQueue.catch(()=>{}).then(async()=>{
      if(data.type==='start')await startPort(data);
      else {await stopPort();self.postMessage({type:'status',connected:false,stopped:true,error:''});}
    }).catch(error=>self.postMessage({type:'status',connected:false,error:error?.message||'GPS receiver operation failed.'}));
  }
};
