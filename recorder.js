window.LiveRecorder = (function () {
  const G = 9.80665;

  const state = {
    isRecording: false,
    isCalibrating: false,
    calibrated: false,
    gravityVec: [0, 0, G],
    fwdAxis: [0, 0, -1],
    latAxis: [1, 0, 0],
    watchId: null,
    motionHandler: null,
    wakeLock: null,
    startTimeMs: 0,
    lastRecordMs: 0,
    lastUiMs: 0,
    points: [],
    latestGps: null,
    prevGps: null,
    imuCount: 0,
    lastImuG: { ax: 0, ay: 0 }
  };

  function vecNorm(v) {
    return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  }

  function vecDot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function vecCross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function vecNormalize(v) {
    const n = vecNorm(v);
    return n > 1e-6 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 1];
  }

  function computeMountAxes(gVec) {
    const uG = vecNormalize(gVec);
    // If phone is mostly flat (screen facing sky), forward is +Y; if upright in mount, forward is -Z
    const rawFwd = Math.abs(uG[2]) > 0.72 ? [0, 1, 0] : [0, 0, -1];
    // Project rawFwd onto horizontal plane orthogonal to gravity uG
    const dot = vecDot(rawFwd, uG);
    const fwdProj = [
      rawFwd[0] - dot * uG[0],
      rawFwd[1] - dot * uG[1],
      rawFwd[2] - dot * uG[2]
    ];
    const fwdAxis = vecNormalize(fwdProj);
    const latAxis = vecNormalize(vecCross(uG, fwdAxis));
    return { fwdAxis, latAxis };
  }

  function extractLinearAccel(e) {
    const acc = e.acceleration;
    const accG = e.accelerationIncludingGravity;
    let lin = null;
    if (acc && acc.x !== null && acc.y !== null && acc.z !== null) {
      lin = [acc.x, acc.y, acc.z];
    } else if (accG && accG.x !== null && accG.y !== null && accG.z !== null) {
      lin = [
        accG.x - state.gravityVec[0],
        accG.y - state.gravityVec[1],
        accG.z - state.gravityVec[2]
      ];
    }
    if (!lin) return { axMs2: 0, ayMs2: 0 };
    const axMs2 = vecDot(lin, state.fwdAxis);
    const ayMs2 = vecDot(lin, state.latAxis);
    return { axMs2, ayMs2 };
  }

  async function requestPermissions() {
    const isSecure = window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    const gpsSupported = 'geolocation' in navigator;
    let imuSupported = 'DeviceMotionEvent' in window;

    if (!gpsSupported) {
      return { ok: false, gpsSupported: false, imuSupported, message: '此瀏覽器不支援 GPS 定位功能。' };
    }

    if (imuSupported && typeof DeviceMotionEvent.requestPermission === 'function') {
      try {
        const res = await DeviceMotionEvent.requestPermission();
        imuSupported = res === 'granted';
      } catch (err) {
        imuSupported = false;
      }
    }

    let message = '感測器已就緒';
    if (!isSecure) {
      message = '警告：目前非 HTTPS 安全連線，手機瀏覽器可能封鎖 GPS 或 IMU 權限。';
    } else if (!imuSupported) {
      message = '已取得 GPS 權限（目前裝置或權限未啟用 IMU，將僅以 GPS 錄製）。';
    }
    return { ok: true, gpsSupported, imuSupported, isSecure, message };
  }

  function calibrate(durationMs = 2500) {
    return new Promise((resolve) => {
      if (state.isCalibrating) return resolve({ ok: false, message: '校正進行中' });
      state.isCalibrating = true;
      const samples = [];

      const onMotion = (e) => {
        const ag = e.accelerationIncludingGravity;
        if (ag && ag.x !== null && ag.y !== null && ag.z !== null) {
          samples.push([ag.x, ag.y, ag.z]);
        }
      };

      window.addEventListener('devicemotion', onMotion);
      setTimeout(() => {
        window.removeEventListener('devicemotion', onMotion);
        state.isCalibrating = false;
        if (samples.length >= 5) {
          const sum = [0, 0, 0];
          for (let i = 0; i < samples.length; i++) {
            sum[0] += samples[i][0];
            sum[1] += samples[i][1];
            sum[2] += samples[i][2];
          }
          const meanG = [sum[0] / samples.length, sum[1] / samples.length, sum[2] / samples.length];
          state.gravityVec = meanG;
          const axes = computeMountAxes(meanG);
          state.fwdAxis = axes.fwdAxis;
          state.latAxis = axes.latAxis;
          state.calibrated = true;
          resolve({
            ok: true,
            sampleCount: samples.length,
            message: `靜止歸零校正完成（取樣 ${samples.length} 點）`
          });
        } else {
          state.calibrated = false;
          resolve({
            ok: false,
            sampleCount: samples.length,
            message: '未收到 IMU 感測器訊號（桌面電腦或未授權裝置常見），仍可進行 GPS 錄製。'
          });
        }
      }, durationMs);
    });
  }

  function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = Math.PI / 180;
    const dLat = (lat2 - lat1) * toRad;
    const dLon = (lon2 - lon1) * toRad;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function calcBearing(lat1, lon1, lat2, lon2) {
    const toRad = Math.PI / 180;
    const y = Math.sin((lon2 - lon1) * toRad) * Math.cos(lat2 * toRad);
    const x =
      Math.cos(lat1 * toRad) * Math.sin(lat2 * toRad) -
      Math.sin(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.cos((lon2 - lon1) * toRad);
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  }

  async function startRecording(onStatus) {
    if (state.isRecording) return;
    state.isRecording = true;
    state.points = [];
    state.latestGps = null;
    state.prevGps = null;
    state.imuCount = 0;
    state.startTimeMs = performance.now();
    state.lastRecordMs = 0;
    state.lastUiMs = 0;
    state.lastImuG = { ax: 0, ay: 0 };

    if ('wakeLock' in navigator) {
      try {
        state.wakeLock = await navigator.wakeLock.request('screen');
      } catch (_) {
        state.wakeLock = null;
      }
    }

    const emitStatus = (msg) => {
      if (typeof onStatus !== 'function') return;
      const elapsedSec = (performance.now() - state.startTimeMs) / 1000;
      const hz = elapsedSec > 0.5 ? state.points.length / elapsedSec : 0;
      onStatus({
        isRecording: state.isRecording,
        gpsLocked: Boolean(state.latestGps),
        gpsAccuracyM: state.latestGps ? state.latestGps.accuracy : null,
        speedKmh: state.latestGps ? state.latestGps.speedKmh : 0,
        axG: state.lastImuG.ax,
        ayG: state.lastImuG.ay,
        pointCount: state.points.length,
        elapsedSec,
        sampleRateHz: Math.round(hz),
        message: msg || null
      });
    };

    if ('geolocation' in navigator) {
      state.watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const c = pos.coords;
          const nowMs = pos.timestamp || Date.now();
          let speedKmh = c.speed !== null && !isNaN(c.speed) ? Math.max(0, c.speed * 3.6) : null;
          let course = c.heading !== null && !isNaN(c.heading) ? c.heading : null;

          if (state.prevGps) {
            const dt = Math.max(0.2, (nowMs - state.prevGps.ts) / 1000);
            const dist = haversine(state.prevGps.lat, state.prevGps.lon, c.latitude, c.longitude);
            if (speedKmh === null) speedKmh = (dist / dt) * 3.6;
            if (course === null) course = dist > 1.0 ? calcBearing(state.prevGps.lat, state.prevGps.lon, c.latitude, c.longitude) : state.prevGps.course;
          }
          if (speedKmh === null) speedKmh = 0;
          if (course === null) course = 0;

          const gpsObj = {
            lat: c.latitude,
            lon: c.longitude,
            ele: c.altitude !== null && !isNaN(c.altitude) ? c.altitude : 0,
            speedKmh,
            course,
            accuracy: c.accuracy || 0,
            ts: nowMs
          };
          state.prevGps = state.latestGps || gpsObj;
          state.latestGps = gpsObj;
          emitStatus();
        },
        (err) => {
          emitStatus(`GPS 錯誤：${err.message}`);
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
      );
    }

    // Target ~25 Hz (40ms interval)
    state.motionHandler = (e) => {
      if (!state.isRecording) return;
      const nowPerf = performance.now();
      if (nowPerf - state.lastRecordMs < 38) return; // cap around 25 Hz
      state.lastRecordMs = nowPerf;

      const { axMs2, ayMs2 } = extractLinearAccel(e);
      state.lastImuG = { ax: axMs2 / G, ay: ayMs2 / G };
      state.imuCount++;

      if (state.latestGps) {
        const tSec = (nowPerf - state.startTimeMs) / 1000;
        const g = state.latestGps;
        state.points.push([
          g.lat,
          g.lon,
          g.ele,
          tSec,
          g.speedKmh,
          g.course,
          axMs2,
          ayMs2
        ]);
      }

      if (nowPerf - state.lastUiMs >= 100) {
        state.lastUiMs = nowPerf;
        emitStatus();
      }
    };

    window.addEventListener('devicemotion', state.motionHandler);
    emitStatus('已啟動錄製，等待 GPS 定位...');
  }

  function stopRecording() {
    state.isRecording = false;
    if (state.watchId !== null) {
      navigator.geolocation.clearWatch(state.watchId);
      state.watchId = null;
    }
    if (state.motionHandler) {
      window.removeEventListener('devicemotion', state.motionHandler);
      state.motionHandler = null;
    }
    if (state.wakeLock) {
      try {
        state.wakeLock.release();
      } catch (_) {}
      state.wakeLock = null;
    }
    const pts = state.points.slice();
    const dur = pts.length >= 2 ? pts[pts.length - 1][3] - pts[0][3] : 0;
    const hz = dur > 0 ? Math.max(1, Math.round(pts.length / dur)) : 1;
    return {
      points: pts,
      sampleRateHz: hz,
      hasImu: pts.some((p) => p[6] !== null && !isNaN(p[6]))
    };
  }

  function toTrackObject(points, label) {
    const dur = points.length >= 2 ? points[points.length - 1][3] - points[0][3] : 0;
    const hz = dur > 0 ? Math.max(1, Math.round(points.length / dur)) : 1;
    return {
      id: 'recorded_' + Date.now(),
      name: label || `現場錄製 (${hz}Hz GPS+IMU)`,
      filename: `live_dyno_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.gpx`,
      points,
      hasImu: points.some((p) => p[6] !== null && !isNaN(p[6])),
      sampleRateHz: hz
    };
  }

  function buildGpxString(points) {
    const baseMs = Date.now() - (points.length > 0 ? points[points.length - 1][3] * 1000 : 0);
    const lines = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<gpx version="1.1" creator="WebDynoLab-LiveRecorder" xmlns="http://www.topografix.com/GPX/1/1">',
      '  <trk><name>Live GPS+IMU Recording</name><trkseg>'
    ];
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const iso = new Date(baseMs + p[3] * 1000).toISOString();
      const ax = p[6] !== null && p[6] !== undefined ? p[6].toFixed(4) : '0.0000';
      const ay = p[7] !== null && p[7] !== undefined ? p[7].toFixed(4) : '0.0000';
      lines.push(
        `    <trkpt lat="${p[0].toFixed(7)}" lon="${p[1].toFixed(7)}">` +
        `<ele>${p[2].toFixed(2)}</ele><time>${iso}</time>` +
        `<speed>${p[4].toFixed(2)}</speed><course>${p[5].toFixed(1)}</course>` +
        `<extensions><ax_ms2>${ax}</ax_ms2><ay_ms2>${ay}</ay_ms2></extensions></trkpt>`
      );
    }
    lines.push('  </trkseg></trk>', '</gpx>');
    return lines.join('\n');
  }

  function buildCsvString(points) {
    const header = 'time_sec,lat,lon,ele_m,speed_kmh,course_deg,ax_ms2,ay_ms2';
    const rows = points.map((p) => [
      p[3].toFixed(3),
      p[0].toFixed(7),
      p[1].toFixed(7),
      p[2].toFixed(2),
      p[4].toFixed(2),
      p[5].toFixed(1),
      p[6] !== null && p[6] !== undefined ? p[6].toFixed(4) : '',
      p[7] !== null && p[7] !== undefined ? p[7].toFixed(4) : ''
    ].join(','));
    return [header, ...rows].join('\n');
  }

  function triggerDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportGpx(points, filenamePrefix) {
    if (!points || points.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    triggerDownload(buildGpxString(points), `${filenamePrefix || 'dyno_imu'}_${stamp}.gpx`, 'application/gpx+xml;charset=utf-8;');
  }

  function exportCsv(points, filenamePrefix) {
    if (!points || points.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    triggerDownload(buildCsvString(points), `${filenamePrefix || 'dyno_imu'}_${stamp}.csv`, 'text/csv;charset=utf-8;');
  }

  return {
    requestPermissions,
    calibrate,
    startRecording,
    stopRecording,
    toTrackObject,
    exportGpx,
    exportCsv
  };
})();
