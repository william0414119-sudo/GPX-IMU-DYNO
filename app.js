(function () {
  const state = {
    activeTrackKey: 'accel',
    customTrack: null,
    recordedPoints: null,
    mapMode: 'speed', // 'speed' | 'g'
    mapGType: 'combG',
    dynoViewMode: 'smooth', // 'smooth' | 'overlay'
    showOemRef: false,
    combinedSources: {
      accel: { enabled: true, acLoadHp: 0, label: '範例1：加速測試' },
      corner: { enabled: true, acLoadHp: 0, label: '範例2：彎道測試' },
      topspeed: { enabled: true, acLoadHp: 4.5, label: '範例3：極速測試' },
      custom: { enabled: true, acLoadHp: 0, label: '自訂上傳軌跡' }
    },
    analysis: null,
    charts: {
      dyno: null,
      topspeed: null,
      distance: null,
      wotSpeed: null
    },
    wotRunIndex: 0,
    routeScreenPts: [],
    hoverIndex: -1,
    routeView: {
      zoom: 1,
      panX: 0,
      panY: 0,
      isDragging: false,
      moved: false,
      dragStartX: 0,
      dragStartY: 0,
      panStartX: 0,
      panStartY: 0,
      pinchDist: 0
    }
  };

  // Color scales
  function speedToColor(t) {
    // 0 (blue) -> 0.25 (cyan) -> 0.5 (emerald) -> 0.75 (amber) -> 1 (red)
    t = Math.max(0, Math.min(1, t));
    const stops = [
      [37, 99, 235],   // blue
      [6, 182, 212],   // cyan
      [16, 185, 129],  // green
      [245, 158, 11],  // amber
      [220, 38, 38]    // red
    ];
    const scaled = t * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(scaled));
    const f = scaled - idx;
    const r = Math.round(stops[idx][0] + f * (stops[idx + 1][0] - stops[idx][0]));
    const g = Math.round(stops[idx][1] + f * (stops[idx + 1][1] - stops[idx][1]));
    const b = Math.round(stops[idx][2] + f * (stops[idx + 1][2] - stops[idx][2]));
    return `rgb(${r},${g},${b})`;
  }

  function gToColor(t) {
    // High G = vibrant magenta/red, Low G = cool slate/blue
    t = Math.max(0, Math.min(1, t));
    const stops = [
      [100, 116, 139], // slate
      [14, 165, 233],  // sky
      [234, 179, 8],   // yellow
      [249, 115, 22],  // orange
      [190, 18, 60]    // rose-red
    ];
    const scaled = t * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(scaled));
    const f = scaled - idx;
    const r = Math.round(stops[idx][0] + f * (stops[idx + 1][0] - stops[idx][0]));
    const g = Math.round(stops[idx][1] + f * (stops[idx + 1][1] - stops[idx][1]));
    const b = Math.round(stops[idx][2] + f * (stops[idx + 1][2] - stops[idx][2]));
    return `rgb(${r},${g},${b})`;
  }

  const el = (id) => document.getElementById(id);

  function initDropdowns() {
    const db = window.VEHICLE_DB;
    const modelSel = el('cfg-model');
    const brands = [...new Set(db.models.map((m) => m.brand))];
    brands.forEach((brand) => {
      const grp = document.createElement('optgroup');
      grp.label = brand;
      db.models
        .filter((m) => m.brand === brand)
        .forEach((m) => {
          const opt = document.createElement('option');
          opt.value = m.id;
          opt.textContent = m.name;
          grp.appendChild(opt);
        });
      modelSel.appendChild(grp);
    });

    const transSel = el('cfg-transmission');
    db.transmissions.forEach((t) => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `${t.name} (損耗 ${t.lossPct}%)`;
      transSel.appendChild(opt);
    });

    const suspSel = el('cfg-suspension');
    db.suspensions.forEach((s) => {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.id;
      suspSel.appendChild(opt);
    });

    const dtSel = el('cfg-drivetrain');
    db.drivetrains.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.name;
      dtSel.appendChild(opt);
    });

    const tireSel = el('cfg-tire');
    db.tires.forEach((t) => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = `${t.name} (乾${t.dryMu} / 濕${t.wetMu})`;
      tireSel.appendChild(opt);
    });

    applyModelPreset('focus_mk2_tdci');
  }

  function applyModelPreset(modelId) {
    const db = window.VEHICLE_DB;
    const m = db.models.find((x) => x.id === modelId) || db.models[0];
    el('cfg-model').value = m.id;
    el('cfg-engine').value = m.engine;
    el('cfg-oem-hp').value = m.oemHp;
    el('cfg-oem-hp-rpm').value = m.oemHpRpm;
    el('cfg-oem-tq').value = m.oemTorque;
    el('cfg-oem-tq-rpm').value = m.oemTorqueRpm;
    el('cfg-redline').value = m.redline;
    el('cfg-transmission').value = m.transmission;
    el('cfg-suspension').value = m.suspension;
    el('cfg-drivetrain').value = m.drivetrain;
    el('cfg-final-drive').value = m.finalDrive;
    el('cfg-final-drive-high').value = m.finalDriveHigh || '';
    el('cfg-top-gear').value = m.topGearRatio;
    el('cfg-gear-ratios').value = Array.isArray(m.gearRatios) ? m.gearRatios.join(' / ') : '';
    el('cfg-wheelbase').value = m.wheelbase;
    el('cfg-track-f').value = m.trackFront;
    el('cfg-track-r').value = m.trackRear;
    el('cfg-curb-weight').value = m.curbWeight;
    el('cfg-driver-weight').value = m.driverWeight;
    el('cfg-cg-height').value = m.cgHeight;
    el('cfg-cd').value = m.cd;
    el('cfg-area').value = m.frontalArea;

    // Set ambient defaults if empty
    if (!el('cfg-temp').value) el('cfg-temp').value = 22;
    if (!el('cfg-pressure').value) el('cfg-pressure').value = 1013;
    if (!el('cfg-wind').value) el('cfg-wind').value = 0;

    // Loss from transmission + drivetrain
    updateDrivetrainLossFromSelectors();

    // Tire preset
    applyTirePreset(m.tireModel);
    el('cfg-tire-w').value = m.tireWidth;
    el('cfg-tire-ar').value = m.tireAspect;
    el('cfg-wheel-in').value = m.wheelInch;
    el('cfg-wheel-j').value = m.wheelWidthJ;
    el('cfg-wheel-et').value = m.wheelEt;
    el('cfg-wheel-wt').value = m.wheelTireWeight;
  }

  function updateDrivetrainLossFromSelectors() {
    const db = window.VEHICLE_DB;
    const tr = db.transmissions.find((x) => x.id === el('cfg-transmission').value) || db.transmissions[0];
    const dt = db.drivetrains.find((x) => x.id === el('cfg-drivetrain').value) || db.drivetrains[0];
    el('cfg-loss').value = (tr.lossPct + dt.extraLossPct).toFixed(1);
  }

  function applyTirePreset(tireId) {
    const db = window.VEHICLE_DB;
    const t = db.tires.find((x) => x.id === tireId) || db.tires[0];
    el('cfg-tire').value = t.id;
    el('cfg-dry-mu').value = t.dryMu;
    el('cfg-wet-mu').value = t.wetMu;
    el('cfg-crr').value = t.crr;
  }

  function readConfig() {
    const db = window.VEHICLE_DB;
    const model = db.models.find((x) => x.id === el('cfg-model').value) || db.models[0];
    const tr = db.transmissions.find((x) => x.id === el('cfg-transmission').value) || db.transmissions[0];
    const susp = db.suspensions.find((x) => x.id === el('cfg-suspension').value) || db.suspensions[0];
    const dt = db.drivetrains.find((x) => x.id === el('cfg-drivetrain').value) || db.drivetrains[0];

    return {
      modelId: model.id,
      fuelType: model.fuelType,
      idleRpm: model.idleRpm,
      engine: el('cfg-engine').value,
      oemHp: parseFloat(el('cfg-oem-hp').value) || 136,
      oemHpRpm: parseFloat(el('cfg-oem-hp-rpm').value) || 4000,
      oemTorque: parseFloat(el('cfg-oem-tq').value) || 320,
      oemTorqueRpm: parseFloat(el('cfg-oem-tq-rpm').value) || 2000,
      redline: parseFloat(el('cfg-redline').value) || 4750,
      transmission: tr.id,
      inertiaFactor: tr.inertiaFactor,
      suspension: susp.id,
      suspGripMult: susp.gripMult,
      drivetrain: dt.id,
      cornerBalanceFactor: dt.cornerBalanceFactor,
      finalDrive: parseFloat(el('cfg-final-drive').value) || 3.56,
      finalDriveHigh: parseFloat(el('cfg-final-drive-high').value) || 0,
      topGearRatio: parseFloat(el('cfg-top-gear').value) || 0.68,
      gearRatios: (el('cfg-gear-ratios').value || '')
        .split(/[\/,\s]+/)
        .map((v) => parseFloat(v))
        .filter((v) => !isNaN(v) && v > 0),
      wheelbase: parseFloat(el('cfg-wheelbase').value) || 2640,
      trackFront: parseFloat(el('cfg-track-f').value) || 1535,
      trackRear: parseFloat(el('cfg-track-r').value) || 1531,
      curbWeight: parseFloat(el('cfg-curb-weight').value) || 1390,
      driverWeight: parseFloat(el('cfg-driver-weight').value) || 75,
      cgHeight: parseFloat(el('cfg-cg-height').value) || 0.54,
      cd: parseFloat(el('cfg-cd').value) || 0.31,
      frontalArea: parseFloat(el('cfg-area').value) || 2.24,
      drivetrainLossPct: parseFloat(el('cfg-loss').value) || 12.5,
      ambientTempC: parseFloat(el('cfg-temp').value) || 22,
      pressureHpa: parseFloat(el('cfg-pressure').value) || 1013,
      headwindKmh: parseFloat(el('cfg-wind').value) || 0,
      acLoadHp: Math.max(0, parseFloat(el('cfg-ac-load').value) || 0),
      tireWidth: parseFloat(el('cfg-tire-w').value) || 215,
      tireAspect: parseFloat(el('cfg-tire-ar').value) || 55,
      wheelInch: parseFloat(el('cfg-wheel-in').value) || 17,
      wheelWidthJ: parseFloat(el('cfg-wheel-j').value) || 7.5,
      wheelEt: parseFloat(el('cfg-wheel-et').value) || 45,
      wheelTireWeight: parseFloat(el('cfg-wheel-wt').value) || 20.5,
      tireDryMu: parseFloat(el('cfg-dry-mu').value) || 1.05,
      tireWetMu: parseFloat(el('cfg-wet-mu').value) || 0.91,
      crr: parseFloat(el('cfg-crr').value) || 0.0085,
      wotStartGear: parseInt(el('wot-start-gear').value, 10) || 0,
      wotShiftRule: (el('wot-shift-rule').value || '').trim()
    };
  }

  function getActiveTrack() {
    if (state.activeTrackKey === 'custom' && state.customTrack) {
      return state.customTrack;
    }
    return window.SAMPLE_TRACKS[state.activeTrackKey];
  }

  function updateTrackButtons() {
    document.querySelectorAll('.track-btn').forEach((btn) => {
      const k = btn.getAttribute('data-track');
      if (k === state.activeTrackKey) {
        btn.className = 'track-btn px-3 py-1.5 rounded-md text-xs font-semibold bg-red-600 text-white shadow-sm transition';
      } else {
        btn.className = 'track-btn px-3 py-1.5 rounded-md text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-700 transition';
      }
    });
  }

  function renderCombinedSourceBar() {
    const bar = el('combined-source-bar');
    const list = el('combined-source-list');
    if (state.activeTrackKey !== 'combined') {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');

    const keys = ['accel', 'corner', 'topspeed'];
    if (state.customTrack) keys.push('custom');

    list.innerHTML = keys.map((k) => {
      const src = state.combinedSources[k];
      const trackName = k === 'custom' && state.customTrack ? state.customTrack.name : src.label;
      return `
        <div class="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white border ${src.enabled ? 'border-emerald-300 shadow-xs' : 'border-slate-200 opacity-65'}">
          <label class="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800">
            <input type="checkbox" class="comb-src-chk rounded text-emerald-600 focus:ring-emerald-500" data-key="${k}" ${src.enabled ? 'checked' : ''} />
            <span>${trackName}</span>
          </label>
          <select class="comb-src-ac text-[11px] bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 text-slate-700" data-key="${k}">
            <option value="0" ${src.acLoadHp === 0 ? 'selected' : ''}>關冷氣 (0 hp)</option>
            <option value="4.5" ${src.acLoadHp === 4.5 ? 'selected' : ''}>開冷氣 (+4.5 hp)</option>
          </select>
        </div>
      `;
    }).join('');

    list.querySelectorAll('.comb-src-chk').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const k = e.target.getAttribute('data-key');
        state.combinedSources[k].enabled = e.target.checked;
        runAnalysis();
      });
    });
    list.querySelectorAll('.comb-src-ac').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const k = e.target.getAttribute('data-key');
        state.combinedSources[k].acLoadHp = parseFloat(e.target.value) || 0;
        runAnalysis();
      });
    });
  }

  function renderWotEvalTable(res) {
    const tbody = el('wot-eval-tbody');
    const badge = el('wot-eval-count-badge');
    const runs = res && res.summary && res.summary.wotRuns ? res.summary.wotRuns : [];

    badge.textContent = runs.length > 0 ? `共 ${runs.length} 段全油門` : '0 段全油門';
    if (runs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10" class="py-4 px-3 text-center text-slate-400">目前軌跡未偵測到完整全油門加速段落</td></tr>';
      return;
    }

    tbody.innerHTML = runs.map((r, idx) => {
      const srcLabel = res.isCombined
        ? `<div class="font-semibold text-slate-800">${r.trackName}</div><div class="text-[11px] text-slate-500">段落 #${r.runIndexInTrack}</div>`
        : `<span class="font-semibold text-slate-800">段落 #${idx + 1}</span>`;
      const rpmText = r.rpmMin > 0 ? `${r.rpmMin} ~ ${r.rpmMax}` : '--';
      const cntText = r.sampleCount > 0
        ? `<span class="font-semibold text-emerald-700">${r.sampleCount} 點</span>`
        : `<span class="text-amber-600">0 點 (低檔排除 ${r.rawSampleCount || 0})</span>`;
      const hpText = r.peakCorrectedHp > 0
        ? `<span class="font-bold text-emerald-700">${r.peakCorrectedHp.toFixed(1)} hp</span> <span class="text-slate-400">/</span> <span class="text-red-600">${r.peakMeasuredHp.toFixed(1)} whp</span>`
        : '--';
      const tqText = r.peakCorrectedTq > 0 ? `${r.peakCorrectedTq.toFixed(1)} Nm` : '--';
      const dragCls = r.avgAeroRollSharePct < 35 ? 'text-emerald-700 bg-emerald-50' : (r.avgAeroRollSharePct < 60 ? 'text-amber-700 bg-amber-50' : 'text-sky-700 bg-sky-50');
      const dragText = r.rawSampleCount > 0
        ? `<span class="px-1.5 py-0.5 rounded font-semibold ${dragCls}">${r.avgAeroRollSharePct.toFixed(1)}%</span>`
        : '--';
      const weightText = r.rawSampleCount > 0 ? r.avgInertiaWeight.toFixed(2) : '--';

      return `
        <tr class="hover:bg-slate-50/80">
          <td class="py-2 px-2.5">${srcLabel}</td>
          <td class="py-2 px-2.5 font-medium text-slate-800">${r.v0.toFixed(1)} → ${r.v1.toFixed(1)} km/h</td>
          <td class="py-2 px-2.5 text-slate-600">${r.dur.toFixed(1)}s / ${r.avgG.toFixed(2)}G</td>
          <td class="py-2 px-2.5 font-medium text-slate-700">${r.gearsUsed || '--'}</td>
          <td class="py-2 px-2.5 text-slate-600">${rpmText}</td>
          <td class="py-2 px-2.5">${cntText}</td>
          <td class="py-2 px-2.5">${hpText}</td>
          <td class="py-2 px-2.5 font-medium text-slate-800">${tqText}</td>
          <td class="py-2 px-2.5">${dragText}</td>
          <td class="py-2 px-2.5 font-semibold text-slate-700">${weightText}</td>
        </tr>
      `;
    }).join('');
  }

  function runAnalysis() {
    const cfg = readConfig();
    let res = null;
    let activeTrackForMeta = null;

    if (state.activeTrackKey === 'combined') {
      renderCombinedSourceBar();
      const trackItems = [];
      ['accel', 'corner', 'topspeed', 'custom'].forEach((k) => {
        const src = state.combinedSources[k];
        if (!src || !src.enabled) return;
        const tr = k === 'custom' ? state.customTrack : window.SAMPLE_TRACKS[k];
        if (tr) {
          trackItems.push({
            key: k,
            name: k === 'custom' ? tr.name : src.label,
            track: tr,
            acLoadHp: src.acLoadHp
          });
        }
      });
      if (trackItems.length === 0) {
        el('combined-calibration-badge').textContent = '請至少勾選 1 份軌跡來源';
        return;
      }
      res = window.PhysicsEngine.analyzeCombinedPower(trackItems, cfg);
      if (!res) return;
      activeTrackForMeta = res.primaryTrack;

      const calBadge = el('combined-calibration-badge');
      if (res.windCalibrated) {
        const windStr = res.impliedWindKmh <= 0
          ? `順風 ${Math.abs(res.impliedWindKmh).toFixed(1)} km/h`
          : `逆風 ${res.impliedWindKmh.toFixed(1)} km/h`;
        calBadge.textContent = `重疊轉速交叉校驗 (${res.overlapCount} 點) ｜ 反推極速段等效風速：${windStr}`;
      } else {
        calBadge.textContent = `已納入 ${res.trackResults.length} 份軌跡 ｜ 慣性加權融合 (${res.summary.dynoSampleCount} 點)`;
      }
    } else {
      el('combined-source-bar').classList.add('hidden');
      const track = getActiveTrack();
      if (!track) return;
      activeTrackForMeta = track;
      res = window.PhysicsEngine.analyzeTrack(track, cfg);
      if (!res) return;
    }

    state.analysis = res;
    const s = res.summary;
    const rateTag = s.hasImu ? `GPS+IMU 融合 ${s.sampleRateHz}Hz` : `${s.sampleRateHz || 1}Hz GPS`;
    el('track-meta-badge').textContent = res.isCombined
      ? `綜合評估 (${res.trackResults.length} 份軌跡) ｜ ${s.wotRuns.length} 段全油門 ｜ 總里程 ${s.totalDistKm.toFixed(2)} km`
      : `${activeTrackForMeta.name} ｜ ${rateTag} ｜ ${activeTrackForMeta.points.length.toLocaleString()} 點 ｜ ${s.totalDistKm.toFixed(2)} km`;

    // WOT acceleration segment status badge
    const wotBadge = el('wot-status-badge');
    const wotSel = el('wot-run-select');
    const btnPng = el('btn-export-wot-png');
    const btnCsv = el('btn-export-wot-csv');

    if (s.wotRuns && s.wotRuns.length > 0) {
      if (res.isCombined) {
        wotBadge.className = 'mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200';
        wotBadge.textContent = `綜合融合 ${s.wotRuns.length} 段全油門（共 ${s.dynoSampleCount} 個慣性加權樣本；低風阻 ${res.accelSampleCount} 點 ＋ 高速極速 ${res.highDragSampleCount} 點）`;
      } else {
        const desc = s.wotRuns
          .map((r, idx) => `#${idx + 1}: ${r.v0.toFixed(0)}→${r.v1.toFixed(0)} km/h (${r.dur.toFixed(1)}s, ${r.gearsUsed || '--'}, 均G ${r.avgG.toFixed(2)}G)`)
          .join(' ｜ ');
        wotBadge.className = 'mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200';
        wotBadge.textContent = `已鎖定 ${s.wotRuns.length} 段完整全油門加速段：${desc}`;
      }

      wotSel.innerHTML = s.wotRuns
        .map((r, idx) => {
          const prefix = res.isCombined ? `${r.trackName} #${r.runIndexInTrack}` : `加速段 #${idx + 1}`;
          return `<option value="${idx}">${prefix}：${r.v0.toFixed(0)}→${r.v1.toFixed(0)} km/h (${r.dur.toFixed(1)}s)</option>`;
        })
        .join('');
      if (state.wotRunIndex >= s.wotRuns.length) state.wotRunIndex = 0;
      wotSel.value = String(state.wotRunIndex);
      wotSel.classList.toggle('hidden', s.wotRuns.length <= 1);
      btnPng.disabled = false;
      btnCsv.disabled = false;
    } else {
      wotBadge.className = 'mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200';
      wotBadge.textContent = '本軌跡未偵測到完整全油門加速段（已排除部分油門路段，無實測馬力與極速推估）';
      wotSel.classList.add('hidden');
      btnPng.disabled = true;
      btnCsv.disabled = true;
    }

    // KPIs
    el('kpi-corr-hp').textContent = s.peakCorrectedHp > 0 ? s.peakCorrectedHp.toFixed(1) : 'N/A';
    el('kpi-hp-sub').textContent = state.showOemRef
      ? `原廠參考: ${cfg.oemHp} hp ｜ 實測輪上: ${s.peakMeasuredHp > 0 ? s.peakMeasuredHp.toFixed(1) : '--'} whp`
      : `實測純輪上馬力: ${s.peakMeasuredHp > 0 ? s.peakMeasuredHp.toFixed(1) : '--'} whp（${res.isCombined ? '跨軌慣性加權融合' : '純物理實測反推'}）`;

    el('kpi-corr-tq').textContent = s.peakCorrectedTq > 0 ? s.peakCorrectedTq.toFixed(1) : 'N/A';
    el('kpi-tq-sub').textContent = state.showOemRef
      ? `原廠參考: ${cfg.oemTorque} Nm ｜ 實測輪上: ${s.peakMeasuredTq > 0 ? s.peakMeasuredTq.toFixed(1) : '--'} Nm`
      : `實測純輪上扭力: ${s.peakMeasuredTq > 0 ? s.peakMeasuredTq.toFixed(1) : '--'} Nm`;

    el('kpi-est-top').textContent = s.estTopSpeedKmh > 0 ? s.estTopSpeedKmh.toFixed(0) : '--';
    el('kpi-top-sub').textContent = `實測最高速: ${s.maxSpeed.toFixed(1)} km/h`;

    el('kpi-max-g').textContent = `${s.maxCombG.toFixed(2)} / ${s.maxLatG.toFixed(2)}`;
    el('kpi-g-sub').textContent = `乾抓極限: ${s.dryLimitG.toFixed(2)} G ｜ 濕抓極限: ${s.wetLimitG.toFixed(2)} G`;

    // Physics breakdown
    el('phys-eff-mass').textContent = `${s.effectiveMass.toFixed(0)} kg`;
    el('phys-wheel-inertia').textContent = `+${s.wheelInertiaMass.toFixed(1)} kg`;
    el('phys-rho').textContent = `${s.rhoAvg.toFixed(3)} kg/m³`;
    el('phys-aero-hp').textContent = `${s.aeroHpAtTop.toFixed(1)} hp (${(s.aeroHpAtTop * 0.7355).toFixed(1)} kW)`;
    el('phys-roll-hp').textContent = `${s.rollHpAtTop.toFixed(1)} hp (${(s.rollHpAtTop * 0.7355).toFixed(1)} kW)`;
    el('phys-tire-ele').textContent = `${s.tireOuterDiamMm.toFixed(0)} mm / ${s.minEle.toFixed(0)}~${s.maxEle.toFixed(0)} m`;

    el('dist-summary-text').textContent = `總里程 ${s.totalDistKm.toFixed(2)} km ｜ 總爬升 +${s.totalEleGain.toFixed(0)} m ｜ 最大加速 +${s.maxLongG.toFixed(2)}G / 煞車 -${s.maxBrakeG.toFixed(2)}G`;

    renderDynoChart(res);
    renderTopSpeedChart(res);
    renderWotEvalTable(res);
    renderWotSpeedChart(res);
    renderDistanceChart(res);
    renderRouteCanvas();
    renderGGCanvas();
  }

  function renderDynoChart(res) {
    const ctx = el('dyno-chart').getContext('2d');
    if (state.charts.dyno) state.charts.dyno.destroy();

    const toXY = (arr) => res.dyno.rpms.map((rpm, idx) => (arr[idx] !== null ? { x: rpm, y: arr[idx] } : null)).filter(Boolean);
    const minRpm = res.dyno.rpms[0] || 1000;
    const maxRpm = res.dyno.rpms[res.dyno.rpms.length - 1] || 5000;

    const datasets = [
      {
        label: '實測輪上馬力 (whp)',
        data: toXY(res.dyno.measuredHp),
        borderColor: '#DC2626',
        borderWidth: 2.2,
        pointRadius: 2,
        tension: 0.35,
        yAxisID: 'yHp'
      },
      {
        label: '實測推算引擎馬力 (hp)',
        data: toXY(res.dyno.correctedHp),
        borderColor: '#059669',
        borderWidth: 2.8,
        pointRadius: 2.5,
        tension: 0.35,
        yAxisID: 'yHp'
      },
      {
        label: '實測輪上扭力 (Nm)',
        data: toXY(res.dyno.measuredTq),
        borderColor: '#FB923C',
        borderWidth: 2,
        pointRadius: 1.5,
        tension: 0.35,
        yAxisID: 'yTq'
      },
      {
        label: '實測推算引擎扭力 (Nm)',
        data: toXY(res.dyno.correctedTq),
        borderColor: '#34D399',
        borderWidth: 2.4,
        pointRadius: 2,
        tension: 0.35,
        yAxisID: 'yTq'
      }
    ];

    if (res.isCombined) {
      if (res.dyno.accelCorrectedHp) {
        datasets.push({
          label: '加速基準馬力 (hp)',
          data: toXY(res.dyno.accelCorrectedHp),
          borderColor: '#0284C7',
          borderDash: [5, 4],
          borderWidth: 1.8,
          pointRadius: 0,
          tension: 0.35,
          yAxisID: 'yHp'
        });
      }
      if (res.dyno.topspeedCorrectedHp) {
        datasets.push({
          label: '極速段未校準馬力 (hp)',
          data: toXY(res.dyno.topspeedCorrectedHp),
          borderColor: '#9333EA',
          borderDash: [3, 3],
          borderWidth: 1.6,
          pointRadius: 0,
          tension: 0.35,
          yAxisID: 'yHp'
        });
      }
    }

    if (state.showOemRef) {
      datasets.unshift({
        label: '原廠參考馬力 (hp)',
        data: toXY(res.dyno.oemHp),
        borderColor: '#0284C7',
        borderDash: [5, 4],
        borderWidth: 2,
        pointRadius: 0,
        tension: 0.35,
        yAxisID: 'yHp'
      });
      datasets.push({
        label: '原廠參考扭力 (Nm)',
        data: toXY(res.dyno.oemTq),
        borderColor: '#7DD3FC',
        borderDash: [4, 4],
        borderWidth: 1.8,
        pointRadius: 0,
        tension: 0.35,
        yAxisID: 'yTq'
      });
    }

    if (state.dynoViewMode === 'overlay' && res.dyno.rawSamples && res.dyno.rawSamples.length) {
      datasets.push({
        label: '原始樣本-推算馬力 (hp)',
        data: res.dyno.rawSamples.map((s) => ({ x: s.rpm, y: s.correctedHp, meta: s })),
        type: 'scatter',
        backgroundColor: 'rgba(5, 150, 105, 0.5)',
        borderColor: '#047857',
        borderWidth: 1,
        pointRadius: 3.5,
        pointHoverRadius: 5,
        yAxisID: 'yHp'
      });
      datasets.push({
        label: '原始樣本-輪上馬力 (whp)',
        data: res.dyno.rawSamples.map((s) => ({ x: s.rpm, y: s.measuredHp, meta: s })),
        type: 'scatter',
        backgroundColor: 'rgba(220, 38, 38, 0.4)',
        borderColor: '#B91C1C',
        borderWidth: 1,
        pointRadius: 3,
        pointHoverRadius: 4.5,
        yAxisID: 'yHp'
      });
    }

    state.charts.dyno = new Chart(ctx, {
      type: 'line',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'nearest', axis: 'x', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 14, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              title: (items) => {
                if (!items.length) return '';
                const raw = items[0].raw;
                if (raw && raw.meta) {
                  return `${Math.round(raw.x)} RPM (${raw.meta.gearLabel} · ${raw.meta.speed.toFixed(1)} km/h)`;
                }
                return `${Math.round(items[0].parsed.x)} RPM`;
              }
            }
          }
        },
        scales: {
          x: {
            type: 'linear',
            min: minRpm,
            max: maxRpm,
            ticks: { stepSize: 500 },
            title: { display: true, text: '引擎轉速 (RPM)', font: { size: 11, weight: 'bold' } },
            grid: { color: '#F1F5F9' }
          },
          yHp: {
            type: 'linear',
            position: 'left',
            beginAtZero: true,
            title: { display: true, text: '馬力 (hp)', font: { size: 11, weight: 'bold' } },
            grid: { color: '#E2E8F0' }
          },
          yTq: {
            type: 'linear',
            position: 'right',
            beginAtZero: true,
            title: { display: true, text: '扭力 (Nm)', font: { size: 11, weight: 'bold' } },
            grid: { drawOnChartArea: false }
          }
        }
      }
    });
  }

  function renderTopSpeedChart(res) {
    const ctx = el('topspeed-chart').getContext('2d');
    if (state.charts.topspeed) state.charts.topspeed.destroy();

    const labels = res.speedSweep.map((d) => d.vKmh);
    state.charts.topspeed = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: '輪上可用峰值馬力 (whp)',
            data: res.speedSweep.map((d) => d.availWheelHp),
            borderColor: '#059669',
            borderWidth: 2.2,
            pointRadius: 0
          },
          {
            label: '總行駛阻力需求 (風阻+滾阻 hp)',
            data: res.speedSweep.map((d) => d.roadHp),
            borderColor: '#DC2626',
            backgroundColor: 'rgba(220, 38, 38, 0.08)',
            fill: true,
            borderWidth: 2.2,
            pointRadius: 0
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } }
        },
        scales: {
          x: {
            title: { display: true, text: '車速 (km/h)', font: { size: 11 } },
            ticks: { maxTicksLimit: 8 }
          },
          y: {
            beginAtZero: true,
            max: Math.ceil(res.speedSweep[0].availWheelHp * 1.6),
            title: { display: true, text: '功率 (hp)', font: { size: 11 } }
          }
        }
      }
    });
  }

  const GEAR_COLORS = {
    0: '#0D9488', // CVT
    1: '#DC2626', // 1檔
    2: '#D97706', // 2檔
    3: '#16A34A', // 3檔
    4: '#0284C7', // 4檔
    5: '#4F46E5', // 5檔
    6: '#7C3AED', // 6檔
    7: '#DB2777',
    8: '#0F766E'
  };

  function renderWotSpeedChart(res) {
    const runs = res && res.summary ? res.summary.wotRuns : [];
    const wrap = el('wot-speed-chart-wrap');
    const emptyEl = el('wot-speed-empty');
    const summaryEl = el('wot-speed-summary');

    if (!runs || runs.length === 0) {
      if (state.charts.wotSpeed) {
        state.charts.wotSpeed.destroy();
        state.charts.wotSpeed = null;
      }
      wrap.classList.add('hidden');
      emptyEl.classList.remove('hidden');
      summaryEl.textContent = '無完整全油門加速段';
      return;
    }

    wrap.classList.remove('hidden');
    emptyEl.classList.add('hidden');

    const runIdx = Math.min(state.wotRunIndex, runs.length - 1);
    const run = runs[runIdx];
    const pts = run.points || [];

    const shiftText = run.shifts && run.shifts.length > 0
      ? run.shifts.map((sh) => `${sh.fromGear}→${sh.toGear}檔 @ ${sh.speed.toFixed(0)} km/h (${sh.tRel.toFixed(1)}s)`).join(' ｜ ')
      : (run.gearsUsed === 'CVT' ? 'CVT 連續無段變速' : '全程維持單一檔位');
    const gearModeTag = run.isManualGear ? '指定檔位' : '推算檔位';
    summaryEl.textContent = `段次 #${runIdx + 1}：${run.v0.toFixed(0)}→${run.v1.toFixed(0)} km/h (${run.dur.toFixed(1)}s) ｜ ${gearModeTag}：${run.gearsUsed} ｜ 換檔點：${shiftText}`;

    const ctx = el('wot-speed-chart').getContext('2d');
    if (state.charts.wotSpeed) state.charts.wotSpeed.destroy();

    const gearOverlayPlugin = {
      id: 'wotGearOverlay',
      afterDatasetsDraw(chart) {
        const { ctx: c, chartArea, scales } = chart;
        if (!chartArea || !scales.x || !scales.ySpeed) return;
        c.save();

        // Draw vertical dashed lines & labels at shift points
        (run.shifts || []).forEach((sh) => {
          const idx = pts.findIndex((p) => p.tRel >= sh.tRel);
          if (idx < 0) return;
          const x = scales.x.getPixelForValue(idx);
          c.strokeStyle = 'rgba(220, 38, 38, 0.55)';
          c.lineWidth = 1.2;
          c.setLineDash([4, 4]);
          c.beginPath();
          c.moveTo(x, chartArea.top);
          c.lineTo(x, chartArea.bottom);
          c.stroke();
          c.setLineDash([]);

          const label = `${sh.fromGear}→${sh.toGear}檔 @${sh.speed.toFixed(0)}`;
          c.font = 'bold 10px sans-serif';
          const tw = c.measureText(label).width;
          const bx = Math.min(chartArea.right - tw - 8, Math.max(chartArea.left + 4, x - tw / 2 - 4));
          const by = chartArea.top + 6;
          c.fillStyle = 'rgba(255, 255, 255, 0.92)';
          c.strokeStyle = '#FCA5A5';
          c.lineWidth = 1;
          c.fillRect(bx, by, tw + 8, 16);
          c.strokeRect(bx, by, tw + 8, 16);
          c.fillStyle = '#B91C1C';
          c.textAlign = 'left';
          c.textBaseline = 'middle';
          c.fillText(label, bx + 4, by + 8);
        });

        // Draw gear badge in the middle of each gear segment
        let segStart = 0;
        for (let i = 1; i <= pts.length; i++) {
          if (i === pts.length || pts[i].gear !== pts[segStart].gear) {
            const midIdx = Math.floor((segStart + i - 1) / 2);
            const midPt = pts[midIdx];
            const x = scales.x.getPixelForValue(midIdx);
            const y = scales.ySpeed.getPixelForValue(midPt.smoothSpeed);
            const badgeText = midPt.gearLabel;
            const color = GEAR_COLORS[midPt.gear] || '#0284C7';

            c.font = 'bold 11px sans-serif';
            const bw = c.measureText(badgeText).width + 10;
            const bh = 18;
            const ty = Math.max(chartArea.top + 26, y - 22);
            c.fillStyle = color;
            c.beginPath();
            c.roundRect(x - bw / 2, ty, bw, bh, 4);
            c.fill();
            c.fillStyle = '#FFFFFF';
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillText(badgeText, x, ty + bh / 2);

            segStart = i;
          }
        }
        c.restore();
      }
    };

    state.charts.wotSpeed = new Chart(ctx, {
      type: 'line',
      data: {
        labels: pts.map((p) => p.tRel.toFixed(1)),
        datasets: [
          {
            label: '平滑車速 (km/h，依推算檔位著色)',
            data: pts.map((p) => p.smoothSpeed),
            borderWidth: 3.2,
            pointRadius: 2.5,
            pointBackgroundColor: pts.map((p) => GEAR_COLORS[p.gear] || '#0284C7'),
            pointBorderColor: '#FFFFFF',
            pointBorderWidth: 1,
            tension: 0.2,
            yAxisID: 'ySpeed',
            segment: {
              borderColor: (segCtx) => {
                const pt = pts[segCtx.p0DataIndex];
                return GEAR_COLORS[pt ? pt.gear : 0] || '#0284C7';
              }
            }
          },
          {
            label: '實測 GPS 車速 (km/h)',
            data: pts.map((p) => p.speed),
            borderColor: 'rgba(15, 23, 42, 0.35)',
            borderWidth: 1.2,
            borderDash: [3, 3],
            pointRadius: 0,
            tension: 0.1,
            yAxisID: 'ySpeed'
          },
          {
            label: '推算引擎轉速 (RPM)',
            data: pts.map((p) => p.estRpm),
            borderColor: '#64748B',
            borderWidth: 1.6,
            borderDash: [5, 3],
            pointRadius: 0,
            tension: 0.2,
            yAxisID: 'yRpm'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              title: (items) => {
                const idx = items[0].dataIndex;
                const p = pts[idx];
                return `時間 ${p.tRel.toFixed(1)}s ｜ 推算檔位：${p.gearLabel}`;
              },
              afterBody: (items) => {
                const idx = items[0].dataIndex;
                const p = pts[idx];
                return [
                  `縱向加速 G：${p.longG >= 0 ? '+' : ''}${p.longG.toFixed(3)} G`,
                  `輪上 / 推算馬力：${p.pWheelMeasured.toFixed(1)} / ${p.pEngineCorrected.toFixed(1)} hp`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            title: { display: true, text: '加速經過時間 (秒)', font: { size: 11, weight: 'bold' } }
          },
          ySpeed: {
            type: 'linear',
            position: 'left',
            beginAtZero: true,
            title: { display: true, text: '車速 (km/h)', font: { size: 11, weight: 'bold' } },
            grid: { color: '#E2E8F0' }
          },
          yRpm: {
            type: 'linear',
            position: 'right',
            beginAtZero: true,
            title: { display: true, text: '推算轉速 (RPM)', font: { size: 11, weight: 'bold' } },
            grid: { drawOnChartArea: false }
          }
        }
      },
      plugins: [gearOverlayPlugin]
    });
  }

  function exportWotCsv() {
    const res = state.analysis;
    if (!res || !res.summary.wotRuns || !res.summary.wotRuns.length) return;
    const runIdx = Math.min(state.wotRunIndex, res.summary.wotRuns.length - 1);
    const run = res.summary.wotRuns[runIdx];
    const header = '時間(s),實測速度(km/h),平滑速度(km/h),縱向G值(G),推算檔位,推算轉速(RPM),實測輪上馬力(whp),推算引擎馬力(hp)\n';
    const rows = run.points.map((p) =>
      [p.tRel.toFixed(1), p.speed.toFixed(1), p.smoothSpeed.toFixed(1), p.longG.toFixed(3), p.gearLabel, p.estRpm, p.pWheelMeasured.toFixed(1), p.pEngineCorrected.toFixed(1)].join(',')
    ).join('\n');
    const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `accel_run_${runIdx + 1}_${run.v0.toFixed(0)}to${run.v1.toFixed(0)}kmh.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function exportWotPng() {
    const res = state.analysis;
    const srcCanvas = el('wot-speed-chart');
    if (!res || !res.summary.wotRuns || !res.summary.wotRuns.length || !srcCanvas) return;
    const runIdx = Math.min(state.wotRunIndex, res.summary.wotRuns.length - 1);
    const run = res.summary.wotRuns[runIdx];
    const modelName = el('cfg-model').options[el('cfg-model').selectedIndex].text;

    const padTop = 52;
    const out = document.createElement('canvas');
    out.width = srcCanvas.width;
    out.height = srcCanvas.height + padTop;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, out.width, out.height);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(`${modelName} — 全油門加速段速度時間圖 (#${runIdx + 1}: ${run.v0.toFixed(0)}→${run.v1.toFixed(0)} km/h, ${run.dur.toFixed(1)}s)`, 16, 22);
    ctx.fillStyle = '#475569';
    ctx.font = '12px sans-serif';
    ctx.fillText(`推算檔位: ${run.gearsUsed} ｜ 實測推算引擎馬力: ${res.summary.peakCorrectedHp.toFixed(1)} hp`, 16, 42);

    ctx.drawImage(srcCanvas, 0, padTop);
    out.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `accel_speed_time_run${runIdx + 1}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 'image/png');
  }

  function renderDistanceChart(res) {
    const ctx = el('distance-chart').getContext('2d');
    if (state.charts.distance) state.charts.distance.destroy();

    // Downsample to <= 650 points for smooth rendering
    const pts = res.telemetry;
    const step = Math.max(1, Math.floor(pts.length / 650));
    const sampled = [];
    for (let i = 0; i < pts.length; i += step) {
      sampled.push(pts[i]);
    }

    state.charts.distance = new Chart(ctx, {
      type: 'line',
      data: {
        labels: sampled.map((p) => p.distKm.toFixed(2)),
        datasets: [
          {
            label: '速度 (km/h)',
            data: sampled.map((p) => p.speed.toFixed(1)),
            borderColor: '#0284C7',
            borderWidth: 1.8,
            pointRadius: 0,
            yAxisID: 'ySpeed'
          },
          {
            label: '海拔高度 (m)',
            data: sampled.map((p) => p.ele.toFixed(1)),
            borderColor: '#64748B',
            backgroundColor: 'rgba(100, 116, 139, 0.12)',
            fill: true,
            borderWidth: 1.4,
            pointRadius: 0,
            yAxisID: 'yEle'
          },
          {
            label: '加速度 G 值 (Long G)',
            data: sampled.map((p) => p.longG.toFixed(3)),
            borderColor: '#16A34A',
            borderWidth: 1.4,
            pointRadius: 0,
            yAxisID: 'yG'
          },
          {
            label: '橫向 G 值 (Lat G)',
            data: sampled.map((p) => p.latG.toFixed(3)),
            borderColor: '#F59E0B',
            borderWidth: 1.4,
            pointRadius: 0,
            yAxisID: 'yG'
          },
          {
            label: '綜合 G 值 (Comb G)',
            data: sampled.map((p) => p.combG.toFixed(3)),
            borderColor: '#DC2626',
            borderWidth: 1.6,
            pointRadius: 0,
            yAxisID: 'yG'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              afterBody: (items) => {
                const p = sampled[items[0].dataIndex];
                return p ? [`推算檔位 / 轉速：${p.gearLabel} (${p.estRpm} RPM)`] : [];
              }
            }
          }
        },
        scales: {
          x: {
            title: { display: true, text: '累計距離 (km)', font: { size: 11, weight: 'bold' } },
            ticks: { maxTicksLimit: 14 }
          },
          yG: {
            type: 'linear',
            position: 'left',
            min: -1.2,
            max: 1.2,
            title: { display: true, text: 'G 值 (G)', font: { size: 11, weight: 'bold' } },
            grid: { color: '#E2E8F0' }
          },
          ySpeed: {
            type: 'linear',
            position: 'right',
            beginAtZero: true,
            title: { display: true, text: '速度 (km/h)', font: { size: 11, weight: 'bold' } },
            grid: { drawOnChartArea: false }
          },
          yEle: {
            type: 'linear',
            position: 'right',
            title: { display: true, text: '海拔 (m)', font: { size: 11 } },
            grid: { drawOnChartArea: false }
          }
        }
      }
    });
  }

  function renderRouteCanvas() {
    const canvas = el('route-canvas');
    const res = state.analysis;
    if (!res) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.parentElement.getBoundingClientRect();
    const W = Math.max(300, Math.floor(rect.width));
    const H = Math.max(260, Math.floor(rect.height));
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const pts = res.telemetry;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    pts.forEach((p) => {
      if (p.xM < minX) minX = p.xM;
      if (p.xM > maxX) maxX = p.xM;
      if (p.yM < minY) minY = p.yM;
      if (p.yM > maxY) maxY = p.yM;
    });

    const pad = 36;
    const spanX = Math.max(10, maxX - minX);
    const spanY = Math.max(10, maxY - minY);
    const baseScale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY);
    const baseOffsetX = (W - spanX * baseScale) / 2;
    const baseOffsetY = (H - spanY * baseScale) / 2;

    const rv = state.routeView;
    const effectiveScale = baseScale * rv.zoom;
    const zoomLabel = el('route-zoom-label');
    if (zoomLabel) zoomLabel.textContent = `${rv.zoom.toFixed(1)}x`;

    const toScreen = (p) => {
      const bx = baseOffsetX + (p.xM - minX) * baseScale;
      const by = H - (baseOffsetY + (p.yM - minY) * baseScale);
      return {
        sx: bx * rv.zoom + rv.panX,
        sy: by * rv.zoom + rv.panY
      };
    };

    const isSpeed = state.mapMode === 'speed';
    let minVal = 0;
    let maxVal = 1;
    if (isSpeed) {
      maxVal = Math.max(10, res.summary.maxSpeed);
      el('colorbar-title').textContent = '速度色彩條 (低速 → 高速 km/h)';
      el('colorbar-min').textContent = '0';
      el('colorbar-max').textContent = maxVal.toFixed(0);
      el('colorbar-gradient').style.background = 'linear-gradient(to right, #2563EB, #06B6D4, #10B981, #F59E0B, #DC2626)';
    } else {
      const gKey = state.mapGType;
      maxVal = gKey === 'combG' ? res.summary.maxCombG : gKey === 'latG' ? res.summary.maxLatG : Math.max(res.summary.maxLongG, res.summary.maxBrakeG);
      maxVal = Math.max(0.2, maxVal);
      const labelMap = { combG: '綜合 G 值', latG: '橫向 |Lat G|', longG: '加減速 |Long G|' };
      el('colorbar-title').textContent = `${labelMap[gKey]} 色彩條 (高 G → 低 G)`;
      // Show High -> Low as requested
      el('colorbar-min').textContent = `${maxVal.toFixed(2)}G`;
      el('colorbar-max').textContent = '0.00G';
      el('colorbar-gradient').style.background = 'linear-gradient(to right, #BE123C, #F97316, #EAB308, #0EA5E9, #64748B)';
    }

    // Subtle grid
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    for (let gx = 40; gx < W; gx += 60) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
    }
    for (let gy = 40; gy < H; gy += 60) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
    }

    // Draw path segments
    const screenPts = new Array(pts.length);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.2;

    for (let i = 0; i < pts.length; i++) {
      const sp = toScreen(pts[i]);
      screenPts[i] = sp;
      if (i > 0) {
        let t = 0;
        if (isSpeed) {
          t = (pts[i].speed - minVal) / (maxVal - minVal);
          ctx.strokeStyle = speedToColor(t);
        } else {
          const val = state.mapGType === 'combG' ? pts[i].combG : state.mapGType === 'latG' ? Math.abs(pts[i].latG) : Math.abs(pts[i].longG);
          t = val / maxVal;
          ctx.strokeStyle = gToColor(t);
        }
        ctx.beginPath();
        ctx.moveTo(screenPts[i - 1].sx, screenPts[i - 1].sy);
        ctx.lineTo(sp.sx, sp.sy);
        ctx.stroke();
      }
    }
    state.routeScreenPts = screenPts;

    // Start & End markers
    const pStart = screenPts[0];
    const pEnd = screenPts[screenPts.length - 1];
    ctx.fillStyle = '#16A34A';
    ctx.beginPath(); ctx.arc(pStart.sx, pStart.sy, 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2; ctx.stroke();

    ctx.fillStyle = '#DC2626';
    ctx.beginPath(); ctx.arc(pEnd.sx, pEnd.sy, 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2; ctx.stroke();

    // Labels for Start / End with white halo
    ctx.font = 'bold 11px sans-serif';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 3.5;
    ctx.fillStyle = '#0F172A';
    ctx.strokeText('起點', pStart.sx + 8, pStart.sy + 4);
    ctx.fillText('起點', pStart.sx + 8, pStart.sy + 4);
    ctx.strokeText('終點', pEnd.sx + 8, pEnd.sy + 4);
    ctx.fillText('終點', pEnd.sx + 8, pEnd.sy + 4);

    // North indicator (placed below zoom bar)
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px sans-serif';
    ctx.strokeText('N ▲', 14, 54);
    ctx.fillText('N ▲', 14, 54);

    // Dynamic scale bar (bottom-right)
    const targetPx = 80;
    const rawMeters = targetPx / Math.max(1e-6, effectiveScale);
    const niceSteps = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
    let niceM = niceSteps[0];
    for (let s = 0; s < niceSteps.length; s++) {
      if (niceSteps[s] <= rawMeters * 1.25) niceM = niceSteps[s];
    }
    const barPx = niceM * effectiveScale;
    const barX2 = W - 14;
    const barX1 = barX2 - barPx;
    const barY = H - 14;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(barX1, barY - 4); ctx.lineTo(barX1, barY); ctx.lineTo(barX2, barY); ctx.lineTo(barX2, barY - 4);
    ctx.stroke();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(barX1, barY - 4); ctx.lineTo(barX1, barY); ctx.lineTo(barX2, barY); ctx.lineTo(barX2, barY - 4);
    ctx.stroke();
    const scaleText = niceM >= 1000 ? `${(niceM / 1000).toFixed(niceM % 1000 === 0 ? 0 : 1)} km` : `${niceM} m`;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 3;
    ctx.strokeText(scaleText, (barX1 + barX2) / 2, barY - 5);
    ctx.fillStyle = '#334155';
    ctx.fillText(scaleText, (barX1 + barX2) / 2, barY - 5);
    ctx.textAlign = 'left';

    // Hover highlight
    if (state.hoverIndex >= 0 && state.hoverIndex < screenPts.length) {
      const hp = screenPts[state.hoverIndex];
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(hp.sx, hp.sy, 7, 0, Math.PI * 2); ctx.stroke();
    }
  }

  function renderGGCanvas() {
    const canvas = el('gg-canvas');
    const res = state.analysis;
    if (!res) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.parentElement.getBoundingClientRect();
    const W = Math.max(280, Math.floor(rect.width));
    const H = Math.max(280, Math.floor(rect.height));
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const cx = W / 2;
    const cy = H / 2;
    const maxGScale = Math.max(1.3, res.summary.dryLimitG * 1.15, res.summary.maxCombG * 1.1);
    const radiusPx = Math.min(W, H) * 0.39;
    const pxPerG = radiusPx / maxGScale;

    // Concentric 0.5G / 1.0G rings
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    [0.5, 1.0].forEach((gRing) => {
      if (gRing < maxGScale) {
        ctx.beginPath();
        ctx.arc(cx, cy, gRing * pxPerG, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#94A3B8';
        ctx.font = '10px sans-serif';
        ctx.fillText(`${gRing.toFixed(1)}G`, cx + 4, cy - gRing * pxPerG + 11);
      }
    });

    // Crosshairs
    ctx.beginPath();
    ctx.moveTo(cx - radiusPx, cy); ctx.lineTo(cx + radiusPx, cy);
    ctx.moveTo(cx, cy - radiusPx); ctx.lineTo(cx, cy + radiusPx);
    ctx.stroke();

    // Wet Grip Limit Circle
    const wetR = res.summary.wetLimitG * pxPerG;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#0284C7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, wetR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Dry Grip Limit Circle
    const dryR = res.summary.dryLimitG * pxPerG;
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, dryR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Scatter points (sampled if > 2500)
    const pts = res.telemetry;
    const step = Math.max(1, Math.floor(pts.length / 2500));
    const maxSpd = Math.max(20, res.summary.maxSpeed);
    let highLoadCount = 0;
    let sampledCount = 0;

    for (let i = 0; i < pts.length; i += step) {
      const p = pts[i];
      const px = cx + p.latG * pxPerG;
      const py = cy - p.longG * pxPerG; // +longG is up (accel), -longG is down (brake)
      ctx.fillStyle = speedToColor(p.speed / maxSpd);
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
      sampledCount++;
      if (p.combG >= res.summary.dryLimitG * 0.75) highLoadCount++;
    }
    ctx.globalAlpha = 1.0;

    // Axis Labels
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('加速 (+Long G)', cx, cy - radiusPx - 8);
    ctx.fillText('煞車 (-Long G)', cx, cy + radiusPx + 16);
    ctx.textAlign = 'left';
    ctx.fillText('左彎', cx - radiusPx - 26, cy + 4);
    ctx.fillText('右彎', cx + radiusPx + 4, cy + 4);

    // Legend box
    ctx.fillStyle = '#0F172A';
    ctx.font = '11px sans-serif';
    ctx.fillText(`乾抓極限: ${res.summary.dryLimitG.toFixed(2)} G (紅虛線)`, 12, 20);
    ctx.fillStyle = '#0284C7';
    ctx.fillText(`濕抓極限: ${res.summary.wetLimitG.toFixed(2)} G (藍虛線)`, 12, 36);
    ctx.fillStyle = '#475569';
    const utilPct = Math.min(100, (res.summary.maxCombG / res.summary.dryLimitG) * 100);
    ctx.fillText(`實測極限使用率: ${utilPct.toFixed(1)}% (高負載佔 ${((highLoadCount / Math.max(1, sampledCount)) * 100).toFixed(1)}%)`, 12, H - 12);
  }

  function resetRouteView() {
    state.routeView.zoom = 1;
    state.routeView.panX = 0;
    state.routeView.panY = 0;
  }

  function applyRouteZoom(newZoom, pivotX, pivotY) {
    const rv = state.routeView;
    const clamped = Math.max(1, Math.min(20, newZoom));
    if (clamped === 1) {
      resetRouteView();
    } else {
      const ratio = clamped / rv.zoom;
      rv.panX = pivotX - (pivotX - rv.panX) * ratio;
      rv.panY = pivotY - (pivotY - rv.panY) * ratio;
      rv.zoom = clamped;
    }
    renderRouteCanvas();
  }

  function bindEvents() {
    // Track buttons
    document.querySelectorAll('.track-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTrackKey = btn.getAttribute('data-track');
        resetRouteView();
        updateTrackButtons();
        runAnalysis();
      });
    });

    // File upload
    el('file-upload').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          state.customTrack = window.PhysicsEngine.parseGpxText(ev.target.result, file.name);
          state.activeTrackKey = 'custom';
          resetRouteView();
          updateTrackButtons();
          runAnalysis();
        } catch (err) {
          alert(err.message || '無法解析該檔案');
        }
      };
      reader.readAsText(file);
    });

    // Toggle config panel
    el('toggle-config-btn').addEventListener('click', () => {
      const panel = el('config-panel');
      const hidden = panel.classList.toggle('hidden');
      el('toggle-config-btn').textContent = hidden ? '顯示車輛參數' : '隱藏車輛參數';
    });

    // Model preset change
    el('cfg-model').addEventListener('change', (e) => {
      applyModelPreset(e.target.value);
      runAnalysis();
    });

    // Transmission & Drivetrain change
    el('cfg-transmission').addEventListener('change', () => {
      updateDrivetrainLossFromSelectors();
      runAnalysis();
    });
    el('cfg-drivetrain').addEventListener('change', () => {
      updateDrivetrainLossFromSelectors();
      runAnalysis();
    });

    // Tire preset change
    el('cfg-tire').addEventListener('change', (e) => {
      applyTirePreset(e.target.value);
      runAnalysis();
    });

    // A/C mode & load sync
    el('cfg-ac-mode').addEventListener('change', (e) => {
      if (e.target.value !== 'custom') {
        el('cfg-ac-load').value = e.target.value;
        runAnalysis();
      }
    });
    el('cfg-ac-load').addEventListener('change', () => {
      const val = parseFloat(el('cfg-ac-load').value) || 0;
      if (val === 0) el('cfg-ac-mode').value = '0';
      else if (val === 4.5) el('cfg-ac-mode').value = '4.5';
      else el('cfg-ac-mode').value = 'custom';
      runAnalysis();
    });

    // Any numeric/text input change
    document.querySelectorAll('#config-panel input, #cfg-suspension').forEach((inp) => {
      if (inp.id === 'cfg-ac-load') return;
      inp.addEventListener('change', runAnalysis);
    });

    // Toggle OEM reference curves
    el('btn-toggle-oem').addEventListener('click', () => {
      state.showOemRef = !state.showOemRef;
      const btn = el('btn-toggle-oem');
      if (state.showOemRef) {
        btn.textContent = '隱藏原廠參考線';
        btn.className = 'px-2.5 py-1 rounded-lg text-xs font-semibold border border-sky-300 bg-sky-50 text-sky-700 hover:bg-sky-100 transition';
      } else {
        btn.textContent = '顯示原廠參考線';
        btn.className = 'px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition';
      }
      runAnalysis();
    });

    // Dyno view mode switchers
    el('dyno-mode-smooth').addEventListener('click', () => {
      state.dynoViewMode = 'smooth';
      el('dyno-mode-smooth').className = 'px-2.5 py-1 rounded-md font-semibold bg-white shadow-sm text-slate-900';
      el('dyno-mode-overlay').className = 'px-2.5 py-1 rounded-md font-semibold text-slate-600';
      if (state.analysis) renderDynoChart(state.analysis);
    });
    el('dyno-mode-overlay').addEventListener('click', () => {
      state.dynoViewMode = 'overlay';
      el('dyno-mode-overlay').className = 'px-2.5 py-1 rounded-md font-semibold bg-white shadow-sm text-slate-900';
      el('dyno-mode-smooth').className = 'px-2.5 py-1 rounded-md font-semibold text-slate-600';
      if (state.analysis) renderDynoChart(state.analysis);
    });

    // WOT run selector, gear override & export buttons
    el('wot-run-select').addEventListener('change', (e) => {
      state.wotRunIndex = parseInt(e.target.value, 10) || 0;
      if (state.analysis) renderWotSpeedChart(state.analysis);
    });
    el('wot-start-gear').addEventListener('change', runAnalysis);
    el('wot-shift-rule').addEventListener('change', runAnalysis);
    el('btn-export-wot-png').addEventListener('click', exportWotPng);
    el('btn-export-wot-csv').addEventListener('click', exportWotCsv);

    // Map mode switchers
    el('map-mode-speed').addEventListener('click', () => {
      state.mapMode = 'speed';
      el('map-mode-speed').className = 'px-2.5 py-1 rounded-md font-semibold bg-white shadow-sm text-slate-900';
      el('map-mode-g').className = 'px-2.5 py-1 rounded-md font-semibold text-slate-600';
      el('map-g-type').classList.add('hidden');
      renderRouteCanvas();
    });
    el('map-mode-g').addEventListener('click', () => {
      state.mapMode = 'g';
      el('map-mode-g').className = 'px-2.5 py-1 rounded-md font-semibold bg-white shadow-sm text-slate-900';
      el('map-mode-speed').className = 'px-2.5 py-1 rounded-md font-semibold text-slate-600';
      el('map-g-type').classList.remove('hidden');
      renderRouteCanvas();
    });
    el('map-g-type').addEventListener('change', (e) => {
      state.mapGType = e.target.value;
      renderRouteCanvas();
    });

    // Route canvas zoom buttons
    const routeCanvas = el('route-canvas');
    el('route-zoom-in').addEventListener('click', () => {
      const rect = routeCanvas.getBoundingClientRect();
      applyRouteZoom(state.routeView.zoom * 1.4, rect.width / 2, rect.height / 2);
    });
    el('route-zoom-out').addEventListener('click', () => {
      const rect = routeCanvas.getBoundingClientRect();
      applyRouteZoom(state.routeView.zoom / 1.4, rect.width / 2, rect.height / 2);
    });
    el('route-zoom-reset').addEventListener('click', () => {
      resetRouteView();
      renderRouteCanvas();
    });

    // Route canvas wheel zoom (centered at cursor)
    routeCanvas.addEventListener('wheel', (e) => {
      if (!state.analysis) return;
      e.preventDefault();
      const rect = routeCanvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      applyRouteZoom(state.routeView.zoom * factor, mx, my);
    }, { passive: false });

    // Route canvas drag pan
    routeCanvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !state.analysis) return;
      const rv = state.routeView;
      rv.isDragging = true;
      rv.moved = false;
      rv.dragStartX = e.clientX;
      rv.dragStartY = e.clientY;
      rv.panStartX = rv.panX;
      rv.panStartY = rv.panY;
      routeCanvas.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', (e) => {
      const rv = state.routeView;
      if (!rv.isDragging) return;
      const dx = e.clientX - rv.dragStartX;
      const dy = e.clientY - rv.dragStartY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) rv.moved = true;
      rv.panX = rv.panStartX + dx;
      rv.panY = rv.panStartY + dy;
      renderRouteCanvas();
    });

    window.addEventListener('mouseup', () => {
      const rv = state.routeView;
      if (!rv.isDragging) return;
      rv.isDragging = false;
      routeCanvas.style.cursor = '';
    });

    routeCanvas.addEventListener('dblclick', () => {
      if (!state.analysis) return;
      resetRouteView();
      renderRouteCanvas();
    });

    // Mobile touch pan & pinch zoom
    routeCanvas.addEventListener('touchstart', (e) => {
      if (!state.analysis) return;
      const rv = state.routeView;
      if (e.touches.length === 1) {
        rv.isDragging = true;
        rv.moved = false;
        rv.dragStartX = e.touches[0].clientX;
        rv.dragStartY = e.touches[0].clientY;
        rv.panStartX = rv.panX;
        rv.panStartY = rv.panY;
      } else if (e.touches.length === 2) {
        rv.isDragging = false;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        rv.pinchDist = Math.hypot(dx, dy);
      }
    }, { passive: true });

    routeCanvas.addEventListener('touchmove', (e) => {
      if (!state.analysis) return;
      const rv = state.routeView;
      if (e.touches.length === 1 && rv.isDragging) {
        e.preventDefault();
        const dx = e.touches[0].clientX - rv.dragStartX;
        const dy = e.touches[0].clientY - rv.dragStartY;
        rv.panX = rv.panStartX + dx;
        rv.panY = rv.panStartY + dy;
        renderRouteCanvas();
      } else if (e.touches.length === 2 && rv.pinchDist > 0) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const rect = routeCanvas.getBoundingClientRect();
        const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
        const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
        applyRouteZoom(rv.zoom * (dist / rv.pinchDist), cx, cy);
        rv.pinchDist = dist;
      }
    }, { passive: false });

    routeCanvas.addEventListener('touchend', () => {
      state.routeView.isDragging = false;
      state.routeView.pinchDist = 0;
    });

    // Route canvas hover
    routeCanvas.addEventListener('mousemove', (e) => {
      if (state.routeView.isDragging) return;
      if (!state.analysis || !state.routeScreenPts.length) return;
      const rect = routeCanvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      let bestIdx = -1;
      let bestDist = 25 * 25;
      const spts = state.routeScreenPts;
      for (let i = 0; i < spts.length; i++) {
        const dx = spts[i].sx - mx;
        const dy = spts[i].sy - my;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestDist) {
          bestDist = d2;
          bestIdx = i;
        }
      }
      if (bestIdx !== state.hoverIndex) {
        state.hoverIndex = bestIdx;
        renderRouteCanvas();
        const tip = el('route-tooltip');
        if (bestIdx >= 0) {
          const p = state.analysis.telemetry[bestIdx];
          tip.innerHTML = `
            <div class="font-bold text-sky-300">距離 ${p.distKm.toFixed(2)} km (${p.tSec.toFixed(0)}s)</div>
            <div>速度: <span class="font-bold text-white">${p.speed.toFixed(1)} km/h</span> (${p.gearLabel} / ${p.estRpm} RPM)</div>
            <div>海拔: ${p.ele.toFixed(1)} m</div>
            <div>加速/煞車: ${p.longG >= 0 ? '+' : ''}${p.longG.toFixed(2)} G</div>
            <div>橫向過彎: ${p.latG.toFixed(2)} G</div>
            <div>綜合 G 值: <span class="font-bold text-amber-300">${p.combG.toFixed(2)} G</span></div>
            <div>推估瞬時馬力: ${p.pEngineCorrected.toFixed(1)} hp</div>
          `;
          tip.classList.remove('hidden');
        } else {
          tip.classList.add('hidden');
        }
      }
    });
    routeCanvas.addEventListener('mouseleave', () => {
      state.hoverIndex = -1;
      el('route-tooltip').classList.add('hidden');
      renderRouteCanvas();
    });

    window.addEventListener('resize', () => {
      renderRouteCanvas();
      renderGGCanvas();
    });

    // Live Mobile GPS + IMU Recorder bindings
    const recPanel = el('recorder-panel');
    const recPill = el('rec-status-pill');
    const recHint = el('rec-hint-text');
    const btnStart = el('rec-btn-start');
    const btnStop = el('rec-btn-stop');
    const btnCal = el('rec-btn-calibrate');
    const btnExpGpx = el('rec-btn-export-gpx');
    const btnExpCsv = el('rec-btn-export-csv');

    const toggleRecorder = () => {
      recPanel.classList.toggle('hidden');
    };
    el('btn-toggle-recorder').addEventListener('click', toggleRecorder);
    el('rec-btn-close').addEventListener('click', () => recPanel.classList.add('hidden'));

    btnCal.addEventListener('click', async () => {
      if (!window.LiveRecorder) return;
      recPill.textContent = '請求權限與校正中...';
      recPill.className = 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-600 text-white';
      btnCal.disabled = true;
      const perm = await window.LiveRecorder.requestPermissions();
      if (!perm.ok) {
        recPill.textContent = '無法啟用';
        recPill.className = 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-600 text-white';
        recHint.textContent = perm.message;
        btnCal.disabled = false;
        return;
      }
      recHint.textContent = `${perm.message} — 請保持車輛靜止 2.5 秒進行重力歸零...`;
      const cal = await window.LiveRecorder.calibrate(2500);
      recPill.textContent = cal.ok ? '已歸零就緒' : '僅 GPS 就緒';
      recPill.className = `px-2 py-0.5 rounded-full text-[11px] font-semibold ${cal.ok ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'}`;
      recHint.textContent = cal.message;
      btnCal.disabled = false;
    });

    btnStart.addEventListener('click', async () => {
      if (!window.LiveRecorder) return;
      const perm = await window.LiveRecorder.requestPermissions();
      if (!perm.ok) {
        recHint.textContent = perm.message;
        return;
      }
      btnStart.classList.add('hidden');
      btnStop.classList.remove('hidden');
      btnCal.disabled = true;
      btnExpGpx.disabled = true;
      btnExpCsv.disabled = true;
      recPill.textContent = '錄製中';
      recPill.className = 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-600 text-white animate-pulse';

      await window.LiveRecorder.startRecording((st) => {
        el('rec-val-speed').textContent = st.speedKmh.toFixed(1);
        el('rec-val-ax').textContent = `${st.axG >= 0 ? '+' : ''}${st.axG.toFixed(2)}`;
        el('rec-val-ay').textContent = st.ayG.toFixed(2);
        el('rec-val-meta').textContent = `${st.elapsedSec.toFixed(1)}s ｜ ${st.pointCount} 點 (${st.sampleRateHz}Hz)`;
        el('rec-val-gps').textContent = st.gpsLocked
          ? `GPS 已鎖定（精度 ±${Math.round(st.gpsAccuracyM)} m）`
          : (st.message || '等待 GPS 定位訊號...');
        if (st.message && st.gpsLocked) recHint.textContent = st.message;
      });
    });

    btnStop.addEventListener('click', () => {
      if (!window.LiveRecorder) return;
      const rec = window.LiveRecorder.stopRecording();
      btnStop.classList.add('hidden');
      btnStart.classList.remove('hidden');
      btnCal.disabled = false;

      if (!rec.points || rec.points.length < 5) {
        recPill.textContent = '點數不足';
        recPill.className = 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-600 text-white';
        recHint.textContent = `錄製點數僅 ${rec.points ? rec.points.length : 0} 點（需至少 5 點以上且等待 GPS 鎖定後再移動）。`;
        return;
      }

      state.recordedPoints = rec.points;
      btnExpGpx.disabled = false;
      btnExpCsv.disabled = false;
      recPill.textContent = `已完成 (${rec.sampleRateHz}Hz)`;
      recPill.className = 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-600 text-white';
      recHint.textContent = `已錄製 ${rec.points.length} 點，並已直接送入物理引擎算出動力數值；可點擊右側按鈕匯出 GPX / CSV 保存。`;

      state.customTrack = window.LiveRecorder.toTrackObject(rec.points);
      state.activeTrackKey = 'custom';
      resetRouteView();
      updateTrackButtons();
      runAnalysis();
    });

    btnExpGpx.addEventListener('click', () => {
      if (state.recordedPoints && window.LiveRecorder) {
        window.LiveRecorder.exportGpx(state.recordedPoints, 'dyno_imu');
      }
    });
    btnExpCsv.addEventListener('click', () => {
      if (state.recordedPoints && window.LiveRecorder) {
        window.LiveRecorder.exportCsv(state.recordedPoints, 'dyno_imu');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initDropdowns();
    bindEvents();
    updateTrackButtons();
    runAnalysis();
  });
})();
