import React, { useState, useRef, useEffect, useCallback } from "react";

// ─────────────────────────────────────────────
// 오늘의 비명 영수증 — SCREAM RECEIPT
// 마이크 음량을 실시간 측정 → 영수증 형태 결과물
// 모든 처리는 브라우저 안에서 (녹음 X, 서버 X, 음량만 읽음)
// ─────────────────────────────────────────────

const GRADES = [
  { min: 0, label: "모기 소리", sub: "MOSQUITO", note: "이게 최선입니까" },
  { min: 1500, label: "혼잣말", sub: "MUMBLE", note: "옆자리도 못 들음" },
  { min: 4000, label: "기지개", sub: "STRETCH", note: "오늘 워밍업 완료" },
  { min: 8000, label: "옆집 민원각", sub: "COMPLAINT", note: "벽간소음 주의" },
  { min: 14000, label: "비명 인증", sub: "SCREAM", note: "스트레스 -1" },
  { min: 22000, label: "성대 파업", sub: "STRIKE", note: "물 한 잔 드세요" },
  { min: 32000, label: "지진 발생", sub: "EARTHQUAKE", note: "리히터 규모 측정 불가" },
];

function gradeFor(score) {
  let g = GRADES[0];
  for (const item of GRADES) if (score >= item.min) g = item;
  return g;
}

function pad(n, len = 2) {
  return String(n).padStart(len, "0");
}

export default function App() {
  const [phase, setPhase] = useState("idle"); // idle | arming | recording | done | denied
  const [level, setLevel] = useState(0); // 0~1 실시간 음량
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState(null);
  const [diag, setDiag] = useState(null); // 권한 실패 진단 정보

  // 환경 진단: iframe 안인지 / 보안 컨텍스트인지 / mediaDevices 있는지
  const inIframe = (() => {
    try {
      return window.self !== window.top;
    } catch (e) {
      return true; // 접근 자체가 막히면 iframe로 간주
    }
  })();
  const isSecure = typeof window !== "undefined" && window.isSecureContext;
  const hasMic =
    typeof navigator !== "undefined" &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === "function";

  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const dataRef = useRef(null);

  // 측정 누적값
  const peakRef = useRef(0);
  const sumRef = useRef(0);
  const samplesRef = useRef(0);
  const startRef = useRef(0);

  const cleanup = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      audioCtxRef.current.close();
    }
    rafRef.current = null;
    streamRef.current = null;
    audioCtxRef.current = null;
    analyserRef.current = null;
  }, []);

  useEffect(() => () => cleanup(), [cleanup]);

  const tick = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;
    analyser.getByteTimeDomainData(dataRef.current);
    // RMS 계산
    let sum = 0;
    for (let i = 0; i < dataRef.current.length; i++) {
      const v = (dataRef.current[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / dataRef.current.length);
    const norm = Math.min(1, rms * 3.2); // 0~1 보정

    setLevel(norm);
    peakRef.current = Math.max(peakRef.current, norm);
    sumRef.current += norm;
    samplesRef.current += 1;
    setElapsed((performance.now() - startRef.current) / 1000);

    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const start = useCallback(async () => {
    // mediaDevices 자체가 없으면(보통 iframe/비보안) 바로 안내
    if (!hasMic) {
      setDiag({ errName: "NoMediaDevices", errMsg: "navigator.mediaDevices 사용 불가" });
      setPhase("denied");
      return;
    }
    setPhase("arming");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      analyserRef.current = analyser;
      dataRef.current = new Uint8Array(analyser.fftSize);

      peakRef.current = 0;
      sumRef.current = 0;
      samplesRef.current = 0;
      startRef.current = performance.now();
      setElapsed(0);
      setPhase("recording");
      rafRef.current = requestAnimationFrame(tick);
    } catch (e) {
      setDiag({ errName: e && e.name ? e.name : "UnknownError", errMsg: e && e.message ? e.message : String(e) });
      setPhase("denied");
    }
  }, [tick, hasMic]);

  const stop = useCallback(() => {
    const dur = (performance.now() - startRef.current) / 1000;
    const peak = peakRef.current;
    const avg = samplesRef.current ? sumRef.current / samplesRef.current : 0;

    // 종합 점수 = peak 비중 + 지속시간 보너스
    // peak(0~1) → 0~40000, 지속보너스는 길게 지를수록 가산 (상한 있음)
    const peakScore = Math.round(peak * 40000);
    const durBonus = Math.round(Math.min(dur, 8) * peak * 1200);
    const total = peakScore + durBonus;

    setResult({
      peak,
      avg,
      dur,
      peakScore,
      durBonus,
      total,
      grade: gradeFor(total),
      ts: new Date(),
      no: Math.floor(Math.random() * 9000) + 1000,
    });
    setPhase("done");
    cleanup();
  }, [cleanup]);

  const reset = useCallback(() => {
    setResult(null);
    setLevel(0);
    setElapsed(0);
    setPhase("idle");
  }, []);

  return (
    <div style={S.page}>
      <style>{CSS}</style>
      <div style={S.frame}>
        {phase === "idle" && <IdleView onStart={start} inIframe={inIframe} />}
        {phase === "arming" && (
          <div style={S.center}>
            <p style={S.armText}>마이크 권한 허용해줘…</p>
          </div>
        )}
        {phase === "denied" && (
          <DeniedView diag={diag} inIframe={inIframe} isSecure={isSecure} hasMic={hasMic} onReset={reset} />
        )}
        {phase === "recording" && (
          <RecordView level={level} elapsed={elapsed} onStop={stop} />
        )}
        {phase === "done" && result && (
          <Receipt r={result} onReset={reset} />
        )}
      </div>
      <p style={S.privacy}>🔒 소리는 녹음되지 않아요. 음량만 측정하고 바로 사라집니다.</p>
    </div>
  );
}

