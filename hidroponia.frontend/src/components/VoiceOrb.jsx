import React, { useCallback, useEffect, useRef, useState } from "react";
import { leerSesionGuardada } from "../context/AxionContext";
import { apiGet, apiPost, apiPostBlobUrl } from "../services/apiClient";

const NUM_PARTICLES = 135;
const ORB_SIZE = 76;

function generarEsferaFibonacci(count) {
  const puntos = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    const x = Math.cos(theta) * radius;
    const z = Math.sin(theta) * radius;
    puntos.push({
      x,
      y,
      z,
      phase: (i * 0.37) % (Math.PI * 2),
      band: i % 32
    });
  }
  return puntos;
}

const PALETAS = {
  idle: {
    core: "rgba(56, 189, 248, 0.22)",
    ring: "rgba(99, 102, 241, 0.25)",
    p1: [56, 189, 248],
    p2: [129, 140, 248]
  },
  listening: {
    core: "rgba(34, 211, 238, 0.38)",
    ring: "rgba(56, 189, 248, 0.45)",
    p1: [34, 211, 238],
    p2: [96, 165, 250]
  },
  thinking: {
    core: "rgba(251, 191, 36, 0.32)",
    ring: "rgba(168, 85, 247, 0.35)",
    p1: [251, 191, 36],
    p2: [192, 132, 252]
  },
  speaking: {
    core: "rgba(52, 211, 153, 0.35)",
    ring: "rgba(16, 185, 129, 0.40)",
    p1: [52, 211, 153],
    p2: [34, 211, 238]
  },
  error: {
    core: "rgba(248, 113, 113, 0.32)",
    ring: "rgba(239, 68, 68, 0.40)",
    p1: [248, 113, 113],
    p2: [251, 146, 60]
  }
};

