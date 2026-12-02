/* Llave de acceso (Face ID / huella) de SpeakDent. Sin librerías: solo WebAuthn del navegador y fetch al mismo sitio. */
(function () {
  "use strict";
  var body = document.body;
  var mode = body.getAttribute("data-modo");
  var button = document.getElementById("accion");
  var box = document.getElementById("mensaje");
  if (!button || !box || (mode !== "entrar" && mode !== "activar")) return;

  function show(text, ok) {
    box.hidden = false;
    box.textContent = text;
    box.className = "msg " + (ok ? "ok" : "err");
  }

  function b64uToBytes(value) {
    var padded = value.replace(/-/g, "+").replace(/_/g, "/");
    while (padded.length % 4) padded += "=";
    var binary = atob(padded);
    var out = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  function bytesToB64u(buffer) {
    var bytes = new Uint8Array(buffer);
    var binary = "";
    for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function post(path, payload) {
    return fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {})
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) { return { ok: response.ok, data: data }; });
    });
  }

  if (!window.PublicKeyCredential || !navigator.credentials) {
    show(mode === "entrar" ? "Este navegador no admite Face ID. Pide el código al correo." : "Este navegador no admite Face ID.", false);
    return;
  }
  function failure(error, fallback) {
    if (error && (error.name === "NotAllowedError" || error.name === "AbortError")) return "No se completó. Toca el botón para intentar de nuevo.";
    return fallback;
  }

  // El desafío se pide antes del toque: Safari solo abre Face ID si la llamada sale directo del toque del botón.
  var optionsPath = mode === "entrar" ? "/auth/llave/opciones" : "/auth/llave/activar/opciones";
  var options = null;
  function prepare() {
    button.disabled = true;
    options = null;
    return post(optionsPath).then(function (res) {
      if (!res.ok || !res.data.challenge) throw new Error(res.data.error || "opciones");
      options = res.data;
      button.disabled = false;
    }).catch(function () {
      show("No pudimos preparar Face ID. Recarga la página o pide el código al correo.", false);
    });
  }

  function afterFailure(message) {
    show(message, false);
    prepare();
  }

  function login() {
    var current = options;
    if (!current) return;
    options = null;
    button.disabled = true;
    box.hidden = true;
    navigator.credentials.get({
      publicKey: { challenge: b64uToBytes(current.challenge), rpId: current.rpId, userVerification: "required", timeout: 60000 }
    }).then(function (credential) {
      if (!credential) throw new Error("vacio");
      var r = credential.response;
      return post("/auth/llave/entrar", {
        id: credential.id,
        clientDataJSON: bytesToB64u(r.clientDataJSON),
        authenticatorData: bytesToB64u(r.authenticatorData),
        signature: bytesToB64u(r.signature)
      });
    }).then(function (res) {
      if (res.ok && res.data.ok) { window.location.replace(res.data.next || "/"); return; }
      afterFailure(res.data.message || "No pudimos validar tu Face ID. Prueba de nuevo o pide el código al correo.");
    }).catch(function (error) {
      afterFailure(failure(error, "No pudimos usar tu Face ID. Pide el código al correo."));
    });
  }

  function activate() {
    var current = options;
    if (!current) return;
    options = null;
    button.disabled = true;
    box.hidden = true;
    navigator.credentials.create({
      publicKey: {
        rp: { id: current.rpId, name: "SpeakDent" },
        user: { id: b64uToBytes(current.userId), name: current.email, displayName: current.email },
        challenge: b64uToBytes(current.challenge),
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "required", requireResidentKey: true, userVerification: "required" },
        attestation: "none",
        timeout: 60000
      }
    }).then(function (credential) {
      if (!credential) throw new Error("vacio");
      var r = credential.response;
      if (!r.getPublicKey || !r.getAuthenticatorData || !r.getPublicKeyAlgorithm) throw new Error("navegador");
      return post("/auth/llave/activar/guardar", {
        id: credential.id,
        clientDataJSON: bytesToB64u(r.clientDataJSON),
        authenticatorData: bytesToB64u(r.getAuthenticatorData()),
        publicKey: bytesToB64u(r.getPublicKey()),
        publicKeyAlgorithm: r.getPublicKeyAlgorithm()
      });
    }).then(function (res) {
      if (res.ok && res.data.ok) { window.location.replace("/"); return; }
      afterFailure(res.data.message || "No pudimos activar Face ID. Puedes seguir entrando con el código.");
    }).catch(function (error) {
      afterFailure(failure(error, "Este teléfono no pudo activar Face ID. Puedes seguir entrando con el código."));
    });
  }

  prepare();
  button.addEventListener("click", mode === "entrar" ? login : activate);
})();