function IdleView({ onStart, inIframe }) {
  return (
    <div style={S.idle}>
      <div style={S.zigTop} />
      <p style={S.brand}>SCREAM RECEIPT</p>
      <h1 style={S.title}>오늘의<br />비명 영수증</h1>
      <p style={S.desc}>
        작업하다 빡칠 때.<br />
        마이크에 대고 질러봐.
      </p>
      {inIframe && (
        <div style={S.iframeNote}>
          ⚠️ 지금은 미리보기(iframe) 안이라<br />
          마이크가 막힐 수 있어요.<br />
          <b>우측 상단 ↗ 새 창으로 열기</b>를 눌러<br />
          별도 탭에서 열면 정상 작동해요.
        </div>
      )}
      <button style={S.btnMain} onClick={onStart}>
        🎤 지를 준비 됐어
      </button>
      <div style={S.zigBottom} />
    </div>
  );
}

function DeniedView({ diag, inIframe, isSecure, hasMic, onReset }) {
  // 에러 종류별 메인 메시지
  const name = diag && diag.errName;
  let headline = "마이크를 못 켰어 😶";
  let steps = [];

  if (inIframe || name === "NoMediaDevices" || !hasMic) {
    headline = "여기선 마이크가 막혀요";
    steps = [
      "이 화면은 미리보기(iframe) 안이라 브라우저가 마이크를 안 내줍니다.",
      "우측 상단 ↗ '새 창으로 열기'를 눌러 별도 탭에서 열어주세요.",
      "새 탭에서 다시 '지를 준비 됐어'를 누르면 권한을 물어봅니다.",
    ];
  } else if (name === "NotAllowedError" || name === "SecurityError") {
    headline = "마이크 권한이 차단됐어요";
    steps = [
      "주소창 왼쪽 자물쇠/마이크 아이콘을 누르세요.",
      "마이크 → '허용'으로 바꾼 뒤 새로고침.",
      "Mac은 시스템 설정 → 개인정보 보호 → 마이크에서 브라우저가 켜져 있는지 확인.",
    ];
  } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    headline = "마이크 장치를 못 찾았어요";
    steps = [
      "기기에 마이크가 연결돼 있는지 확인해주세요.",
      "외장 마이크면 케이블/블루투스 연결을 확인.",
    ];
  } else if (!isSecure) {
    headline = "보안 연결이 아니에요";
    steps = [
      "마이크는 https 페이지에서만 작동합니다.",
      "주소가 https:// 로 시작하는지 확인해주세요.",
    ];
  } else {
    steps = [
      "잠시 후 다시 시도해주세요.",
      "그래도 안 되면 새 탭에서 열어보세요.",
    ];
  }

  return (
    <div style={S.center}>
      <p style={S.deniedHead}>{headline}</p>
      <ol style={S.steps}>
        {steps.map((s, i) => (
          <li key={i} style={S.stepItem}>{s}</li>
        ))}
      </ol>
      <button style={S.btnMain} onClick={onReset}>다시 시도</button>
      <div style={S.diagBox}>
        <p style={S.diagTitle}>진단 정보</p>
        <p style={S.diagLine}>iframe 안: {String(inIframe)}</p>
        <p style={S.diagLine}>보안 컨텍스트(https): {String(isSecure)}</p>
        <p style={S.diagLine}>마이크 API: {String(hasMic)}</p>
        {diag && <p style={S.diagLine}>오류: {diag.errName}</p>}
      </div>
    </div>
  );
}