function obtenerSpeechRecognition() {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function seleccionarVozEspanol() {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voces = window.speechSynthesis.getVoices() || [];
  if (!voces.length) return null;
  return (
    voces.find((v) => /^es-(PE|MX|ES|CO|AR|419)/i.test(v.lang) && /natural|google|microsoft|sabina|dalia|helena/i.test(v.name)) ||
    voces.find((v) => /^es-(PE|MX|419|CO|ES)/i.test(v.lang)) ||
    voces.find((v) => /^es/i.test(v.lang)) ||
    null
  );
}

export default function VoiceOrb() {
  const [estado, setEstado] = useState("idle"); // idle | listening | thinking | speaking | error
  const [panelAbierto, setPanelAbierto] = useState(false);
  const [transcripcion, setTranscripcion] = useState("");
  const [respuesta, setRespuesta] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [audioActivo, setAudioActivo] = useState(true);
  const [servicioInfo, setServicioInfo] = useState({ configurado: true, modelo: "" });
  const [textoManual, setTextoManual] = useState("");
  const [mostrarInputManual, setMostrarInputManual] = useState(false);

  const soportaVoz = Boolean(obtenerSpeechRecognition());

  const canvasRef = useRef(null);
  const estadoRef = useRef(estado);
  estadoRef.current = estado;

  const historialRef = useRef([]); // max 4 messages (2 turns)
  const recognitionRef = useRef(null);
  const transcriptFinalRef = useRef("");
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const freqDataRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const animFrameRef = useRef(null);
  const puntosRef = useRef(null);
  const speakingPulseRef = useRef(0);
  const ttsAudioRef = useRef(null);
  const ttsAudioCtxRef = useRef(null);
  const ttsAnalyserRef = useRef(null);
  const ttsFreqDataRef = useRef(null);
  const ttsBlobCacheRef = useRef({ texto: "", url: null });
  const ttsSeqRef = useRef(0);

  useEffect(() => {
    puntosRef.current = generarEsferaFibonacci(NUM_PARTICLES);
  }, []);

  // Consultar estado del backend NVIDIA NIM una sola vez (solo con sesión activa)
  useEffect(() => {
    if (!leerSesionGuardada()) return;
    let cancelado = false;
    apiGet("/voz-ia/estado")
      .then((res) => {
        if (!cancelado && res) {
          setServicioInfo({
            configurado: Boolean(res.configurado),
            modelo: res.modelo || ""
          });
        }
      })
      .catch(() => {
        // Silencioso hasta que el usuario interactúe
      });
    return () => {
      cancelado = true;
    };
  }, []);

  // Precargar voces de SpeechSynthesis
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.getVoices();
    const onVoicesChanged = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", onVoicesChanged);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", onVoicesChanged);
    };
  }, []);

  const liberarMicrofono = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    freqDataRef.current = null;
  }, []);

  const detenerHabla = useCallback(() => {
    ttsSeqRef.current += 1;
    if (ttsAudioRef.current) {
      try {
        ttsAudioRef.current.onplay = null;
        ttsAudioRef.current.onended = null;
        ttsAudioRef.current.onerror = null;
        ttsAudioRef.current.pause();
        ttsAudioRef.current.currentTime = 0;
      } catch {
        // ignore
      }
      ttsAudioRef.current = null;
    }
    if (ttsAudioCtxRef.current) {
      try {
        ttsAudioCtxRef.current.close();
      } catch {
        // ignore
      }
      ttsAudioCtxRef.current = null;
    }
    ttsAnalyserRef.current = null;
    ttsFreqDataRef.current = null;

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, []);

  const detenerReconocimiento = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    liberarMicrofono();
  }, [liberarMicrofono]);

  const hablarFallbackNavegador = useCallback(
    (texto) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setEstado("idle");
        return;
      }
      const utter = new SpeechSynthesisUtterance(texto);
      utter.lang = "es-PE";
      utter.rate = 1.04;
      const voz = seleccionarVozEspanol();
      if (voz) utter.voice = voz;
      utter.onstart = () => setEstado("speaking");
      utter.onboundary = () => {
        speakingPulseRef.current = 1.0;
      };
      utter.onend = () => setEstado((prev) => (prev === "speaking" ? "idle" : prev));
      utter.onerror = () => setEstado((prev) => (prev === "speaking" ? "idle" : prev));
      setEstado("speaking");
      window.speechSynthesis.speak(utter);
    },
    []
  );

  const hablarTexto = useCallback(
    async (texto) => {
      if (!texto || !audioActivo) {
        setEstado("idle");
        return;
      }

      detenerHabla();
      const seq = ttsSeqRef.current;

      try {
        let blobUrl;
        if (ttsBlobCacheRef.current.texto === texto && ttsBlobCacheRef.current.url) {
          blobUrl = ttsBlobCacheRef.current.url;
        } else {
          blobUrl = await apiPostBlobUrl("/voz-ia/hablar", { texto });
          if (ttsBlobCacheRef.current.url) {
            try {
              URL.revokeObjectURL(ttsBlobCacheRef.current.url);
            } catch {
              // ignore
            }
          }
          ttsBlobCacheRef.current = { texto, url: blobUrl };
        }

        if (seq !== ttsSeqRef.current) return;

        const audio = new Audio(blobUrl);
        ttsAudioRef.current = audio;

        // Conectar MP3 real al AnalyserNode para que el orbe vibre al ritmo real de la voz
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            const src = ctx.createMediaElementSource(audio);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 128;
            analyser.smoothingTimeConstant = 0.72;
            src.connect(analyser);
            analyser.connect(ctx.destination);
            ttsAudioCtxRef.current = ctx;
            ttsAnalyserRef.current = analyser;
            ttsFreqDataRef.current = new Uint8Array(analyser.frequencyBinCount);
          }
        } catch {
          // Si Web Audio falla, el audio igual se reproduce normalmente
        }

        audio.onplay = () => {
          if (seq === ttsSeqRef.current) setEstado("speaking");
        };
        audio.onended = () => {
          if (seq === ttsSeqRef.current) {
            detenerHabla();
            setEstado((prev) => (prev === "speaking" ? "idle" : prev));
          }
        };
        audio.onerror = () => {
          if (seq === ttsSeqRef.current) {
            detenerHabla();
            hablarFallbackNavegador(texto);
          }
        };

        setEstado("speaking");
        await audio.play();
      } catch {
        if (seq === ttsSeqRef.current) {
          hablarFallbackNavegador(texto);
        }
      }
    },
    [audioActivo, detenerHabla, hablarFallbackNavegador]
  );

  const consultarBot = useCallback(
    async (preguntaRaw) => {
      const pregunta = (preguntaRaw || "").trim();
      if (!pregunta) {
        setEstado("idle");
        return;
      }

      setPanelAbierto(true);
      setTranscripcion(pregunta);
      setErrorMsg("");
      setEstado("thinking");

      try {
        const res = await apiPost("/voz-ia/consultar", {
          texto: pregunta,
          historial: historialRef.current.slice(-4)
        });

        const textoResp = (res && res.respuesta ? String(res.respuesta) : "").trim();
        if (!textoResp) {
          throw new Error("El asistente no devolvió respuesta.");
        }

        setRespuesta(textoResp);
        historialRef.current = [
          ...historialRef.current.slice(-2),
          { role: "user", content: pregunta },
          { role: "assistant", content: textoResp }
        ];

        if (res.modelo) {
          setServicioInfo({ configurado: true, modelo: res.modelo });
        }

        hablarTexto(textoResp);
      } catch (err) {
        const msg = (err && err.message) || "No se pudo consultar al asistente de voz.";
        setErrorMsg(msg);
        setEstado("error");
      }
    },
    [hablarTexto]
  );

  const iniciarAnalizadorMicrofono = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      freqDataRef.current = new Uint8Array(analyser.frequencyBinCount);
    } catch {
      // Si el usuario niega mic para WebAudio o no está disponible, seguimos con onda orgánica
    }
  }, []);

  const iniciarEscucha = useCallback(() => {
    const SpeechRec = obtenerSpeechRecognition();
    if (!SpeechRec) {
      setPanelAbierto(true);
      setMostrarInputManual(true);
      setErrorMsg("Tu navegador no soporta reconocimiento de voz nativo. Usa Chrome/Edge o escribe tu consulta.");
      setEstado("error");
      return;
    }

    detenerHabla();
    detenerReconocimiento();

    setPanelAbierto(true);
    setErrorMsg("");
    setTranscripcion("");
    transcriptFinalRef.current = "";
    setEstado("listening");

    iniciarAnalizadorMicrofono();

    const recognition = new SpeechRec();
    recognition.lang = "es-PE";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      let interim = "";
      let finalText = "";
      for (let i = 0; i < event.results.length; i++) {
        const chunk = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalText += chunk;
        } else {
          interim += chunk;
        }
      }
      const combinado = (finalText || interim).trim();
      transcriptFinalRef.current = combinado;
      setTranscripcion(combinado);
    };

    recognition.onerror = (event) => {
      liberarMicrofono();
      recognitionRef.current = null;
      if (event.error === "no-speech") {
        setErrorMsg("No se detectó voz. Toca el orbe e intenta nuevamente.");
        setEstado("idle");
      } else if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setErrorMsg("Permiso de micrófono denegado en el navegador.");
        setEstado("error");
      } else if (event.error !== "aborted") {
        setErrorMsg(`Error de audio (${event.error}).`);
        setEstado("error");
      }
    };

    recognition.onend = () => {
      liberarMicrofono();
      recognitionRef.current = null;
      const textoCapturado = transcriptFinalRef.current.trim();
      if (textoCapturado && estadoRef.current === "listening") {
        consultarBot(textoCapturado);
      } else if (estadoRef.current === "listening") {
        setEstado("idle");
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      liberarMicrofono();
      setEstado("error");
      setErrorMsg("No se pudo iniciar el micrófono.");
    }
  }, [consultarBot, detenerHabla, detenerReconocimiento, iniciarAnalizadorMicrofono, liberarMicrofono]);

  const handleClickOrbe = () => {
    if (estado === "listening") {
      const capturado = transcriptFinalRef.current.trim();
      detenerReconocimiento();
      if (capturado) {
        consultarBot(capturado);
      } else {
        setEstado("idle");
      }
      return;
    }

    if (estado === "speaking") {
      detenerHabla();
      setEstado("idle");
      return;
    }

    if (estado === "thinking") {
      setPanelAbierto((v) => !v);
      return;
    }

    iniciarEscucha();
  };

  const handleEnviarManual = (e) => {
    e.preventDefault();
    const txt = textoManual.trim();
    if (!txt || estado === "thinking") return;
    setTextoManual("");
    consultarBot(txt);
  };

  const handleLimpiarHistorial = () => {
    historialRef.current = [];
    setTranscripcion("");
    setRespuesta("");
    setErrorMsg("");
    detenerHabla();
    if (estado === "speaking" || estado === "error") {
      setEstado("idle");
    }
  };

  // Bucle de animación del Audio-Reactive Particle Sphere (Canvas 3D)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = ORB_SIZE * dpr;
    canvas.height = ORB_SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rotY = 0;
    let rotX = 0.25;
    let smoothAmp = 0;
    let t = 0;

    const render = () => {
      t += 0.018;
      const mode = estadoRef.current;
      const paleta = PALETAS[mode] || PALETAS.idle;

      // Calcular amplitud de audio en tiempo real
      let targetAmp = 0;
      let freqBins = null;

      if (mode === "listening" && analyserRef.current && freqDataRef.current) {
        analyserRef.current.getByteFrequencyData(freqDataRef.current);
        freqBins = freqDataRef.current;
        let sum = 0;
        for (let i = 0; i < freqBins.length; i++) sum += freqBins[i];
        targetAmp = Math.min(1, (sum / (freqBins.length * 140)) * 1.45);
      } else if (mode === "listening") {
        targetAmp = 0.28 + Math.sin(t * 5.2) * 0.14 + Math.cos(t * 3.1) * 0.08;
      } else if (mode === "speaking" && ttsAnalyserRef.current && ttsFreqDataRef.current) {
        ttsAnalyserRef.current.getByteFrequencyData(ttsFreqDataRef.current);
        freqBins = ttsFreqDataRef.current;
        let sum = 0;
        for (let i = 0; i < freqBins.length; i++) sum += freqBins[i];
        targetAmp = Math.min(1, (sum / (freqBins.length * 120)) * 1.5);
      } else if (mode === "speaking") {
        speakingPulseRef.current *= 0.9;
        targetAmp =
          0.32 +
          speakingPulseRef.current * 0.35 +
          Math.sin(t * 6.5) * 0.12 +
          Math.sin(t * 11.3) * 0.06;
      } else if (mode === "thinking") {
        targetAmp = 0.22 + Math.sin(t * 4.0) * 0.08;
      } else if (mode === "error") {
        targetAmp = 0.15 + Math.abs(Math.sin(t * 5.0)) * 0.1;
      } else {
        targetAmp = 0.05 + Math.sin(t * 1.6) * 0.03;
      }

      smoothAmp += (targetAmp - smoothAmp) * 0.18;

      const speedY =
        mode === "thinking"
          ? 0.036
          : mode === "listening"
          ? 0.018 + smoothAmp * 0.025
          : mode === "speaking"
          ? 0.022
          : 0.008;
      rotY += speedY;
      rotX = 0.25 + Math.sin(t * 0.7) * 0.14;

      const cx = ORB_SIZE / 2;
      const cy = ORB_SIZE / 2;
      const baseRadius = 21 + smoothAmp * 5.5;

      ctx.clearRect(0, 0, ORB_SIZE, ORB_SIZE);

      // Halo radial central
      const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, baseRadius + 13);
      grad.addColorStop(0, paleta.core);
      grad.addColorStop(0.65, paleta.ring);
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius + 13, 0, Math.PI * 2);
      ctx.fill();

      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);

      const puntos = puntosRef.current || [];
      const proyectados = new Array(puntos.length);

      for (let i = 0; i < puntos.length; i++) {
        const p = puntos[i];

        // Desplazamiento reactivo por partícula
        let wave = 0;
        if (freqBins) {
          const binVal = freqBins[p.band % freqBins.length] / 255;
          wave = binVal * 8.5 + Math.sin(t * 4 + p.phase) * smoothAmp * 2.2;
        } else if (mode === "speaking") {
          wave = Math.sin(p.y * 5.5 + t * 8.0 + p.phase) * (smoothAmp * 6.0);
        } else if (mode === "thinking") {
          wave = Math.sin(p.phase * 2 + t * 5.5) * 3.0;
        } else {
          wave = Math.sin(p.phase + t * 2.2) * (1.1 + smoothAmp * 3.5);
        }

        const r = baseRadius + wave;
        const px = p.x * r;
        const py = p.y * r;
        const pz = p.z * r;

        // Rotación 3D Y luego X
        const x1 = px * cosY - pz * sinY;
        const z1 = px * sinY + pz * cosY;
        const y2 = py * cosX - z1 * sinX;
        const z2 = py * sinX + z1 * cosX;

        const fov = 95;
        const scale = fov / (fov - z2);
        const sx = cx + x1 * scale;
        const sy = cy + y2 * scale;
        const depth = (z2 + baseRadius + 10) / ((baseRadius + 10) * 2); // 0..1

        proyectados[i] = {
          sx,
          sy,
          z2,
          depth: Math.max(0.05, Math.min(1, depth)),
          mix: (p.y + 1) * 0.5,
          size: (0.85 + Math.max(0, depth) * 1.45) * (1 + smoothAmp * 0.35)
        };
      }

      proyectados.sort((a, b) => a.z2 - b.z2);

      for (let i = 0; i < proyectados.length; i++) {
        const pt = proyectados[i];
        const rCol = Math.round(paleta.p1[0] * (1 - pt.mix) + paleta.p2[0] * pt.mix);
        const gCol = Math.round(paleta.p1[1] * (1 - pt.mix) + paleta.p2[1] * pt.mix);
        const bCol = Math.round(paleta.p1[2] * (1 - pt.mix) + paleta.p2[2] * pt.mix);
        const alpha = (0.22 + pt.depth * 0.78).toFixed(2);

        ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }

      animFrameRef.current = requestAnimationFrame(render);
    };

    animFrameRef.current = requestAnimationFrame(render);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  // Limpieza al desmontar
  useEffect(() => {
    return () => {
      detenerReconocimiento();
      detenerHabla();
      if (ttsBlobCacheRef.current.url) {
        try {
          URL.revokeObjectURL(ttsBlobCacheRef.current.url);
        } catch {
          // ignore
        }
      }
    };
  }, [detenerHabla, detenerReconocimiento]);

  const etiquetaEstado =
    estado === "listening"
      ? "Escuchando..."
      : estado === "thinking"
      ? "Analizando sensores..."
      : estado === "speaking"
      ? "Respondiendo por voz..."
      : estado === "error"
      ? "Atención"
      : "Asistente de voz IA";

  const tooltipOrbe =
    estado === "listening"
      ? "Escuchando — clic para enviar"
      : estado === "speaking"
      ? "Hablando — clic para silenciar"
      : estado === "thinking"
      ? "Consultando base de datos..."
      : "Hablar con el asistente IA (NVIDIA)";

  return (
    <div className="voice-orb-root" aria-live="polite">
      {panelAbierto && (
        <div className={`voice-orb-card estado-${estado}`} role="dialog" aria-label="Asistente de voz IA">
          <div className="voice-orb-card-header">
            <div className="voice-orb-status-wrap">
              <span className={`voice-orb-dot estado-${estado}`} />
              <span className="voice-orb-status-label">{etiquetaEstado}</span>
            </div>
            <div className="voice-orb-header-actions">
              <button
                type="button"
                className="voice-orb-icon-btn"
                title={audioActivo ? "Desactivar voz de respuesta" : "Activar voz de respuesta"}
                onClick={() => {
                  const nuevo = !audioActivo;
                  setAudioActivo(nuevo);
                  if (!nuevo) {
                    detenerHabla();
                    if (estado === "speaking") setEstado("idle");
                  }
                }}
              >
                <span className="material-symbols-outlined voice-orb-ms-icon">
                  {audioActivo ? "volume_up" : "volume_off"}
                </span>
              </button>
              <button
                type="button"
                className="voice-orb-icon-btn"
                title="Escribir consulta manualmente"
                onClick={() => setMostrarInputManual((v) => !v)}
              >
                <span className="material-symbols-outlined voice-orb-ms-icon">keyboard</span>
              </button>
              {(respuesta || transcripcion) && (
                <button
                  type="button"
                  className="voice-orb-icon-btn"
                  title="Limpiar conversación"
                  onClick={handleLimpiarHistorial}
                >
                  <span className="material-symbols-outlined voice-orb-ms-icon">refresh</span>
                </button>
              )}
              <button
                type="button"
                className="voice-orb-icon-btn"
                title="Ocultar panel"
                onClick={() => setPanelAbierto(false)}
              >
                <span className="material-symbols-outlined voice-orb-ms-icon">close</span>
              </button>
            </div>
          </div>

          <div className="voice-orb-card-body">
            {!servicioInfo.configurado && (
              <div className="voice-orb-alert">
                <span className="material-symbols-outlined voice-orb-ms-icon">key</span>
                <span>
                  Falta configurar <code>NVIDIA_API_KEY</code> en el backend para activar respuestas.
                </span>
              </div>
            )}

            {transcripcion && (
              <div className="voice-orb-transcript">
                <span className="voice-orb-tag">Tú</span>
                <p>{transcripcion}</p>
              </div>
            )}

            {estado === "thinking" && (
              <div className="voice-orb-thinking">
                <span className="voice-orb-pulse-bar" />
                <span className="voice-orb-pulse-bar" />
                <span className="voice-orb-pulse-bar" />
              </div>
            )}

            {respuesta && estado !== "thinking" && (
              <div className="voice-orb-answer">
                <div className="voice-orb-answer-head">
                  <span className="voice-orb-tag ia">AXION IA</span>
                  <button
                    type="button"
                    className="voice-orb-replay-btn"
                    title="Repetir audio"
                    onClick={() => hablarTexto(respuesta)}
                  >
                    <span className="material-symbols-outlined voice-orb-ms-icon sm">play_arrow</span> Escuchar
                  </button>
                </div>
                <p>{respuesta}</p>
              </div>
            )}

            {errorMsg && (
              <div className="voice-orb-error">
                <span className="material-symbols-outlined voice-orb-ms-icon">error</span>
                <span>{errorMsg}</span>
              </div>
            )}

            {!transcripcion && !respuesta && !errorMsg && estado === "idle" && (
              <p className="voice-orb-hint">
                Toca el orbe y pregunta por tus sensores, relés, alertas o promedios de las últimas 24 h.
              </p>
            )}
          </div>

          {(mostrarInputManual || !soportaVoz) && (
            <form className="voice-orb-manual-form" onSubmit={handleEnviarManual}>
              <input
                type="text"
                value={textoManual}
                onChange={(e) => setTextoManual(e.target.value)}
                placeholder="Pregunta sobre pH, EC, temperatura, relés..."
                maxLength={280}
                disabled={estado === "thinking"}
              />
              <button type="submit" disabled={!textoManual.trim() || estado === "thinking"} title="Enviar">
                <span className="material-symbols-outlined voice-orb-ms-icon">send</span>
              </button>
            </form>
          )}
        </div>
      )}

      <div className="voice-orb-dock">
        {!panelAbierto && (respuesta || errorMsg) && (
          <button
            type="button"
            className="voice-orb-mini-toggle"
            title="Ver última respuesta"
            onClick={() => setPanelAbierto(true)}
          >
            <span className="material-symbols-outlined voice-orb-ms-icon">chat</span>
          </button>
        )}

        <button
          type="button"
          className={`voice-orb-button estado-${estado}`}
          onClick={handleClickOrbe}
          title={tooltipOrbe}
          aria-label={tooltipOrbe}
        >
          <canvas
            ref={canvasRef}
            width={ORB_SIZE}
            height={ORB_SIZE}
            className="voice-orb-canvas"
          />
          <span className="voice-orb-mic-badge" aria-hidden="true">
            <span className="material-symbols-outlined voice-orb-ms-icon xs">
              {estado === "listening"
                ? "graphic_eq"
                : estado === "speaking"
                ? "stop"
                : estado === "thinking"
                ? "auto_awesome"
                : "mic"}
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}
