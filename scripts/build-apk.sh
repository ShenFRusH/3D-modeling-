#!/usr/bin/env bash
set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

LOG_FILE="$ROOT_DIR/apk-build.log"
APK_OUT_DIR="$ROOT_DIR/dist-apk"
APK_TARGET="$APK_OUT_DIR/forma3d-debug.apk"
CAP_VERSION="7"

# Always overwrite the previous build log from scratch.
: > "$LOG_FILE"

log() {
  printf '%s\n' "$*" | tee -a "$LOG_FILE"
}

run_step() {
  local name="$1"
  shift
  log ""
  log "=== STEP: ${name} ($(date -u +%Y-%m-%dT%H:%M:%SZ)) ==="
  "$@" 2>&1 | tee -a "$LOG_FILE"
  local rc="${PIPESTATUS[0]}"
  if [ "$rc" -ne 0 ]; then
    log ""
    log "=== RESULT: FAILED | step=${name} | exit=${rc} | $(date -u +%Y-%m-%dT%H:%M:%SZ) ==="
    exit "$rc"
  fi
}

log "=== Forma3D Fast Debug APK Build ==="
log "Started: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
log "Branch: ${GITHUB_REF_NAME:-$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)}"
log "Commit: ${GITHUB_SHA:-$(git rev-parse --short HEAD 2>/dev/null || echo unknown)}"
log "Node: $(node -v 2>/dev/null || echo missing)"
log "NPM: $(npm -v 2>/dev/null || echo missing)"
log "Java: $(java -version 2>&1 | head -n 1 || echo missing)"
log "ANDROID_HOME: ${ANDROID_HOME:-unset}"
log "ANDROID_SDK_ROOT: ${ANDROID_SDK_ROOT:-unset}"

export CI=true
export CAPACITOR_TELEMETRY=0
export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"

APP_VERSION_CODE="${GITHUB_RUN_NUMBER:-1}"
APP_VERSION_NAME="${APP_VERSION_NAME:-0.1.${APP_VERSION_CODE}}"
export VITE_APP_VERSION="$APP_VERSION_NAME"
log "App version: ${APP_VERSION_NAME} (versionCode=${APP_VERSION_CODE})"

if [ ! -d "$ROOT_DIR/node_modules" ]; then
  run_step "Install JS dependencies" npm install --no-audit --no-fund --legacy-peer-deps
fi

run_step "Build web bundle (vite build, no checks/tests)" npx vite build --base=./

if [ ! -d "$ROOT_DIR/node_modules/@capacitor/android" ] || [ ! -d "$ROOT_DIR/node_modules/@capacitor/cli" ]; then
  run_step "Install Capacitor ${CAP_VERSION} (no-save)" \
    npm install --no-save --no-audit --no-fund --legacy-peer-deps \
    "@capacitor/core@${CAP_VERSION}" \
    "@capacitor/cli@${CAP_VERSION}" \
    "@capacitor/android@${CAP_VERSION}"
fi

if [ ! -d "$ROOT_DIR/android" ]; then
  run_step "Generate Android project (cap add android)" npx cap add android
else
  run_step "Sync Android project (cap sync android)" npx cap sync android
fi

# Configure consistent single-key APK signing when secrets are provided.
KEYSTORE_PATH="$ROOT_DIR/android/app/forma3d-signing.jks"
GRADLE_FILE="$ROOT_DIR/android/app/build.gradle"
SIGNING_ENABLED="false"

cleanup_keystore() {
  rm -f "$KEYSTORE_PATH" "$ROOT_DIR/android/app/signing-override.gradle"
}
trap cleanup_keystore EXIT

if [ -n "${ANDROID_KEYSTORE_BASE64:-}" ] && \
   [ -n "${ANDROID_KEYSTORE_PASSWORD:-}" ] && \
   [ -n "${ANDROID_KEY_ALIAS:-}" ] && \
   [ -n "${ANDROID_KEY_PASSWORD:-}" ]; then
  log ""
  log "=== STEP: Configure single-key APK signing ==="
  printf '%s' "$ANDROID_KEYSTORE_BASE64" | tr -d '[:space:]' | base64 -d > "$KEYSTORE_PATH"
  if [ ! -s "$KEYSTORE_PATH" ]; then
    log "=== RESULT: FAILED | step=Decode keystore | exit=1 | empty keystore file ==="
    exit 1
  fi
  if command -v keytool >/dev/null 2>&1; then
    CERT_SHA="$(keytool -list -v -keystore "$KEYSTORE_PATH" -storepass "$ANDROID_KEYSTORE_PASSWORD" -alias "$ANDROID_KEY_ALIAS" 2>/dev/null | grep -m1 'SHA256:' | sed 's/^[[:space:]]*//' || true)"
    if [ -n "$CERT_SHA" ]; then
      log "Signing certificate: ${CERT_SHA}"
    else
      log "Warning: could not read SHA256 fingerprint via keytool (check alias/password)"
    fi
  fi
  SIGNING_ENABLED="true"
