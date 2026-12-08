import React, { useCallback, useEffect, useRef, useState } from "react";
import { leerSesionGuardada } from "../context/AxionContext";
import { apiGet, apiPost, apiPostBlobUrl } from "../services/apiClient";

// ============================================================================
// CONFIGURACIÓN AJUSTABLE DEL ORBE DE AXION
// ============================================================================
const ORB_CONFIG = {
  numParticles: 140,
  orbSize: 96,
  baseRadius: 19,
  // Sensibilidad de captura de energía por fuente (0 a 1)
  sensibilidadAxion: 2.08,
  sensibilidadMicrofono: 1.55,
  // Pesos para calcular energía: RMS temporal + bandas graves y medios
  pesoRms: 0.52,
  pesoGraves: 0.30,
  pesoMedios: 0.28,
  // Velocidad de rotación base y máxima (giro calmo; el dinamismo va en las partículas)
  velocidadBase: 0.0045,
  velocidadMaxAxion: 0.010,
  velocidadMaxMicrofono: 0.009,
  // Deriva tangencial fluida sobre la superficie
  derivaBase: 0.14,
  derivaMaxAxion: 0.47,
  derivaMaxMicrofono: 0.24,
  // Amplitud máxima de dispersión radial y pulso de radio
  dispersionMaxAxion: 9.8,
  dispersionMaxMicrofono: 4.2,
  pulsoRadioAxion: 4.9,
  pulsoRadioMicrofono: 2.6,
  // Incremento de tamaño y brillo con energía
  escalaTamanoAxion: 0.42,
  escalaTamanoMicrofono: 0.28,
  brilloExtraAxion: 0.28,
  brilloExtraMicrofono: 0.48,
  // Suavizado asimétrico de energía (milisegundos): subida rápida, bajada lenta
  suavizadoSubidaMs: 120,
  suavizadoBajadaMs: 580,
  suavizadoParticula: 0.26,
  // Movimiento de respiración constante en reposo
  respiracionAmplitud: 1.3,
  respiracionVelocidad: 1.25
};

const NUM_PARTICLES = ORB_CONFIG.numParticles;
const ORB_SIZE = ORB_CONFIG.orbSize;

function generarEsferaFibonacciBuffers(count) {
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const z = new Float32Array(count);
  const phase = new Float32Array(count);
  const wave = new Float32Array(count);
  const band = new Uint8Array(count);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < count; i++) {
    const py = 1 - (i / (count - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - py * py));
    const theta = goldenAngle * i;
    x[i] = Math.cos(theta) * radius;
    y[i] = py;
    z[i] = Math.sin(theta) * radius;
    phase[i] = (i * 0.37) % (Math.PI * 2);
    wave[i] = 0;
    band[i] = i % 32;
  }

  return { count, x, y, z, phase, wave, band };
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

const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

