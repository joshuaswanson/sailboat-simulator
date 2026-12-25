#!/bin/zsh
cd "${0:A:h}"
port=8642
if ! curl -sfI "http://127.0.0.1:$port/viewer/" >/dev/null; then
  python3 -m http.server $port --bind 127.0.0.1 >/dev/null 2>&1 &
  disown
  sleep 1
fi
open "http://127.0.0.1:$port/viewer/"