function RecordView({ level, elapsed, onStop }) {
  const bars = 28;
  const active = Math.round(level * bars);
  return (
    <div style={S.record}>
      <p style={S.recLabel}>측정 중… {elapsed.toFixed(1)}s</p>
      <div style={S.meter}>
        {Array.from({ length: bars }).map((_, i) => (
          <div
            key={i}
            style={{
              ...S.meterBar,
              height: `${8 + (i / bars) * 92}%`,
              background: i < active ? "#111" : "#e2e2e2",
            }}
          />
        ))}
      </div>
      <p style={S.recHint}>
        {level > 0.6 ? "그렇지!! 더!!" : level > 0.25 ? "좀 더 크게!" : "더 질러…"}
      </p>
      <button style={S.btnStop} onClick={onStop}>
        ■ 영수증 뽑기
      </button>
    </div>
  );
}

function Receipt({ r, onReset }) {
  const d = r.ts;
  const dateStr = `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
  const timeStr = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const peakDb = Math.round(r.peak * 100);
  const avgDb = Math.round(r.avg * 100);

  return (
    <div style={S.receipt} className="receipt-pop">
      <div style={S.zigTop} />
      <p style={S.rcBrand}>SCREAM RECEIPT</p>
      <p style={S.rcSub}>오 늘 의 · 비 명 · 영 수 증</p>
      <div style={S.dash} />

      <Row k="일자" v={dateStr} />
      <Row k="시각" v={timeStr} />
      <Row k="전표번호" v={`No.${r.no}`} />
      <div style={S.dash} />

      <Row k="최고 음량" v={`${peakDb} %`} />
      <Row k="평균 음량" v={`${avgDb} %`} />
      <Row k="지속 시간" v={`${r.dur.toFixed(1)} s`} />
      <div style={S.dash} />

      <Row k="음량 점수" v={`+${r.peakScore.toLocaleString()}`} small />
      <Row k="지속 보너스" v={`+${r.durBonus.toLocaleString()}`} small />
      <div style={S.dash} />

      <div style={S.totalRow}>
        <span style={S.totalK}>종합 점수</span>
        <span style={S.totalV}>{r.total.toLocaleString()}</span>
      </div>

      <div style={S.gradeBox}>
        <p style={S.gradeSub}>{r.grade.sub}</p>
        <p style={S.gradeLabel}>{r.grade.label}</p>
        <p style={S.gradeNote}>“{r.grade.note}”</p>
      </div>

      <div style={S.dash} />
      <p style={S.thanks}>* 성대 건강에 유의하세요</p>
      <p style={S.barcode}>||| |||| | ||| |||| || | |||| |||</p>
      <div style={S.zigBottom} />

      <button style={S.btnMain} onClick={onReset}>다시 지르기</button>
    </div>
  );
}

function Row({ k, v, small }) {
  return (
    <div style={S.row}>
      <span style={{ ...S.rowK, ...(small ? { color: "#888" } : {}) }}>{k}</span>
      <span style={S.dots} />
      <span style={{ ...S.rowV, ...(small ? { color: "#888" } : {}) }}>{v}</span>
    </div>
  );
}

const MONO = "'Courier New', ui-monospace, monospace";

const S = {
  page: {
    minHeight: "100vh",
    background: "#cfcfcf",
    backgroundImage:
      "repeating-linear-gradient(45deg, rgba(0,0,0,0.02) 0 2px, transparent 2px 8px)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: "32px 16px",
    fontFamily: MONO,
  },
  frame: {
    width: "100%",
    maxWidth: 380,
  },
  center: {
    background: "#fff",
    padding: "60px 24px",
    textAlign: "center",
    boxShadow: "0 12px 40px rgba(0,0,0,0.25)",
  },
  armText: { fontSize: 16, color: "#111", letterSpacing: 1 },
  deniedSub: { fontSize: 12, color: "#777", margin: "12px 0 24px", lineHeight: 1.6 },
  deniedHead: { fontSize: 18, fontWeight: 800, color: "#111", letterSpacing: 1, marginBottom: 18 },
  steps: { textAlign: "left", margin: "0 0 24px", paddingLeft: 18 },
  stepItem: { fontSize: 12.5, color: "#444", lineHeight: 1.7, marginBottom: 8 },
  iframeNote: {
    border: "1.5px dashed #111",
    padding: "12px 14px",
    fontSize: 11.5,
    lineHeight: 1.7,
    color: "#333",
    marginBottom: 20,
    textAlign: "left",
  },
  diagBox: {
    marginTop: 22,
    padding: "12px 14px",
    background: "#f4f4f4",
    textAlign: "left",
  },
  diagTitle: { fontSize: 10, letterSpacing: 2, color: "#999", marginBottom: 8 },
  diagLine: { fontSize: 11, color: "#666", lineHeight: 1.6 },

  idle: {
    background: "#fff",
    padding: "0 28px 40px",
    textAlign: "center",
    boxShadow: "0 12px 40px rgba(0,0,0,0.25)",
    position: "relative",
  },
  brand: {
    fontSize: 11,
    letterSpacing: 4,
    color: "#999",
    marginTop: 36,
    marginBottom: 24,
  },
  title: {
    fontSize: 34,
    fontWeight: 800,
    lineHeight: 1.25,
    letterSpacing: 2,
    color: "#111",
    margin: "0 0 20px",
  },
  desc: { fontSize: 13, lineHeight: 1.9, color: "#555", marginBottom: 32 },

  record: {
    background: "#fff",
    padding: "44px 28px 36px",
    textAlign: "center",
    boxShadow: "0 12px 40px rgba(0,0,0,0.25)",
  },
  recLabel: { fontSize: 12, letterSpacing: 2, color: "#999", marginBottom: 24 },
  meter: {
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "center",
    gap: 3,
    height: 180,
    marginBottom: 20,
  },
  meterBar: {
    width: 6,
    borderRadius: 1,
    transition: "background 60ms linear, height 60ms linear",
  },
  recHint: { fontSize: 15, fontWeight: 700, color: "#111", marginBottom: 28, letterSpacing: 1 },

  receipt: {
    background: "#fff",
    padding: "0 26px 36px",
    boxShadow: "0 12px 40px rgba(0,0,0,0.3)",
    position: "relative",
  },
  rcBrand: {
    textAlign: "center",
    fontSize: 11,
    letterSpacing: 4,
    color: "#999",
    marginTop: 30,
    marginBottom: 8,
  },
  rcSub: { textAlign: "center", fontSize: 15, fontWeight: 800, letterSpacing: 1, color: "#111", marginBottom: 4 },

  dash: {
    borderTop: "2px dashed #ccc",
    margin: "14px 0",
  },
  row: { display: "flex", alignItems: "baseline", margin: "7px 0" },
  rowK: { fontSize: 13, color: "#333", whiteSpace: "nowrap" },
  dots: { flex: 1, borderBottom: "1px dotted #ccc", margin: "0 6px", transform: "translateY(-3px)" },
  rowV: { fontSize: 13, color: "#111", fontWeight: 700, whiteSpace: "nowrap" },

  totalRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    padding: "6px 0",
  },
  totalK: { fontSize: 16, fontWeight: 800, color: "#111", letterSpacing: 1 },
  totalV: { fontSize: 26, fontWeight: 800, color: "#111" },

  gradeBox: {
    border: "2px solid #111",
    padding: "16px 12px",
    textAlign: "center",
    margin: "16px 0 4px",
  },
  gradeSub: { fontSize: 10, letterSpacing: 3, color: "#999", marginBottom: 6 },
  gradeLabel: { fontSize: 24, fontWeight: 800, color: "#111", letterSpacing: 2, marginBottom: 8 },
  gradeNote: { fontSize: 12, color: "#666", fontStyle: "italic" },

  thanks: { textAlign: "center", fontSize: 11, color: "#999", marginBottom: 14 },
  barcode: {
    textAlign: "center",
    fontSize: 22,
    letterSpacing: -1,
    color: "#111",
    marginBottom: 24,
    fontFamily: MONO,
  },

  zigTop: {
    height: 10,
    background:
      "linear-gradient(135deg, #cfcfcf 33.33%, transparent 33.33%) -10px 0/20px 20px, linear-gradient(-135deg, #cfcfcf 33.33%, transparent 33.33%) -10px 0/20px 20px",
    margin: "0 -26px",
  },
  zigBottom: {
    height: 10,
    background:
      "linear-gradient(45deg, #cfcfcf 33.33%, transparent 33.33%) -10px 0/20px 20px, linear-gradient(-45deg, #cfcfcf 33.33%, transparent 33.33%) -10px 0/20px 20px",
    margin: "0 -26px 28px",
  },

  btnMain: {
    width: "100%",
    padding: "16px",
    background: "#111",
    color: "#fff",
    border: "none",
    fontSize: 15,
    fontWeight: 700,
    letterSpacing: 1,
    cursor: "pointer",
    fontFamily: MONO,
    marginTop: 8,
  },
  btnStop: {
    width: "100%",
    padding: "16px",
    background: "#111",
    color: "#fff",
    border: "none",
    fontSize: 15,
    fontWeight: 700,
    letterSpacing: 2,
    cursor: "pointer",
    fontFamily: MONO,
  },
  btnGhost: {
    padding: "12px 24px",
    background: "#fff",
    color: "#111",
    border: "1.5px solid #111",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
    fontFamily: MONO,
  },
  privacy: {
    marginTop: 24,
    fontSize: 11,
    color: "#777",
    textAlign: "center",
    letterSpacing: 0.5,
  },
};

const CSS = `
  * { box-sizing: border-box; margin: 0; }
  button:active { transform: translateY(1px); }
  .receipt-pop { animation: pop 0.4s cubic-bezier(0.16, 1, 0.3, 1); }
  @keyframes pop {
    0% { opacity: 0; transform: translateY(-12px) scale(0.97); }
    100% { opacity: 1; transform: translateY(0) scale(1); }
  }
`;