function esFraseConfirmacion(txt) {
  const n = (txt || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  return /^(si|sii|confirmo|confirmar|confirmado|adelante|aplica|aplicalo|aplicar|hazlo|dale|ok|okey|okay|de acuerdo|correcto|acepto|aceptar|por favor|si confirmo|si adelante|si hazlo|si aplicalo)\b/.test(n);
}

function esFraseCancelacion(txt) {
  const n = (txt || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  return /^(no|cancelar|cancela|cancelado|mejor no|deten|detente|olvidalo|nada|no gracias|anular|anula)\b/.test(n);
}

function esFraseFinConversacion(txt) {
  const n = (txt || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[.,!?¡¿]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!n) return false;
  return (
    /^(deten|detente|detener|para|parate|parar|basta|silencio|callate|apagate|cerrar|cierrate|adios|chau|chao|hasta luego|nos vemos|eso es todo|nada mas)(\s+(axion|por favor))?$/.test(n) ||
    /\b(deten|detener|termina|terminar|finaliza|finalizar|cierra|cerrar|pausa|pausar|para|parar|acaba|acabar)\s+(la\s+)?(charla|conversacion|escucha|sesion|llamada|microfono)\b/.test(n) ||
    /\b(deja|dejar|para|parar)\s+de\s+(escuchar|hablar|conversar)\b/.test(n) ||
    /\b(no\s+escuches\s+mas|ya\s+no\s+escuches|ya\s+no\s+necesito\s+nada|gracias\s+eso\s+es\s+todo|muchas\s+gracias\s+eso\s+es\s+todo)\b/.test(n)
  );
}

export default function VoiceOrb() {
  const [estado, setEstado] = useState("idle"); // idle | listening | thinking | speaking | error
  const [panelAbierto, setPanelAbierto] = useState(false);
  const [transcripcion, setTranscripcion] = useState("");
  const [respuesta, setRespuesta] = useState("");
  const [accionPendiente, setAccionPendiente] = useState(null);
  const [ejecutandoAccion, setEjecutandoAccion] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [audioActivo, setAudioActivo] = useState(true);
  const [servicioInfo, setServicioInfo] = useState({ configurado: true, modelo: "" });
  const [textoManual, setTextoManual] = useState("");
  const [mostrarInputManual, setMostrarInputManual] = useState(false);

  const soportaVoz = Boolean(obtenerSpeechRecognition());

  const canvasRef = useRef(null);
  const estadoRef = useRef(estado);
  estadoRef.current = estado;
  const accionPendienteRef = useRef(accionPendiente);
  accionPendienteRef.current = accionPendiente;

  const historialRef = useRef([]); // max 4 messages (2 turns)
  const recognitionRef = useRef(null);
  const transcriptFinalRef = useRef("");
  const silenceTimerRef = useRef(null);
  const conversacionActivaRef = useRef(false);
  const relistenTimerRef = useRef(null);
  const bargeInIntervalRef = useRef(null);
  const iniciarEscuchaRef = useRef(null);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const freqDataRef = useRef(null);
  const timeDataRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const animFrameRef = useRef(null);
  const puntosRef = useRef(null);
  const speakingPulseRef = useRef(0);
  const ttsAudioRef = useRef(null);
  const ttsAudioCtxRef = useRef(null);
  const ttsSourceAttachedRef = useRef(false);
  const ttsAnalyserRef = useRef(null);
  const ttsFreqDataRef = useRef(null);
  const ttsTimeDataRef = useRef(null);
  const ttsUtterRef = useRef(null);
  const ttsBlobCacheRef = useRef({ texto: "", url: null });
  const ttsSeqRef = useRef(0);
  const micSeqRef = useRef(0);

  useEffect(() => {
    puntosRef.current = generarEsferaFibonacciBuffers(NUM_PARTICLES);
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
    micSeqRef.current += 1;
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
    timeDataRef.current = null;
  }, []);

  const desbloquearAudioUsuario = useCallback(() => {
    try {
      if (!ttsAudioRef.current) {
        const el = new Audio();
        el.preload = "auto";
        el.playsInline = true;
        ttsAudioRef.current = el;
      }
      const audio = ttsAudioRef.current;
      if (audio.paused && (!audio.src || audio.src === SILENT_WAV_DATA_URI)) {
        audio.src = SILENT_WAV_DATA_URI;
        const p = audio.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            if (audio.src === SILENT_WAV_DATA_URI) {
              audio.pause();
              audio.currentTime = 0;
            }
          }).catch(() => {});
        }
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        if (!ttsAudioCtxRef.current || ttsAudioCtxRef.current.state === "closed") {
          ttsAudioCtxRef.current = new AudioCtx();
          ttsSourceAttachedRef.current = false;
        }
        if (ttsAudioCtxRef.current.state === "suspended") {
          ttsAudioCtxRef.current.resume().catch(() => {});
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const detenerMonitorInterrupcion = useCallback(() => {
    if (bargeInIntervalRef.current) {
      clearInterval(bargeInIntervalRef.current);
      bargeInIntervalRef.current = null;
    }
  }, []);

  const detenerHabla = useCallback(() => {
    detenerMonitorInterrupcion();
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
    }
    ttsUtterRef.current = null;

      if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, [detenerMonitorInterrupcion]);

  const limpiarTimerSilencio = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const limpiarTimerReescucha = useCallback(() => {
    if (relistenTimerRef.current) {
      clearTimeout(relistenTimerRef.current);
      relistenTimerRef.current = null;
    }
  }, []);

  const programarReescucha = useCallback(
    (delayMs = 300, forzar = false) => {
      limpiarTimerReescucha();
      if (!conversacionActivaRef.current) {
        estadoRef.current = "idle";
        setEstado("idle");
        return;
      }
      if (forzar) {
        estadoRef.current = "idle";
        setEstado("idle");
      }
      relistenTimerRef.current = setTimeout(() => {
        relistenTimerRef.current = null;
        if (!conversacionActivaRef.current) return;
        if (!forzar && (estadoRef.current === "thinking" || estadoRef.current === "speaking")) return;
        if (typeof iniciarEscuchaRef.current === "function") {
          iniciarEscuchaRef.current();
        }
      }, delayMs);
    },
    [limpiarTimerReescucha]
  );

  const detenerReconocimiento = useCallback(() => {
    limpiarTimerSilencio();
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
  }, [liberarMicrofono, limpiarTimerSilencio]);

  const hablarFallbackNavegador = useCallback(
    (texto) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setEstado("idle");
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(texto);
      ttsUtterRef.current = utter;
      utter.lang = "es-PE";
      utter.rate = 1.04;
      const voz = seleccionarVozEspanol();
      if (voz) utter.voice = voz;
      utter.onstart = () => setEstado("speaking");
      utter.onboundary = () => {
        speakingPulseRef.current = 1.0;
      };
      utter.onend = () => {
        ttsUtterRef.current = null;
        detenerMonitorInterrupcion();
        liberarMicrofono();
        if (conversacionActivaRef.current) {
          programarReescucha(300, true);
        } else {
          estadoRef.current = "idle";
          setEstado((prev) => (prev === "speaking" ? "idle" : prev));
        }
      };
      utter.onerror = () => {
        ttsUtterRef.current = null;
        detenerMonitorInterrupcion();
        liberarMicrofono();
        if (conversacionActivaRef.current) {
          programarReescucha(400, true);
        } else {
          estadoRef.current = "idle";
          setEstado((prev) => (prev === "speaking" ? "idle" : prev));
        }
      };
      setEstado("speaking");
      window.speechSynthesis.speak(utter);
    },
    [detenerMonitorInterrupcion, liberarMicrofono, programarReescucha]
  );

  const hablarTexto = useCallback(
    async (texto) => {
      if (!texto || !audioActivo) {
        programarReescucha(400, true);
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

        if (!ttsAudioRef.current) {
          const el = new Audio();
          el.preload = "auto";
          el.playsInline = true;
          ttsAudioRef.current = el;
        }
        const audio = ttsAudioRef.current;
        audio.onplay = null;
        audio.onended = null;
        audio.onerror = null;
        audio.pause();
        audio.src = blobUrl;
        audio.currentTime = 0;

        // Conectar el elemento reutilizable una sola vez al AnalyserNode si AudioContext está activo
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            if (!ttsAudioCtxRef.current || ttsAudioCtxRef.current.state === "closed") {
              ttsAudioCtxRef.current = new AudioCtx();
              ttsSourceAttachedRef.current = false;
            }
            const ctx = ttsAudioCtxRef.current;
            if (ctx.state === "suspended") {
              await ctx.resume().catch(() => {});
            }
            if (ctx.state === "running" && !ttsSourceAttachedRef.current) {
              const src = ctx.createMediaElementSource(audio);
              const analyser = ctx.createAnalyser();
              analyser.fftSize = 128;
              analyser.smoothingTimeConstant = 0.45;
              src.connect(analyser);
              analyser.connect(ctx.destination);
              ttsAnalyserRef.current = analyser;
              ttsFreqDataRef.current = new Uint8Array(analyser.frequencyBinCount);
              ttsTimeDataRef.current = new Uint8Array(analyser.fftSize);
              ttsSourceAttachedRef.current = true;
            }
          }
        } catch {
          // Si Web Audio falla, el audio igual se reproduce normalmente
        }

        if (seq !== ttsSeqRef.current) return;

        audio.onplay = () => {
          if (seq === ttsSeqRef.current) {
            setEstado("speaking");
          }
        };
        audio.onended = () => {
          if (seq === ttsSeqRef.current) {
            detenerHabla();
            liberarMicrofono();
            programarReescucha(300, true);
          }
        };
        audio.onerror = () => {
          if (seq === ttsSeqRef.current) {
            detenerHabla();
            liberarMicrofono();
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
    [audioActivo, detenerHabla, hablarFallbackNavegador, liberarMicrofono, programarReescucha]
  );

  const confirmarAccionPendiente = useCallback(
    async (accionOverride = null) => {
      const accion = accionOverride || accionPendienteRef.current;
      if (!accion || ejecutandoAccion) return;

      desbloquearAudioUsuario();
      setEjecutandoAccion(true);
      setErrorMsg("");
      setEstado("thinking");

      try {
        const res = await apiPost("/voz-ia/confirmar-accion", accion);
        setAccionPendiente(null);
        const msg = (res && res.respuesta ? String(res.respuesta) : "Cambio aplicado correctamente.").trim();
        setRespuesta(msg);
        window.dispatchEvent(new CustomEvent("axion:telemetria"));
        hablarTexto(msg);
      } catch (err) {
        const msg = (err && err.message) || "No se pudo aplicar la configuración solicitada.";
        setErrorMsg(msg);
        setEstado("error");
      } finally {
        setEjecutandoAccion(false);
      }
    },
    [desbloquearAudioUsuario, ejecutandoAccion, hablarTexto]
  );

  const cancelarAccionPendiente = useCallback(() => {
    desbloquearAudioUsuario();
    setAccionPendiente(null);
    const msg = "Entendido, cambio cancelado.";
    setRespuesta(msg);
    hablarTexto(msg);
  }, [desbloquearAudioUsuario, hablarTexto]);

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

      // Si existe una acción pendiente, interpretar confirmación o cancelación directa por voz
      if (accionPendienteRef.current) {
        if (esFraseConfirmacion(pregunta)) {
          confirmarAccionPendiente(accionPendienteRef.current);
          return;
        }
        if (esFraseCancelacion(pregunta)) {
          cancelarAccionPendiente();
          return;
        }
        setAccionPendiente(null);
      }

      // Detener conversación continua si el usuario pide finalizar la charla o la escucha
      if (esFraseFinConversacion(pregunta)) {
        conversacionActivaRef.current = false;
        limpiarTimerReescucha();
        detenerReconocimiento();
        setAccionPendiente(null);
        const despedida = "Entendido, detengo la escucha. Cuando me necesites, solo toca el orbe.";
        setRespuesta(despedida);
        hablarTexto(despedida);
        return;
      }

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
        setAccionPendiente(res && res.accionPendiente ? res.accionPendiente : null);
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
    [cancelarAccionPendiente, confirmarAccionPendiente, detenerReconocimiento, hablarTexto, limpiarTimerReescucha]
  );

  const iniciarAnalizadorMicrofono = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    // En móviles Android/iOS, getUserMedia bloquea el micrófono exclusivo e impide que SpeechRecognition reciba audio
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "")) return;
    liberarMicrofono();
    const seq = micSeqRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
      if (seq !== micSeqRef.current) {
        stream.getTracks().forEach((tr) => {
          try { tr.stop(); } catch {}
        });
        return;
      }
      mediaStreamRef.current = stream;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }
      if (seq !== micSeqRef.current) {
        try { ctx.close(); } catch {}
        stream.getTracks().forEach((tr) => {
          try { tr.stop(); } catch {}
        });
        if (mediaStreamRef.current === stream) mediaStreamRef.current = null;
        return;
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.45;
      source.connect(analyser);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      freqDataRef.current = new Uint8Array(analyser.frequencyBinCount);
      timeDataRef.current = new Uint8Array(analyser.fftSize);
    } catch {
      // Si el usuario niega mic para WebAudio o no está disponible, seguimos con onda orgánica
    }
  }, [liberarMicrofono]);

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

      limpiarTimerSilencio();
      if (combinado) {
        const esperaMs = finalText.trim() ? 450 : 1200;
        silenceTimerRef.current = setTimeout(() => {
          silenceTimerRef.current = null;
          if (estadoRef.current !== "listening") return;
          const textoListo = transcriptFinalRef.current.trim();
          transcriptFinalRef.current = "";
          detenerReconocimiento();
          if (textoListo) {
            consultarBot(textoListo);
          } else {
            setEstado("idle");
          }
        }, esperaMs);
      }
    };

    recognition.onerror = (event) => {
      limpiarTimerSilencio();
      liberarMicrofono();
      recognitionRef.current = null;
      if (event.error === "no-speech") {
        if (conversacionActivaRef.current) {
          programarReescucha(350);
        } else {
          setErrorMsg("No se detectó voz. Toca el orbe e intenta nuevamente.");
          setEstado("idle");
        }
      } else if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        conversacionActivaRef.current = false;
        setErrorMsg("Permiso de micrófono denegado en el navegador.");
        setEstado("error");
      } else if (event.error !== "aborted") {
        if (conversacionActivaRef.current) {
          programarReescucha(600);
        } else {
          setErrorMsg(`Error de audio: ${event.error}.`);
          setEstado("error");
        }
      }
    };

    recognition.onend = () => {
      limpiarTimerSilencio();
      liberarMicrofono();
      recognitionRef.current = null;
      const textoCapturado = transcriptFinalRef.current.trim();
      transcriptFinalRef.current = "";
      if (textoCapturado && estadoRef.current === "listening") {
        consultarBot(textoCapturado);
      } else if (estadoRef.current === "listening") {
        programarReescucha(350);
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      limpiarTimerSilencio();
      liberarMicrofono();
      if (conversacionActivaRef.current) {
        programarReescucha(600);
      } else {
        setEstado("error");
        setErrorMsg("No se pudo iniciar el micrófono.");
      }
    }
  }, [consultarBot, detenerHabla, detenerReconocimiento, iniciarAnalizadorMicrofono, liberarMicrofono, limpiarTimerSilencio, programarReescucha]);

  iniciarEscuchaRef.current = iniciarEscucha;

  const finalizarConversacion = useCallback(() => {
    conversacionActivaRef.current = false;
    limpiarTimerReescucha();
    detenerReconocimiento();
    detenerHabla();
    setEstado("idle");
  }, [detenerHabla, detenerReconocimiento, limpiarTimerReescucha]);

  const handleClickOrbe = () => {
    desbloquearAudioUsuario();

    if (estado === "listening") {
      const capturado = transcriptFinalRef.current.trim();
      transcriptFinalRef.current = "";
      detenerReconocimiento();
      if (capturado) {
        consultarBot(capturado);
      } else {
        finalizarConversacion();
      }
      return;
    }

    if (estado === "speaking") {
      detenerHabla();
      conversacionActivaRef.current = true;
      iniciarEscucha();
      return;
    }

    if (estado === "thinking") {
      setPanelAbierto((v) => !v);
      return;
    }

    conversacionActivaRef.current = true;
    iniciarEscucha();
  };

  const handleEnviarManual = (e) => {
    e.preventDefault();
    const txt = textoManual.trim();
    if (!txt || estado === "thinking") return;
    desbloquearAudioUsuario();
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
    let rotX = 0.22;
    let rotZ = 0;
    let energyAxion = 0;
    let energyMic = 0;
    let energy = 0;
    let smoothSpeedY = ORB_CONFIG.velocidadBase;
    let smoothSwirlAmp = ORB_CONFIG.derivaBase;
    let t = 0;
    let wavePhase = 0;
    let swirlPhase = 0;
    let lastFrameMs = performance.now();

    const curP1 = new Float32Array(PALETAS.idle.p1);
    const curP2 = new Float32Array(PALETAS.idle.p2);

    // Buffers prealocados para renderizar a 60 fps sin crear objetos ni arrays por frame
    const projX = new Float32Array(NUM_PARTICLES);
    const projY = new Float32Array(NUM_PARTICLES);
    const projZ = new Float32Array(NUM_PARTICLES);
    const projDepth = new Float32Array(NUM_PARTICLES);
    const projMix = new Float32Array(NUM_PARTICLES);
    const projSize = new Float32Array(NUM_PARTICLES);
    const order = new Int16Array(NUM_PARTICLES);
    for (let i = 0; i < NUM_PARTICLES; i++) order[i] = i;

    const bandasOut = new Float32Array(3); // [0]=graves, [1]=medios, [2]=agudos

    function analizarFuenteAudio(analyser, freqBuf, timeBuf, sensibilidad) {
      analyser.getByteFrequencyData(freqBuf);
      analyser.getByteTimeDomainData(timeBuf);

      // Volumen medio RMS desde la onda temporal
      let sumSq = 0;
      const tLen = timeBuf.length;
      for (let i = 0; i < tLen; i++) {
        const v = (timeBuf[i] - 128) * 0.0078125;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / tLen);

      // Promedio ponderado por bandas: graves (1..6), medios (7..18), agudos (19..34)
      const fLen = freqBuf.length;
      let sumGraves = 0;
      let cGraves = 0;
      let sumMedios = 0;
      let cMedios = 0;
      let sumAgudos = 0;
      let cAgudos = 0;

      const maxBin = fLen < 35 ? fLen : 35;
      for (let i = 1; i < maxBin; i++) {
        const norm = freqBuf[i] * 0.00392157;
        if (i <= 6) {
          sumGraves += norm;
          cGraves++;
        } else if (i <= 18) {
          sumMedios += norm;
          cMedios++;
        } else {
          sumAgudos += norm;
          cAgudos++;
        }
      }

      const graves = cGraves > 0 ? sumGraves / cGraves : 0;
      const medios = cMedios > 0 ? sumMedios / cMedios : 0;
      const agudos = cAgudos > 0 ? sumAgudos / cAgudos : 0;
      bandasOut[0] = graves;
      bandasOut[1] = medios;
      bandasOut[2] = agudos;

      const combinado =
        (rms * ORB_CONFIG.pesoRms +
          graves * ORB_CONFIG.pesoGraves +
          medios * ORB_CONFIG.pesoMedios) *
        sensibilidad;

      return combinado > 1 ? 1 : combinado < 0 ? 0 : combinado;
    }

    const render = (nowMs) => {
      const dtMs = Math.min(50, Math.max(4, nowMs - lastFrameMs));
      const dtSec = dtMs * 0.001;
      lastFrameMs = nowMs;
      t += dtSec;

      const mode = estadoRef.current;
      const paleta = PALETAS[mode] || PALETAS.idle;

      // Transición fluida de paleta de color entre estados
      const colorLerp = 1 - Math.exp(-dtMs / 180);
      for (let c = 0; c < 3; c++) {
        curP1[c] += (paleta.p1[c] - curP1[c]) * colorLerp;
        curP2[c] += (paleta.p2[c] - curP2[c]) * colorLerp;
      }

      // 1. Calcular energía separada para Axion (TTS) y para usuario (micrófono)
      let targetAxion = 0;
      let targetMic = 0;
      let graves = 0;
      let medios = 0;
      let agudos = 0;

      if (mode === "speaking") {
        if (ttsAnalyserRef.current && ttsFreqDataRef.current && ttsTimeDataRef.current) {
          targetAxion = analizarFuenteAudio(
            ttsAnalyserRef.current,
            ttsFreqDataRef.current,
            ttsTimeDataRef.current,
            ORB_CONFIG.sensibilidadAxion
          );
          graves = bandasOut[0];
          medios = bandasOut[1];
          agudos = bandasOut[2];
        }
        // Respaldo sintético si el TTS usa speechSynthesis del navegador o pausa entre palabras
        if (targetAxion < 0.08) {
          speakingPulseRef.current *= 0.92;
          const fallback =
            0.34 +
            speakingPulseRef.current * 0.35 +
            Math.sin(t * 5.2) * 0.16 +
            Math.cos(t * 8.4) * 0.10;
          if (fallback > targetAxion) {
            targetAxion = fallback > 1 ? 1 : fallback;
            graves = targetAxion * 0.7;
            medios = targetAxion * 0.85;
            agudos = targetAxion * 0.55;
          }
        }
      } else if (mode === "listening") {
        if (analyserRef.current && freqDataRef.current && timeDataRef.current) {
          targetMic = analizarFuenteAudio(
            analyserRef.current,
            freqDataRef.current,
            timeDataRef.current,
            ORB_CONFIG.sensibilidadMicrofono
          );
          graves = bandasOut[0];
          medios = bandasOut[1];
          agudos = bandasOut[2];
        } else {
          targetMic = 0.24 + Math.sin(t * 3.1) * 0.10 + Math.cos(t * 1.9) * 0.06;
          graves = targetMic * 0.5;
          medios = targetMic * 0.6;
          agudos = targetMic * 0.4;
        }
      } else if (mode === "thinking") {
        targetAxion = 0.24 + Math.sin(t * 3.2) * 0.09;
      } else if (mode === "error") {
        targetAxion = 0.20 + Math.abs(Math.sin(t * 3.6)) * 0.10;
      }

      // Lerp asimétrico: subida rápida (~120 ms) y bajada lenta (~580 ms)
      const alphaUp = 1 - Math.exp(-dtMs / ORB_CONFIG.suavizadoSubidaMs);
      const alphaDown = 1 - Math.exp(-dtMs / ORB_CONFIG.suavizadoBajadaMs);

      energyAxion += (targetAxion - energyAxion) * (targetAxion > energyAxion ? alphaUp : alphaDown);
      energyMic += (targetMic - energyMic) * (targetMic > energyMic ? alphaUp : alphaDown);
      energy = energyAxion > energyMic ? energyAxion : energyMic;

      const hablaAxion = mode === "speaking" || energyAxion >= energyMic;
      const esUsuario = mode === "listening" && !hablaAxion;

      // Velocidad de rotación y deriva tangencial proporcionales a energy
      const targetSpeedY =
        mode === "thinking"
          ? 0.014
          : esUsuario
          ? ORB_CONFIG.velocidadBase + (ORB_CONFIG.velocidadMaxMicrofono - ORB_CONFIG.velocidadBase) * energy
          : ORB_CONFIG.velocidadBase + (ORB_CONFIG.velocidadMaxAxion - ORB_CONFIG.velocidadBase) * energy;

      const targetSwirlAmp = esUsuario
        ? ORB_CONFIG.derivaBase + (ORB_CONFIG.derivaMaxMicrofono - ORB_CONFIG.derivaBase) * energy
        : ORB_CONFIG.derivaBase + (ORB_CONFIG.derivaMaxAxion - ORB_CONFIG.derivaBase) * energy;

      const motionLerp = 1 - Math.exp(-dtMs / 160);
      smoothSpeedY += (targetSpeedY - smoothSpeedY) * motionLerp;
      smoothSwirlAmp += (targetSwirlAmp - smoothSwirlAmp) * motionLerp;

      const frameScale = dtMs * 0.06;
      rotY += smoothSpeedY * frameScale;
      rotX = 0.22 + Math.sin(t * 0.65) * (0.18 + energy * 0.16);
      rotZ = Math.cos(t * 0.48) * (0.10 + energy * 0.12);

      // 2. Respiración continua en reposo + pulso de radio con la voz
      const cx = ORB_SIZE * 0.5;
      const cy = ORB_SIZE * 0.5;
      const respiracion =
        Math.sin(t * ORB_CONFIG.respiracionVelocidad) * ORB_CONFIG.respiracionAmplitud +
        Math.cos(t * (ORB_CONFIG.respiracionVelocidad * 0.62)) * 0.45;
      const pulsoVoz =
        (esUsuario ? ORB_CONFIG.pulsoRadioMicrofono : ORB_CONFIG.pulsoRadioAxion) * energy;
      const baseRadius = ORB_CONFIG.baseRadius + respiracion + pulsoVoz;

      ctx.clearRect(0, 0, ORB_SIZE, ORB_SIZE);

      // Halo radial central reactivo a energy
      const haloRadius = baseRadius + 13 + energy * 5;
      const grad = ctx.createRadialGradient(cx, cy, 1.5, cx, cy, haloRadius);
      grad.addColorStop(0, paleta.core);
      grad.addColorStop(0.62, paleta.ring);
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const cosZ = Math.cos(rotZ);
      const sinZ = Math.sin(rotZ);

      const pts = puntosRef.current;
      if (!pts) {
        animFrameRef.current = requestAnimationFrame(render);
        return;
      }

      const nPts = pts.count;
      const pX = pts.x;
      const pY = pts.y;
      const pZ = pts.z;
      const pPhase = pts.phase;
      const pWave = pts.wave;

      const dispersionMax = esUsuario
        ? ORB_CONFIG.dispersionMaxMicrofono
        : ORB_CONFIG.dispersionMaxAxion;
      const escalaTamano = esUsuario
        ? ORB_CONFIG.escalaTamanoMicrofono
        : ORB_CONFIG.escalaTamanoAxion;
      const brilloExtra = esUsuario
        ? ORB_CONFIG.brilloExtraMicrofono
        : ORB_CONFIG.brilloExtraAxion;

      const velOnda = 1.6 + energy * (esUsuario ? 2.4 : 4.8);
      const velDeriva = 1.1 + energy * (esUsuario ? 1.5 : 3.2);
      wavePhase += dtSec * velOnda;
      swirlPhase += dtSec * velDeriva;
      const waveLerp = ORB_CONFIG.suavizadoParticula;

      for (let i = 0; i < nPts; i++) {
        const bx = pX[i];
        const by = pY[i];
        const bz = pZ[i];
        const ph = pPhase[i];

        // Ondulación orgánica base en reposo (nunca inmóvil)
        const ondaReposo =
          Math.sin(bx * 2.5 + by * 2.2 + t * 1.45 + ph * 0.4) * 1.25 +
          Math.cos(bz * 2.4 - t * 1.10 + ph * 0.6) * 0.85;

        // Ruido radial propio por partícula con fase integrada continua + reacción por bandas
        const ruidoVoz =
          Math.sin(wavePhase + ph * 2.3 + by * 3.1) *
          Math.cos(wavePhase * 0.62 + bx * 2.7 - ph);
        const factorCentro = 1 - Math.abs(by);
        const factorBorde = Math.abs(by);
        const bandaMix = graves * factorCentro * 1.25 + agudos * factorBorde * 1.15 + medios * 0.65;

        const targetWave =
          ondaReposo +
          ruidoVoz * energy * dispersionMax +
          (bandaMix * (esUsuario ? 2.2 : 4.4) * energy);

        const nextWave = pWave[i] + (targetWave - pWave[i]) * waveLerp;
        pWave[i] = nextWave;

        // Deriva tangencial fluida con fase integrada continua
        const swirl = Math.sin(by * 2.4 + swirlPhase + ph * 0.45) * smoothSwirlAmp;
        const cs = Math.cos(swirl);
        const sn = Math.sin(swirl);
        const fx = bx * cs - bz * sn;
        const fz = bx * sn + bz * cs;
        const fy = by + Math.cos(bx * 2.2 - swirlPhase * 0.85 + ph * 0.3) * (0.06 + energy * 0.14);

        const r = baseRadius + nextWave;
        const px = fx * r;
        const py = fy * r;
        const pz = fz * r;

        // Rotación 3D Y -> X -> Z
        const x1 = px * cosY - pz * sinY;
        const z1 = px * sinY + pz * cosY;
        const y2 = py * cosX - z1 * sinX;
        const z2 = py * sinX + z1 * cosX;
        const x3 = x1 * cosZ - y2 * sinZ;
        const y3 = x1 * sinZ + y2 * cosZ;

        const fov = 98;
        const scale = fov / (fov - z2);
        const depthRaw = (z2 + baseRadius + 12) / ((baseRadius + 12) * 2);
        const depth = depthRaw < 0.05 ? 0.05 : depthRaw > 1 ? 1 : depthRaw;
        const mixRaw = (fy + 1) * 0.5;

        projX[i] = cx + x3 * scale;
        projY[i] = cy + y3 * scale;
        projZ[i] = z2;
        projDepth[i] = depth;
        projMix[i] = mixRaw < 0 ? 0 : mixRaw > 1 ? 1 : mixRaw;
        projSize[i] = (0.85 + depth * 1.4) * (1 + energy * escalaTamano);
      }

      // Insertion sort en sitio sobre índices prealocados (O(n) casi ordenado, 0 GC)
      for (let i = 1; i < nPts; i++) {
        const keyIdx = order[i];
        const keyZ = projZ[keyIdx];
        let j = i - 1;
        while (j >= 0 && projZ[order[j]] > keyZ) {
          order[j + 1] = order[j];
          j--;
        }
        order[j + 1] = keyIdx;
      }

      const c1r = curP1[0];
      const c1g = curP1[1];
      const c1b = curP1[2];
      const c2r = curP2[0];
      const c2g = curP2[1];
      const c2b = curP2[2];
      const boostBrillo = energy * brilloExtra;

      for (let k = 0; k < nPts; k++) {
        const idx = order[k];
        const mix = projMix[idx];
        const invMix = 1 - mix;
        const rCol = Math.min(255, Math.round(c1r * invMix + c2r * mix + boostBrillo * 55));
        const gCol = Math.min(255, Math.round(c1g * invMix + c2g * mix + boostBrillo * 55));
        const bCol = Math.min(255, Math.round(c1b * invMix + c2b * mix + boostBrillo * 55));
        const alpha = Math.min(1, 0.22 + projDepth[idx] * 0.72 + boostBrillo * 0.25);

        ctx.fillStyle = `rgba(${rCol},${gCol},${bCol},${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(projX[idx], projY[idx], projSize[idx], 0, Math.PI * 2);
        ctx.fill();
      }

      animFrameRef.current = requestAnimationFrame(render);
    };

    animFrameRef.current = requestAnimationFrame(render);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  // Interrupción por voz mientras el bot habla
  useEffect(() => {
    if (estado !== "speaking" || !conversacionActivaRef.current) {
      detenerMonitorInterrupcion();
      return undefined;
    }

    let cancelado = false;
    let rachaVoz = 0;
    let timeBuf = null;
    const inicioMs = Date.now();

    const activarMonitor = async () => {
      if (!analyserRef.current) {
        await iniciarAnalizadorMicrofono();
      }
      if (cancelado || estadoRef.current !== "speaking" || !analyserRef.current) {
        if (cancelado) liberarMicrofono();
        return;
      }
      timeBuf = timeDataRef.current || new Uint8Array(analyserRef.current.fftSize);
      bargeInIntervalRef.current = setInterval(() => {
        if (cancelado || estadoRef.current !== "speaking" || !analyserRef.current || !timeBuf) return;
        if (Date.now() - inicioMs < 350) return;

        analyserRef.current.getByteTimeDomainData(timeBuf);
        let suma = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          const norm = (timeBuf[i] - 128) * 0.0078125;
          suma += norm * norm;
        }
        const rms = Math.sqrt(suma / timeBuf.length);

        if (rms > 0.042) {
          rachaVoz += 1;
          if (rachaVoz >= 2) {
            detenerMonitorInterrupcion();
            detenerHabla();
            estadoRef.current = "idle";
            if (typeof iniciarEscuchaRef.current === "function") {
              iniciarEscuchaRef.current();
            }
          }
        } else {
          rachaVoz = 0;
        }
      }, 80);
    };

    activarMonitor();

    return () => {
      cancelado = true;
      detenerMonitorInterrupcion();
    };
  }, [estado, detenerHabla, detenerMonitorInterrupcion, iniciarAnalizadorMicrofono, liberarMicrofono]);

  // Limpieza al desmontar
  useEffect(() => {
    return () => {
      conversacionActivaRef.current = false;
      limpiarTimerReescucha();
      detenerReconocimiento();
      detenerHabla();
      if (ttsAudioCtxRef.current) {
        try {
          ttsAudioCtxRef.current.close();
        } catch {
          // ignore
        }
        ttsAudioCtxRef.current = null;
      }
      ttsAudioRef.current = null;
      ttsAnalyserRef.current = null;
      ttsFreqDataRef.current = null;
      ttsTimeDataRef.current = null;
      ttsSourceAttachedRef.current = false;
      if (ttsBlobCacheRef.current.url) {
        try {
          URL.revokeObjectURL(ttsBlobCacheRef.current.url);
        } catch {
          // ignore
        }
      }
    };
  }, [detenerHabla, detenerReconocimiento, limpiarTimerReescucha]);

  const etiquetaEstado =
    estado === "listening"
      ? "Escuchando..."
      : estado === "thinking"
      ? "Analizando sensores..."
      : estado === "speaking"
      ? "Respondiendo por voz..."
      : estado === "error"
      ? "Atención"
      : "Axion";

  const tooltipOrbe =
    estado === "listening"
      ? "Escuchando — clic para enviar"
      : estado === "speaking"
      ? "Hablando — clic para silenciar"
      : estado === "thinking"
      ? "Consultando base de datos..."
      : "Hablar con Axion";

  return (
    <div className="voice-orb-root" aria-live="polite">
      {panelAbierto && (
        <div className={`voice-orb-card estado-${estado}`} role="dialog" aria-label="Axion">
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
                title="Cerrar y detener escucha"
                onClick={() => {
                  finalizarConversacion();
                  setPanelAbierto(false);
                }}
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
                  Falta configurar <code>IA_API_KEY</code> en el backend para activar respuestas.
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

            {accionPendiente && estado !== "thinking" && (
              <div className="voice-orb-confirm-box" role="region" aria-label="Confirmación de cambio">
                <p className="voice-orb-confirm-text">
                  {accionPendiente.resumen || "Confirma para aplicar este cambio."}
                </p>
                <div className="voice-orb-confirm-actions">
                  <button
                    type="button"
                    className="voice-orb-btn-confirmar"
                    disabled={ejecutandoAccion}
                    onClick={() => confirmarAccionPendiente(accionPendiente)}
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    className="voice-orb-btn-cancelar"
                    disabled={ejecutandoAccion}
                    onClick={cancelarAccionPendiente}
                  >
                    Cancelar
                  </button>
                </div>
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
