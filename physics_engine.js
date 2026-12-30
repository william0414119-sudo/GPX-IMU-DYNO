window.PhysicsEngine = (function () {
  const G = 9.80665;
  const HP_WATTS = 735.49875; // Metric HP (PS) = 735.5 W
  const TORQUE_CONST = (60 * HP_WATTS) / (2 * Math.PI); // ≈ 7023.495 (Nm * RPM / PS)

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

  function detectTrackMeta(points) {
    if (!points || points.length < 2) return { hasImu: false, sampleRateHz: 1 };
    const dts = [];
    const step = Math.max(1, Math.floor(points.length / 200));
    for (let i = step; i < points.length; i += step) {
      const dt = points[i][3] - points[i - step][3];
      if (dt > 0) dts.push(dt / step);
    }
    dts.sort((a, b) => a - b);
    const medDt = dts.length > 0 ? dts[Math.floor(dts.length / 2)] : 1.0;
    const sampleRateHz = medDt > 0 ? Math.max(1, Math.min(200, Math.round(1 / medDt))) : 1;
    const hasImu = points.some((p) => p.length > 6 && p[6] !== null && !isNaN(p[6]));
    return { hasImu, sampleRateHz };
  }

  function fillMissingSpeedAndCourse(points) {
    for (let i = 0; i < points.length; i++) {
      if (points[i][4] === null || isNaN(points[i][4])) {
        if (i === 0) points[i][4] = 0;
        else {
          const d = haversine(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
          const dt = Math.max(0.02, points[i][3] - points[i - 1][3]);
          points[i][4] = (d / dt) * 3.6;
        }
      }
      if (points[i][5] === null || isNaN(points[i][5])) {
        if (i === 0) points[i][5] = 0;
        else {
          const y = Math.sin(((points[i][1] - points[i - 1][1]) * Math.PI) / 180) * Math.cos((points[i][0] * Math.PI) / 180);
          const x =
            Math.cos((points[i - 1][0] * Math.PI) / 180) * Math.sin((points[i][0] * Math.PI) / 180) -
            Math.sin((points[i - 1][0] * Math.PI) / 180) * Math.cos((points[i][0] * Math.PI) / 180) * Math.cos(((points[i][1] - points[i - 1][1]) * Math.PI) / 180);
          points[i][5] = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
        }
      }
    }
  }

  function parseCsvText(csvText, filename) {
    const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    if (lines.length < 6) {
      throw new Error('CSV 檔案資料列數不足，請確認格式。');
    }
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase().replace(/["']/g, ''));
    const findCol = (candidates) => {
      for (let i = 0; i < candidates.length; i++) {
        const idx = headers.indexOf(candidates[i]);
        if (idx >= 0) return idx;
      }
      return -1;
    };

    const idxTime = findCol(['time_sec', 'time', 't', 'timestamp', 'elapsed_time']);
    const idxLat = findCol(['lat', 'latitude']);
    const idxLon = findCol(['lon', 'lng', 'longitude']);
    const idxEle = findCol(['ele_m', 'ele', 'altitude', 'altitude_m', 'alt']);
    const idxSpd = findCol(['speed_kmh', 'speed', 'spd', 'v_kmh']);
    const idxCrs = findCol(['course_deg', 'course', 'bearing', 'heading']);
    const idxAx = findCol(['ax_ms2', 'ax', 'accel_x', 'long_accel']);
    const idxLongG = findCol(['long_g', 'ax_g']);
    const idxAy = findCol(['ay_ms2', 'ay', 'accel_y', 'lat_accel']);
    const idxLatG = findCol(['lat_g', 'ay_g']);

    if (idxLat < 0 || idxLon < 0) {
      throw new Error('CSV 檔案缺少 lat / lon 經緯度欄位。');
    }

    const points = [];
    let t0 = null;
    for (let r = 1; r < lines.length; r++) {
      const cols = lines[r].split(',');
      const lat = parseFloat(cols[idxLat]);
      const lon = parseFloat(cols[idxLon]);
      if (isNaN(lat) || isNaN(lon)) continue;

      let tSec = r - 1;
      if (idxTime >= 0 && cols[idxTime] !== undefined) {
        const rawT = cols[idxTime].trim();
        const numT = Number(rawT);
        if (!isNaN(numT) && rawT !== '') {
          if (numT > 1e11) {
            if (t0 === null) t0 = numT;
            tSec = (numT - t0) / 1000;
          } else {
            if (t0 === null) t0 = numT;
            tSec = numT - t0;
          }
        } else {
          const ms = Date.parse(rawT);
          if (!isNaN(ms)) {
            if (t0 === null) t0 = ms;
            tSec = (ms - t0) / 1000;
          }
        }
      }

      const ele = idxEle >= 0 ? parseFloat(cols[idxEle]) : 0;
      const spd = idxSpd >= 0 ? parseFloat(cols[idxSpd]) : null;
      const crs = idxCrs >= 0 ? parseFloat(cols[idxCrs]) : null;

      let axMs2 = null;
      if (idxAx >= 0 && cols[idxAx] !== undefined && cols[idxAx].trim() !== '') {
        const v = parseFloat(cols[idxAx]);
        if (!isNaN(v)) axMs2 = v;
      } else if (idxLongG >= 0 && cols[idxLongG] !== undefined && cols[idxLongG].trim() !== '') {
        const v = parseFloat(cols[idxLongG]);
        if (!isNaN(v)) axMs2 = v * G;
      }

      let ayMs2 = null;
      if (idxAy >= 0 && cols[idxAy] !== undefined && cols[idxAy].trim() !== '') {
        const v = parseFloat(cols[idxAy]);
        if (!isNaN(v)) ayMs2 = v;
      } else if (idxLatG >= 0 && cols[idxLatG] !== undefined && cols[idxLatG].trim() !== '') {
        const v = parseFloat(cols[idxLatG]);
        if (!isNaN(v)) ayMs2 = v * G;
      }

      points.push([lat, lon, isNaN(ele) ? 0 : ele, tSec, spd, crs, axMs2, ayMs2]);
    }

    if (points.length < 5) {
      throw new Error('CSV 檔案中找不到足夠的有效座標點。');
    }
    fillMissingSpeedAndCourse(points);
    const meta = detectTrackMeta(points);
    return {
      id: 'custom_' + Date.now(),
      name: `自訂檔案 (${filename})`,
      filename,
      points,
      hasImu: meta.hasImu,
      sampleRateHz: meta.sampleRateHz
    };
  }

  function parseGpxText(xmlText, filename) {
    const trimmed = (xmlText || '').trimStart();
    if (!trimmed.startsWith('<')) {
      return parseCsvText(xmlText, filename);
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'text/xml');
    const trkpts = doc.getElementsByTagName('trkpt');
    if (!trkpts || trkpts.length < 5) {
      throw new Error('檔案中找不到足夠的 GPX 軌跡點 (<trkpt>)，請確認檔案格式為 GPX XML 或 CSV。');
    }

    const readTagNum = (pt, tags) => {
      for (let t = 0; t < tags.length; t++) {
        const elTag = pt.getElementsByTagName(tags[t])[0];
        if (elTag && elTag.textContent !== '') {
          const val = parseFloat(elTag.textContent);
          if (!isNaN(val)) return val;
        }
      }
      return null;
    };

    const points = [];
    let t0 = null;
    for (let i = 0; i < trkpts.length; i++) {
      const pt = trkpts[i];
      const lat = parseFloat(pt.getAttribute('lat'));
      const lon = parseFloat(pt.getAttribute('lon'));
      if (isNaN(lat) || isNaN(lon)) continue;

      const eleEl = pt.getElementsByTagName('ele')[0];
      const timeEl = pt.getElementsByTagName('time')[0];
      const spdEl = pt.getElementsByTagName('speed')[0];
      const crsEl = pt.getElementsByTagName('course')[0];

      const ele = eleEl ? parseFloat(eleEl.textContent) : 0;
      let tSec = i;
      if (timeEl) {
        const ms = Date.parse(timeEl.textContent.trim());
        if (!isNaN(ms)) {
          if (t0 === null) t0 = ms;
          tSec = (ms - t0) / 1000;
        }
      }
      const spd = spdEl ? parseFloat(spdEl.textContent) : null;
      const crs = crsEl ? parseFloat(crsEl.textContent) : null;

      let axMs2 = readTagNum(pt, ['ax_ms2', 'ax', 'accel_x']);
      if (axMs2 === null) {
        const longGVal = readTagNum(pt, ['long_g', 'ax_g']);
        if (longGVal !== null) axMs2 = longGVal * G;
      }
      let ayMs2 = readTagNum(pt, ['ay_ms2', 'ay', 'accel_y']);
      if (ayMs2 === null) {
        const latGVal = readTagNum(pt, ['lat_g', 'ay_g']);
        if (latGVal !== null) ayMs2 = latGVal * G;
      }

      points.push([lat, lon, isNaN(ele) ? 0 : ele, tSec, spd, crs, axMs2, ayMs2]);
    }

    fillMissingSpeedAndCourse(points);
    const meta = detectTrackMeta(points);

    return {
      id: 'custom_' + Date.now(),
      name: `自訂檔案 (${filename})`,
      filename,
      points,
      hasImu: meta.hasImu,
      sampleRateHz: meta.sampleRateHz
    };
  }

  function smoothArray(arr, radius = 2) {
    const n = arr.length;
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let wSum = 0;
      for (let k = -radius; k <= radius; k++) {
        const idx = Math.min(n - 1, Math.max(0, i + k));
        const w = radius + 1 - Math.abs(k);
        sum += arr[idx] * w;
        wSum += w;
      }
      out[i] = sum / wSum;
    }
    return out;
  }

  function gaussianSmoothArray(arr, sigma = 1.8, radius = 4) {
    const n = arr.length;
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let wSum = 0;
      for (let k = -radius; k <= radius; k++) {
        const idx = Math.min(n - 1, Math.max(0, i + k));
        const w = Math.exp(-(k * k) / (2 * sigma * sigma));
        sum += arr[idx] * w;
        wSum += w;
      }
      out[i] = sum / wSum;
    }
    return out;
  }

  function calcDynoSpeedAndAccelSG5(vRawKmh, rawPts, wotMask, gearIdxArr) {
    const n = vRawKmh.length;
    const vDyno = vRawKmh.slice();
    const aDyno = new Float64Array(n);
    const dynoSegmentValid = new Uint8Array(n);

    let i = 0;
    while (i < n) {
      if (!wotMask[i] || gearIdxArr[i] < 0) {
        i++;
        continue;
      }
      const s0 = i;
      const g = gearIdxArr[s0];
      let s1 = s0;
      while (
        s1 + 1 < n &&
        wotMask[s1 + 1] &&
        gearIdxArr[s1 + 1] === g &&
        rawPts[s1 + 1][3] - rawPts[s1][3] > 0 &&
        rawPts[s1 + 1][3] - rawPts[s1][3] <= 2.5 &&
        vRawKmh[s1 + 1] >= vRawKmh[s1] - 0.8
      ) {
        s1++;
      }

      const segLen = s1 - s0 + 1;
      if (segLen >= 3) {
        // Strictly interior points only; boundary endpoints s0 and s1 remain invalid
        for (let k = s0 + 1; k <= s1 - 1; k++) {
          dynoSegmentValid[k] = 1;
          if (k - s0 >= 2 && s1 - k >= 2 && rawPts[k + 2][3] - rawPts[k - 2][3] <= 6.0) {
            vDyno[k] =
              (-3 * vRawKmh[k - 2] +
                12 * vRawKmh[k - 1] +
                17 * vRawKmh[k] +
                12 * vRawKmh[k + 1] -
                3 * vRawKmh[k + 2]) /
              35.0;
            const dtAvg = (rawPts[k + 2][3] - rawPts[k - 2][3]) / 4.0;
            const dvMs =
              (-2 * vRawKmh[k - 2] -
                vRawKmh[k - 1] +
                vRawKmh[k + 1] +
                2 * vRawKmh[k + 2]) /
              (10.0 * 3.6);
            aDyno[k] = dvMs / Math.max(0.2, dtAvg);
          } else {
            // 1 point from sub-segment boundary: use 3-point central difference inside [s0..s1]
            vDyno[k] = vRawKmh[k];
            const dt3 = Math.max(0.2, rawPts[k + 1][3] - rawPts[k - 1][3]);
            aDyno[k] = (vRawKmh[k + 1] - vRawKmh[k - 1]) / (3.6 * dt3);
          }
        }
      }
      i = s1 + 1;
    }

    return { vDyno, aDyno, dynoSegmentValid };
  }

  function zeroPhaseLowPass(arr, fsHz, cutoffHz = 2.5) {
    const n = arr.length;
    if (n < 6 || fsHz <= cutoffHz * 2.2) return arr.slice();

    const wc = Math.tan((Math.PI * cutoffHz) / fsHz);
    const k1 = Math.SQRT2 * wc;
    const k2 = wc * wc;
    const a0 = 1 + k1 + k2;
    const b0 = k2 / a0;
    const b1 = (2 * k2) / a0;
    const b2 = b0;
    const a1 = (2 * (k2 - 1)) / a0;
    const a2 = (1 - k1 + k2) / a0;

    const pad = Math.min(n - 1, Math.max(4, Math.round(fsHz)));
    const padded = new Float64Array(n + 2 * pad);
    for (let i = 0; i < pad; i++) padded[i] = 2 * arr[0] - arr[pad - i];
    for (let i = 0; i < n; i++) padded[pad + i] = arr[i];
    for (let i = 0; i < pad; i++) padded[pad + n + i] = 2 * arr[n - 1] - arr[n - 2 - i];

    const m = padded.length;
    const fwd = new Float64Array(m);
    fwd[0] = padded[0];
    fwd[1] = padded[1];
    for (let i = 2; i < m; i++) {
      fwd[i] = b0 * padded[i] + b1 * padded[i - 1] + b2 * padded[i - 2] - a1 * fwd[i - 1] - a2 * fwd[i - 2];
    }

    const bwd = new Float64Array(m);
    bwd[m - 1] = fwd[m - 1];
    bwd[m - 2] = fwd[m - 2];
    for (let i = m - 3; i >= 0; i--) {
      bwd[i] = b0 * fwd[i] + b1 * fwd[i + 1] + b2 * fwd[i + 2] - a1 * bwd[i + 1] - a2 * bwd[i + 2];
    }

    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = bwd[pad + i];
    return out;
  }

  function fuseImuWithGps(rawPts, smoothSpeeds, sampleRateHz, wotMask, gearIdxArr) {
    const n = rawPts.length;
    const axRaw = new Float64Array(n);
    let lastValidAx = 0;
    for (let i = 0; i < n; i++) {
      const v = rawPts[i][6];
      if (v !== null && v !== undefined && !isNaN(v)) {
        axRaw[i] = v;
        lastValidAx = v;
      } else {
        axRaw[i] = lastValidAx;
      }
    }

    // 1. Zero-phase low-pass filter to remove > 2.5 Hz road/mount vibration
    const aImuLp = zeroPhaseLowPass(axRaw, sampleRateHz, 2.5);

    // 2. GPS reference acceleration over ±0.8s span (immune to pitch/mount tilt)
    const step = Math.max(1, Math.round(sampleRateHz * 0.8));
    const aGps = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const iPrev = Math.max(0, i - step);
      const iNext = Math.min(n - 1, i + step);
      const dt = Math.max(0.2, rawPts[iNext][3] - rawPts[iPrev][3]);
      aGps[i] = (smoothSpeeds[iNext] - smoothSpeeds[iPrev]) / (3.6 * dt);
    }

    // 3. Slow bias tracking (absorbs mount tilt & dynamic squat/pitch offset)
    const diff = new Array(n);
    for (let i = 0; i < n; i++) diff[i] = aImuLp[i] - aGps[i];
    const bias = gaussianSmoothArray(diff, Math.max(4, Math.round(sampleRateHz * 2.0)), Math.min(80, Math.round(sampleRateHz * 3.5)));

    const aDyno = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      aDyno[i] = aImuLp[i] - bias[i];
    }

    // 4. Smooth 20Hz+ velocity by blending GPS speed with fused IMU integration
    const vRaw = rawPts.map((p) => p[4]);
    const vLp = zeroPhaseLowPass(vRaw, sampleRateHz, 1.5);
    const vDyno = new Float64Array(n);
    vDyno[0] = Math.max(0, vLp[0]);
    for (let i = 1; i < n; i++) {
      const dt = Math.max(0.005, Math.min(0.5, rawPts[i][3] - rawPts[i - 1][3]));
      const vPred = vDyno[i - 1] + 0.5 * (aDyno[i - 1] + aDyno[i]) * dt * 3.6;
      // Complementary blend: 96% IMU prediction + 4% GPS low-pass anchor
      vDyno[i] = Math.max(0, 0.96 * vPred + 0.04 * vLp[i]);
    }

    const dynoSegmentValid = new Uint8Array(n);
    for (let i = 1; i < n - 1; i++) {
      if (wotMask[i] && gearIdxArr[i] >= 0 && gearIdxArr[i - 1] === gearIdxArr[i] && gearIdxArr[i + 1] === gearIdxArr[i]) {
        dynoSegmentValid[i] = 1;
      }
    }
    return { vDyno, aDyno, dynoSegmentValid };
  }

  function calcAirDensity(eleM, tempC, pressureHpa) {
    const pLocal = pressureHpa * Math.pow(Math.max(0.1, 1 - 2.25577e-5 * eleM), 5.25588);
    const tempK = tempC + 273.15;
    return (pLocal * 100) / (287.058 * tempK);
  }

  function calcTireGeometry(cfg) {
    const sidewallM = (cfg.tireWidth / 1000) * (cfg.tireAspect / 100);
    const rimDiamM = cfg.wheelInch * 0.0254;
    const outerDiamM = rimDiamM + 2 * sidewallM;
    const radiusM = outerDiamM / 2;
    const circumferenceM = Math.PI * outerDiamM;
    return { outerDiamM, radiusM, circumferenceM };
  }

  function buildOemCurve(cfg) {
    const minRpm = 1000;
    const maxRpm = cfg.redline;
    const step = 250;
    const rpms = [];
    const hpArr = [];
    const tqArr = [];

    const peakTq = cfg.oemTorque;
    const peakTqRpm = cfg.oemTorqueRpm;
    const peakHp = cfg.oemHp;
    const peakHpRpm = cfg.oemHpRpm;
    // Torque at peak HP RPM: T = HP * TORQUE_CONST / RPM
    const tqAtPeakHp = (peakHp * TORQUE_CONST) / peakHpRpm;

    for (let rpm = minRpm; rpm <= maxRpm; rpm += step) {
      let tq = 0;
      if (cfg.fuelType === 'diesel') {
        if (rpm < peakTqRpm) {
          const u = (rpm - minRpm) / Math.max(200, peakTqRpm - minRpm);
          tq = peakTq * (0.48 + 0.52 * Math.sin((u * Math.PI) / 2));
        } else if (rpm <= peakHpRpm) {
          const u = (rpm - peakTqRpm) / Math.max(200, peakHpRpm - peakTqRpm);
          tq = peakTq - (peakTq - tqAtPeakHp) * Math.pow(u, 1.35);
        } else {
          const u = (rpm - peakHpRpm) / Math.max(200, maxRpm - peakHpRpm);
          tq = tqAtPeakHp * (1 - 0.32 * u * u);
        }
      } else if (cfg.fuelType === 'petrol_turbo' || cfg.fuelType === 'hybrid') {
        if (rpm < peakTqRpm) {
          const u = (rpm - minRpm) / Math.max(200, peakTqRpm - minRpm);
          tq = peakTq * (0.55 + 0.45 * Math.sin((u * Math.PI) / 2));
        } else if (rpm <= peakHpRpm) {
          const u = (rpm - peakTqRpm) / Math.max(200, peakHpRpm - peakTqRpm);
          tq = peakTq - (peakTq - tqAtPeakHp) * Math.pow(u, 1.6);
        } else {
          const u = (rpm - peakHpRpm) / Math.max(200, maxRpm - peakHpRpm);
          tq = tqAtPeakHp * (1 - 0.18 * u * u);
        }
      } else {
        // NA Petrol
        if (rpm < peakTqRpm) {
          const u = (rpm - minRpm) / Math.max(200, peakTqRpm - minRpm);
          tq = peakTq * (0.68 + 0.32 * Math.sin((u * Math.PI) / 2));
        } else if (rpm <= peakHpRpm) {
          const u = (rpm - peakTqRpm) / Math.max(200, peakHpRpm - peakTqRpm);
          tq = peakTq - (peakTq - tqAtPeakHp) * Math.pow(u, 1.4);
        } else {
          const u = (rpm - peakHpRpm) / Math.max(200, maxRpm - peakHpRpm);
          tq = tqAtPeakHp * (1 - 0.15 * u);
        }
      }
      const hp = (tq * rpm) / TORQUE_CONST;
      rpms.push(rpm);
      tqArr.push(Math.round(tq * 10) / 10);
      hpArr.push(Math.round(hp * 10) / 10);
    }

    return { rpms, hpArr, tqArr };
  }

  function getGearConfig(cfg) {
    const rawRatios = Array.isArray(cfg.gearRatios) && cfg.gearRatios.length >= 2
      ? cfg.gearRatios
      : [3.58, 2.04, 1.35, 0.98, 0.78, cfg.topGearRatio || 0.72];
    const isCvt = cfg.transmission === 'CVT' || cfg.transmission === 'e-CVT' || rawRatios.length === 2;
    const finalDriveLow = cfg.finalDrive || 3.8;
    const finalDriveHigh = cfg.finalDriveHigh && cfg.finalDriveHigh > 0 ? cfg.finalDriveHigh : finalDriveLow;
    return { rawRatios, isCvt, finalDriveLow, finalDriveHigh };
  }

  function getFinalDriveForGear(gearCfg, gearIdx) {
    // Dual final drive (e.g. Ford MMT6): gears 1-4 (idx 0-3) use finalDriveLow, gears 5+ (idx >= 4) use finalDriveHigh
    return gearIdx >= 4 ? gearCfg.finalDriveHigh : gearCfg.finalDriveLow;
  }

  function calcRpmForGear(vMs, gearIdx, gearCfg, tireGeom) {
    const ratio = gearCfg.rawRatios[gearIdx];
    const fd = getFinalDriveForGear(gearCfg, gearIdx);
    return (vMs * 60 * fd * ratio) / tireGeom.circumferenceM;
  }

  function analyzeTrack(track, cfg) {
    const rawPts = track.points;
    const n = rawPts.length;
    if (n < 5) return null;

    const tireGeom = calcTireGeometry(cfg);
    const gearCfg = getGearConfig(cfg);
    const totalMass = cfg.curbWeight + cfg.driverWeight;
    // 4 wheels rotational inertia equivalent mass: ~ 4 * m_wheel * (k/R)^2 where k/R ≈ 0.72 -> 0.52
    const wheelInertiaMass = 4 * cfg.wheelTireWeight * 0.52;
    const totalLossRatio = Math.min(0.35, Math.max(0.05, cfg.drivetrainLossPct / 100));
    const baseDrivelineFactor = cfg.transmission && cfg.transmission.includes('AT') ? 1.025 : 1.015;
    const engineFlywheelJ = 0.22; // kg*m^2 (crankshaft + flywheel + clutch/converter)

    const lat0 = rawPts[0][0];
    const lon0 = rawPts[0][1];
    const mPerLat = 111132.92;
    const mPerLon = 111412.84 * Math.cos((lat0 * Math.PI) / 180);

    const meta = detectTrackMeta(rawPts);
    const sampleRateHz = track.sampleRateHz || meta.sampleRateHz;
    const hasImu = track.hasImu !== undefined ? track.hasImu : meta.hasImu;
    const isHighRate = sampleRateHz >= 5;

    const rawSpeeds = rawPts.map((p) => p[4]);
    const rawEles = rawPts.map((p) => p[2]);
    const smoothSpeeds = smoothArray(rawSpeeds, isHighRate ? Math.max(2, Math.round(sampleRateHz * 1.0)) : 2);
    const smoothEles = smoothArray(rawEles, isHighRate ? Math.max(3, Math.round(sampleRateHz * 1.5)) : 3);
    const dynoEles = gaussianSmoothArray(
      rawEles,
      isHighRate ? Math.min(30, sampleRateHz * 1.5) : 3.0,
      isHighRate ? Math.min(60, Math.round(sampleRateHz * 3.0)) : 6
    );

    // Precompute derivatives (longG, latG, combG, sinTheta)
    const longGArr = new Float64Array(n);
    const aLongArr = new Float64Array(n);
    const latGArr = new Float64Array(n);
    const combGArr = new Float64Array(n);
    const dtArr = new Float64Array(n);
    const sinThetaArr = new Float64Array(n);
    const derivStep = isHighRate ? Math.max(1, Math.round(sampleRateHz * 0.8)) : 1;

    for (let i = 0; i < n; i++) {
      const iPrev = Math.max(0, i - derivStep);
      const iNext = Math.min(n - 1, i + derivStep);
      const dt = Math.max(0.2, rawPts[iNext][3] - rawPts[iPrev][3]);
      dtArr[i] = dt;

      const vMs = smoothSpeeds[i] / 3.6;
      const dvMs = (smoothSpeeds[iNext] - smoothSpeeds[iPrev]) / 3.6;
      const aLong = dvMs / dt;
      aLongArr[i] = aLong;

      let longG = aLong / G;
      if (longG > 1.35) longG = 1.35;
      if (longG < -1.5) longG = -1.5;
      longGArr[i] = longG;

      let dCrs = rawPts[iNext][5] - rawPts[iPrev][5];
      if (dCrs > 180) dCrs -= 360;
      if (dCrs < -180) dCrs += 360;
      const omega = (dCrs * Math.PI) / 180 / dt;
      let latG = smoothSpeeds[i] >= 8 ? (vMs * omega) / G : 0;
      if (latG > 1.5) latG = 1.5;
      if (latG < -1.5) latG = -1.5;
      latGArr[i] = latG;
      combGArr[i] = Math.sqrt(longG * longG + latG * latG);

      const ds = Math.max(1.0, vMs * dt);
      const dEleSpan = smoothEles[iNext] - smoothEles[iPrev];
      sinThetaArr[i] = Math.max(-0.25, Math.min(0.25, dEleSpan / ds));
    }

    // Detect complete low-speed WOT, high-speed sprint, or mid/high-speed overtaking WOT runs
    function detectWotRuns(pts, smSpeeds) {
      const runs = [];
      const minRunPts = isHighRate ? Math.max(5, Math.round(sampleRateHz * 3.5)) : 5;
      const lookStep = isHighRate ? Math.max(1, Math.round(sampleRateHz * 0.5)) : 1;
      let i = 0;
      while (i < n - minRunPts) {
        const iAhead = Math.min(n - 1, i + lookStep);
        const dt0 = pts[iAhead][3] - pts[i][3];
        const dv0 = smSpeeds[iAhead] - smSpeeds[i];
        const isLowStart = smSpeeds[i] <= 60 && dv0 > 0.3;
        const isHighStart = smSpeeds[i] >= 70 && dv0 > 0.12;
        if (dt0 > 0 && dt0 <= 2.5 && (isLowStart || isHighStart)) {
          const start = i;
          let maxV = smSpeeds[i];
          let maxIdx = i;
          let j = i + 1;
          let dipCount = 0;
          const maxDips = (isHighStart ? 5 : 3) * (isHighRate ? sampleRateHz : 1);
          while (j < n) {
            const dt = pts[j][3] - pts[j - 1][3];
            if (dt <= 0 || dt > 3.0) break;
            const v = smSpeeds[j];
            if (v > maxV) {
              maxV = v;
              maxIdx = j;
              dipCount = 0;
            } else if (v >= maxV - 3.5) {
              dipCount++;
              if (dipCount > maxDips) break;
            } else {
              break;
            }
            j++;
          }
          const end = maxIdx;
          const v0 = pts[start][4];
          const v1 = pts[end][4];
          const dur = pts[end][3] - pts[start][3];
          const deltaV = v1 - v0;
          const avgG = dur > 0 ? (deltaV / 3.6) / dur / G : 0;
          const validLow = v0 <= 60 && v1 >= 95 && deltaV >= 65 && dur >= 4 && avgG >= 0.105;
          const validHigh = v0 >= 70 && v1 >= 150 && deltaV >= 45 && dur >= 8 && avgG >= 0.035;
          if (validLow || validHigh) {
            runs.push({ start, end, v0, v1, dur, avgG, isHighSpeedSprint: !validLow });
            i = end + 1;
            continue;
          }
        }
        i++;
      }

      // Sliding-window scan for mid/high-speed overtaking / sprint bursts (v1 >= 120, Δv >= 30, dur >= 4s, avgThrustG >= 0.11)
      const covered = new Uint8Array(n);
      runs.forEach((r) => {
        for (let k = r.start; k <= r.end; k++) covered[k] = 1;
      });
      const estThrustG = new Float64Array(n);
      for (let k = 0; k < n; k++) {
        const rhoK = calcAirDensity(pts[k][2], cfg.ambientTempC, cfg.pressureHpa);
        const vMs = smSpeeds[k] / 3.6;
        const vRel = Math.max(0, vMs + cfg.headwindKmh / 3.6);
        const fAero = 0.5 * rhoK * cfg.cd * cfg.frontalArea * vRel * vRel;
        const crrDyn = cfg.crr * (1 + Math.pow(smSpeeds[k] / 160, 2) * 0.35);
        const fRoll = crrDyn * totalMass * G;
        estThrustG[k] = (totalMass * baseDrivelineFactor * aLongArr[k] + fAero + fRoll) / (totalMass * baseDrivelineFactor * G);
      }

      const scanStep = isHighRate ? Math.max(1, Math.round(sampleRateHz * 0.5)) : 1;
      const minSegLen = isHighRate ? Math.max(4, Math.round(sampleRateHz * 4)) : 4;
      let s = 0;
      while (s < n - minSegLen) {
        if (covered[s]) { s++; continue; }
        let segEnd = s;
        while (
          segEnd + 1 < n &&
          !covered[segEnd + 1] &&
          pts[segEnd + 1][3] - pts[segEnd][3] > 0 &&
          pts[segEnd + 1][3] - pts[segEnd][3] <= 2.5 &&
          smSpeeds[segEnd + 1] >= smSpeeds[segEnd] - 1.5
        ) {
          segEnd++;
        }
        if (segEnd - s >= minSegLen) {
          const prefixSum = new Float64Array(segEnd - s + 2);
          for (let k = s; k <= segEnd; k++) {
            prefixSum[k - s + 1] = prefixSum[k - s] + estThrustG[k];
          }
          let bestRun = null;
          let bestScore = -Infinity;
          for (let ws = s; ws <= segEnd - minSegLen; ws += scanStep) {
            if (estThrustG[ws] < 0.085) continue;
            for (let we = ws + minSegLen; we <= segEnd; we += scanStep) {
              const durW = pts[we][3] - pts[ws][3];
              if (durW < 4) continue;
              const v0W = pts[ws][4];
              const v1W = pts[we][4];
              const dVW = v1W - v0W;
              if (v1W >= 120 && dVW >= 30) {
                const avgThrustG = (prefixSum[we - s + 1] - prefixSum[ws - s]) / (we - ws + 1);
                if (avgThrustG >= 0.11) {
                  const score = avgThrustG * 100 + dVW * 0.2;
                  if (score > bestScore) {
                    bestScore = score;
                    const avgG = (dVW / 3.6) / durW / G;
                    bestRun = {
                      start: ws,
                      end: we,
                      v0: v0W,
                      v1: v1W,
                      dur: durW,
                      avgG,
                      isHighSpeedSprint: v0W >= 70
                    };
                  }
                }
              }
            }
          }
          if (bestRun) {
            runs.push(bestRun);
            for (let k = bestRun.start; k <= bestRun.end; k++) covered[k] = 1;
            s = bestRun.end + 1;
            continue;
          }
        }
        s = segEnd + 1;
      }

      runs.sort((a, b) => a.start - b.start);
      return runs;
    }

    const wotRuns = detectWotRuns(rawPts, smoothSpeeds);
    const wotMask = new Uint8Array(n);
    const wotRunIdxArr = new Int16Array(n).fill(-1);
    const isShiftTransition = new Uint8Array(n);
    const gearIdxArr = new Int8Array(n).fill(-1);
    const estRpmArr = new Float64Array(n);
    const totalRatioArr = new Float64Array(n);

    function parseShiftRule(ruleStr, startGearOpt, maxGears) {
      const txt = (ruleStr || '').trim();
      if (!txt) return null;
      const fixedMatch = txt.match(/^(?:全程)?\s*(\d)\s*檔?$/);
      if (fixedMatch) {
        const g = Math.min(maxGears, Math.max(1, parseInt(fixedMatch[1], 10)));
        return { mode: 'fixed', gearIdx: g - 1 };
      }
      const parts = txt.split(/[,，;；]+/).map((s) => s.trim()).filter(Boolean);
      const rules = [];
      parts.forEach((p) => {
        const m = p.match(/(?:\d+\s*[-→>]+\s*)?(\d+)\s*檔?\s*[@於]\s*(\d+(?:\.\d+)?)\s*(s|秒|km\/h|kph)?/i);
        if (m) {
          const toG = Math.min(maxGears, Math.max(1, parseInt(m[1], 10)));
          const val = parseFloat(m[2]);
          const unit = (m[3] || '').toLowerCase();
          const type = (unit === 's' || unit === '秒') ? 'time' : 'speed';
          if (!isNaN(val)) {
            rules.push({ gearIdx: toG - 1, type, value: val });
          }
        }
      });
      if (rules.length > 0) {
        rules.sort((a, b) => a.gearIdx - b.gearIdx);
        const startG = startGearOpt > 0
          ? Math.min(maxGears, startGearOpt)
          : Math.max(1, rules[0].gearIdx); // if first target is 3, default start is 2
        return { mode: 'rules', startGearIdx: startG - 1, rules };
      }
      return null;
    }

    // Estimate gears & RPM for WOT runs (completely independent of OEM HP/Torque specs)
    wotRuns.forEach((r, runIdx) => {
      for (let k = r.start; k <= r.end; k++) {
        wotMask[k] = 1;
        wotRunIdxArr[k] = runIdx;
      }
      if (r.isHighSpeedSprint) {
        // Trim initial ~1.5s throttle ramp-in from dyno sampling (keep on speed-time chart)
        const t0 = rawPts[r.start][3];
        for (let k = r.start; k <= r.end && rawPts[k][3] - t0 < 1.5; k++) {
          isShiftTransition[k] = 1;
        }
      }
      const len = r.end - r.start + 1;
      if (gearCfg.isCvt) {
        const minR = Math.min(...gearCfg.rawRatios);
        const maxR = Math.max(...gearCfg.rawRatios);
        for (let offset = 0; offset < len; offset++) {
          const k = r.start + offset;
          const vMs = smoothSpeeds[k] / 3.6;
          const prog = Math.min(1, offset / Math.max(1, len - 1));
          const baseRpm = Math.max(cfg.idleRpm * 1.8, cfg.redline * 0.45);
          const targetRpm = baseRpm + (cfg.redline * 0.92 - baseRpm) * Math.pow(prog, 0.55);
          const minPossibleRpm = (vMs * 60 * gearCfg.finalDriveLow * minR) / tireGeom.circumferenceM;
          const maxPossibleRpm = (vMs * 60 * gearCfg.finalDriveLow * maxR) / tireGeom.circumferenceM;
          const rpm = Math.min(cfg.redline, Math.max(cfg.idleRpm, Math.min(maxPossibleRpm, Math.max(minPossibleRpm, targetRpm))));
          gearIdxArr[k] = 0;
          estRpmArr[k] = rpm;
          totalRatioArr[k] = vMs > 1 ? (rpm * tireGeom.circumferenceM) / (vMs * 60) : gearCfg.finalDriveLow * maxR;
        }
        r.shifts = [];
        r.gearsUsed = 'CVT';
        r.isManualGear = false;
        return;
      }

      const G_CNT = gearCfg.rawRatios.length;
      const rawStartGearOpt = parseInt(cfg.wotStartGear, 10) || 0;
      const startGearFeasible = rawStartGearOpt > 0 &&
        calcRpmForGear(r.v0 / 3.6, rawStartGearOpt - 1, gearCfg, tireGeom) <= cfg.redline * 0.95 &&
        (rawStartGearOpt <= 4 || r.v0 >= 70);
      const startGearOpt = startGearFeasible ? rawStartGearOpt : 0;
      const parsedRule = parseShiftRule(cfg.wotShiftRule, startGearOpt, G_CNT);
      const seq = new Int8Array(len);

      if (parsedRule && parsedRule.mode === 'fixed') {
        seq.fill(parsedRule.gearIdx);
        r.isManualGear = true;
      } else if (parsedRule && parsedRule.mode === 'rules') {
        let curG = parsedRule.startGearIdx;
        const t0 = rawPts[r.start][3];
        for (let offset = 0; offset < len; offset++) {
          const k = r.start + offset;
          const tRel = rawPts[k][3] - t0;
          const spd = smoothSpeeds[k];
          for (let ri = 0; ri < parsedRule.rules.length; ri++) {
            const rule = parsedRule.rules[ri];
            if (rule.gearIdx > curG) {
              const hit = rule.type === 'time' ? (tRel >= rule.value) : (spd >= rule.value);
              if (hit) curG = rule.gearIdx;
            }
          }
          seq[offset] = curG;
        }
        r.isManualGear = true;
      } else {
        r.isManualGear = startGearOpt > 0;
        const dp = Array.from({ length: len }, () => new Float64Array(G_CNT).fill(1e9));
        const parent = Array.from({ length: len }, () => new Int8Array(G_CNT).fill(-1));

        function emissionCost(k, g, offset) {
          const vMs = Math.max(1.5, smoothSpeeds[k] / 3.6);
          const rpm = calcRpmForGear(vMs, g, gearCfg, tireGeom);
          if (rpm > cfg.redline * 1.03) return 500 + (rpm - cfg.redline);
          // Allow clutch engagement slip during first 2 seconds if user forced a higher start gear
          if (startGearOpt > 0 && offset <= 2 && g === startGearOpt - 1) return 0;
          if (rpm < cfg.idleRpm * 0.85) return 80 + (cfg.idleRpm - rpm) * 0.1;
          const idealLow = Math.max(cfg.idleRpm * 1.25, cfg.redline * 0.34);
          const idealHigh = cfg.redline * 0.96;
          if (rpm >= idealLow && rpm <= idealHigh) {
            return Math.abs(rpm - (idealLow + idealHigh) * 0.52) / cfg.redline * 0.4;
          }
          if (rpm < idealLow) {
            return 1.5 + ((idealLow - rpm) / cfg.redline) * 6.0;
          }
          return 2.0 + ((rpm - idealHigh) / cfg.redline) * 18.0;
        }

        for (let g = 0; g < G_CNT; g++) {
          if (startGearOpt > 0) {
            dp[0][g] = (g === startGearOpt - 1) ? 0 : 1e9;
          } else {
            dp[0][g] = emissionCost(r.start, g, 0) + (r.isHighSpeedSprint ? 0 : g * 0.25);
          }
        }

        for (let offset = 1; offset < len; offset++) {
          const k = r.start + offset;
          const vMs = Math.max(1.5, smoothSpeeds[k] / 3.6);
          const isDip = (longGArr[k] < longGArr[k - 1] - 0.035 && (k + 1 >= n || longGArr[k] <= longGArr[k + 1] + 0.01))
            || longGArr[k] < 0.085;

          for (let gCurr = 0; gCurr < G_CNT; gCurr++) {
            const eCost = emissionCost(k, gCurr, offset);
            for (let gPrev = 0; gPrev <= gCurr; gPrev++) {
              if (gCurr - gPrev > 1) continue; // step 1 gear at a time
              if (dp[offset - 1][gPrev] >= 1e8) continue;
              let transCost = 0;
              if (gCurr === gPrev + 1) {
                const prevRpm = calcRpmForGear(vMs, gPrev, gearCfg, tireGeom);
                if (prevRpm >= cfg.redline * 0.90) {
                  transCost = 0.05; // natural redline upshift
                } else if (isDip && prevRpm >= cfg.redline * 0.55) {
                  transCost = 0.15; // observed acceleration dip upshift
                } else if (prevRpm >= cfg.redline * 0.72) {
                  transCost = 0.65; // short-shift
                } else {
                  transCost = 3.5; // unlikely early shift
                }
              }
              const cand = dp[offset - 1][gPrev] + transCost + eCost;
              if (cand < dp[offset][gCurr]) {
                dp[offset][gCurr] = cand;
                parent[offset][gCurr] = gPrev;
              }
            }
          }
        }

        let bestLastG = 0;
        let bestScore = Infinity;
        for (let g = 0; g < G_CNT; g++) {
          if (dp[len - 1][g] < bestScore) {
            bestScore = dp[len - 1][g];
            bestLastG = g;
          }
        }

        let currG = bestLastG;
        for (let offset = len - 1; offset >= 0; offset--) {
          seq[offset] = currG;
          if (offset > 0 && parent[offset][currG] >= 0) currG = parent[offset][currG];
        }
      }

      const shifts = [];
      const usedSet = [];
      for (let offset = 0; offset < len; offset++) {
        const k = r.start + offset;
        const g = seq[offset];
        gearIdxArr[k] = g;
        const vMs = smoothSpeeds[k] / 3.6;
        const rawRpm = calcRpmForGear(vMs, g, gearCfg, tireGeom);
        const rpm = Math.min(cfg.redline, Math.max(cfg.idleRpm, rawRpm));
        estRpmArr[k] = rpm;
        totalRatioArr[k] = gearCfg.rawRatios[g] * getFinalDriveForGear(gearCfg, g);
        if (usedSet.length === 0 || usedSet[usedSet.length - 1] !== g + 1) {
          usedSet.push(g + 1);
        }
        if (offset > 0 && seq[offset] > seq[offset - 1]) {
          const shiftPad = isHighRate ? Math.max(2, Math.round(sampleRateHz * 0.45)) : 1;
          for (let d = -shiftPad; d <= shiftPad; d++) {
            const idxT = k + d;
            if (idxT >= r.start && idxT <= r.end) isShiftTransition[idxT] = 1;
          }
          const prevG = seq[offset - 1];
          shifts.push({
            tRel: Math.round((rawPts[k][3] - rawPts[r.start][3]) * 10) / 10,
            speed: Math.round(smoothSpeeds[k] * 10) / 10,
            fromGear: prevG + 1,
            toGear: g + 1,
            rpmBefore: Math.round(calcRpmForGear(vMs, prevG, gearCfg, tireGeom))
          });
        }
      }
      r.shifts = shifts;
      r.gearsUsed = usedSet.map((g) => `${g}檔`).join('→');
    });

    // Estimate gears & RPM for non-WOT points (cruising / cornering)
    for (let i = 0; i < n; i++) {
      if (gearIdxArr[i] >= 0) continue;
      const vMs = smoothSpeeds[i] / 3.6;
      if (smoothSpeeds[i] <= 5) {
        gearIdxArr[i] = 0;
        estRpmArr[i] = cfg.idleRpm;
        totalRatioArr[i] = gearCfg.isCvt
          ? gearCfg.finalDriveLow * Math.max(...gearCfg.rawRatios)
          : gearCfg.finalDriveLow * gearCfg.rawRatios[0];
      } else if (gearCfg.isCvt) {
        const minR = Math.min(...gearCfg.rawRatios);
        const maxR = Math.max(...gearCfg.rawRatios);
        const cruiseRpm = Math.min(cfg.redline, Math.max(cfg.idleRpm * 1.4, (vMs * 60 * gearCfg.finalDriveLow * minR) / tireGeom.circumferenceM));
        const maxRpm = (vMs * 60 * gearCfg.finalDriveLow * maxR) / tireGeom.circumferenceM;
        gearIdxArr[i] = 0;
        estRpmArr[i] = Math.min(maxRpm, cruiseRpm);
        totalRatioArr[i] = (estRpmArr[i] * tireGeom.circumferenceM) / (vMs * 60);
      } else {
        let chosenG = gearCfg.rawRatios.length - 1;
        let chosenRpm = calcRpmForGear(vMs, chosenG, gearCfg, tireGeom);
        for (let g = gearCfg.rawRatios.length - 1; g >= 0; g--) {
          const r = calcRpmForGear(vMs, g, gearCfg, tireGeom);
          if (r >= Math.max(cfg.idleRpm * 1.4, cfg.redline * 0.32) && r <= cfg.redline * 0.96) {
            chosenG = g;
            chosenRpm = r;
            break;
          }
        }
        gearIdxArr[i] = chosenG;
        estRpmArr[i] = Math.min(cfg.redline, Math.max(cfg.idleRpm, chosenRpm));
        totalRatioArr[i] = gearCfg.rawRatios[chosenG] * getFinalDriveForGear(gearCfg, chosenG);
      }
    }

    // Compute dyno speed/accel (20Hz+ IMU+GPS fusion when available, otherwise segment-locked SG5)
    const { vDyno: dynoSpeeds, aDyno: dynoALongArr, dynoSegmentValid } = (hasImu && isHighRate)
      ? fuseImuWithGps(rawPts, smoothSpeeds, sampleRateHz, wotMask, gearIdxArr)
      : calcDynoSpeedAndAccelSG5(rawSpeeds, rawPts, wotMask, gearIdxArr);

    const dynoSinThetaArr = new Float64Array(n);
    const eleSpanStep = isHighRate ? Math.max(3, Math.round(sampleRateHz * 3)) : 3;
    for (let i = 0; i < n; i++) {
      const ePrev = Math.max(0, i - eleSpanStep);
      const eNext = Math.min(n - 1, i + eleSpanStep);
      const dtEle = Math.max(0.5, rawPts[eNext][3] - rawPts[ePrev][3]);
      const dsEle = Math.max(5.0, (dynoSpeeds[i] / 3.6) * dtEle);
      dynoSinThetaArr[i] = Math.max(-0.25, Math.min(0.25, (dynoEles[eNext] - dynoEles[ePrev]) / dsEle));
    }

    const telemetry = [];
    let cumDist = 0;
    let maxSpeed = 0;
    let maxLongG = 0;
    let maxBrakeG = 0;
    let maxLatG = 0;
    let maxCombG = 0;
    let minEle = Infinity;
    let maxEle = -Infinity;
    let totalEleGain = 0;

    const rawDynoSamples = [];

    for (let i = 0; i < n; i++) {
      const [lat, lon, ele, tSec, spdKmh] = rawPts[i];
      const xM = (lon - lon0) * mPerLon;
      const yM = (lat - lat0) * mPerLat;

      if (i > 0) {
        const seg = haversine(rawPts[i - 1][0], rawPts[i - 1][1], lat, lon);
        cumDist += seg;
        const dEle = smoothEles[i] - smoothEles[i - 1];
        if (dEle > 0) totalEleGain += dEle;
      }

      if (ele < minEle) minEle = ele;
      if (ele > maxEle) maxEle = ele;
      if (spdKmh > maxSpeed) maxSpeed = spdKmh;

      const dt = dtArr[i];
      const vMs = smoothSpeeds[i] / 3.6;
      const aLong = aLongArr[i];
      const longG = longGArr[i];
      const latG = latGArr[i];
      const combG = combGArr[i];

      if (longG > maxLongG) maxLongG = longG;
      if (longG < maxBrakeG) maxBrakeG = longG;
      if (Math.abs(latG) > maxLatG) maxLatG = Math.abs(latG);
      if (combG > maxCombG) maxCombG = combG;

      const sinTheta = sinThetaArr[i];
      const cosTheta = Math.sqrt(1 - sinTheta * sinTheta);

      // Dynamic rotational inertia based on current gear's total reduction ratio
      const totalRatio = totalRatioArr[i] || (gearCfg.finalDriveLow * cfg.topGearRatio);
      const engineInertiaMass = engineFlywheelJ * Math.pow(totalRatio / tireGeom.radiusM, 2);
      const pointEffectiveMass = totalMass * baseDrivelineFactor + wheelInertiaMass + engineInertiaMass;

      // Forces & Powers
      const rho = calcAirDensity(ele, cfg.ambientTempC, cfg.pressureHpa);
      const vRel = Math.max(0, vMs + cfg.headwindKmh / 3.6);
      const fAero = 0.5 * rho * cfg.cd * cfg.frontalArea * vRel * vRel;
      const crrDyn = cfg.crr * (1 + Math.pow(smoothSpeeds[i] / 160, 2) * 0.35);
      const fRoll = crrDyn * totalMass * G * cosTheta;
      const fGrade = totalMass * G * sinTheta;
      const fAccelRaw = totalMass * aLong;
      const fAccelEff = pointEffectiveMass * aLong;

      const acLoadHp = Math.max(0, cfg.acLoadHp || 0);
      const pAero = fAero * vMs;
      const pRoll = fRoll * vMs;
      const pGrade = fGrade * vMs;
      const pWheelMeasured = Math.max(0, (fAccelRaw * vMs) / HP_WATTS);
      const pWheelTotal = (fAccelEff + fAero + fRoll + fGrade) * vMs;
      const pEngineCorrected = pWheelTotal > 0
        ? (pWheelTotal / (1 - totalLossRatio) / HP_WATTS + acLoadHp)
        : 0;

      const gearNum = gearCfg.isCvt ? 0 : gearIdxArr[i] + 1;
      const gearLabel = gearCfg.isCvt ? 'CVT' : `${gearNum}檔`;
      const estRpm = estRpmArr[i];

      if (wotMask[i] && dynoSegmentValid[i] && !isShiftTransition[i] && dynoSpeeds[i] > 18 && Math.abs(latG) < 0.35 && dt <= 2.5) {
        const vDynoMs = dynoSpeeds[i] / 3.6;
        const aDyno = dynoALongArr[i];
        const sinDyno = dynoSinThetaArr[i];
        const cosDyno = Math.sqrt(1 - sinDyno * sinDyno);
        const vRelDyno = Math.max(0, vDynoMs + cfg.headwindKmh / 3.6);
        const fAeroDyno = 0.5 * rho * cfg.cd * cfg.frontalArea * vRelDyno * vRelDyno;
        const crrDyno = cfg.crr * (1 + Math.pow(dynoSpeeds[i] / 160, 2) * 0.35);
        const fRollDyno = crrDyno * totalMass * G * cosDyno;
        const fGradeDyno = totalMass * G * sinDyno;
        const totalThrustN = pointEffectiveMass * aDyno + fAeroDyno + fRollDyno + fGradeDyno;
        const totalThrustG = totalThrustN / (pointEffectiveMass * G);
        const checkStep = isHighRate ? Math.max(1, Math.round(sampleRateHz * 0.5)) : 1;
        const hasContinuousAccel = i >= checkStep && i < n - checkStep &&
          dynoALongArr[i - checkStep] > 0.02 && aDyno > 0.05 && dynoALongArr[i + checkStep] > 0.02;
        const gradeSane = Math.abs(fGradeDyno) <= 0.45 * Math.max(1, totalThrustN);
        const isValidWotSample = hasContinuousAccel && gradeSane &&
          ((longG >= 0.08) || (totalThrustG >= 0.085 && (aDyno / G) >= 0.008));

        if (isValidWotSample) {
          const fAccelEffDyno = pointEffectiveMass * aDyno;
          const dynoWheelMeasured = Math.max(0, (totalMass * aDyno * vDynoMs) / HP_WATTS);
          const dynoWheelTotal = (fAccelEffDyno + fAeroDyno + fRollDyno + fGradeDyno) * vDynoMs;
          const dynoEngineCorrected = dynoWheelTotal > 0
            ? (dynoWheelTotal / (1 - totalLossRatio) / HP_WATTS + acLoadHp)
            : 0;
          const inertiaWeight = Math.max(0.08, Math.min(0.98, fAccelEffDyno / Math.max(1, fAccelEffDyno + fAeroDyno)));
          const aeroRollSharePct = Math.max(0, Math.min(100, ((fAeroDyno + fRollDyno) / Math.max(1, totalThrustN)) * 100));

          rawDynoSamples.push({
            runIdx: wotRunIdxArr[i],
            gearIdx: gearIdxArr[i],
            effMass: pointEffectiveMass,
            rpm: Math.round(estRpm),
            speed: dynoSpeeds[i],
            vDynoMs,
            aDyno,
            fAccelEffN: fAccelEffDyno,
            fAeroN: fAeroDyno,
            fRollN: fRollDyno,
            fGradeN: fGradeDyno,
            totalThrustN,
            inertiaWeight,
            aeroRollSharePct,
            acLoadHp,
            totalLossRatio,
            gear: gearNum,
            gearLabel,
            measuredHp: Math.round(dynoWheelMeasured * 10) / 10,
            correctedHp: Math.round(dynoEngineCorrected * 10) / 10,
            measuredTq: Math.round(((dynoWheelMeasured * TORQUE_CONST) / Math.max(800, estRpm)) * 10) / 10,
            correctedTq: Math.round(((dynoEngineCorrected * TORQUE_CONST) / Math.max(800, estRpm)) * 10) / 10,
            pAeroHp: (fAeroDyno * vDynoMs) / HP_WATTS,
            pRollHp: (fRollDyno * vDynoMs) / HP_WATTS,
            pGradeHp: (fGradeDyno * vDynoMs) / HP_WATTS,
            rho
          });
        }
      }

      telemetry.push({
        i,
        tSec,
        distKm: cumDist / 1000,
        xM,
        yM,
        lat,
        lon,
        ele,
        speed: spdKmh,
        smoothSpeed: smoothSpeeds[i],
        longG,
        latG,
        combG,
        gear: gearNum,
        gearLabel,
        estRpm: Math.round(estRpm),
        effectiveMass: pointEffectiveMass,
        pWheelMeasured,
        pEngineCorrected,
        pAeroHp: pAero / HP_WATTS,
        pRollHp: pRoll / HP_WATTS,
        pGradeHp: pGrade / HP_WATTS,
        rho
      });
    }

    // Low-gear exclusion: for MT/AT/DCT, prefer gear >= 3 (gearIdx >= 2); fallback to gear >= 2 (gearIdx >= 1); never allow 1st gear
    let dynoSamples = rawDynoSamples;
    if (!gearCfg.isCvt) {
      const gear3Plus = rawDynoSamples.filter((s) => s.gearIdx >= 2);
      if (gear3Plus.length > 0) {
        dynoSamples = gear3Plus;
      } else {
        dynoSamples = rawDynoSamples.filter((s) => s.gearIdx >= 1);
      }
    }

    let wotEffMassSum = 0;
    let wotEffMassCnt = 0;
    dynoSamples.forEach((s) => {
      wotEffMassSum += s.effMass;
      wotEffMassCnt++;
    });

    // Attach per-second point details & independent power evaluation to each detected WOT run
    wotRuns.forEach((r, runIdx) => {
      const t0 = rawPts[r.start][3];
      r.points = [];
      for (let k = r.start; k <= r.end; k++) {
        const pt = telemetry[k];
        r.points.push({
          tRel: Math.round((pt.tSec - t0) * 10) / 10,
          speed: Math.round(pt.speed * 10) / 10,
          smoothSpeed: Math.round(pt.smoothSpeed * 10) / 10,
          longG: Math.round(pt.longG * 1000) / 1000,
          gear: pt.gear,
          gearLabel: pt.gearLabel,
          estRpm: pt.estRpm,
          pWheelMeasured: Math.round(pt.pWheelMeasured * 10) / 10,
          pEngineCorrected: Math.round(pt.pEngineCorrected * 10) / 10
        });
      }

      const runSamples = dynoSamples.filter((s) => s.runIdx === runIdx);
      const fallbackSamples = runSamples.length > 0 ? runSamples : rawDynoSamples.filter((s) => s.runIdx === runIdx);
      r.sampleCount = runSamples.length;
      r.rawSampleCount = fallbackSamples.length;
      if (fallbackSamples.length > 0) {
        r.rpmMin = Math.min(...fallbackSamples.map((s) => s.rpm));
        r.rpmMax = Math.max(...fallbackSamples.map((s) => s.rpm));
        r.avgAeroRollSharePct = Math.round((fallbackSamples.reduce((a, b) => a + b.aeroRollSharePct, 0) / fallbackSamples.length) * 10) / 10;
        r.avgInertiaWeight = Math.round((fallbackSamples.reduce((a, b) => a + b.inertiaWeight, 0) / fallbackSamples.length) * 100) / 100;
        if (runSamples.length >= 2) {
          const runCurve = fitDynoCurvesFromSamples(runSamples, cfg, false);
          r.peakCorrectedHp = runCurve.peakCorrectedHp;
          r.peakMeasuredHp = runCurve.peakMeasuredHp;
          r.peakCorrectedTq = runCurve.peakCorrectedTq;
          r.peakMeasuredTq = runCurve.peakMeasuredTq;
        } else {
          r.peakCorrectedHp = Math.max(...fallbackSamples.map((s) => s.correctedHp));
          r.peakMeasuredHp = Math.max(...fallbackSamples.map((s) => s.measuredHp));
          r.peakCorrectedTq = Math.max(...fallbackSamples.map((s) => s.correctedTq));
          r.peakMeasuredTq = Math.max(...fallbackSamples.map((s) => s.measuredTq));
        }
      } else {
        r.rpmMin = 0;
        r.rpmMax = 0;
        r.avgAeroRollSharePct = 0;
        r.avgInertiaWeight = 0;
        r.peakCorrectedHp = 0;
        r.peakMeasuredHp = 0;
        r.peakCorrectedTq = 0;
        r.peakMeasuredTq = 0;
      }
    });

    const refGearIdx = Math.min(2, gearCfg.rawRatios.length - 1);
    const refRatio = gearCfg.isCvt
      ? gearCfg.finalDriveLow * 1.25
      : gearCfg.rawRatios[refGearIdx] * getFinalDriveForGear(gearCfg, refGearIdx);
    const effectiveMass = wotEffMassCnt > 0
      ? wotEffMassSum / wotEffMassCnt
      : totalMass * baseDrivelineFactor + wheelInertiaMass + engineFlywheelJ * Math.pow(refRatio / tireGeom.radiusM, 2);

    // Build OEM, Measured, and Corrected Dyno Curves using Gaussian Kernel Smoothing
    const oem = buildOemCurve(cfg);
    const fitted = fitDynoCurvesFromSamples(dynoSamples, cfg, false);
    const mHpFilled = fitted.measuredHp;
    const cHpFilled = fitted.correctedHp;
    const mTqFilled = fitted.measuredTq;
    const cTqFilled = fitted.correctedTq;
    const peakMeasuredHp = fitted.peakMeasuredHp;
    const peakCorrectedHp = fitted.peakCorrectedHp;
    const peakMeasuredTq = fitted.peakMeasuredTq;
    const peakCorrectedTq = fitted.peakCorrectedTq;

    // Top Speed Estimation (Flat road, strictly from measured/corrected peak HP, minus A/C load; no OEM fallback)
    const avgEle = (minEle + maxEle) / 2;
    const rhoAvg = calcAirDensity(avgEle, cfg.ambientTempC, cfg.pressureHpa);
    const topSpeedRes = calcTopSpeedSweep(peakCorrectedHp, rhoAvg, totalMass, totalLossRatio, cfg);

    // Cornering G Limits (Dry & Wet)
    const avgTrackM = ((cfg.trackFront + cfg.trackRear) / 2) / 1000;
    const ssf = avgTrackM / (2 * cfg.cgHeight); // Static Stability Factor (~1.42 for Focus)
    const ssfFactor = Math.min(1.08, Math.max(0.88, ssf / 1.42));
    const widthBonus = 1 + (cfg.tireWidth - 205) * 0.0008;
    const chassisGripMult = ssfFactor * cfg.suspGripMult * cfg.cornerBalanceFactor * widthBonus;

    const dryLimitG = Math.round(cfg.tireDryMu * chassisGripMult * 100) / 100;
    const wetLimitG = Math.round(cfg.tireWetMu * chassisGripMult * 100) / 100;

    return {
      telemetry,
      summary: {
        totalDistKm: cumDist / 1000,
        durationSec: rawPts[n - 1][3] - rawPts[0][3],
        maxSpeed,
        maxLongG,
        maxBrakeG: Math.abs(maxBrakeG),
        maxLatG,
        maxCombG,
        minEle,
        maxEle,
        totalEleGain,
        rhoAvg,
        effectiveMass,
        wheelInertiaMass,
        totalLossPct: totalLossRatio * 100,
        tireOuterDiamMm: tireGeom.outerDiamM * 1000,
        peakMeasuredHp,
        peakCorrectedHp,
        peakMeasuredTq,
        peakCorrectedTq,
        estTopSpeedKmh: topSpeedRes.estTopSpeedKmh,
        aeroHpAtTop: topSpeedRes.aeroHpAtTop,
        rollHpAtTop: topSpeedRes.rollHpAtTop,
        dryLimitG,
        wetLimitG,
        hasImu,
        sampleRateHz,
        dynoSampleCount: dynoSamples.length,
        wotRuns
      },
      dyno: {
        rpms: oem.rpms,
        oemHp: oem.hpArr,
        oemTq: oem.tqArr,
        measuredHp: mHpFilled,
        measuredTq: mTqFilled,
        correctedHp: cHpFilled,
        correctedTq: cTqFilled,
        rawSamples: dynoSamples
      },
      speedSweep: topSpeedRes.speedSweep
    };
  }

  function fitDynoCurvesFromSamples(samples, cfg, usePhysicsWeight = false) {
    const oem = buildOemCurve(cfg);
    const measuredHpCurve = new Array(oem.rpms.length).fill(null);
    const measuredTqCurve = new Array(oem.rpms.length).fill(null);
    const correctedHpCurve = new Array(oem.rpms.length).fill(null);
    const correctedTqCurve = new Array(oem.rpms.length).fill(null);

    const kernelBandwidth = Math.max(180, cfg.redline * 0.045);
    const kernelWindow = 2.0 * kernelBandwidth;
    const minSampleRpm = samples.length > 0 ? Math.min(...samples.map((s) => s.rpm)) : Infinity;
    const maxSampleRpm = samples.length > 0 ? Math.max(...samples.map((s) => s.rpm)) : -Infinity;

    oem.rpms.forEach((rpm, idx) => {
      if (rpm < minSampleRpm - 125 || rpm > maxSampleRpm + 125) return;
      const bin = samples.filter((s) => Math.abs(s.rpm - rpm) <= kernelWindow);
      if (bin.length >= 1) {
        let filtered = bin;
        if (bin.length >= 4) {
          const vals = bin.map((s) => s.correctedHp).sort((a, b) => a - b);
          const med = vals[Math.floor(vals.length / 2)];
          const devs = vals.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
          const mad = Math.max(4.0, devs[Math.floor(devs.length / 2)]);
          const keep = bin.filter((s) => Math.abs(s.correctedHp - med) <= 2.4 * mad);
          if (keep.length >= 2) filtered = keep;
        }

        let wSum = 0;
        let kSum = 0;
        let mHpSum = 0;
        let cHpSum = 0;
        filtered.forEach((s) => {
          const u = (s.rpm - rpm) / kernelBandwidth;
          const kW = Math.exp(-0.5 * u * u);
          const physW = usePhysicsWeight ? (s.inertiaWeight || 1.0) : 1.0;
          const w = kW * physW;
          kSum += kW;
          wSum += w;
          mHpSum += s.measuredHp * w;
          cHpSum += s.correctedHp * w;
        });

        if (kSum >= 0.35 && wSum > 0) {
          const mHp = mHpSum / wSum;
          const cHp = cHpSum / wSum;
          measuredHpCurve[idx] = Math.round(mHp * 10) / 10;
          correctedHpCurve[idx] = Math.round(cHp * 10) / 10;
          measuredTqCurve[idx] = Math.round(((mHp * TORQUE_CONST) / rpm) * 10) / 10;
          correctedTqCurve[idx] = Math.round(((cHp * TORQUE_CONST) / rpm) * 10) / 10;
        }
      }
    });

    function fillGaps(arr) {
      const validIndices = arr.map((v, i) => (v !== null ? i : -1)).filter((i) => i >= 0);
      if (validIndices.length < 2) return arr;
      const res = [...arr];
      for (let k = 0; k < validIndices.length - 1; k++) {
        const i1 = validIndices[k];
        const i2 = validIndices[k + 1];
        for (let j = i1 + 1; j < i2; j++) {
          const t = (j - i1) / (i2 - i1);
          res[j] = Math.round((arr[i1] + t * (arr[i2] - arr[i1])) * 10) / 10;
        }
      }
      return res;
    }

    const measuredHp = fillGaps(measuredHpCurve);
    const correctedHp = fillGaps(correctedHpCurve);
    const measuredTq = fillGaps(measuredTqCurve);
    const correctedTq = fillGaps(correctedTqCurve);

    let peakMeasuredHp = 0;
    let peakCorrectedHp = 0;
    let peakMeasuredTq = 0;
    let peakCorrectedTq = 0;
    measuredHp.forEach((v) => { if (v !== null && v > peakMeasuredHp) peakMeasuredHp = v; });
    correctedHp.forEach((v) => { if (v !== null && v > peakCorrectedHp) peakCorrectedHp = v; });
    measuredTq.forEach((v) => { if (v !== null && v > peakMeasuredTq) peakMeasuredTq = v; });
    correctedTq.forEach((v) => { if (v !== null && v > peakCorrectedTq) peakCorrectedTq = v; });

    return {
      rpms: oem.rpms,
      oemHp: oem.hpArr,
      oemTq: oem.tqArr,
      measuredHp,
      measuredTq,
      correctedHp,
      correctedTq,
      peakMeasuredHp,
      peakCorrectedHp,
      peakMeasuredTq,
      peakCorrectedTq
    };
  }

  function calcTopSpeedSweep(peakCorrectedHp, rhoAvg, totalMass, totalLossRatio, cfg) {
    const hasValidDyno = peakCorrectedHp > 20;
    const availEngineHp = hasValidDyno ? peakCorrectedHp : 0;
    const netEngineHp = Math.max(0, availEngineHp - Math.max(0, cfg.acLoadHp || 0));
    const availWheelWatts = netEngineHp * (1 - totalLossRatio) * HP_WATTS;

    let estTopSpeedKmh = 0;
    let aeroWattsAtTop = 0;
    let rollWattsAtTop = 0;
    const speedSweep = [];
    for (let vKmh = 20; vKmh <= 300; vKmh += 2) {
      const v = vKmh / 3.6;
      const vRel = Math.max(0, v + cfg.headwindKmh / 3.6);
      const fAero = 0.5 * rhoAvg * cfg.cd * cfg.frontalArea * vRel * vRel;
      const crrDyn = cfg.crr * (1 + Math.pow(vKmh / 160, 2) * 0.35);
      const fRoll = crrDyn * totalMass * G;
      const pRoadWatts = (fAero + fRoll) * v;
      speedSweep.push({
        vKmh,
        roadHp: pRoadWatts / HP_WATTS,
        availWheelHp: availWheelWatts / HP_WATTS
      });
      if (hasValidDyno && pRoadWatts <= availWheelWatts) {
        estTopSpeedKmh = vKmh;
        aeroWattsAtTop = fAero * v;
        rollWattsAtTop = fRoll * v;
      }
    }
    return {
      estTopSpeedKmh,
      aeroHpAtTop: aeroWattsAtTop / HP_WATTS,
      rollHpAtTop: rollWattsAtTop / HP_WATTS,
      speedSweep
    };
  }

  function analyzeCombinedPower(trackItems, cfg) {
    const results = [];
    const allRuns = [];
    const allSamples = [];

    trackItems.forEach((item) => {
      if (!item || !item.track) return;
      const itemCfg = {
        ...cfg,
        acLoadHp: typeof item.acLoadHp === 'number' ? item.acLoadHp : (cfg.acLoadHp || 0),
        wotStartGear: typeof item.wotStartGear === 'number' ? item.wotStartGear : (cfg.wotStartGear || 0)
      };
      const res = analyzeTrack(item.track, itemCfg);
      if (!res) return;
      results.push({ item, res });

      res.summary.wotRuns.forEach((r, idx) => {
        allRuns.push({
          ...r,
          trackKey: item.key,
          trackName: item.name,
          acLoadHp: itemCfg.acLoadHp,
          runIndexInTrack: idx + 1
        });
      });

      res.dyno.rawSamples.forEach((s) => {
        allSamples.push({
          ...s,
          trackKey: item.key,
          trackName: item.name
        });
      });
    });

    if (results.length === 0) return null;

    // Partition into low/mid-drag acceleration samples and high-drag top-speed samples
    const accelSamples = allSamples.filter((s) => s.aeroRollSharePct < 45 || s.speed < 145);
    const highDragSamples = allSamples.filter((s) => s.aeroRollSharePct >= 45 && s.speed >= 145);

    // Cross-validate overlapping RPM zone to estimate implied tailwind/headwind on high-drag runs
    let impliedWindKmh = 0;
    let windCalibrated = false;
    let overlapCount = 0;

    if (accelSamples.length >= 2 && highDragSamples.length >= 2) {
      const diffs = [];
      let sumVms = 0;
      let sumRho = 0;
      let sumLoss = 0;
      highDragSamples.forEach((hs) => {
        const nearAccel = accelSamples.filter((as) => Math.abs(as.rpm - hs.rpm) <= 220);
        if (nearAccel.length > 0) {
          const sortedHp = nearAccel.map((s) => s.correctedHp).sort((a, b) => a - b);
          const topHalf = sortedHp.slice(Math.floor(sortedHp.length / 2));
          const baseHp = topHalf.reduce((a, b) => a + b, 0) / topHalf.length;
          diffs.push(hs.correctedHp - baseHp);
          sumVms += hs.vDynoMs;
          sumRho += hs.rho;
          sumLoss += hs.totalLossRatio;
          overlapCount++;
        }
      });

      if (overlapCount >= 2) {
        const avgDeltaHp = diffs.reduce((a, b) => a + b, 0) / diffs.length;
        const avgVms = sumVms / overlapCount;
        const avgRho = sumRho / overlapCount;
        const avgLoss = sumLoss / overlapCount;
        const denom = Math.max(120, avgRho * cfg.cd * cfg.frontalArea * avgVms * avgVms);
        const deltaVms = -(avgDeltaHp * (1 - avgLoss) * HP_WATTS) / denom;
        impliedWindKmh = Math.max(-25, Math.min(25, Math.round(deltaVms * 3.6 * 10) / 10));
        windCalibrated = true;
      }
    }

    // Calibrate high-drag samples using implied wind speed while preserving low-drag acceleration samples
    const calibratedSamples = allSamples.map((s) => {
      if (!windCalibrated || s.aeroRollSharePct < 45 || s.speed < 145) {
        return s;
      }
      const vRelCal = Math.max(0, s.vDynoMs + (cfg.headwindKmh + impliedWindKmh) / 3.6);
      const fAeroCal = 0.5 * s.rho * cfg.cd * cfg.frontalArea * vRelCal * vRelCal;
      const pWheelTotalCal = (s.fAccelEffN + fAeroCal + s.fRollN + s.fGradeN) * s.vDynoMs;
      const calHp = pWheelTotalCal > 0
        ? (pWheelTotalCal / (1 - s.totalLossRatio) / HP_WATTS + s.acLoadHp)
        : 0;
      return {
        ...s,
        correctedHp: Math.round(calHp * 10) / 10,
        correctedTq: Math.round(((calHp * TORQUE_CONST) / Math.max(800, s.rpm)) * 10) / 10
      };
    });

    const combinedDyno = fitDynoCurvesFromSamples(calibratedSamples, cfg, true);
    const accelOnlyDyno = accelSamples.length >= 2 ? fitDynoCurvesFromSamples(accelSamples, cfg, false) : null;
    const topspeedOnlyDyno = highDragSamples.length >= 2 ? fitDynoCurvesFromSamples(highDragSamples, cfg, false) : null;

    const totalMass = cfg.curbWeight + cfg.driverWeight;
    const totalLossRatio = Math.min(0.35, Math.max(0.05, cfg.drivetrainLossPct / 100));
    const avgRho = results.reduce((a, b) => a + b.res.summary.rhoAvg, 0) / results.length;
    const topSpeedRes = calcTopSpeedSweep(combinedDyno.peakCorrectedHp, avgRho, totalMass, totalLossRatio, cfg);

    // Primary track for telemetry/map/G-G display (prefer first track with WOT runs or first item)
    const primaryEntry = results.find((r) => r.res.summary.wotRuns.length > 0) || results[0];
    const maxRealSpeedKmh = Math.max(...results.map((r) => r.res.summary.maxSpeed));
    const maxLongG = Math.max(...results.map((r) => r.res.summary.maxLongG));
    const maxBrakeG = Math.max(...results.map((r) => r.res.summary.maxBrakeG));
    const maxLatG = Math.max(...results.map((r) => r.res.summary.maxLatG));
    const maxCombG = Math.max(...results.map((r) => r.res.summary.maxCombG));
    const totalDistKm = results.reduce((a, b) => a + b.res.summary.totalDistKm, 0);

    return {
      isCombined: true,
      primaryRes: primaryEntry.res,
      primaryTrack: primaryEntry.item.track,
      telemetry: primaryEntry.res.telemetry,
      allRuns,
      trackResults: results,
      windCalibrated,
      impliedWindKmh,
      overlapCount,
      accelSampleCount: accelSamples.length,
      highDragSampleCount: highDragSamples.length,
      summary: {
        ...primaryEntry.res.summary,
        totalDistKm,
        maxSpeed: maxRealSpeedKmh,
        maxLongG,
        maxBrakeG,
        maxLatG,
        maxCombG,
        peakMeasuredHp: combinedDyno.peakMeasuredHp,
        peakCorrectedHp: combinedDyno.peakCorrectedHp,
        peakMeasuredTq: combinedDyno.peakMeasuredTq,
        peakCorrectedTq: combinedDyno.peakCorrectedTq,
        estTopSpeedKmh: topSpeedRes.estTopSpeedKmh,
        aeroHpAtTop: topSpeedRes.aeroHpAtTop,
        rollHpAtTop: topSpeedRes.rollHpAtTop,
        dynoSampleCount: calibratedSamples.length,
        wotRuns: allRuns
      },
      dyno: {
        ...combinedDyno,
        rawSamples: calibratedSamples,
        accelCorrectedHp: accelOnlyDyno ? accelOnlyDyno.correctedHp : null,
        topspeedCorrectedHp: topspeedOnlyDyno ? topspeedOnlyDyno.correctedHp : null
      },
      speedSweep: topSpeedRes.speedSweep
    };
  }

  return {
    parseGpxText,
    analyzeTrack,
    analyzeCombinedPower,
    calcTireGeometry
  };
})();
