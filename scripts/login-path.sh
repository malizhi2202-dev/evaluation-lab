# Resolve login PATH once at service startup, never in response to a browser.
if [[ -z "${LAB_LOGIN_PATH:-}" && -x "${SHELL:-}" ]]; then
  LAB_LOGIN_PATH=$(timeout 4 "$SHELL" -lc 'printf "\n%s\n" "$PATH"' </dev/null 2>/dev/null | tail -n 1) || LAB_LOGIN_PATH=""
  export LAB_LOGIN_PATH
fi
