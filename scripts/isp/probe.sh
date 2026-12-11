#!/usr/bin/env bash
# Descarga páginas públicas del registro del ISP para ver cómo se llega al folleto de información al profesional.
set -u
out=.isp-probe; rm -rf "$out"; mkdir -p "$out"
UA="Mozilla/5.0 (X11; Linux x86_64) SpeakDent-catalogo/1.0"
get() { curl -sSL -m 60 -A "$UA" -c "$out/cookies" -b "$out/cookies" -o "$out/$1" -w "$1 %{http_code} %{content_type} %{url_effective}\n" "$2" >> "$out/index.txt" 2>>"$out/errors.txt"; }
get home.html "https://registrosanitario.ispch.gob.cl/"
get robots.txt "https://registrosanitario.ispch.gob.cl/robots.txt"
get ficha-F-5513-25.html "https://registrosanitario.ispch.gob.cl/Ficha.aspx?RegistroISP=F-5513/25"
get ficha-F-7126-25.html "https://registrosanitario.ispch.gob.cl/Ficha.aspx?RegistroISP=F-7126/25"
grep -hoiE '(href|src)="[^"]+"' "$out"/*.html | sort -u > "$out/links.txt" || true
rm -f "$out/cookies"
