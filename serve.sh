#!/bin/sh
exec python3 -u -m http.server 4181 --bind 127.0.0.1 --directory "$(dirname "$0")/dist"