else
  log ""
  log "=== Signing notice ==="
  log "Unified signing secrets are not set (ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD)."
  log "Building with ephemeral Gradle debug keystore — add those 4 GitHub Secrets to install updates over previous APKs without signature conflict."
fi

# Write an isolated Gradle override applied via init/apply so build.gradle stays clean and idempotent.
if [ -f "$GRADLE_FILE" ]; then
  cat > "$ROOT_DIR/android/app/signing-override.gradle" <<EOF
android {
    defaultConfig {
        versionCode ${APP_VERSION_CODE}
        versionName "${APP_VERSION_NAME}"
    }
EOF
  if [ "$SIGNING_ENABLED" = "true" ]; then
    cat >> "$ROOT_DIR/android/app/signing-override.gradle" <<'EOF'
    signingConfigs {
        forma3dUnified {
            storeFile file("forma3d-signing.jks")
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            v1SigningEnabled true
            v2SigningEnabled true
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.forma3dUnified
        }
        release {
            signingConfig signingConfigs.forma3dUnified
        }
    }
EOF
  fi
  echo "}" >> "$ROOT_DIR/android/app/signing-override.gradle"

  if ! grep -q "signing-override.gradle" "$GRADLE_FILE"; then
    printf '\nif (file("signing-override.gradle").exists()) { apply from: "signing-override.gradle" }\n' >> "$GRADLE_FILE"
  fi
fi

if [ -n "$ANDROID_HOME" ]; then
  printf 'sdk.dir=%s\n' "$ANDROID_HOME" > "$ROOT_DIR/android/local.properties"
  log "Wrote android/local.properties -> sdk.dir=${ANDROID_HOME}"
  SDKMANAGER=""
  if command -v sdkmanager >/dev/null 2>&1; then
    SDKMANAGER="sdkmanager"
  elif [ -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" ]; then
    SDKMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
  fi
  if [ -n "$SDKMANAGER" ]; then
    log "Accepting Android SDK licenses..."
    yes 2>/dev/null | "$SDKMANAGER" --licenses >> "$LOG_FILE" 2>&1 || true
    if [ ! -d "$ANDROID_HOME/platforms/android-35" ]; then
      run_step "Install Android SDK platform 35" "$SDKMANAGER" "platforms;android-35" "build-tools;35.0.0"
    fi
  fi
fi

run_step "Assemble Debug APK (Gradle, no test/lint)" \
  bash -c 'cd android && chmod +x gradlew && ./gradlew assembleDebug --no-daemon --stacktrace -x test -x lint'

SOURCE_APK="$ROOT_DIR/android/app/build/outputs/apk/debug/app-debug.apk"
if [ ! -f "$SOURCE_APK" ]; then
  log ""
  log "=== RESULT: FAILED | step=Locate APK | exit=1 | missing ${SOURCE_APK} ==="
  exit 1
fi

mkdir -p "$APK_OUT_DIR"
cp -f "$SOURCE_APK" "$APK_TARGET"
APK_SIZE="$(du -h "$APK_TARGET" | awk '{print $1}')"

if [ -n "$ANDROID_HOME" ]; then
  APKSIGNER="$(ls -1 "$ANDROID_HOME"/build-tools/*/apksigner 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "$APKSIGNER" ] && [ -x "$APKSIGNER" ]; then
    log ""
    log "=== APK Signature Info ==="
    "$APKSIGNER" verify --print-certs "$APK_TARGET" 2>&1 | grep -E 'Signer|SHA-256|SHA-1|Verified' | tee -a "$LOG_FILE" || true
  fi
fi

log ""
log "APK: ${APK_TARGET} (${APK_SIZE})"
log "Signing mode: $([ "$SIGNING_ENABLED" = "true" ] && echo unified-secret-keystore || echo default-debug-keystore)"
log "=== RESULT: SUCCESS | $(date -u +%Y-%m-%dT%H:%M:%SZ) ==="
