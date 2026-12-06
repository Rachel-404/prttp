/* ============================================================================
   AXIÓN - IOT | Puente Nativo APK v2 (Android Móvil + Android TV Corporativo)
   Aislado dentro de apk/overlay — 0 modificaciones a archivos originales web.
   ============================================================================ */
(function () {
  "use strict";

  var CLAVE_SERVIDOR = "axion_apk_server_url";
  var PREFIJOS_ORIGINALES = [
    "http://localhost:8080/api/v1",
    "http://127.0.0.1:8080/api/v1"
  ];
  var origFetch = window.fetch.bind(window);
  var estadoConexion = "pendiente"; // pendiente | conectado | sin-conexion

  // Detectar si corre en un Televisor (TCL Google TV / Android TV)
  var ua = navigator.userAgent || "";
  var ES_TV =
    /AxionAndroidTV|Android TV|GoogleTV|BRAVIA|AFT|SmartTV|TCL|Leanback/i.test(ua) ||
    (window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === "function" &&
      window.Capacitor.isNativePlatform() &&
      window.matchMedia &&
      !window.matchMedia("(pointer: coarse)").matches);

  if (ES_TV) {
    document.documentElement.classList.add("axion-tv-mode");
  }

  function normalizarBaseApi(entrada) {
    if (!entrada || typeof entrada !== "string") return "";
    var limpia = entrada.trim().replace(/\/+$/, "");
    if (!limpia) return "";
    if (!/^https?:\/\//i.test(limpia)) {
      limpia = "http://" + limpia;
    }
    if (!/\/api\/v1$/i.test(limpia)) {
      limpia = limpia + "/api/v1";
    }
    return limpia;
  }

  function obtenerUrlGuardada() {
    try {
      return localStorage.getItem(CLAVE_SERVIDOR) || "";
    } catch (_) {
      return "";
    }
  }

  function obtenerBaseApiActiva() {
    var guardada = normalizarBaseApi(obtenerUrlGuardada());
    return guardada || "http://localhost:8080/api/v1";
  }

  function reescribirUrl(urlStr) {
    if (typeof urlStr !== "string") return urlStr;
    var baseActiva = obtenerBaseApiActiva();
    for (var i = 0; i < PREFIJOS_ORIGINALES.length; i++) {
      var pref = PREFIJOS_ORIGINALES[i];
      if (urlStr.indexOf(pref) === 0) {
        return baseActiva + urlStr.slice(pref.length);
      }
    }
    if (urlStr.indexOf("/api/v1/") === 0) {
      return baseActiva + urlStr.slice("/api/v1".length);
    }
    return urlStr;
  }

  // 1. Interceptar window.fetch para redirigir al PC local o VPS
  window.fetch = function (input, init) {
    var nuevoInput = input;
    var esApi = false;

    if (typeof input === "string") {
      var reescrita = reescribirUrl(input);
      esApi = reescrita !== input || input.indexOf("/api/v1") !== -1;
      nuevoInput = reescrita;
    } else if (typeof Request !== "undefined" && input instanceof Request) {
      var rUrl = reescribirUrl(input.url);
      if (rUrl !== input.url) {
        esApi = true;
        nuevoInput = new Request(rUrl, input);
      }
    }

    return origFetch(nuevoInput, init).then(
      function (resp) {
        if (esApi) actualizarEstadoChip("conectado");
        return resp;
      },
      function (err) {
        if (esApi) actualizarEstadoChip("sin-conexion");
        throw err;
      }
    );
  };

  // 2. En Android TV, evitar que getUserMedia del WebView lance el aviso
  //    "esta página no permite usar el micrófono" (el micrófono va en el control remoto Bluetooth).
  if (ES_TV && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    var origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices
    );
    navigator.mediaDevices.getUserMedia = function (constraints) {
      if (constraints && constraints.audio && !constraints.video) {
        return Promise.reject(
          new Error("TV usa SpeechRecognizer nativo del control remoto")
        );
      }
      return origGetUserMedia(constraints);
    };
  }

  // 3. Polyfill SINCRÓNICO de Reconocimiento de Voz Nativo Android (antes de que monte React)
  //    - En Celular: escucha inline continua sin popup.
  //    - En TV TCL: abre el diálogo oficial de voz de Android TV (activa el micrófono del control remoto).
  function obtenerPluginVoz() {
    var cap = window.Capacitor;
    return cap && cap.Plugins && cap.Plugins.SpeechRecognition
      ? cap.Plugins.SpeechRecognition
      : null;
  }

  if (!window.SpeechRecognition && !window.webkitSpeechRecognition) {
    function CapacitorSpeechRecognition() {
      this.lang = "es-PE";
      this.interimResults = true;
      this.continuous = false;
      this.maxAlternatives = 1;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      this._activo = false;
      this._listeners = [];
    }

    CapacitorSpeechRecognition.prototype._limpiar = function () {
      this._listeners.forEach(function (l) {
        try {
          if (l && typeof l.remove === "function") l.remove();
        } catch (_) {}
      });
      this._listeners = [];
    };

    CapacitorSpeechRecognition.prototype.start = function () {
      var self = this;
      var NativeSR = obtenerPluginVoz();
      if (!NativeSR) {
        if (typeof self.onerror === "function") {
          self.onerror({ error: "service-not-allowed" });
        }
        if (typeof self.onend === "function") self.onend();
        return;
      }

      self._activo = true;
      var ultimoTexto = "";

      NativeSR.checkPermissions()
        .then(function (perm) {
          if (perm && perm.speechRecognition === "granted") return perm;
          return NativeSR.requestPermissions();
        })
        .then(function (perm) {
          // En Android TV con popup=true, RecognizerIntent del sistema maneja su propio permiso del control
          if (!ES_TV && (!perm || perm.speechRecognition !== "granted")) {
            self._activo = false;
            if (typeof self.onerror === "function") {
              self.onerror({ error: "not-allowed" });
            }
            if (typeof self.onend === "function") self.onend();
            return null;
          }

          if (ES_TV) {
            return NativeSR.start({
              language: self.lang || "es-PE",
              maxResults: 1,
              partialResults: false,
              popup: true,
              prompt: "Habla al micrófono de tu control remoto"
            });
          }

          return Promise.all([
            NativeSR.addListener("partialResults", function (data) {
              if (!self._activo) return;
              var texto =
                data && Array.isArray(data.matches) && data.matches.length
                  ? String(data.matches[0] || "")
                  : "";
              if (!texto) return;
              ultimoTexto = texto;
              if (typeof self.onresult === "function") {
                self.onresult({
                  results: [
                    Object.assign([{ transcript: texto, confidence: 0.95 }], {
                      isFinal: false
                    })
                  ]
                });
              }
            }),
            NativeSR.addListener("listeningState", function (state) {
              if (state && state.status === "stopped" && self._activo) {
                self._activo = false;
                self._limpiar();
                if (ultimoTexto && typeof self.onresult === "function") {
                  self.onresult({
                    results: [
                      Object.assign(
                        [{ transcript: ultimoTexto, confidence: 0.98 }],
                        { isFinal: true }
                      )
                    ]
                  });
                }
                if (typeof self.onend === "function") {
                  self.onend();
                }
              }
            })
          ]).then(function (handles) {
            self._listeners = handles || [];
            return NativeSR.start({
              language: self.lang || "es-PE",
              maxResults: 1,
              partialResults: true,
              popup: false
            });
          });
        })
        .then(function (res) {
          if (
            self._activo &&
            res &&
            Array.isArray(res.matches) &&
            res.matches.length
          ) {
            self._activo = false;
            self._limpiar();
            var finalTxt = String(res.matches[0] || "");
            if (finalTxt && typeof self.onresult === "function") {
              self.onresult({
                results: [
                  Object.assign([{ transcript: finalTxt, confidence: 0.98 }], {
                    isFinal: true
                  })
                ]
              });
            }
            if (typeof self.onend === "function") {
              self.onend();
            }
          }
        })
        .catch(function (err) {
          if (!self._activo) return;
          self._activo = false;
          self._limpiar();
          var msg = (err && err.message ? String(err.message) : "").toLowerCase();
          if (
            msg.indexOf("cancel") !== -1 ||
            msg.indexOf("no match") !== -1 ||
            msg.indexOf("speech") !== -1
          ) {
            if (typeof self.onerror === "function") {
              self.onerror({ error: "no-speech" });
            }
          } else if (typeof self.onerror === "function") {
            self.onerror({ error: "audio-capture" });
          }
          if (typeof self.onend === "function") {
            self.onend();
          }
        });
    };

    CapacitorSpeechRecognition.prototype.stop = function () {
      var self = this;
      if (!self._activo) return;
      self._activo = false;
      self._limpiar();
      var NativeSR = obtenerPluginVoz();
      if (NativeSR) {
        try {
          NativeSR.stop();
        } catch (_) {}
      }
      if (typeof self.onend === "function") {
        setTimeout(function () {
          self.onend();
        }, 60);
      }
    };

    window.SpeechRecognition = CapacitorSpeechRecognition;
    window.webkitSpeechRecognition = CapacitorSpeechRecognition;
  }

  // 4. Protección D-Pad en TV: evitar que Arriba/Abajo cambie números en <input> al scrollear
  function esInputBloqueableTv(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName.toUpperCase();
    if (tag === "TEXTAREA") return true;
    if (tag === "INPUT") {
      var tipo = (el.getAttribute("type") || "text").toLowerCase();
      return (
        tipo !== "checkbox" &&
        tipo !== "radio" &&
        tipo !== "button" &&
        tipo !== "submit" &&
        tipo !== "reset"
      );
    }
    return false;
  }

  function salirEdicionInputTv(el) {
    if (!el) return;
    el.dataset.tvEditando = "false";
    el.classList.remove("tv-input-editando");
  }

  function moverFocoVerticalTv(actual, direccion) {
    var candidatos = Array.prototype.slice.call(
      document.querySelectorAll(
        'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]):not([type="hidden"]), [tabindex]:not([tabindex="-1"])'
      )
    );
    var rectActual = actual.getBoundingClientRect();
    var centroX = rectActual.left + rectActual.width / 2;
    var centroY = rectActual.top + rectActual.height / 2;
    var mejor = null;
    var mejorDist = Infinity;

    for (var i = 0; i < candidatos.length; i++) {
      var c = candidatos[i];
      if (c === actual || c.offsetParent === null) continue;
      var r = c.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      var cy = r.top + r.height / 2;
      var cx = r.left + r.width / 2;
      var dy = cy - centroY;
      if (direccion > 0 && dy <= 12) continue;
      if (direccion < 0 && dy >= -12) continue;
      var dist = Math.abs(dy) * 2.2 + Math.abs(cx - centroX);
      if (dist < mejorDist) {
        mejorDist = dist;
        mejor = c;
      }
    }

    var contScroll = document.getElementById("contenedor-base");
    if (mejor) {
      mejor.focus({ preventScroll: false });
      try {
        mejor.scrollIntoView({ behavior: "smooth", block: "nearest" });
      } catch (_) {}
    } else if (contScroll) {
      contScroll.scrollBy({ top: direccion * 220, behavior: "smooth" });
    }
  }

  function instalarNavegacionControlTv() {
    if (!ES_TV) return;

    window.addEventListener(
      "keydown",
      function (e) {
        var activo = document.activeElement;
        if (!esInputBloqueableTv(activo)) return;

        var editando = activo.dataset.tvEditando === "true";

        if (!editando && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
          // Bloquear incremento/decremento accidental del número y scrollear/mover foco
          e.preventDefault();
          e.stopPropagation();
          moverFocoVerticalTv(activo, e.key === "ArrowDown" ? 1 : -1);
          return;
        }

        if (e.key === "Enter") {
          if (!editando) {
            e.preventDefault();
            activo.dataset.tvEditando = "true";
            activo.classList.add("tv-input-editando");
            if (typeof activo.showPicker === "function") {
              try {
                activo.showPicker();
              } catch (_) {}
            }
          } else {
            salirEdicionInputTv(activo);
          }
          return;
        }

        if (e.key === "Escape" && editando) {
          e.preventDefault();
          salirEdicionInputTv(activo);
        }
      },
      true
    );

    document.addEventListener(
      "blur",
      function (e) {
        if (esInputBloqueableTv(e.target)) {
          salirEdicionInputTv(e.target);
        }
      },
      true
    );
  }

  // 5. Manejador global del botón Atrás (invocado desde MainActivity.java)
  var modalEl = null;
  var btnChip = null;

  window.__axionHandleBack = function () {
    // a) Cerrar modal de Servidor API si está abierto
    if (modalEl && !modalEl.hidden) {
      modalEl.hidden = true;
      if (btnChip) btnChip.focus();
      return "handled";
    }

    // b) Salir de modo edición de un input en TV
    var activo = document.activeElement;
    if (activo && activo.dataset && activo.dataset.tvEditando === "true") {
      salirEdicionInputTv(activo);
      return "handled";
    }

    // c) Cerrar panel del Orbe de Voz si está abierto
    var btnCerrarOrbe = document.querySelector(
      '.voice-orb-card button[title="Ocultar panel"]'
    );
    if (btnCerrarOrbe) {
      btnCerrarOrbe.click();
      return "handled";
    }

    // d) Cerrar cualquier modal abierto de la aplicación
    var modalApp = document.querySelector(".modal-overlay:not([hidden])");
    if (modalApp) {
      var btnCancelar = modalApp.querySelector(
        ".btn-modal-cancelar, [data-cerrar-modal]"
      );
      if (btnCancelar) btnCancelar.click();
      else modalApp.hidden = true;
      return "handled";
    }

    // e) Si está en otra ruta distinta al Dashboard principal (/), volver a /
    var ruta = window.location.pathname || "/";
    if (ruta !== "/" && ruta !== "/index.html") {
      if (typeof window.AxionNavigate === "function") {
        window.AxionNavigate("/");
      } else {
        window.history.back();
      }
      return "handled";
    }

    // f) Ya está en la raíz (/): MainActivity pedirá segunda pulsación para salir
    return "root";
  };

  // 6. UI Discreta para Configurar Servidor (PC Local hoy / VPS después)
  function actualizarEstadoChip(nuevoEstado) {
    estadoConexion = nuevoEstado;
    if (!btnChip) return;
    btnChip.classList.remove("conectado", "sin-conexion");
    btnChip.classList.add(nuevoEstado);
    var enLogin = window.location.pathname.indexOf("/login") === 0;
    var sinConfig = !obtenerUrlGuardada();
    btnChip.classList.toggle(
      "discreto",
      nuevoEstado === "conectado" && !enLogin && !sinConfig
    );
  }

  function montarOverlayServidor() {
    if (document.getElementById("axion-apk-overlay")) return;

    var root = document.createElement("div");
    root.id = "axion-apk-overlay";

    btnChip = document.createElement("button");
    btnChip.type = "button";
    btnChip.className = "axion-apk-server-btn";
    btnChip.title = "Configurar URL del Servidor Backend (PC o VPS)";
    btnChip.setAttribute("aria-label", "Configurar Servidor Backend");
    btnChip.innerHTML =
      '<span class="axion-apk-dot" aria-hidden="true"></span>' +
      '<span class="axion-apk-label">Servidor API</span>';

    modalEl = document.createElement("div");
    modalEl.className = "axion-apk-modal-backdrop";
    modalEl.hidden = true;
    modalEl.innerHTML =
      '<div class="axion-apk-modal" role="dialog" aria-modal="true" aria-labelledby="axion-apk-modal-title">' +
      '  <h3 id="axion-apk-modal-title">Servidor AXIÓN - IOT</h3>' +
      '  <p class="axion-apk-desc">Ingresa la IP local de tu PC (ej. <code>http://192.168.1.50:8080</code>) o el dominio HTTPS de tu VPS.</p>' +
      '  <input type="url" id="axion-apk-input-url" class="axion-apk-input" placeholder="http://192.168.1.50:8080" autocomplete="off" />' +
      '  <div id="axion-apk-status-msg" class="axion-apk-status-msg" hidden></div>' +
      '  <div class="axion-apk-actions">' +
      '    <button type="button" id="axion-apk-btn-cancel" class="axion-apk-btn sec">Cerrar</button>' +
      '    <button type="button" id="axion-apk-btn-test" class="axion-apk-btn pri">Probar y Guardar</button>' +
      "  </div>" +
      "</div>";

    root.appendChild(btnChip);
    root.appendChild(modalEl);
    document.body.appendChild(root);

    var inputUrl = modalEl.querySelector("#axion-apk-input-url");
    var statusMsg = modalEl.querySelector("#axion-apk-status-msg");
    var btnCancel = modalEl.querySelector("#axion-apk-btn-cancel");
    var btnTest = modalEl.querySelector("#axion-apk-btn-test");

    function abrirModal() {
      var actual = obtenerUrlGuardada();
      inputUrl.value = actual ? actual.replace(/\/api\/v1$/i, "") : "";
      statusMsg.hidden = true;
      modalEl.hidden = false;
      setTimeout(function () {
        inputUrl.dataset.tvEditando = "true";
        inputUrl.classList.add("tv-input-editando");
        inputUrl.focus();
      }, 60);
    }

    function cerrarModal() {
      salirEdicionInputTv(inputUrl);
      modalEl.hidden = true;
      btnChip.focus();
    }

    function mostrarMensaje(texto, tipo) {
      statusMsg.textContent = texto;
      statusMsg.className = "axion-apk-status-msg " + (tipo || "");
      statusMsg.hidden = false;
    }

    btnChip.addEventListener("click", abrirModal);
    btnCancel.addEventListener("click", cerrarModal);
    modalEl.addEventListener("click", function (e) {
      if (e.target === modalEl) cerrarModal();
    });

    btnTest.addEventListener("click", function () {
      var valor = inputUrl.value.trim();
      if (!valor) {
        mostrarMensaje("Ingresa una dirección IP o dominio válido.", "err");
        return;
      }
      var basePrueba = normalizarBaseApi(valor);
      btnTest.disabled = true;
      mostrarMensaje("Verificando conexión con " + basePrueba + " ...", "info");

      origFetch(basePrueba + "/dashboard/resumen", { method: "GET" })
        .then(function (resp) {
          if (!resp.ok) throw new Error("HTTP " + resp.status);
          try {
            localStorage.setItem(
              CLAVE_SERVIDOR,
              basePrueba.replace(/\/api\/v1$/i, "")
            );
          } catch (_) {}
          mostrarMensaje("Conectado correctamente. Recargando datos...", "ok");
          setTimeout(function () {
            window.location.reload();
          }, 500);
        })
        .catch(function () {
          try {
            localStorage.setItem(
              CLAVE_SERVIDOR,
              basePrueba.replace(/\/api\/v1$/i, "")
            );
          } catch (_) {}
          mostrarMensaje(
            "Guardado, pero el servidor aún no responde (revisa IP, puerto 8080 y CORS).",
            "warn"
          );
          btnTest.disabled = false;
        });
    });

    actualizarEstadoChip(estadoConexion);
  }

  // 7. En modo TV Corporativo, iniciar con el menú lateral retraído para aprovechar todo el ancho 16:9
  function optimizarVistaInicialTv() {
    if (!ES_TV) return;
    document.body.classList.add("axion-tv-mode");
    setTimeout(function () {
      var layout = document.querySelector(".layout-container");
      var btnMenu = document.getElementById("sidebar");
      if (
        layout &&
        btnMenu &&
        layout.style.gridTemplateColumns &&
        layout.style.gridTemplateColumns.indexOf("250px") === 0
      ) {
        btnMenu.click();
      }
    }, 180);
  }

  function ocultarSplashNativo() {
    var cap = window.Capacitor;
    if (cap && cap.Plugins && cap.Plugins.SplashScreen) {
      setTimeout(function () {
        try {
          cap.Plugins.SplashScreen.hide({ fadeOutDuration: 280 });
        } catch (_) {}
      }, 350);
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    optimizarVistaInicialTv();
    instalarNavegacionControlTv();
    montarOverlayServidor();
    ocultarSplashNativo();
  });

  window.addEventListener("popstate", function () {
    actualizarEstadoChip(estadoConexion);
  });
})();
