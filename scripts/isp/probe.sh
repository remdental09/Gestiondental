#!/usr/bin/env bash
# Descarga páginas públicas del registro del ISP para ver cómo se llega al folleto de información al profesional.
# El sitio entrega la cadena de certificados incompleta: se baja el intermedio indicado en el propio certificado (AIA) y se verifica con él.
set -u
host=registrosanitario.ispch.gob.cl
out=.isp-probe; rm -rf "$out"; mkdir -p "$out"
UA="Mozilla/5.0 (X11; Linux x86_64) SpeakDent-catalogo/1.0"
openssl s_client -connect "$host:443" -servername "$host" </dev/null 2>"$out/tls-errors.txt" | openssl x509 -outform PEM > "$out/leaf.pem"
openssl x509 -in "$out/leaf.pem" -noout -subject -issuer -dates > "$out/cert-info.txt"
aia=$(openssl x509 -in "$out/leaf.pem" -noout -text | grep -A1 "CA Issuers" | grep -oE 'https?://[^ ]+' | head -1)
echo "AIA: $aia" >> "$out/cert-info.txt"
cacert=/etc/ssl/certs/ca-certificates.crt
if [ -n "$aia" ]; then
  curl -sSL -m 30 -o "$out/inter.cer" "$aia"
  { openssl x509 -inform DER -in "$out/inter.cer" -outform PEM 2>/dev/null || cat "$out/inter.cer"; } > "$out/inter.pem"
  cat /etc/ssl/certs/ca-certificates.crt "$out/inter.pem" > "$out/bundle.pem"; cacert="$out/bundle.pem"
fi
get() { curl -sSL -m 60 --cacert "$cacert" -A "$UA" -c "$out/cookies" -b "$out/cookies" -o "$out/$1" -w "$1 %{http_code} %{content_type} %{url_effective}\n" "$2" >> "$out/index.txt" 2>>"$out/errors.txt"; }
get home.html "https://$host/"
get robots.txt "https://$host/robots.txt"
get ficha-F-5513-25.html "https://$host/Ficha.aspx?RegistroISP=F-5513/25"
get ficha-F-7126-25.html "https://$host/Ficha.aspx?RegistroISP=F-7126/25"
grep -hoiE '(href|src)="[^"]+"' "$out"/*.html 2>/dev/null | sort -u > "$out/links.txt" || true
rm -f "$out/cookies" "$out/bundle.pem"
